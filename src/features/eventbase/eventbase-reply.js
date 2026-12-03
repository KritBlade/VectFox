/**
 * EventBase's reply step, which the manifest's generation interceptor runs before each generation (src/index.js,
 * vectfox_rearrangeChat). It empties the last turn's blocks first, so a turn that injects nothing, a quiet prompt
 * among them, never sends the last turn's memory; then, on any generation but a quiet prompt, while VectFox is on and
 * the chat is long enough, it runs EventBase retrieval, unless Search memory on each reply is off, then the Summarizer
 * injection and ghosting. With ghosting on, auto-sync reads the turn the user's message settled beside the search, and
 * the Summarizer waits for it, at most the Retrieval timeout (runAutoSyncBeforeReply). Each search is bounded: one that
 * is slow or fails sends the reply without that memory and says why, and one that settles past its bound publishes
 * nothing (src/features/vector-backend/bounded-retrieval.js).
 * All three read the chat's collection in use, which the step asks the one route for once (collectionInUse); with none
 * in use they read none of the chat's events, and one red toast per reply says so, naming those switched on (D18 of
 * vectfox-multi-collection-per-chat.md). A search outside a reply runs the same retrieval, quietly, and injects
 * nothing, whatever Search memory on each reply says (searchEventBaseAsReply).
 */
import { getCurrentChatId, substituteParams } from '../../sillytavern/chat.js';
import { log } from '../../sillytavern/log.js';
import { setExtensionPrompt } from '../../sillytavern/prompt-injection.js';
import { chatMessages } from '../../shared/chat-messages.js';
import { getChatUUID } from '../../shared/collection-ids.js';
import { EVENTBASE_PROMPT_TAG, SUMMARIZER_PROMPT_TAG } from '../../shared/constants.js';
import { isVectFoxEnabled } from '../../shared/feature-gate.js';
import { lastGenerationPastCommands } from '../../shared/last-generation.js';
import { isQuietPrompt } from '../../shared/last-generation-core.js';
import { resolveEventBaseRetrievalTimeoutMs, resolveRetrievalTimeoutMs } from '../../shared/retrieval-budget.js';
import { runBoundedRetrieval } from '../vector-backend/index.js';
import { collectionInUse, showNoCollectionInUse } from './eventbase-chat-collections.js';
import { runAutoSyncBeforeReply } from './eventbase-chat-sync.js';
import { feedFieldsOfStoredEvent } from './eventbase-feed.js';
import { runEventBaseRetrieval } from './eventbase-workflow.js';
import { isStoryArcActive } from './story-arc-core.js';
import {
    applyGhosting, isGhostingOn, loadMessagesReadForGhosting, messagesReadForGhosting, runSummarizerInjection,
} from './summarizer-injection.js';

/**
 * The text EventBase searches with: the last `settings.query` messages that are not system messages, newest first,
 * with their macros filled in.
 * @param {object[]} chat
 * @param {object} settings - VectFox settings
 * @returns {string}
 */
function buildSearchQuery(chat, settings) {
    return chat
        .filter(message => !message.is_system)
        .reverse()
        .slice(0, settings.query)
        .map(message => substituteParams(message.mes))
        .join('\n')
        .trim();
}

/**
 * The block EventBase would inject for a text on a reply, and its events: the reply's own retrieval in a quiet preview
 * (runEventBaseRetrieval), on the open chat, so the collection in use, the search, the re-rank, the thresholds,
 * StoryArc mode and Agent Mode go as on a reply, with the model calls they make there (retrieveEventsForTurn:
 * StoryArc's router, or with StoryArc mode off, Agent Mode's planner), and nothing reaches the prompt. With no text it
 * searches with what a reply would (buildSearchQuery). /vf-search and the public API's eventBase.search() run it (§3.1
 * of InternalProject/Vectfox/plans/slash-commands.md), whatever Search memory on each reply says: with it off, a Quick
 * Reply's /vf-search is the chat's one search, its block placed where the user puts it (§3.6).
 * @param {object} settings - VectFox settings
 * @param {{text?: string}} [request]
 * @returns {Promise<{injectionText: string, events: object[], searchedCollectionCount: number|null, failureMessage: string}>}
 *   The block, '' when nothing was found; its events with the feed's fields (feedFieldsOfStoredEvent), in the order
 *   the search ranked them; how many collections it searched, 0 with no chat open or none to search, null with nothing
 *   to search with; and why a search failed, '' when none did
 */
