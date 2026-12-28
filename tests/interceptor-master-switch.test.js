/**
 * EventBase's reply step (runEventBaseReplyStep, src/features/eventbase/eventbase-reply.js), which the generation
 * interceptor runs: prompt clearing, the master switch and a live turn.
 *
 * SillyTavern keeps every extension prompt until it is overwritten, so a VectFox block the reply step does not clear
 * keeps reaching the model on later generations. These tests lock in that each generation first empties the
 * EventBase and Summarizer blocks, and nothing else; that with the master switch OFF it stops right after, with no
 * retrieval and no lifecycle logging; that a quiet prompt stops there too, so it searches nothing and sends none of the
 * last reply's memory, while a quiet-to-loud generation and an impersonation run the step (D4 of
 * vectfox-public-api.md); that a live turn searches EventBase
 * with the last messages, each as Text Cleaning leaves it, lists and takes which messages EventBase has read, then
 * runs the Summarizer and ghosting by what it took, each read in a timed run of its own (runWithinTimeLimit), all on
 * the one route's answer asked once (collectionInUse); that with ghosting on,
 * auto-sync reads beside the search and the Summarizer waits for it, at most the Retrieval timeout, going on when it is
 * still reading then; that with Search memory on each reply off a reply searches nothing and sends no
 * memory block, the Summarizer and ghosting still running (§3.6 of slash-commands.md); that a reply with none in use
 * says so once, naming what was switched on to read the chat's events (D18 of vectfox-multi-collection-per-chat.md);
 * and that a search outside a reply runs the reply's retrieval as a quiet preview, with the text given or a reply's
 * own, and gives its block and its events with the feed's fields, whatever Search memory on each reply says
 * (searchEventBaseAsReply, §3.1 of slash-commands.md).
 *
 * The module's SillyTavern wrappers, its EventBase and backend imports and Text Cleaning are stubbed; constants.js
 * and feature-gate.js stay real.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

const mocks = vi.hoisted(() => {
    const extensionPrompts = {};
    const run = Object.freeze({ isCurrent: () => true });
    return {
        extensionPrompts,
        run,
        setExtensionPrompt: vi.fn((key, value, position, depth) => {
            extensionPrompts[key] = { value, position, depth };
        }),
        // Starts the read with its run, as runWithinTimeLimit does.
        runWithinTimeLimit: vi.fn(async work => work(run)),
        runEventBaseRetrieval: vi.fn(async () => {}),
        previewEventBaseRetrieval: vi.fn(async () => {}),
        runSummarizerInjection: vi.fn(async () => {}),
        applyGhosting: vi.fn(),
        loadMessagesReadForGhosting: vi.fn(async () => {}),
        // Which messages EventBase has read, as the reply step takes it before the recap.
        isMessageRead: () => true,
        messagesReadForGhosting: vi.fn(),
        // Auto-sync before the reply, which settles once it ends and tells its own end.
        runAutoSyncBeforeReply: vi.fn(async () => undefined),
        collectionInUse: vi.fn(),
        showNoCollectionInUse: vi.fn(),
        lastGeneration: null,
        // The open chat's messages, as SillyTavern holds them.
        chat: [],
        log: {
            error: vi.fn(), warn: vi.fn(), lifecycle: vi.fn(), verbose: vi.fn(), trace: vi.fn(),
            domain: vi.fn(), enabled: () => false, domainEnabled: () => false,
        },
    };
});

vi.mock('../src/sillytavern/chat.js', () => ({
    getCurrentChatId: vi.fn(() => 'chat-1'), substituteParams: vi.fn(text => text), getContext: () => ({ chat: mocks.chat }),
}));
vi.mock('../src/sillytavern/prompt-injection.js', () => ({
    extension_prompt_roles: { SYSTEM: 0, USER: 1, ASSISTANT: 2 }, extension_prompt_types: { IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 },
    setExtensionPrompt: mocks.setExtensionPrompt,
}));
vi.mock('../src/sillytavern/settings.js', () => ({ extension_settings: { vectfox: {} } }));
vi.mock('../src/sillytavern/log.js', () => ({ log: mocks.log }));
vi.mock('../src/shared/collection-ids.js', () => ({ getChatUUID: vi.fn(() => 'uuid-1') }));
vi.mock('../src/shared/retrieval-budget.js', () => ({
    resolveEventBaseRetrievalTimeoutMs: vi.fn(() => 15000), resolveRetrievalTimeoutMs: vi.fn(() => 12000),
}));
// What GENERATION_AFTER_COMMANDS carried for the generation under test.
vi.mock('../src/shared/last-generation.js', () => ({ lastGenerationPastCommands: () => mocks.lastGeneration }));
vi.mock('../src/shared/timed-run.js', () => ({ runWithinTimeLimit: mocks.runWithinTimeLimit }));
vi.mock('../src/features/vector-backend/index.js', () => ({
    readCollectionChanges: vi.fn(), textWithoutKeywordSuffix: text => String(text ?? ''),
}));
vi.mock('../src/features/eventbase/eventbase-workflow.js', () => ({
    EVENTBASE_SEARCH_RUN_NAME: 'EventBase search',
    previewEventBaseRetrieval: mocks.previewEventBaseRetrieval,
    runEventBaseRetrieval: mocks.runEventBaseRetrieval,
}));
vi.mock('../src/features/eventbase/summarizer-injection.js', () => ({
    applyGhosting: mocks.applyGhosting, loadMessagesReadForGhosting: mocks.loadMessagesReadForGhosting,
    runSummarizerInjection: mocks.runSummarizerInjection, messagesReadForGhosting: mocks.messagesReadForGhosting,
    isGhostingOn: settings => Boolean(settings?.eventbase_ghost_enabled && settings?.summarizer_injection_enabled),
}));
vi.mock('../src/features/eventbase/eventbase-chat-sync.js', () => ({ runAutoSyncBeforeReply: mocks.runAutoSyncBeforeReply }));
vi.mock('../src/features/eventbase/eventbase-chat-collections.js', () => ({
    collectionInUse: mocks.collectionInUse, showNoCollectionInUse: mocks.showNoCollectionInUse,
}));
// Stands in for a Text Cleaning preset that removes an aside block.
vi.mock('../src/features/text-cleaning/index.js', () => ({ cleanText: text => text.replace(/<aside>[\s\S]*?<\/aside>/g, '').trim() }));
const IN_USE = { collection: { registryKey: 'qdrant:vf_eventbase_c1' }, reason: null, collections: [], lockedElsewhere: [] };

import { clearInterceptorPrompts, runEventBaseReplyStep, searchEventBaseAsReply } from '../src/features/eventbase/eventbase-reply.js';
import { getCurrentChatId } from '../src/sillytavern/chat.js';

/** Blocks left over from a previous generation, plus another extension's, which the reply step must not touch. */
function seedPreviousGeneration() {
    Object.assign(mocks.extensionPrompts, {
        '3_vectfox_eventbase': { value: '<VectFoxMemory>events</VectFoxMemory>' },
        '3_vectfox_summarizer': { value: '<VectFoxSummarizer>recent</VectFoxSummarizer>' },
        '1_memory': { value: 'another extension' },
    });
}

