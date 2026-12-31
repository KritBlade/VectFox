/**
 * LoreBase on each reply (plan §5.5 to §5.9 of InternalProject/Vectfox/plans/
 * executed/lorebook-semantic-overhaul-passage-index.md), while it acts: its switch on, and Vector Storage's World Info search
 * off, which a reply first settles with the user when both are on (lorebase-switch.js, lorebase-vector-storage.js).
 * VectFox's generation interceptor asks it for a reply's lore beside its retrieval, after SillyTavern's slash commands
 * and never on a dry run, so a send that is only commands runs no pick (#29). The books taking part are those
 * SillyTavern loads that the user locked to the chat or character (D11), and a lock follows its chat or character
 * through a rename; the pick reads the entries selected in them that are ready, with their keys (D17,
 * lorebase-keys.js) and their vectors from the embedding model set now (§4.4 of InternalProject/Vectfox/plans/
 * executed/lorebook-multi-vector.md, lorebase-vectors.js), and a reply that leaves out selected entries not ready says so, once
 * per chat and again when their number changes. On a Jev choice Jev rates them, above 100 only a search's 100 best (§5,
 * lorebase-jev-core.js); on High Accuracy Luna picks (D18). The picks go whole within the lore budget, but on Accurate and
 * Fast [Jev], where Jev then rates the parts of the best entries, and the parts it rates high enough go within it
 * (lorebase-jev-parts-core.js).
 * Once the retrieval is done too the picks are held for the World Info scan that follows (lorebase-delivery.js). A turn
 * whose search or pick fails goes on without that lore, with a toast (D14). Each reply's outcome goes to the tester
 * (lorebase-tester.js), with what that scan reads.
 * A pick, a reply's or a try's, runs in a timed run of its own (src/shared/timed-run.js), every request it sends a step
 * whose failure ends the run, under the Retrieval timeout plus the Pick timeout of the WorldInfo page (§3.4 and D6 of
 * InternalProject/Vectfox/plans/executed/reply-search-steps-and-cancel.md): the run's end cancels its requests, and the
 * toast names the step. Each model call of the pick, Jev's rating, its rating of the parts or the LoreBase model's pick,
 * has the Pick timeout as its step's own limit, so a call past it is told as slow, with what to raise.
 */
import { eventSource, event_types } from '../../sillytavern/events.js';
import { log } from '../../sillytavern/log.js';
import { worldInfoBudget } from '../../sillytavern/world-info.js';
import { counted } from '../../shared/counted.js';
import { lastGenerationPastCommands } from '../../shared/last-generation.js';
import { generationPastCommands } from '../../shared/last-generation-core.js';
import { notifyInvalidModel, notifySetupIncomplete } from '../../shared/model-config-notifier.js';
import { renamedChatIds } from '../../shared/renamed-chat.js';
import { resolveRetrievalTimeoutMs } from '../../shared/retrieval-budget.js';
import { sentPartsLabel } from '../../shared/sent-parts-label.js';
import { ON_STEP_FAILURE, STEP_KINDS, describeRunEnd, describeRunSteps, settleWithinRun, startTimedRun } from '../../shared/timed-run.js';
import { llmConnectionLabel, modelCallQueueOf } from '../llm-provider/index.js';
import { loadDecidedEntries, renameLoreBookCharacter, renameLoreBookChat } from './lorebase-books.js';
import { chatBookNames, lockTarget, selectionInUseHere } from './lorebase-chat-books.js';
import { askOnLoreBase } from './lorebase-connection.js';
import { askJev } from './lorebase-jev.js';
import { INPUT_FILTER_REFUSAL, JEV_PICK_CUT, loreForReplyByJev } from './lorebase-jev-core.js';
import { JEV_PART_CUT } from './lorebase-jev-parts-core.js';
import { pickLimitOf, tableOfContents } from './lorebase-pick-core.js';
import { holdLoreForNextScan, initializeLoreBaseDelivery } from './lorebase-delivery.js';
import { readBookKeys, storedDescriptionsOf } from './lorebase-keys.js';
import { showLeftOutLoreToast } from './lorebase-left-out-toast.js';
import {
    ACCURATE_AND_FAST, couldNotPickMessage, inputFilterRefusalMessage, isJevAccuracy, isReplyGeneration, loreBudgetOf, loreForReply,
    pickTimeoutSecondsOf, pickedEntryOf, unreadyEntriesNotice, wholeEntryTokens,
} from './lorebase-reply-core.js';
import { sceneText } from './lorebase-scene-core.js';
import { sceneMessagesFromChat } from './lorebase-scene.js';
import { selectedUidsOf } from './lorebase-selections-core.js';
import { replyModel } from './lorebase-setup.js';
import { isLoreBaseActive, loreBaseInactiveReason } from './lorebase-switch.js';
import { initializeLoreBaseTester, keepReplyScan, recordReplyReport } from './lorebase-tester.js';
import { followVectorSizeMismatches } from './lorebase-vector-size.js';
import { settleVectorStorageConflict } from './lorebase-vector-storage.js';
import { booksWithUnreadVectors, followEditedBooks, readBookVectors, searchReplyPool } from './lorebase-vectors.js';
import { isEntryReady } from './lorebase-readiness.js';