export async function searchEventBaseAsReply(settings, { text = '' } = {}) {
    const nothingSearched = { injectionText: '', events: [], searchedCollectionCount: 0, failureMessage: '' };
    if (!getCurrentChatId()) return nothingSearched;
    const chat = chatMessages();
    const testMessage = String(text ?? '').trim() || null;
    const searchText = testMessage ?? buildSearchQuery(chat, settings);
    if (!searchText) return { ...nothingSearched, searchedCollectionCount: null };
    const preview = await runEventBaseRetrieval({ chat, searchText, settings, dryRun: true, testMessage, isQuiet: true });
    return {
        injectionText: preview.injectionText ?? '',
        events: preview.events.map(event => feedFieldsOfStoredEvent({ text: event.text, metadata: event })),
        searchedCollectionCount: preview.lockedCollectionsCount + preview.archiveCollectionsCount,
        failureMessage: preview.failureMessage,
    };
}

/**
 * Say in red that this reply read none of the chat's events, naming what was switched on to read them, while the chat
 * has collections and none in use (showNoCollectionInUse). Once per reply.
 * @param {ReturnType<typeof collectionInUse>} inUse
 * @param {object} settings - VectFox settings
 * @param {boolean} hasSearch - Whether the reply searches EventBase: it has a query
 */
function warnOfReplyWithoutCollection(inUse, settings, hasSearch) {
    const readers = [
        ...(hasSearch ? ['retrieval'] : []),
        ...(settings.summarizer_injection_enabled ? ['Summarizer Injection'] : []),
        ...(hasSearch && isStoryArcActive(settings) ? ['StoryArc'] : []),
    ];
    if (!readers.length) return;
    const listed = new Intl.ListFormat('en', { type: 'conjunction' }).format(readers);
    showNoCollectionInUse(inUse, `this reply read none of its events: ${listed}`);
}

/**
 * Empties the EventBase and Summarizer blocks. SillyTavern keeps an extension prompt until it is overwritten, so each
 * reply step starts here, before any of its exits: a turn VectFox skips must not send the last turn's memory.
 * @param {object} settings - VectFox settings
 */
export function clearInterceptorPrompts(settings) {
    setExtensionPrompt(EVENTBASE_PROMPT_TAG, '', settings.position, settings.depth, false);
    setExtensionPrompt(SUMMARIZER_PROMPT_TAG, '', settings.position, settings.depth, false);
}

/**
 * The reply step: EventBase retrieval, the Summarizer injection and ghosting. It empties both blocks first on every
 * generation, then runs on any but a quiet prompt (D4 of vectfox-public-api.md): a quiet generation that is not
 * quiet-to-loud brings its own prompt, so it gets no search and none of the last reply's memory. With Search memory on
 * each reply off (should_search_eventbase_on_reply, §3.6 of InternalProject/Vectfox/plans/slash-commands.md), it
 * searches nothing and sends no memory block, the Summarizer injection and ghosting going on by their own switches.
 * @param {object[]} chat - The chat SillyTavern is about to send
 * @param {object} settings - VectFox settings
 * @param {string} type - SillyTavern's generation type
 * @returns {Promise<void>}
 */