const REPLY_STEP_TAGS = ['3_vectfox_eventbase', '3_vectfox_summarizer'];
const valueOf = (tag) => mocks.extensionPrompts[tag].value;
const CHAT = [{ mes: 'Where did we leave the map?', is_user: true }];

beforeEach(() => {
    for (const key of Object.keys(mocks.extensionPrompts)) delete mocks.extensionPrompts[key];
    vi.clearAllMocks();
    mocks.messagesReadForGhosting.mockReturnValue(mocks.isMessageRead);
    mocks.runAutoSyncBeforeReply.mockImplementation(async () => undefined);
    mocks.lastGeneration = null;
    mocks.chat = [];
    seedPreviousGeneration();
});

describe('clearInterceptorPrompts', () => {
    it('empties the EventBase and Summarizer blocks, at the injection\'s position and depth, and writes no other', () => {
        clearInterceptorPrompts({ position: 1, depth: 2, injection_role: 0 });
        for (const tag of REPLY_STEP_TAGS) expect(valueOf(tag)).toBe('');
        expect(mocks.setExtensionPrompt.mock.calls).toEqual(REPLY_STEP_TAGS.map(tag => [tag, '', 1, 2, false, 0]));
    });

    it("leaves other extensions' blocks alone", () => {
        clearInterceptorPrompts({ position: 1, depth: 2 });
        expect(valueOf('1_memory')).toBe('another extension');
    });
});