const LOREBASE = 'LoreBase';
// A try's report type: the pick for the next reply, with no reply sent.
const TRY_TYPE = 'try';
/** The run a pick goes in, as its message names it (describeRunEnd in src/shared/timed-run.js). */
const PICK_RUN_NAME = "LoreBase's pick";
// What a run's message advises for each model call of the pick (StepOptions.advice in src/shared/timed-run.js). A slow
// call passed the Pick timeout, or the run's limit, which the Pick timeout raises too.
const JEV_CALL_ADVICE = Object.freeze({
    whenSlow: 'Raise Pick timeout on the LoreBase model card of the WorldInfo page.',
    whenFailed: 'Test connection in the Jev group of the LoreBase model card on the WorldInfo page tests it.',
});
const LOREBASE_MODEL_CALL_ADVICE = Object.freeze({
    whenSlow: 'Pick a faster model, or raise Pick timeout, on the LoreBase model card of the WorldInfo page.',
    whenFailed: 'Test connection on the LoreBase model card of the WorldInfo page tests it.',
});
// Why the open chat gives LoreBase nothing to pick from.
const NO_READY_SELECTION = 'No lorebook locked to this chat or its character has selected entries with their keys and vectors.';
const NO_USER_MESSAGE = 'The chat holds no user message for a reply to answer.';

// What the last reply said of the selected entries it left out for not being ready (unreadyEntriesNotice).
let lastUnreadyNotice = null;

/**
 * Move a renamed chat's locks to the name its file was saved under, which is the chat's id from then on (renamedChatIds).
 * @param {{oldFileName?: string, newFileName?: string}} renamed - CHAT_RENAMED's data
 */
async function followChatRename(renamed) {
    let chatIds;
    try {
        chatIds = await renamedChatIds(renamed);
    } catch (error) {
        log.warn('LoreBase: could not learn the name a renamed chat was saved under, so its book locks stay on the old name:', error);
        return;
    }
    renameLoreBookChat(chatIds.oldChatId, chatIds.newChatId);
}

/**
 * Follow generations, so a reply first settles Vector Storage's World Info search with the user, and renamed
 * characters and chats, so a book locked to one stays locked to it; arm every World Info scan; let the tester follow
 * each reply; keep the keys and vectors of edited books current; and, after a writing run met vectors of another size
 * than the embedding model makes, ask to write them again. Called once at start-up, after followGenerations
 * (src/shared/last-generation.js), which keeps whether a quiet generation is quiet-to-loud for the pick.
 */
export function initializeLoreBase() {
    initializeLoreBaseDelivery();
    initializeLoreBaseTester();
    followEditedBooks();
    followVectorSizeMismatches();
    eventSource.on(event_types.GENERATION_AFTER_COMMANDS, async (type, options, isDryRun) => {
        // A dry run reaches no interceptor, so it must not stand in for the generation that does.
        if (isDryRun) return;
        // SillyTavern waits for this listener, and runs the interceptors after it, Vector Storage's among them.
        if (isReplyGeneration(type, generationPastCommands(type, options))) await settleVectorStorageConflict();
    });
    eventSource.on(event_types.CHARACTER_RENAMED, renameLoreBookCharacter);
    eventSource.on(event_types.CHAT_RENAMED, followChatRename);
}