export async function runEventBaseReplyStep(chat, settings, type) {
    try {
        clearInterceptorPrompts(settings);
        if (isQuietPrompt(type, lastGenerationPastCommands())) {
            log.trace('VectFox: a quiet prompt gets no memory');
            return;
        }

        if (!isVectFoxEnabled(settings)) {
            log.trace('VectFox: master switch OFF — skipping retrieval/injection');
            return;
        }

        log.lifecycle(`🐰 VectFox: reply step (type: ${type}, chat length: ${chat?.length || 0})`);

        if (!getCurrentChatId() || !Array.isArray(chat)) {
            log.trace('VectFox: No chat selected');
            return;
        }

        const minChatLength = settings.min_chat_length ?? 0;
        if (minChatLength > 0 && chat.length < minChatLength) {
            log.warn(`⚠️ VectFox: Not enough messages to inject memory (${chat.length} < ${minChatLength})`);
            log.lifecycle(`   💡 You need at least ${minChatLength} messages before memory injection starts`);
            return;
        }

        // Search memory on each reply off: no search text, so the reply searches nothing and sends no memory block.
        const isSearchingOnReply = settings.should_search_eventbase_on_reply !== false;
        if (!isSearchingOnReply) log.trace('VectFox: Search memory on each reply is off, so this reply searches no EventBase memory');
        const queryText = isSearchingOnReply ? buildSearchQuery(chat, settings) : '';
        // The chat's collection for the whole reply, from the one route every reader asks.
        const inUse = collectionInUse(settings);
        warnOfReplyWithoutCollection(inUse, settings, Boolean(queryText));
        // Ghosting takes out only what EventBase has read, and the message just sent settles the turn before it, which
        // auto-sync held back: auto-sync reads it now, beside the search, and the Summarizer waits for it, at most the
        // Retrieval timeout, so the turn's events are in this prompt's recap and ghosting can take the turn out.
        const retrievalTimeoutMs = resolveRetrievalTimeoutMs(settings);
        const autoSyncBeforeReply = isGhostingOn(settings) ? runAutoSyncBeforeReply(settings, retrievalTimeoutMs) : null;
        if (queryText) {
            // The one path that can route through Agent Mode, whose planner call and query fanout run inside this
            // bound with their own user-set timeouts; the Agent Mode-inclusive budget keeps the bound from overruling
            // them.
            await runBoundedRetrieval(
                boundedRun => runEventBaseRetrieval({ chat, searchText: queryText, settings, chatUUID: getChatUUID(), inUse, boundedRun }),
                {
                    contextLabel: 'EventBase',
                    sourceName: 'event memory',
                    timeoutMessage: 'EventBase retrieval timed out',
                    settings,
                    timeoutMs: resolveEventBaseRetrievalTimeoutMs(settings),
                },
            );
        }

        if (autoSyncBeforeReply && !(await autoSyncBeforeReply)) {
            log.domain('injection', 'lifecycle', `[Ghost] Auto-sync was still reading after the Retrieval timeout (${retrievalTimeoutMs / 1000} s), so the messages it has not read stay in this prompt`);
        }

        // Which messages EventBase has read, taken before the recap is built: its window record says with the windows its
        // events show, listed once a page load in a bounded read.
        await runBoundedRetrieval(() => loadMessagesReadForGhosting(settings, inUse), {
            contextLabel: 'Ghosting',
            sourceName: 'which messages EventBase has read',
            timeoutMessage: 'Reading which messages EventBase has read timed out',
            settings,
        });
        const isMessageRead = messagesReadForGhosting(settings, inUse);

        // The most recent events every turn, apart from the search above. It empties its own block when it is off.
        await runBoundedRetrieval(boundedRun => runSummarizerInjection(settings, inUse, boundedRun), {
            contextLabel: 'Summarizer',
            sourceName: 'recent event summaries',
            timeoutMessage: 'Summarizer injection timed out',
            settings,
        });

        // Takes the oldest messages EventBase had read out of this prompt only, after the search text was read.
        try {
            applyGhosting(chat, settings, inUse, isMessageRead);
        } catch (error) {
            log.error('VectFox Ghost: taking messages out of the prompt failed (non-fatal):', error);
        }
    } catch (error) {
        toastr.error(`Generation interceptor aborted: ${error.message}`, 'VectFox');
        log.error('VectFox: the reply step failed', error);
    }
}