describe('runEventBaseReplyStep with the master switch OFF', () => {
    it('removes last turn\'s blocks, retrieves nothing and logs nothing at lifecycle', async () => {
        await runEventBaseReplyStep(CHAT, { enabled: false, position: 1, depth: 2 }, 'normal');

        for (const tag of REPLY_STEP_TAGS) expect(valueOf(tag)).toBe('');
        expect(mocks.runWithinTimeLimit).not.toHaveBeenCalled();
        expect(mocks.log.lifecycle).not.toHaveBeenCalled();
    });
});

describe('runEventBaseReplyStep with the master switch ON', () => {
    it('removes last turn\'s blocks even when this turn injects nothing', async () => {
        // Chat shorter than min_chat_length: the reply step exits before any retrieval.
        await runEventBaseReplyStep(CHAT, { enabled: true, min_chat_length: 10, position: 1, depth: 2 }, 'normal');

        for (const tag of REPLY_STEP_TAGS) expect(valueOf(tag)).toBe('');
        expect(mocks.runWithinTimeLimit).not.toHaveBeenCalled();
    });

    it('sends a quiet prompt none of the last reply\'s memory, and searches nothing for it', async () => {
        mocks.lastGeneration = { type: 'quiet', isQuietToLoud: false };
        mocks.collectionInUse.mockReturnValue(IN_USE);
        await runEventBaseReplyStep(CHAT, { enabled: true, query: 2, position: 1, depth: 2, summarizer_injection_enabled: true }, 'quiet');

        for (const tag of REPLY_STEP_TAGS) expect(valueOf(tag)).toBe('');
        expect(valueOf('1_memory')).toBe('another extension');
        expect(mocks.runWithinTimeLimit).not.toHaveBeenCalled();
        expect(mocks.applyGhosting).not.toHaveBeenCalled();
        expect(mocks.collectionInUse).not.toHaveBeenCalled();
    });

    it('runs the step on a quiet-to-loud generation, shown as a reply, and on an impersonation', async () => {
        mocks.collectionInUse.mockReturnValue(IN_USE);
        const settings = { enabled: true, query: 2, position: 1, depth: 2 };

        mocks.lastGeneration = { type: 'quiet', isQuietToLoud: true };
        await runEventBaseReplyStep(CHAT, settings, 'quiet');
        expect(mocks.runEventBaseRetrieval).toHaveBeenCalledTimes(1);
        expect(mocks.applyGhosting).toHaveBeenCalledTimes(1);

        mocks.lastGeneration = { type: 'impersonate', isQuietToLoud: false };
        await runEventBaseReplyStep(CHAT, settings, 'impersonate');
        expect(mocks.runEventBaseRetrieval).toHaveBeenCalledTimes(2);
    });

    it('searches EventBase with the last messages, takes which messages EventBase read, then runs the Summarizer and ghosting, each read in a timed run', async () => {
        const chat = [
            { mes: 'We camped by the river.', is_user: false },
            { mes: 'Where did we leave the map?', is_user: true },
            { mes: '[The scene changes.]', is_system: true },
            { mes: 'Under the cart, I think.', is_user: false },
        ];
        const settings = { enabled: true, query: 2, position: 1, depth: 2 };
        mocks.collectionInUse.mockReturnValue(IN_USE);
        await runEventBaseReplyStep(chat, settings, 'normal');

        expect(mocks.collectionInUse).toHaveBeenCalledTimes(1);
        expect(mocks.runEventBaseRetrieval).toHaveBeenCalledWith({ chat, searchText: 'Under the cart, I think.\nWhere did we leave the map?', settings, chatUUID: 'uuid-1', inUse: IN_USE, run: mocks.run });
        expect(mocks.runWithinTimeLimit.mock.calls.map(([, options]) => options)).toEqual([
            { name: 'EventBase search', contextLabel: 'EventBase', sourceName: 'event memory', timeLimitMs: 15000 },
            { name: 'Ghosting read', contextLabel: 'Ghosting', sourceName: 'which messages EventBase has read', timeLimitMs: 12000 },
            { name: 'Summarizer read', contextLabel: 'Summarizer', sourceName: 'recent event summaries', timeLimitMs: 12000 },
        ]);
        expect(mocks.runSummarizerInjection).toHaveBeenCalledWith(settings, IN_USE, mocks.run);
        expect(mocks.loadMessagesReadForGhosting).toHaveBeenCalledWith(settings, IN_USE, mocks.run);
        expect(mocks.messagesReadForGhosting).toHaveBeenCalledWith(settings, IN_USE);
        expect(mocks.applyGhosting).toHaveBeenCalledWith(chat, settings, IN_USE, mocks.isMessageRead);
        // Which messages EventBase read is listed and taken before the recap is built, and ghosting goes by it after.
        expect(mocks.messagesReadForGhosting.mock.invocationCallOrder[0]).toBeGreaterThan(mocks.loadMessagesReadForGhosting.mock.invocationCallOrder[0]);
        expect(mocks.runSummarizerInjection.mock.invocationCallOrder[0]).toBeGreaterThan(mocks.messagesReadForGhosting.mock.invocationCallOrder[0]);
        expect(mocks.applyGhosting.mock.invocationCallOrder[0]).toBeGreaterThan(mocks.runSummarizerInjection.mock.invocationCallOrder[0]);
        expect(chat.map(message => message.mes)).toEqual(['We camped by the river.', 'Where did we leave the map?', '[The scene changes.]', 'Under the cart, I think.']);
    });

    it('searches with each message as Text Cleaning leaves it, and leaves the prompt as it is', async () => {
        const chat = [
            { mes: 'The pier lamps went out.<aside>status panel</aside>', is_user: false },
            { mes: '<aside>{"check":"none"}</aside>\nLight the lantern.', is_user: true },
        ];
        mocks.collectionInUse.mockReturnValue(IN_USE);
        await runEventBaseReplyStep(chat, { enabled: true, query: 2, position: 1, depth: 2 }, 'normal');

        expect(mocks.runEventBaseRetrieval.mock.calls[0][0].searchText).toBe('Light the lantern.\nThe pier lamps went out.');
        expect(chat.map(message => message.mes)).toEqual(['The pier lamps went out.<aside>status panel</aside>', '<aside>{"check":"none"}</aside>\nLight the lantern.']);
    });

    it('runs no auto-sync before the reply while ghosting is off', async () => {
        mocks.collectionInUse.mockReturnValue(IN_USE);
        await runEventBaseReplyStep(CHAT, { enabled: true, query: 2, position: 1, depth: 2, summarizer_injection_enabled: true }, 'normal');
        await runEventBaseReplyStep(CHAT, { enabled: true, query: 2, position: 1, depth: 2, eventbase_ghost_enabled: true }, 'normal');
        expect(mocks.runAutoSyncBeforeReply).not.toHaveBeenCalled();
        expect(mocks.runSummarizerInjection).toHaveBeenCalledTimes(2);
    });

    it('with ghosting on, runs auto-sync beside the search, in a run under the Retrieval timeout, and the Summarizer waits for it', async () => {
        mocks.collectionInUse.mockReturnValue(IN_USE);
        const settings = { enabled: true, query: 2, position: 1, depth: 2, summarizer_injection_enabled: true, eventbase_ghost_enabled: true };
        let endAutoSync;
        mocks.runAutoSyncBeforeReply.mockImplementation(() => new Promise((resolve) => {
            endAutoSync = resolve;
        }));
        const step = runEventBaseReplyStep(CHAT, settings, 'normal');
        await vi.waitFor(() => expect(mocks.runEventBaseRetrieval).toHaveBeenCalledTimes(1));
        expect(mocks.runAutoSyncBeforeReply).toHaveBeenCalledWith(settings, 12000);
        expect(mocks.runAutoSyncBeforeReply.mock.invocationCallOrder[0]).toBeLessThan(mocks.runEventBaseRetrieval.mock.invocationCallOrder[0]);
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(mocks.loadMessagesReadForGhosting).not.toHaveBeenCalled();
        expect(mocks.runSummarizerInjection).not.toHaveBeenCalled();

        endAutoSync();
        await step;
        expect(mocks.runSummarizerInjection).toHaveBeenCalledTimes(1);
        expect(mocks.applyGhosting).toHaveBeenCalledWith(CHAT, settings, IN_USE, mocks.isMessageRead);
    });

    it('goes on to the Summarizer and ghosting once auto-sync before the reply settles, which tells its own end', async () => {
        mocks.collectionInUse.mockReturnValue(IN_USE);
        mocks.runAutoSyncBeforeReply.mockImplementation(async () => undefined);
        const settings = { enabled: true, query: 2, position: 1, depth: 2, summarizer_injection_enabled: true, eventbase_ghost_enabled: true };
        await runEventBaseReplyStep(CHAT, settings, 'normal');
        expect(mocks.runSummarizerInjection).toHaveBeenCalledTimes(1);
        expect(mocks.applyGhosting).toHaveBeenCalledWith(CHAT, settings, IN_USE, mocks.isMessageRead);
        expect(mocks.log.error).not.toHaveBeenCalled();
        expect(mocks.log.domain).not.toHaveBeenCalledWith('injection', 'lifecycle', expect.stringContaining('Auto-sync'));
    });

    it('searches nothing and sends no memory block with Search memory on each reply off, the Summarizer and ghosting still running', async () => {
        mocks.collectionInUse.mockReturnValue(IN_USE);
        const settings = { enabled: true, query: 2, position: 1, depth: 2, should_search_eventbase_on_reply: false };
        await runEventBaseReplyStep(CHAT, settings, 'normal');

        expect(mocks.runEventBaseRetrieval).not.toHaveBeenCalled();
        expect(valueOf('3_vectfox_eventbase')).toBe('');
        expect(mocks.runWithinTimeLimit.mock.calls.map(([, bound]) => bound.contextLabel)).toEqual(['Ghosting', 'Summarizer']);
        expect(mocks.runSummarizerInjection).toHaveBeenCalledWith(settings, IN_USE, mocks.run);
        expect(mocks.applyGhosting).toHaveBeenCalledWith(CHAT, settings, IN_USE, mocks.isMessageRead);

        await runEventBaseReplyStep(CHAT, { ...settings, should_search_eventbase_on_reply: true }, 'normal');
        expect(mocks.runEventBaseRetrieval).toHaveBeenCalledTimes(1);
    });

    it('says once per reply, through the route\'s red toast, what was switched on to read the chat\'s events', async () => {
        const none = { collection: null, reason: 'none-in-use', collections: [{ registryKey: 'qdrant:vf_eventbase_c1' }], lockedElsewhere: [] };
        mocks.collectionInUse.mockReturnValue(none);
        const settings = { enabled: true, query: 2, position: 1, depth: 2, summarizer_injection_enabled: true, story_arc_mode_enabled: true, vector_backend: 'qdrant' };
        await runEventBaseReplyStep(CHAT, settings, 'normal');
        expect(mocks.showNoCollectionInUse).toHaveBeenCalledTimes(1);
        expect(mocks.showNoCollectionInUse).toHaveBeenCalledWith(none, 'this reply read none of its events: retrieval, Summarizer Injection, and StoryArc');

        mocks.showNoCollectionInUse.mockClear();
        await runEventBaseReplyStep(CHAT, { enabled: true, query: 2, position: 1, depth: 2 }, 'normal');
        expect(mocks.showNoCollectionInUse).toHaveBeenCalledWith(none, 'this reply read none of its events: retrieval');
    });

    it('names neither the search nor StoryArc with Search memory on each reply off, and says nothing when nothing else reads', async () => {
        const none = { collection: null, reason: 'none-in-use', collections: [{ registryKey: 'qdrant:vf_eventbase_c1' }], lockedElsewhere: [] };
        mocks.collectionInUse.mockReturnValue(none);
        const settings = { enabled: true, query: 2, position: 1, depth: 2, should_search_eventbase_on_reply: false, story_arc_mode_enabled: true, vector_backend: 'qdrant' };
        await runEventBaseReplyStep(CHAT, { ...settings, summarizer_injection_enabled: true }, 'normal');
        expect(mocks.showNoCollectionInUse).toHaveBeenCalledWith(none, 'this reply read none of its events: Summarizer Injection');

        mocks.showNoCollectionInUse.mockClear();
        await runEventBaseReplyStep(CHAT, settings, 'normal');
        expect(mocks.showNoCollectionInUse).not.toHaveBeenCalled();
    });
});