/**
 * The Pick timeout of the WorldInfo page, in ms: how long each model call of the pick may take, on every choice.
 * @param {object} settings - VectFox settings
 * @returns {number}
 */
function pickCallTimeLimitMs(settings) {
    return pickTimeoutSecondsOf(settings.lorebase_pick_timeout_seconds) * 1000;
}

/**
 * A pick's time limit (D6 of reply-search-steps-and-cancel.md): the Retrieval timeout, for its reads and its search, and
 * the Pick timeout more, for its model call, or for both of Jev's on Accurate and Fast [Jev].
 * @param {object} settings - VectFox settings
 * @returns {number}
 */
function pickRunTimeLimitMs(settings) {
    return resolveRetrievalTimeoutMs(settings) + pickCallTimeLimitMs(settings);
}

/** A read of the books taking part, before the pick: a step of the pick's run whose failure ends it. */
const bookReadStep = label => ({ kind: STEP_KINDS.databaseListing, label, detail: 'Qdrant', onFailure: ON_STEP_FAILURE.endRun });

/**
 * A model call of the pick, one of Jev's ratings or the LoreBase model's pick, the one way every choice runs it: a step
 * of the pick's run whose failure ends it, with the Pick timeout as its own limit, which the call's request takes through
 * the step's signal alone (a call past it is told as slow, with the step's advice).
 * @template T
 * @param {import('../../shared/timed-run.js').TimedRun} run
 * @param {object} settings - VectFox settings
 * @param {{label: string, detail: string, advice: {whenSlow: string, whenFailed: string}}} step
 * @param {(signal: AbortSignal) => Promise<T>} call - Hands the signal to its request, which has no time limit of its own
 * @returns {Promise<T>}
 */
function callStep(run, settings, { label, detail, advice }, call) {
    return run.step({
        kind: STEP_KINDS.modelCall, label, detail, advice, timeLimitMs: pickCallTimeLimitMs(settings), onFailure: ON_STEP_FAILURE.endRun,
    }, call);
}

/**
 * The books taking part in this reply (D11): those SillyTavern loads with a selection in use here, locked to this chat
 * or character, each with the entries LoreBase decides in that selection that are ready (isEntryReady: their keys,
 * D17, and their vectors from the embedding model set now, §4.4 of lorebook-multi-vector.md), and its keys and
 * descriptions by uid; and each such book's count of selected entries left out for not being ready. Reading the keys,
 * and listing the vectors of the books this session has not read, are steps of the pick's run.
 * @param {object} settings - VectFox settings
 * @param {import('../../shared/timed-run.js').TimedRun} run - The pick's run
 * @returns {Promise<{books: Array<{bookName: string, entries: object[], keysByUid: Record<string, string[]>,
 *   descriptionsByUid: Record<string, string>}>, unreadyBooks: Array<{bookName: string, count: number}>}>}
 * @throws {Error} When the keys or vectors cannot be read, or the run has ended (RunEndedError)
 */
async function booksTakingPart(settings, run) {
    const books = [];
    for (const bookName of chatBookNames()) {
        const selection = selectionInUseHere(bookName);
        if (!selectedUidsOf(selection).length) continue;
        const entries = await loadDecidedEntries(bookName, selection);
        if (entries.length) books.push({ bookName, entries });
    }
    if (!books.length) return { books, unreadyBooks: [] };
    const bookNames = books.map(book => book.bookName);
    const unreadVectorBooks = booksWithUnreadVectors(bookNames, settings);
    const [keys] = await Promise.all([
        run.step(bookReadStep("reading the lorebooks' keys"), signal => readBookKeys(bookNames, { signal })),
        unreadVectorBooks.length
            ? run.step(bookReadStep("listing the lorebooks' vectors"), signal => readBookVectors(unreadVectorBooks, settings, { signal }))
            : null,
    ]);
    const ready = [];
    const unreadyBooks = [];
    for (const book of books) {
        const keysByUid = keys[book.bookName] ?? {};
        const entries = book.entries.filter(entry => isEntryReady(book.bookName, entry, settings));
        const unready = book.entries.length - entries.length;
        if (unready) {
            log.verbose(`LoreBase: ${unready} selected entries of lorebook "${book.bookName}" have no keys or vectors yet, so they send nothing`);
            unreadyBooks.push({ bookName: book.bookName, count: unready });
        }
        if (entries.length) ready.push({ ...book, entries, keysByUid, descriptionsByUid: storedDescriptionsOf(book.bookName) });
    }
    return { books: ready, unreadyBooks };
}

/** Say once per chat, and again when their number changes, which selected entries this reply leaves out for not being ready. */
function noticeUnreadyEntries(unreadyBooks) {
    const { notice, message } = unreadyEntriesNotice(lastUnreadyNotice, lockTarget().chatId, unreadyBooks);
    lastUnreadyNotice = notice;
    if (message) showLeftOutLoreToast(message);
}

/**
 * Jev's calls in the console: how many entries it rated, how many passed the cut and how many of those the lore budget
 * left out, and on Accurate and Fast [Jev] how many parts of the best ones it then rated and how many passed theirs, at
 * Verbose; each rating, at Trace.
 */
function reportJevRatings({ jevRatings, partsRating = null, picks, pickSeconds }, isNamingBooks) {
    const aboveCut = jevRatings.filter(rating => rating.yes > JEV_PICK_CUT).length;
    // On Accurate and Fast [Jev] the lore budget fills with parts, which the next line counts.
    const leftOut = partsRating ? 0 : aboveCut - picks.length;
    const ratingSeconds = pickSeconds - (partsRating?.seconds ?? 0);
    log.verbose(`LoreBase: Jev rated ${jevRatings.length} entries in ${ratingSeconds.toFixed(1)} s, ${aboveCut} above ${JEV_PICK_CUT}`
        + (leftOut > 0 ? `; the lore budget left out ${leftOut} of them` : ''));
    if (partsRating) {
        const chances = partsRating.entries.flatMap(entry => entry.chances);
        log.verbose(`LoreBase: Jev then rated ${counted(chances.length, 'part')} of the best ${counted(partsRating.entries.length, 'entry', 'entries')} `
            + `in ${partsRating.seconds.toFixed(1)} s, ${chances.filter(chance => chance >= JEV_PART_CUT).length} at ${JEV_PART_CUT} or more`);
    }
    if (!log.enabled('trace')) return;
    const bookOf = bookName => (isNamingBooks ? ` in "${bookName}"` : '');
    const lines = jevRatings.map(({ bookName, title, yes, searchRank }) => `  ${yes.toFixed(2)} "${title}"${bookOf(bookName)}`
        + (Number.isFinite(searchRank) ? `, search rank ${searchRank}` : ''));
    log.trace(`LoreBase: Jev's ratings, best first:\n${lines.join('\n')}`);
    if (!partsRating) return;
    const partLines = partsRating.entries.map(({ bookName, title, chances }) => `  "${title}"${bookOf(bookName)}: `
        + chances.map((chance, index) => `${chance.toFixed(2)} for part ${index + 1}`).join(', '));
    log.trace(`LoreBase: Jev's ratings of the parts, by entry, best rated first:\n${partLines.join('\n')}`);
}

// A failed call on a setup that cannot run, for the sticky popup: a model the provider does not know, or an embedding
// setup that cannot run.
const isConfigurationFailure = failure => failure.error?.kind === 'model_config' || failure.error?.code === 'invalid_model_config';

/**
 * What a failed pick says, worded for its turn, a reply's or Try a pick's: Google's input filter's refusal names the
 * profile that answers instead, as trying again sends the same messages; any other failure says what failed.
 * @param {{detail: string, error?: unknown}} failure - The pick's, as its lore holds it (pickFailureOf)
 * @param {{isReply: boolean}} turn
 * @returns {string}
 */
function failedPickMessage(failure, turn) {
    return failure.error?.kind === INPUT_FILTER_REFUSAL
        ? inputFilterRefusalMessage(failure.error.filterReason, turn)
        : couldNotPickMessage(failure.detail, turn);
}

/**
 * A pick's run that ended, or its job that threw (inPickRun's failure), as a pick's lore holds its failure.
 * @param {{message: string, error: unknown}} failure
 * @returns {{detail: string, error?: unknown}}
 */