describe('searchEventBaseAsReply', () => {
    const SETTINGS = { enabled: true, query: 2, position: 1, depth: 2 };
    // A preview as the retrieval answers one, holding one event as the search hit it: its payload and its text.
    const preview = parts => ({
        injectionText: '<VectFoxMemory>\nMara finds a brass key\n</VectFoxMemory>',
        eventCount: 1,
        events: [{
            event_id: 'eb-pier', text: '[discovery] Mara finds a brass key under the pier', cause: 'A storm broke the pier lamps', characters: ['Mara'],
            importance: 6, source_window_start: 4, source_window_end: 5, change_number: 7, _hash: 41, _sortFrame: 'vf_eventbase_c1',
        }],
        failureMessage: '',
        lockedCollectionsCount: 1,
        archiveCollectionsCount: 1,
        ...parts,
    });

    it('runs the reply\'s retrieval as a quiet preview with the text given, and gives its block and its events with the feed\'s fields', async () => {
        mocks.chat = [...CHAT];
        mocks.previewEventBaseRetrieval.mockResolvedValueOnce(preview());

        const found = await searchEventBaseAsReply(SETTINGS, { text: '  who holds the key  ' });

        expect(mocks.previewEventBaseRetrieval).toHaveBeenCalledWith({
            chat: mocks.chat, searchText: 'who holds the key', settings: SETTINGS, testMessage: 'who holds the key', isQuiet: true,
        });
        expect(found).toEqual({
            injectionText: '<VectFoxMemory>\nMara finds a brass key\n</VectFoxMemory>',
            events: [{
                event_id: 'eb-pier', summary: 'Mara finds a brass key under the pier', cause: 'A storm broke the pier lamps', result: '', characters: ['Mara'],
                locations: [], importance: 6, DateTime: null, scene_time: '', source_window_start: 4, source_window_end: 5, change_number: 7,
            }],
            searchedCollectionCount: 2,
            failureMessage: '',
        });
        expect(mocks.setExtensionPrompt).not.toHaveBeenCalled();
    });

    it('searches whatever Search memory on each reply says, as a Quick Reply placing the block has it off', async () => {
        mocks.chat = [...CHAT];
        mocks.previewEventBaseRetrieval.mockResolvedValueOnce(preview());

        const found = await searchEventBaseAsReply({ ...SETTINGS, should_search_eventbase_on_reply: false }, { text: 'who holds the key' });

        expect(mocks.previewEventBaseRetrieval).toHaveBeenCalledTimes(1);
        expect(found.injectionText).toBe('<VectFoxMemory>\nMara finds a brass key\n</VectFoxMemory>');
    });

    it('searches with what a reply would when given no text: the last messages, newest first', async () => {
        mocks.chat = [{ mes: 'The pier lamps went out.' }, { mes: 'Is the key still there?', is_user: true }, { mes: 'Ignored', is_system: true }];
        mocks.previewEventBaseRetrieval.mockResolvedValueOnce(preview({ injectionText: null, eventCount: 0, events: [] }));

        const found = await searchEventBaseAsReply(SETTINGS);

        expect(mocks.previewEventBaseRetrieval.mock.calls[0][0]).toMatchObject({ searchText: 'Is the key still there?\nThe pier lamps went out.', testMessage: null, isQuiet: true });
        expect(found).toEqual({ injectionText: '', events: [], searchedCollectionCount: 2, failureMessage: '' });
    });

    it('searches nothing with no chat open, nor with nothing to search with, and gives why a search failed', async () => {
        vi.mocked(getCurrentChatId).mockReturnValueOnce(null);
        expect(await searchEventBaseAsReply(SETTINGS, { text: 'who holds the key' })).toEqual({ injectionText: '', events: [], searchedCollectionCount: 0, failureMessage: '' });
        expect(await searchEventBaseAsReply(SETTINGS)).toEqual({ injectionText: '', events: [], searchedCollectionCount: null, failureMessage: '' });
        expect(mocks.previewEventBaseRetrieval).not.toHaveBeenCalled();

        mocks.previewEventBaseRetrieval.mockResolvedValueOnce(preview({ injectionText: null, events: [], lockedCollectionsCount: 0, archiveCollectionsCount: 0 }));
        expect((await searchEventBaseAsReply(SETTINGS, { text: 'who holds the key' })).searchedCollectionCount).toBe(0);
        mocks.previewEventBaseRetrieval.mockResolvedValueOnce(preview({ failureMessage: "Query embedding via 'openrouter' failed: 500" }));
        expect((await searchEventBaseAsReply(SETTINGS, { text: 'who holds the key' })).failureMessage).toBe("Query embedding via 'openrouter' failed: 500");
    });
});