const pickFailureOf = failure => ({ detail: failure.message, ...(failure.error ? { error: failure.error } : {}) });

/**
 * The turn's outcome in the console: how many were picked, and how many of those go in part, at Lifecycle; the search,
 * Jev's calls and the picks by title, at Verbose; every entry and part Jev rated, at Trace. A failed pick on a setup that
 * cannot run gets the sticky popup; any other a reply's toast for the lore it left out, while a try's is its answer,
 * which its card shows (tryLoreBasePick).
 * @param {import('./lorebase-reply-core.js').ReplyLore} lore
 * @param {object[]} books - The books taking part
 * @param {{seconds: number, isReply: boolean}} turn - How long the pick took, and whether a reply waits on it
 */
function reportReplyLore(lore, books, { seconds, isReply }) {
    const inPartCount = lore.sentPicks.filter(pick => pick.sentParts).length;
    log.lifecycle(`LoreBase: picked ${lore.picks.length} of ${lore.contentCount} selected entries${inPartCount ? `, ${inPartCount} of them in part,` : ''} `
        + `in ${seconds.toFixed(1)} s`);
    if (Number.isFinite(lore.search?.poolCount)) {
        log.verbose(`LoreBase: the search kept ${lore.search.poolCount} of ${lore.contentCount} entries for Jev in ${lore.search.seconds.toFixed(1)} s`);
    }
    if (lore.jevRatings?.length) reportJevRatings(lore, books.length > 1);
    if (lore.picks.length) {
        const picks = lore.picks.map(pick => `"${pick.title}"${Number.isFinite(pick.yes) ? ` ${pick.yes.toFixed(2)}` : ''}`
            + (pick.sentParts ? ` (${sentPartsLabel(pick.sentParts)})` : ''));
        log.verbose(`LoreBase: picks, most needed first: ${picks.join(', ')}`);
    }
    if (lore.unreadItemCount) log.warn(`LoreBase: the pick named ${lore.unreadItemCount} item(s) not in its table of contents, which were skipped`);
    if (lore.sentPicks.length) {
        const tokens = lore.sentPicks.reduce((total, pick) => total + (pick.sentParts?.tokens ?? wholeEntryTokens(pickedEntryOf(books, pick))), 0);
        const leftOut = lore.picks.length - lore.sentPicks.length - lore.oversizedPicks.length;
        log.verbose(`LoreBase: sends ${counted(lore.sentPicks.length, 'pick')}${inPartCount ? `, ${inPartCount} of them in part` : ' whole'}, about ${tokens} tokens`
            + (leftOut ? `; the lore budget leaves out ${leftOut} more` : ''));
    }
    if (lore.oversizedPicks.length) {
        log.verbose(`LoreBase: passed over ${counted(lore.oversizedPicks.length, 'pick')} as big as SillyTavern's whole World Info budget: `
            + lore.oversizedPicks.map(pick => `"${pick.title}"`).join(', '));
    }
    if (!lore.failure) return;
    log.warn('LoreBase: the pick failed:', lore.failure.error ?? lore.failure.detail);
    if (isConfigurationFailure(lore.failure)) notifyInvalidModel(lore.failure.error.message);
    else if (isReply) showLeftOutLoreToast(failedPickMessage(lore.failure, { isReply }));
}

/**
 * A reply's lore on the dropdown's choice: Jev's picks on a Jev choice (D16), above 100 entries among the search's best
 * (§5 of lorebook-multi-vector.md), on Accurate and Fast [Jev] with a second call, about their parts; else High Accuracy,
 * Luna's pick of at most the Pick limit (D18); on every choice within the Lore budget, a pick too big for SillyTavern's
 * World Info budget passed over. null, with the setup notice, when the choice's connection cannot run.
 * The search's requests and each model call are steps of the pick's run, a model call's through callStep, with the Pick
 * timeout as its own limit. A model call waits its turn on its connection first (modelCallQueueOf), Jev's on Jev's
 * profile, with every call on that connection: the wait comes before the step, goes ahead of calls no one waits on, and
 * ends with the run.
 * @param {object} settings - VectFox settings
 * @param {{books: object[], scene: string, messages: Array<{name: string, text: string}>}} turn - From openChatTurn
 * @param {import('../../shared/timed-run.js').TimedRun} run - The pick's run
 * @returns {Promise<import('./lorebase-reply-core.js').ReplyLore|null>}
 */
async function askForReplyLore(settings, { books, scene, messages }, run) {
    const model = replyModel(settings);
    if (model.problem) {
        notifySetupIncomplete(LOREBASE, model.problem);
        return null;
    }
    const budgets = { loreBudget: loreBudgetOf(settings.lorebase_lore_budget_tokens), worldInfoBudget: worldInfoBudget().tokens };
    if (model.isJev) {
        const { connection } = model.jev;
        const detail = llmConnectionLabel({ ...connection, model: model.jev.fields.model });
        const askJevAs = label => (state, questions) => modelCallQueueOf(connection).run(
            () => callStep(run, settings, { label, detail, advice: JEV_CALL_ADVICE }, signal => askJev(model.jev, state, questions, { timeoutMs: null, signal })),
            { signal: run.signal, isUrgent: true },
        );
        return loreForReplyByJev({
            scene,
            books,
            ask: askJevAs("Jev's rating"),
            askParts: settings.lorebase_accuracy === ACCURATE_AND_FAST ? askJevAs("Jev's rating of the parts") : null,
            searchPool: contents => searchReplyPool(books, contents, messages, settings, run),
            ...budgets,
        });
    }
    const pickCall = { label: "the LoreBase model's call", detail: llmConnectionLabel(model.connection), advice: LOREBASE_MODEL_CALL_ADVICE };
    return loreForReply({
        scene,
        books,
        // Its answer is read after the step, so one that cannot be read leaves the run going and is told as before.
        ask: askOnLoreBase(model.connection, { timeoutMs: null, asStep: call => callStep(run, settings, pickCall, call), signal: run.signal, isUrgent: true }),
        pickLimit: pickLimitOf(settings.lorebase_pick_limit),
        ...budgets,
    });
}

/**
 * The open chat's turn for LoreBase: the books taking part, and the scene the next reply answers with its messages,
 * which a Jev choice's search reads, or why it has none; either way the books' counts of selected entries left
 * out for not being ready.
 * @param {object} settings - VectFox settings
 * @param {import('../../shared/timed-run.js').TimedRun} run - The pick's run
 * @returns {Promise<{books: object[], scene: string, messages: Array<{name: string, text: string}>, unreadyBooks: object[]}
 *   |{problem: string, unreadyBooks: object[]}>}
 * @throws {Error} When the keys or vectors cannot be read, or the run has ended (RunEndedError)
 */
async function openChatTurn(settings, run) {
    const { books, unreadyBooks } = await booksTakingPart(settings, run);
    if (!books.length) return { problem: NO_READY_SELECTION, unreadyBooks };
    const messages = sceneMessagesFromChat();
    if (!messages) return { problem: NO_USER_MESSAGE, unreadyBooks };
    return { books, scene: sceneText(messages), messages, unreadyBooks };
}

/**
 * A turn's lore told: in the console, with a reply's toast for the lore it left out (reportReplyLore), and made into
 * the tester's report.
 * @param {object} settings - VectFox settings
 * @param {import('./lorebase-reply-core.js').ReplyLore} lore
 * @param {{books: object[]}} turn - From openChatTurn
 * @param {{type: string, isReply: boolean, seconds: number}} kind - The generation's type, or a try's, which sends no
 *   reply, and how long the pick took
 */
function tellTurnLore(settings, lore, turn, { type, isReply, seconds }) {
    reportReplyLore(lore, turn.books, { seconds, isReply });
    recordReplyReport({ lore, books: turn.books, type, isJev: isJevAccuracy(settings.lorebase_accuracy), seconds, isReply });
}

/**
 * A turn's lore on the dropdown's choice, told (tellTurnLore). null when the choice's connection cannot run, its setup
 * notice shown, and when the pick's run ended during the pick, which its caller tells (tellPickRunEnd).
 * @param {object} settings - VectFox settings
 * @param {{books: object[], scene: string, messages: object[]}} turn - From openChatTurn
 * @param {{type: string, isReply: boolean, run: import('../../shared/timed-run.js').TimedRun}} kind - The generation's
 *   type, or a try's, which sends no reply, and the pick's run
 * @returns {Promise<import('./lorebase-reply-core.js').ReplyLore|null>}
 */
async function pickForTurn(settings, turn, { type, isReply, run }) {
    const startedAt = performance.now();
    const lore = await askForReplyLore(settings, turn, run);
    if (!lore || !run.isCurrent()) return null;
    tellTurnLore(settings, lore, turn, { type, isReply, seconds: (performance.now() - startedAt) / 1000 });
    return lore;
}

/**
 * A pick's job in a run of its own (§3.4 of reply-search-steps-and-cancel.md), under its time limit (pickRunTimeLimitMs):
 * what the job gave, or why it gave nothing, as its run ended before it settled, at the limit or by a step's failure,
 * or it threw. The run's end cancels its requests, and the wait ends with it (settleWithinRun).
 * @template T
 * @param {object} settings - VectFox settings
 * @param {(run: import('../../shared/timed-run.js').TimedRun) => Promise<T>} job
 * @returns {Promise<{value: T, failure: null}|{value: null, failure: {message: string, error: unknown, steps: string}}>}
 *   failure: the run's message (describeRunEnd), or the job's error's; the error that ended it, null at the limit; and
 *   every step, for the console
 */
async function inPickRun(settings, job) {
    const run = startTimedRun({ name: PICK_RUN_NAME, timeLimitMs: pickRunTimeLimitMs(settings) });
    try {
        return { value: await settleWithinRun(run, job(run), LOREBASE), failure: null };
    } catch (error) {
        const end = run.endReason();
        const message = end ? describeRunEnd(run) : `${PICK_RUN_NAME} failed: ${String(error?.message || error).replace(/\s+/g, ' ').trim()}`;
        return { value: null, failure: { message, error: end ? end.error : error, steps: describeRunSteps(run) } };
    } finally {
        run.end();
    }
}

/**
 * Tell a pick whose run ended before it settled, or that threw: in the console with every step; then, once the books
 * taking part were read, as a failed pick (tellTurnLore), with a reply's toast or the sticky popup and the tester's
 * report; before that, a reply's toast alone, as a try answers with what failed (tryLoreBasePick).
 * @param {object} settings - VectFox settings
 * @param {{message: string, error: unknown, steps: string}} failure - From inPickRun
 * @param {{books?: object[]}|null} turn - From openChatTurn, null when the run ended before it
 * @param {{type: string, isReply: boolean, seconds: number}} kind
 * @returns {import('./lorebase-reply-core.js').ReplyLore|null} The failed pick's lore, which sends no selected entry;
 *   null when the books taking part were not read
 */
function tellPickRunEnd(settings, failure, turn, { type, isReply, seconds }) {
    const line = `LoreBase: ${isReply ? 'preparing the lore for this reply' : 'trying a pick'} failed. ${failure.message} Steps: ${failure.steps}.`;
    const cause = failure.error ? [failure.error] : [];
    if (isReply) log.error(line, ...cause);
    else log.warn(line, ...cause);
    const pickFailure = pickFailureOf(failure);
    if (!turn?.books) {
        if (isReply) showLeftOutLoreToast(failedPickMessage(pickFailure, { isReply }));
        return null;
    }
    const lore = {
        contentCount: tableOfContents(turn.books).length, picks: [], unreadItemCount: 0, pickSeconds: null, sentPicks: [], oversizedPicks: [],
        failure: pickFailure,
    };
    tellTurnLore(settings, lore, turn, { type, isReply, seconds });
    return lore;
}

/**
 * This reply's lore, or null when LoreBase has nothing to do: LoreBase not acting (isLoreBaseActive), a generation
 * that is not a reply (D8), no selected entry in the books taking part, or no user message for the reply to answer.
 * Never throws: a failure is logged and shown, and the reply goes on without the lore it could not get, the pick's run
 * ending at its time limit (inPickRun).
 * @param {string} type - The generation's type, as SillyTavern passes the generation interceptor
 * @param {object} settings - VectFox settings
 * @returns {Promise<import('./lorebase-reply-core.js').ReplyLore|null>}
 */
export async function prepareLoreForReply(type, settings) {
    if (!isLoreBaseActive(settings) || !isReplyGeneration(type, lastGenerationPastCommands())) return null;
    const startedAt = performance.now();
    let turn = null;
    const { value: lore, failure } = await inPickRun(settings, async run => {
        turn = await openChatTurn(settings, run);
        noticeUnreadyEntries(turn.unreadyBooks);
        if (turn.problem) {
            if (turn.problem === NO_USER_MESSAGE) log.verbose(`LoreBase: ${turn.problem} Nothing is picked.`);
            return null;
        }
        return pickForTurn(settings, turn, { type, isReply: true, run });
    });
    if (!failure) return lore;
    return tellPickRunEnd(settings, failure, turn, { type, isReply: true, seconds: (performance.now() - startedAt) / 1000 });
}

/**
 * What a try answers when its pick failed, worded for a try (failedPickMessage): null when it did not fail, or failed
 * on a setup that cannot run, which the sticky popup told (reportReplyLore).
 * @param {{detail: string, error?: unknown}|null|undefined} failure - The try's lore's
 * @returns {string|null}
 */
function triedPickProblem(failure) {
    if (!failure || isConfigurationFailure(failure)) return null;
    return failedPickMessage(failure, { isReply: false });
}

/**
 * Try a pick (plan §5.10): LoreBase's step for the open chat's next reply, on the dropdown's choice and its
 * connections, with no reply sent and nothing held for World Info. Its report goes to the tester, marked as a try.
 * Never throws, and shows no toast of its own: it answers with why it picked nothing, which its card shows, a pick that
 * failed, before it read the books or after, worded for a try.
 * @param {object} settings - VectFox settings
 * @returns {Promise<{problem: string|null}>} Why nothing was picked: nothing to pick from, or what failed; null once the
 *   pick ran, or once the choice's setup notice or the sticky popup of a setup that cannot run showed
 */
export async function tryLoreBasePick(settings) {
    const inactive = loreBaseInactiveReason(settings);
    if (inactive) return { problem: inactive };
    const startedAt = performance.now();
    let turn = null;
    const { value: problem, failure } = await inPickRun(settings, async run => {
        turn = await openChatTurn(settings, run);
        if (turn.problem) return turn.problem;
        const lore = await pickForTurn(settings, turn, { type: TRY_TYPE, isReply: false, run });
        return triedPickProblem(lore?.failure);
    });
    if (!failure) return { problem };
    const lore = tellPickRunEnd(settings, failure, turn, { type: TRY_TYPE, isReply: false, seconds: (performance.now() - startedAt) / 1000 });
    return { problem: lore ? triedPickProblem(lore.failure) : failedPickMessage(pickFailureOf(failure), { isReply: false }) };
}

/**
 * LoreBase's part of VectFox's generation interceptor: this reply's lore is prepared beside the interceptor's
 * retrieval, and held for the World Info scan only once both are done (§6.8). SillyTavern scans a few milliseconds
 * after the interceptor ends, while the retrieval can outlast the pick by seconds, in which a quiet generation would
 * take or drop picks already held. Each run first drops what the last one held, so a generation with no pick sends no
 * selected entry. A failed retrieval is thrown again once the picks are held, as the reply goes on without it. The
 * tester keeps what the scan reads: the interceptor's chat, as the retrieval leaves it, and context size.
 * @param {string} type - The generation's type, as SillyTavern passes the generation interceptor
 * @param {object} settings - VectFox settings
 * @param {() => Promise<unknown>} retrieve - Starts the interceptor's retrieval
 * @param {{chat: Array<{name: string, mes: string}>, maxContext: number}} replyScan - The interceptor's chat and
 *   context size
 * @returns {Promise<void>}
 */
export async function prepareLoreBesideRetrieval(type, settings, retrieve, replyScan) {
    holdLoreForNextScan(null);
    const lore = prepareLoreForReply(type, settings);
    try {
        await retrieve();
    } finally {
        const replyLore = await lore;
        holdLoreForNextScan(replyLore);
        keepReplyScan(replyLore, { ...replyScan, type });
    }
}
