/**
 * @vitest-environment jsdom
 *
 * The AutoSync page's switch, turned on in a chat with messages left unread, and what auto-sync reads from then on:
 * the question counts the messages and the extraction calls its answers take, a read makes just those calls, and
 * auto-sync goes on from the new messages, whether the collection's listing shows events or none. It never reads the
 * older ones it skipped, also when no window read after them held an event, when the Auto-sync window gets a new size,
 * or when a message comes as the switch turns on. A latest reply read before and swiped since is read again. Keep up
 * from here reads nothing, Cancel leaves the switch off, as a question that fails does, and a chat opened while the
 * catch-up runs does not get the collection.
 *
 * And turned on in a chat with no collection of its own in use, while another chat's collection is locked to it or it
 * is a branch: the events of the same messages are copied into a collection of its own, put in use there, and auto-sync
 * goes on after them. The other collection stays as it was, and a stopped or failed copy leaves nothing behind.
 *
 * Drives the real switch (settings-panel.js, its other pages' cards stubbed), the real run, window record, tip, marker
 * and auto-sync (features/eventbase) and the real registry and locks (features/collections). Only SillyTavern, the LLM
 * extractor and the vector backend are stubbed: the stub backend keeps each collection's points in `state.points`, and
 * lists them whole or by their hashes alone, and the stub extractor finds one event in every window but the quiet ones.
 */
/* global document -- this file runs under the jsdom environment, and stubs SillyTavern's toastr per test */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import $ from 'jquery';

const state = vi.hoisted(() => ({
    extensionSettings: { vectfox: {} },
    // SillyTavern's open chat, and each chat's messages and metadata by its ID.
    openChatId: '',
    chats: {},
    metadata: {},
    // Each collection's points, by its ID.
    points: {},
    // Whether a window holds no event, by its first message's place.
    isQuietWindow: () => false,
    // Whether a listing gives hashes alone, and what happens on the page while the backend answers a read.
    isListingHashesOnly: false,
    onBackendRead: () => {},
    // The question's answer, and what happens on the page as a window is read.
    answer: null,
    onWindowRead: () => {},
    // What happens as a copy writes a batch of points.
    onCopyWrite: () => {},
    clock: 1000,
}));

vi.mock('../src/sillytavern/settings.js', () => ({ extension_settings: state.extensionSettings, saveSettings: vi.fn(), saveSettingsDebounced: vi.fn() }));
vi.mock('../src/sillytavern/chat.js', () => ({
    getContext: () => ({
        chat: state.chats[state.openChatId] ?? [], chatId: state.openChatId, chatMetadata: state.metadata[state.openChatId] ?? {},
        name1: 'Wren', name2: 'Harbor Keeper',
    }),
    getCurrentChatId: () => state.openChatId,
    get chat_metadata() { return state.metadata[state.openChatId]; },
    characters: [],
    substituteParams: text => text,
}));
vi.mock('../src/sillytavern/events.js', () => ({ eventSource: { on: vi.fn(), makeLast: vi.fn(), emit: vi.fn() }, event_types: {} }));
vi.mock('../src/sillytavern/generation.js', () => ({ is_send_press: false, stopGeneration: vi.fn() }));
vi.mock('../src/sillytavern/requests.js', () => ({ getRequestHeaders: () => ({}) }));
vi.mock('../src/sillytavern/user.js', () => ({ accountPersonaNames: () => ['Wren'], getCurrentUserHandle: () => 'wren' }));
vi.mock('../src/sillytavern/log.js', () => ({ log: { lifecycle: vi.fn(), verbose: vi.fn(), trace: vi.fn(), warn: vi.fn(), error: vi.fn(), domain: vi.fn(), enabled: () => false } }));
vi.mock('../src/sillytavern/popup.js', () => ({
    choicePopup: vi.fn(async () => state.answer), confirmPopup: vi.fn(async () => false), noticePopup: vi.fn(async () => {}),
    formPopup: vi.fn(async () => false), openPanelPopup: vi.fn(async () => {}), closePanelPopup: vi.fn(async () => {}), placeOnTopmostModalLayer: vi.fn(),
}));
vi.mock('../src/shared/progress-tracker.js', () => ({
    progressTracker: new Proxy({}, { get: (methods, name) => (methods[name] ??= vi.fn()) }),
}));
vi.mock('../src/shared/similharity-plugin.js', async importOriginal => ({ ...(await importOriginal()), checkPluginAvailable: async () => true }));
vi.mock('../src/features/vector-backend/backend-registry.js', () => ({
    getBackend: async () => ({
        listChunks: async (collectionId, _settings, { offset = 0, limit }) => {
            await state.onBackendRead();
            const points = state.points[collectionId] ?? [];
            const listed = points.slice(offset, offset + limit);
            return { items: state.isListingHashesOnly ? listed.map(({ hash }) => ({ hash })) : listed, total: points.length };
        },
        // A copy's write: Qdrant's registers the collection with its first batch.
        insertVectorItems: async (collectionId, items) => {
            const { registerCollection: register } = await import('../src/features/collections/index.js');
            (state.points[collectionId] ??= []).push(...items);
            register(`qdrant:${collectionId}`);
            state.onCopyWrite();
        },
    }),
    isBackendAvailable: async () => true,
    resetBackendHealth: vi.fn(),
}));
vi.mock('../src/features/vector-backend/vector-api.js', () => ({
    getSavedHashes: async collectionId => {
        await state.onBackendRead();
        return (state.points[collectionId] ?? []).map(point => point.hash);
    },
    insertVectorItems: async (collectionId, items) => { (state.points[collectionId] ??= []).push(...items); },
    purgeVectorIndex: async (collectionId) => { delete state.points[collectionId]; return true; },
    deleteVectorItems: async (collectionId, hashes) => { state.points[collectionId] = state.points[collectionId].filter(point => !hashes.includes(point.hash)); },
}));
vi.mock('../src/features/eventbase/eventbase-extractor.js', async () => {
    const { hashSourceMessage } = await import('../src/features/eventbase/eventbase-message-hash.js');
    return {
        testEventBaseConnection: vi.fn(),
        extractionConnectionLabel: () => 'a stub model',
        extractionCallQueue: () => ({ run: call => call() }),
        extractEvents: vi.fn(async ({ messages, windowStart, windowEnd }) => {
            state.onWindowRead();
            if (state.isQuietWindow(windowStart)) return [];
            state.clock += 1000;
            return [{
                event_id: `eb_${state.clock}_${windowStart}_0_t`, event_type: 'event', importance: 5, summary: messages.map(message => message.mes).join(' | '),
                source_window_start: windowStart, source_window_end: windowEnd, source_message_hashes: messages.map(hashSourceMessage),
                window_event_order: 0, created_at: state.clock,
            }];
        }),
    };
});

// The panel's other pages, which the switch never reaches.
vi.mock('../src/features/settings-panel/action-page.js', () => ({ wireActionPage: vi.fn() }));
vi.mock('../src/features/settings-panel/api-key-boxes.js', () => ({ clearKeyBox: vi.fn(), wireKeyBox: vi.fn(), OPENROUTER_KEY_BOX: {}, QDRANT_KEY_BOX: {}, VLLM_KEY_BOX: {} }));
vi.mock('../src/features/settings-panel/connection-rows.js', () => ({ wireConnectionRows: vi.fn() }));
vi.mock('../src/features/settings-panel/entity-lore-card.js', () => ({ bindEntityLoreCard: vi.fn(), refreshEntityLoreCard: vi.fn() }));
vi.mock('../src/features/settings-panel/lorebase-accuracy-setting.js', () => ({ bindLoreBaseAccuracy: vi.fn() }));
vi.mock('../src/features/settings-panel/lorebase-books-card.js', () => ({ bindLoreBaseBooksCard: vi.fn(), refreshLoreBaseBooks: vi.fn() }));
vi.mock('../src/features/settings-panel/lorebase-model-card.js', () => ({ bindLoreBaseModelCard: vi.fn(), refreshLoreBaseModelCard: vi.fn() }));
vi.mock('../src/features/settings-panel/lorebase-tester-card.js', () => ({ bindLoreBaseTester: vi.fn(), refreshLoreBaseTester: vi.fn() }));
vi.mock('../src/features/settings-panel/panel-shell.js', () => ({ wireSettingsPanel: vi.fn() }));
vi.mock('../src/features/settings-panel/publicapi-writes-card.js', () => ({ bindPublicApiWritesCard: vi.fn(), refreshPublicApiWritesCard: vi.fn() }));
vi.mock('../src/features/diagnostics/index.js', () => ({ getHealthPillHtml: () => '', refreshHealthPill: vi.fn() }));

// SillyTavern's modules that load with the features and nothing here calls.
vi.mock('../../../../../script.js', () => ({}));
vi.mock('../../../../extensions.js', () => ({}));
vi.mock('../../../../constants.js', () => ({}));
vi.mock('../../../../itemized-prompts.js', () => ({}));
vi.mock('../../../../openai.js', () => ({}));
vi.mock('../../../../popup.js', () => ({}));
vi.mock('../../../../secrets.js', () => ({ SECRET_KEYS: {} }));
vi.mock('../../../../textgen-settings.js', () => ({}));
vi.mock('../../../../tokenizers.js', () => ({}));
vi.mock('../../../../utils.js', () => ({}));
vi.mock('../../../../world-info.js', () => ({}));

const { mountSettingsPanel } = await import('../src/features/settings-panel/settings-panel.js');
const { lockCollectionToOpenChat, runAutoSync, useChatCollection } = await import('../src/features/eventbase/index.js');
const { runEventBaseIngestion } = await import('../src/features/eventbase/eventbase-workflow.js');
const { getAutoSyncMarker, readEventBaseProgress } = await import('../src/features/eventbase/eventbase-store.js');
const { windowFingerprint } = await import('../src/features/eventbase/eventbase-window-record-core.js');
const { hashSourceMessage } = await import('../src/features/eventbase/eventbase-message-hash.js');
const { extractEvents } = await import('../src/features/eventbase/eventbase-extractor.js');
const { getCollectionRegistry, isCollectionAutoSyncEnabled, isCollectionLockedToChat, registerCollection } = await import('../src/features/collections/index.js');
const { choicePopup, formPopup } = await import('../src/sillytavern/popup.js');

const STORY = 'Harbor Keeper - the story';
const OTHER_CHAT = 'Harbor Keeper - another story';
// Each test reads a story of its own, as EventBase keeps what it read of a collection for as long as the page is open.
let storyNumber = 0;
let storyUUID;
let collectionId;
let registryKey;

/**
 * The story holds this many messages: the greeting, message 0, then the user's at every odd place. Those from
 * retoldFrom on have words of their own, as after messages were deleted and the story went on another way.
 */
const growStoryTo = (messageCount, { retoldFrom = Infinity } = {}) => {
    state.chats[STORY] = Array.from({ length: messageCount }, (_, place) => ({
        name: place % 2 ? 'Wren' : 'Harbor Keeper', is_user: place % 2 === 1, mes: `message ${place}${place >= retoldFrom ? ', told another way' : ''}`,
    }));
};

/** The windows sent to the extractor since the last call, as [first message, last message], in the chat's order. */
const windowsRead = () => {
    const windows = extractEvents.mock.calls.map(([{ windowStart, windowEnd }]) => [windowStart, windowEnd]).sort((a, b) => a[0] - b[0]);
    extractEvents.mockClear();
    return windows;
};

/** Turns the page's switch, and waits until all it started is done. */
const turnSwitch = isOn => $('#VectFox_autosync_enabled').prop('checked', isOn).triggerHandler('input');
const isSwitchOn = () => $('#VectFox_autosync_enabled').prop('checked');
/** Sets the page's Auto-sync window to this many turns, as typing it and leaving the box does, and waits until all it started is done. */
const setWindowTurns = turns => $('#VectFox_eventbase_autosync_window_turns').val(turns).trigger('input').triggerHandler('change');
/** Turns Summarizer Injection on, and waits until the page has done what follows from it. */
const turnSummarizerOn = async () => {
    $('#VectFox_summarizer_injection_enabled').prop('checked', true).trigger('change');
    for (let turn = 0; turn < 20; turn += 1) await new Promise(resolve => { setTimeout(resolve); });
};

/** The question's numbers and its choices since the last call, or null when none was asked. */
const questionAsked = () => {
    const [call] = choicePopup.mock.calls;
    choicePopup.mockClear();
    if (!call) return null;
    const [lines, { choices }] = call;
    return { counts: lines.filter(line => line.name !== undefined).map(line => Number(line.name)), choices: choices.map(choice => choice.text) };
};

/** Auto-sync, as it runs when the story has grown to this many messages. */
const autoSyncAt = async (messageCount, story) => {
    growStoryTo(messageCount, story);
    await runAutoSync(state.extensionSettings.vectfox, 'MESSAGE_SENT');
    return windowsRead();
};

/** The story read to message 10, its collection in use there with auto-sync off. */
async function readTheOpening() {
    growStoryTo(11);
    await runEventBaseIngestion({
        messages: state.chats[STORY], chatUUID: storyUUID, settings: state.extensionSettings.vectfox, isAutoSync: false, parallelWindows: 8,
        collectionIdOverride: collectionId,
    });
    expect(windowsRead()).toEqual([[0, 0], [1, 10]]);
    expect(isCollectionLockedToChat(registryKey, STORY)).toBe(true);
}

/** The story grown to this many messages and skipped from message 11 on with Keep up from here. */
async function keepUpAt(messageCount) {
    await readTheOpening();
    growStoryTo(messageCount);
    state.answer = 'keep-up';
    await turnSwitch(true);
    questionAsked();
}

/** Messages 11 to 30 skipped with Keep up from here, then 31 and 32 read by auto-sync, with no event in them. */
async function skipTheMiddle() {
    await keepUpAt(31);
    state.isQuietWindow = start => start === 31;
    expect(await autoSyncAt(34)).toEqual([[31, 32]]);
}

beforeEach(() => {
    storyNumber += 1;
    storyUUID = `0b8e7c52-5a5d-4a52-9c0e-${String(storyNumber).padStart(12, '0')}`;
    collectionId = `vf_eventbase_qdrant_wren_harbor_keeper_${storyUUID}`;
    registryKey = `qdrant:${collectionId}`;
    vi.clearAllMocks();
    vi.stubGlobal('$', $);
    vi.stubGlobal('toastr', { info: vi.fn(), error: vi.fn(), success: vi.fn(), warning: vi.fn() });
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
    state.extensionSettings.vectfox = {
        enabled: true, vector_backend: 'qdrant', eventbase_window_size: 10, eventbase_window_overlap: 0, eventbase_min_importance_store: 1,
        eventbase_autosync_window_turns: 1,
    };
    Object.assign(state, {
        openChatId: STORY, chats: { [OTHER_CHAT]: [] }, points: {}, isQuietWindow: () => false, isListingHashesOnly: false, onBackendRead: () => {},
        answer: null, onWindowRead: () => {}, onCopyWrite: () => {}, clock: 1000,
        metadata: { [STORY]: { integrity: storyUUID }, [OTHER_CHAT]: { integrity: '5d1c9f0a-7b1e-4c1d-8a44-2f7a90be6e02' } },
    });
    registerCollection(registryKey);
    document.body.innerHTML = '<div id="extensions_settings2"></div>';
    mountSettingsPanel('extensions_settings2', state.extensionSettings.vectfox, { runNetworkStartup: vi.fn(), publicApiWrites: {} });
});

describe.each([
    ['with an event in each window', {}],
    ['with no event in any window', { isQuietWindow: () => true }],
    ['whose events come back as hashes alone, as on Standard without Similharity', { isListingHashesOnly: true }],
])('the switch in a chat with no older messages unread, %s', (_name, listing) => {
    beforeEach(() => Object.assign(state, listing));

    it('asks nothing for a few new messages, and auto-sync reads them', async () => {
        await readTheOpening();
        growStoryTo(19);
        await turnSwitch(true);
        expect(questionAsked()).toBeNull();
        expect(windowsRead()).toEqual([]);
        expect(isSwitchOn()).toBe(true);
        expect(await autoSyncAt(19)).toEqual([[11, 12], [13, 14], [15, 16]]);
    });

    it('asks nothing for a short chat nothing was read of, and auto-sync reads it from its greeting on', async () => {
        useChatCollection(registryKey);
        growStoryTo(8);
        await turnSwitch(true);
        expect(questionAsked()).toBeNull();
        expect(windowsRead()).toEqual([]);
        expect(await autoSyncAt(8)).toEqual([[0, 0], [1, 2], [3, 4], [5, 6]]);
    });

    it('asks once the chat is far behind, and Catch up now makes the calls it said', async () => {
        await readTheOpening();
        growStoryTo(31);
        state.answer = 'newer';
        await turnSwitch(true);
        expect(questionAsked()).toEqual({ counts: [20, 2], choices: ['Catch up now', 'Keep up from here'] });
        expect(windowsRead()).toEqual([[11, 20], [21, 30]]);
        expect(isSwitchOn()).toBe(true);
        expect(await autoSyncAt(34)).toEqual([[31, 32]]);
    });

    it('counts the calls auto-sync makes for the messages no whole window holds yet', async () => {
        await readTheOpening();
        growStoryTo(29);
        state.answer = 'newer';
        await turnSwitch(true);
        expect(questionAsked()).toEqual({ counts: [18, 4], choices: ['Catch up now', 'Keep up from here'] });
        expect(windowsRead()).toEqual([[11, 20]]);
        expect(await autoSyncAt(29)).toEqual([[21, 22], [23, 24], [25, 26]]);
    });

    it('stays off on Cancel, reading nothing then or later', async () => {
        await readTheOpening();
        growStoryTo(31);
        await turnSwitch(true);
        expect(questionAsked()?.counts).toEqual([20, 2]);
        expect(isSwitchOn()).toBe(false);
        expect(isCollectionAutoSyncEnabled(registryKey)).toBe(false);
        expect(await autoSyncAt(34)).toEqual([]);
    });

    it('stays off when the question cannot be shown, and says so', async () => {
        await readTheOpening();
        growStoryTo(31);
        choicePopup.mockRejectedValueOnce(new Error('the popup did not open'));
        await turnSwitch(true);
        expect(isSwitchOn()).toBe(false);
        expect(isCollectionAutoSyncEnabled(registryKey)).toBe(false);
        expect(globalThis.toastr.error).toHaveBeenCalledWith(expect.stringContaining('the popup did not open'), 'Auto-sync not enabled');
        expect(await autoSyncAt(34)).toEqual([]);
    });
});

describe('the messages auto-sync skipped', () => {
    it('are skipped by Keep up from here, and auto-sync reads what comes after', async () => {
        await readTheOpening();
        growStoryTo(31);
        state.answer = 'keep-up';
        await turnSwitch(true);
        expect(questionAsked()?.counts).toEqual([20, 2]);
        expect(getAutoSyncMarker(registryKey)).toBe(31);
        expect(await autoSyncAt(34)).toEqual([[31, 32]]);
        expect(await autoSyncAt(36)).toEqual([[33, 34]]);
    });

    it('stay skipped when the switch is turned off and on, with only quiet messages read since', async () => {
        await skipTheMiddle();
        await turnSwitch(false);
        await turnSwitch(true);
        expect(questionAsked()).toBeNull();
        expect(windowsRead()).toEqual([]);
        expect(getAutoSyncMarker(registryKey)).toBe(33);
        expect(await autoSyncAt(36)).toEqual([[33, 34]]);
    });

    it('stay skipped when the switch is turned on with an Auto-sync window wide enough to reach them', async () => {
        await skipTheMiddle();
        state.isQuietWindow = () => true;
        expect(await autoSyncAt(42)).toEqual([[33, 34], [35, 36], [37, 38], [39, 40]]);
        await turnSwitch(false);
        await setWindowTurns(10);
        growStoryTo(43);
        await turnSwitch(true);
        expect(questionAsked()).toBeNull();
        expect(getAutoSyncMarker(registryKey)).toBe(41);
        expect(await autoSyncAt(62)).toEqual([[41, 60]]);
    });

    it('stay skipped when a message comes as the switch turns on', async () => {
        await skipTheMiddle();
        await turnSwitch(false);
        growStoryTo(36);
        // Each listing the switch waits for takes as long as a whole run of auto-sync.
        let isRunning = false;
        let runCount = 0;
        state.onBackendRead = async () => {
            if (isRunning) return;
            isRunning = true;
            runCount += 1;
            await runAutoSync(state.extensionSettings.vectfox, 'MESSAGE_SENT');
            isRunning = false;
        };
        await turnSwitch(true);
        state.onBackendRead = () => {};
        expect(runCount).toBeGreaterThan(0);
        expect([...windowsRead(), ...await autoSyncAt(36)]).toEqual([[33, 34]]);
    });

    it('stay skipped when the switch is turned off as auto-sync begins a run', async () => {
        await skipTheMiddle();
        growStoryTo(36);
        let isTurnedOff = false;
        state.onBackendRead = async () => {
            if (isTurnedOff) return;
            isTurnedOff = true;
            await turnSwitch(false);
        };
        await runAutoSync(state.extensionSettings.vectfox, 'MESSAGE_SENT');
        expect(isTurnedOff).toBe(true);
        expect(windowsRead()).toEqual([]);
    });

    it('stay skipped when the latest of them is swiped', async () => {
        await keepUpAt(31);
        expect(await autoSyncAt(31, { retoldFrom: 30 })).toEqual([]);
        expect(await autoSyncAt(34, { retoldFrom: 30 })).toEqual([[31, 32]]);
    });

    it('stay skipped when every message after them is deleted, and what is written instead is read', async () => {
        await keepUpAt(31);
        expect(await autoSyncAt(36)).toEqual([[31, 32], [33, 34]]);
        expect(await autoSyncAt(31)).toEqual([]);
        expect(await autoSyncAt(34, { retoldFrom: 31 })).toEqual([[31, 32]]);
    });

    it.each([['its last 2 messages', 42], ['its last 6 messages', 38]])(
        'stay skipped when the switch is turned off and on after %s were deleted, and what is written instead is read', async (_name, messagesLeft) => {
            await skipTheMiddle();
            state.isQuietWindow = () => true;
            expect(await autoSyncAt(44)).toEqual([[33, 34], [35, 36], [37, 38], [39, 40], [41, 42]]);
            // The chat ends before the last message read, 42.
            growStoryTo(messagesLeft);
            await turnSwitch(false);
            await turnSwitch(true);
            expect(questionAsked()).toBeNull();
            expect(await autoSyncAt(messagesLeft + 2, { retoldFrom: messagesLeft })).toEqual([[messagesLeft - 1, messagesLeft]]);
            expect(await autoSyncAt(messagesLeft + 4, { retoldFrom: messagesLeft })).toEqual([[messagesLeft + 1, messagesLeft + 2]]);
        },
    );

    it.each([['with an event in each window', () => false], ['with no event in any window', start => start >= 31]])(
        'stay skipped by New messages only, %s', async (_name, isQuietWindow) => {
            await skipTheMiddle();
            await turnSwitch(false);
            growStoryTo(71);
            state.isQuietWindow = isQuietWindow;
            state.answer = 'newer';
            await turnSwitch(true);
            expect(questionAsked()).toEqual({ counts: [38, 4, 20, 6], choices: ['New messages only', 'Everything', 'Keep up from here'] });
            expect(windowsRead()).toEqual([[31, 40], [41, 50], [51, 60], [61, 70]]);
            expect(await autoSyncAt(75)).toEqual([[71, 72]]);
            expect(await autoSyncAt(76)).toEqual([[73, 74]]);
        },
    );

    it('are read by Everything, in the calls it said', async () => {
        await skipTheMiddle();
        await turnSwitch(false);
        growStoryTo(71);
        state.answer = 'everything';
        await turnSwitch(true);
        expect(questionAsked()?.counts).toEqual([38, 4, 20, 6]);
        expect(windowsRead()).toEqual([[11, 20], [21, 30], [31, 40], [41, 50], [51, 60], [61, 70]]);
        expect(await autoSyncAt(75)).toEqual([[71, 72]]);
    });

    it('stay skipped by a second Keep up from here', async () => {
        await skipTheMiddle();
        await turnSwitch(false);
        growStoryTo(71);
        state.answer = 'keep-up';
        await turnSwitch(true);
        expect(windowsRead()).toEqual([]);
        expect(await autoSyncAt(75)).toEqual([[71, 72]]);
    });
});

describe('a chat opened while the catch-up runs', () => {
    it("does not get the story's collection, which stays the story's, auto-sync on", async () => {
        await readTheOpening();
        growStoryTo(31);
        state.answer = 'newer';
        state.onWindowRead = () => { state.openChatId = OTHER_CHAT; };
        await turnSwitch(true);
        expect(windowsRead()).toEqual([[11, 20], [21, 30]]);
        expect(isCollectionLockedToChat(registryKey, OTHER_CHAT)).toBe(false);
        expect(isCollectionLockedToChat(registryKey, STORY)).toBe(true);
        expect(isCollectionAutoSyncEnabled(registryKey)).toBe(true);
        expect(isSwitchOn()).toBe(false);

        state.openChatId = STORY;
        expect(await autoSyncAt(34)).toEqual([[31, 32]]);
    });
});

describe('the switch in a chat that tells the same story as another chat\'s collection', () => {
    const COPY = 'Harbor Keeper - the story, imported';
    let copyUUID;
    let copyId;
    const copyKey = () => `qdrant:${copyId}`;
    /** The collections of the copy's own that hold points. */
    const ownCollectionIds = () => Object.keys(state.points).filter(id => id.includes(copyUUID));
    const spansIn = id => state.points[id].map(({ metadata }) => [metadata.source_window_start, metadata.source_window_end]);
    /** The question's words, and whether one was asked. */
    const copyQuestion = () => {
        const [call] = choicePopup.mock.calls;
        choicePopup.mockClear();
        return call && { words: call[0].map(line => [line.text, line.name].filter(part => part !== undefined).join(' ')), choices: call[1].choices.map(choice => choice.text) };
    };
    const growCopyTo = (messageCount, story) => {
        growStoryTo(messageCount, story);
        state.chats[COPY] = state.chats[STORY];
    };
    const autoSyncCopyAt = async (messageCount) => {
        growCopyTo(messageCount);
        await runAutoSync(state.extensionSettings.vectfox, 'MESSAGE_SENT');
        return windowsRead();
    };

    beforeEach(async () => {
        copyUUID = `7c1f0e64-2d3b-4b86-9d57-${String(storyNumber).padStart(12, '0')}`;
        copyId = `vf_eventbase_qdrant_wren_harbor_keeper_${copyUUID}`;
        // The export's read, with vectors, which the copy takes.
        vi.stubGlobal('fetch', vi.fn(async (url, request) => {
            if (!String(url).endsWith('/chunks/list')) return new Response('', { status: 404 });
            const points = state.points[JSON.parse(request.body).collectionId] ?? [];
            return Response.json({ success: true, items: points.map(point => ({ ...point, vector: [0.1, 0.2] })) });
        }));
        // The story read in turns: the greeting, then messages 1 to 12, those of messages 3 and 4 with nothing found.
        state.isQuietWindow = start => start === 3;
        growStoryTo(13);
        await runEventBaseIngestion({
            messages: state.chats[STORY], chatUUID: storyUUID, settings: state.extensionSettings.vectfox, isAutoSync: false, parallelWindows: 8,
            collectionIdOverride: collectionId, windowSizeOverride: 2,
        });
        expect(windowsRead()).toHaveLength(7);
        state.isQuietWindow = () => false;
        state.metadata[COPY] = { integrity: copyUUID };
        state.openChatId = COPY;
        growCopyTo(15);
        state.answer = 'copy';
    });

    it('copies the events of a collection locked there by hand, puts the copy in use, and auto-sync reads only what is new', async () => {
        lockCollectionToOpenChat(registryKey);
        const before = structuredClone(state.points[collectionId]);
        await turnSwitch(true);

        const { words, choices } = copyQuestion();
        expect(words).toContain('Events in it that match this chat, message by message: 6 of 6');
        expect(words).toContain('New messages after them, still to read: 2');
        expect(words.join(' ')).not.toContain('Older messages');
        expect(choices).toEqual(['Copy events', 'Vectorize from scratch']);

        expect(spansIn(copyId)).toEqual([[0, 0], [1, 2], [5, 6], [7, 8], [9, 10], [11, 12]]);
        expect(state.points[copyId].every(point => point.metadata.chat_uuid === copyUUID && point.vector.length === 2)).toBe(true);
        expect(state.points[collectionId]).toEqual(before);
        expect([isCollectionLockedToChat(copyKey(), COPY), isCollectionLockedToChat(registryKey, COPY), isCollectionLockedToChat(registryKey, STORY)]).toEqual([true, false, true]);
        expect([isSwitchOn(), isCollectionAutoSyncEnabled(copyKey()), isCollectionAutoSyncEnabled(registryKey)]).toEqual([true, true, false]);
        expect(getAutoSyncMarker(copyKey())).toBe(13);
        // How far it was read goes with it, messages 3 and 4 too, which gave no event to show it.
        const { vectorizationTip, extractedWindows, windowSize } = readEventBaseProgress(copyKey());
        expect([vectorizationTip, windowSize]).toEqual([13, readEventBaseProgress(registryKey).windowSize]);
        expect(extractedWindows).toContain(windowFingerprint(state.chats[COPY].slice(3, 5).map(hashSourceMessage)));
        expect(windowsRead()).toEqual([]);
        expect(await autoSyncCopyAt(18)).toEqual([[13, 14], [15, 16]]);
        expect(state.points[collectionId]).toEqual(before);
    });

    it('copies them into a collection beside one it has already, none in use, leaving that one alone', async () => {
        state.points[copyId] = [{ hash: 5, text: 'an older read', index: 2, metadata: { eventbase: true, source_window_start: 1, source_window_end: 2, source_message_hashes: [1, 2] } }];
        registerCollection(copyKey());
        lockCollectionToOpenChat(registryKey);
        await turnSwitch(true);
        expect(copyQuestion().choices).toEqual(['Copy events', 'Use another collection']);
        expect(state.points[copyId]).toHaveLength(1);
        const [madeId] = ownCollectionIds().filter(id => id !== copyId);
        expect(madeId.startsWith(`${copyId}_`)).toBe(true);
        expect(spansIn(madeId)).toHaveLength(6);
        expect([isCollectionLockedToChat(`qdrant:${madeId}`, COPY), isCollectionLockedToChat(copyKey(), COPY)]).toEqual([true, false]);
        expect(isSwitchOn()).toBe(true);
        expect(formPopup).not.toHaveBeenCalled();
    });

    it('asks which of its own to use when the copy is declined, and stays off when none is chosen', async () => {
        registerCollection(copyKey());
        lockCollectionToOpenChat(registryKey);
        state.answer = 'other';
        await turnSwitch(true);
        expect(formPopup).toHaveBeenCalledTimes(1);
        expect(formPopup.mock.calls[0][0].map(line => line.text).join(' ')).toContain("is locked here, but it was made from another chat. Replies read it, and auto-sync can't write to it.");
        expect(isSwitchOn()).toBe(false);
        expect(ownCollectionIds()).toEqual([]);
        expect(isCollectionLockedToChat(registryKey, COPY)).toBe(true);
    });

    it('copies a branch\'s events from its parent chat past an edited message, and counts the messages left unread', async () => {
        state.metadata[COPY].main_chat = STORY;
        state.chats[COPY] = state.chats[STORY].map((message, place) => (place === 7 ? { ...message, mes: 'told another way' } : message));
        await turnSwitch(true);
        const { words } = copyQuestion();
        expect(words[0]).toBe('This chat is a branch or checkpoint.');
        expect(words).toContain('Events in it that match this chat, message by message: 5 of 6');
        expect(words).toContain('Older messages no copied event covers: 2');
        expect(spansIn(copyId)).toEqual([[0, 0], [1, 2], [5, 6], [9, 10], [11, 12]]);
        expect(isCollectionLockedToChat(registryKey, STORY)).toBe(true);
        expect(isSwitchOn()).toBe(true);
    });

    it('copies the events after a message deleted in the middle with this chat\'s numbers, and auto-sync goes on from them', async () => {
        const grown = () => state.chats[STORY].filter((_message, place) => place !== 6);
        state.chats[COPY] = grown();
        lockCollectionToOpenChat(registryKey);
        const before = structuredClone(state.points[collectionId]);
        await turnSwitch(true);
        const { words } = copyQuestion();
        expect(words).toContain('Events in it that match this chat, message by message: 5 of 6');
        expect(words).toContain('Older messages no copied event covers: 1');
        expect(spansIn(copyId)).toEqual([[0, 0], [1, 2], [6, 7], [8, 9], [10, 11]]);
        const copied = state.points[copyId].at(-1);
        expect([copied.index, copied.metadata.source_message_ids]).toEqual([11, [10, 11]]);
        expect(copied.metadata.source_message_hashes).toEqual(state.chats[COPY].slice(10, 12).map(hashSourceMessage));
        expect(state.points[collectionId]).toEqual(before);
        expect([isSwitchOn(), getAutoSyncMarker(copyKey()), readEventBaseProgress(copyKey()).vectorizationTip]).toEqual([true, 12, 12]);
        expect(windowsRead()).toEqual([]);

        growStoryTo(18);
        state.chats[COPY] = grown();
        await runAutoSync(state.extensionSettings.vectfox, 'MESSAGE_SENT');
        // Turns go by odd message numbers, so with one message fewer a turn is a reply and the user's next message.
        expect(windowsRead()).toEqual([[11, 12], [13, 14]]);
    });

    it('offers no copy of another story with the same greeting', async () => {
        growCopyTo(15, { retoldFrom: 1 });
        lockCollectionToOpenChat(registryKey);
        await turnSwitch(true);
        expect(copyQuestion()).toBeUndefined();
        expect(ownCollectionIds()).toEqual([]);
        expect(isSwitchOn()).toBe(false);
    });

    it('copies nothing on Cancel, and leaves the lock', async () => {
        lockCollectionToOpenChat(registryKey);
        state.answer = null;
        await turnSwitch(true);
        expect(ownCollectionIds()).toEqual([]);
        expect(isCollectionLockedToChat(registryKey, COPY)).toBe(true);
        expect(isSwitchOn()).toBe(false);
    });

    it('leaves nothing behind when the copy fails, and offers it again', async () => {
        lockCollectionToOpenChat(registryKey);
        state.onCopyWrite = () => { throw new Error('Qdrant went away'); };
        await turnSwitch(true);
        expect(globalThis.toastr.error).toHaveBeenCalledWith('Qdrant went away', 'Copying events failed');
        expect(ownCollectionIds()).toEqual([]);
        expect(getCollectionRegistry()).not.toContain(copyKey());
        expect([isCollectionLockedToChat(registryKey, COPY), isSwitchOn()]).toEqual([true, false]);

        state.onCopyWrite = () => {};
        choicePopup.mockClear();
        await turnSwitch(true);
        expect(copyQuestion().choices).toEqual(['Copy events', 'Vectorize from scratch']);
        expect(isSwitchOn()).toBe(true);
    });

    it('keeps the copy for its chat when another chat is opened meanwhile, which gets no auto-sync', async () => {
        lockCollectionToOpenChat(registryKey);
        state.onCopyWrite = () => { state.openChatId = OTHER_CHAT; };
        await turnSwitch(true);
        expect(spansIn(copyId)).toHaveLength(6);
        expect([isCollectionLockedToChat(copyKey(), COPY), isCollectionLockedToChat(copyKey(), OTHER_CHAT)]).toEqual([true, false]);
        expect(isCollectionAutoSyncEnabled(copyKey())).toBe(false);
        expect(isSwitchOn()).toBe(false);
        expect(globalThis.toastr.warning).toHaveBeenCalledWith(expect.stringContaining('You opened another chat'), 'VectFox');
    });
});

describe('a new Auto-sync window size', () => {
    it.each([
        ['by its box', () => setWindowTurns(2), [[51, 54]]],
        ['by Summarizer Injection, which holds it at 1 turn', turnSummarizerOn, [[51, 52], [53, 54]]],
    ])('leaves the messages Keep up from here skipped alone, set %s before anything new was read', async (_name, setSize, windowsReadNext) => {
        await setWindowTurns(3);
        await keepUpAt(51);
        expect(getAutoSyncMarker(registryKey)).toBe(51);
        await setSize();
        expect(getAutoSyncMarker(registryKey)).toBe(51);
        expect(await autoSyncAt(56)).toEqual(windowsReadNext);
    });

    it('leaves them alone when Summarizer Injection also turns auto-sync on, with Keep up from here', async () => {
        await setWindowTurns(3);
        await readTheOpening();
        growStoryTo(51);
        state.answer = 'keep-up';
        await turnSummarizerOn();
        expect(questionAsked()?.counts).toEqual([40, 4]);
        expect(isSwitchOn()).toBe(true);
        expect(state.extensionSettings.vectfox.eventbase_autosync_window_turns).toBe(1);
        expect(await autoSyncAt(56)).toEqual([[51, 52], [53, 54]]);
    });

    it('starts after the last message read, so none is read twice', async () => {
        await keepUpAt(31);
        expect(await autoSyncAt(36)).toEqual([[31, 32], [33, 34]]);
        await setWindowTurns(2);
        expect(getAutoSyncMarker(registryKey)).toBe(35);
        expect(await autoSyncAt(40)).toEqual([[35, 38]]);
    });

    it('starts after the last message read when the events come back as hashes alone, so the turn waiting to settle is read', async () => {
        state.isListingHashesOnly = true;
        await readTheOpening();
        await turnSwitch(true);
        expect(await autoSyncAt(14)).toEqual([[11, 12]]);
        growStoryTo(15);
        await setWindowTurns(2);
        expect(await autoSyncAt(18)).toEqual([[13, 16]]);
    });

    it('leaves out no message written over deleted ones, whose events stay stored at their old places', async () => {
        await setWindowTurns(3);
        await readTheOpening();
        await turnSwitch(true);
        expect(await autoSyncAt(30)).toEqual([[11, 16], [17, 22], [23, 28]]);
        // Messages 23 to 29 deleted, and the story told another way from there.
        expect(await autoSyncAt(23)).toEqual([]);
        expect(await autoSyncAt(29, { retoldFrom: 23 })).toEqual([]);
        await setWindowTurns(1);
        expect(await autoSyncAt(30, { retoldFrom: 23 })).toEqual([[23, 24], [25, 26], [27, 28]]);
    });

    it('places no start marker while auto-sync is off', async () => {
        await readTheOpening();
        growStoryTo(15);
        await setWindowTurns(2);
        expect(getAutoSyncMarker(registryKey)).toBeUndefined();
    });
});

describe('the latest reply, read by hand', () => {
    /** The opening's latest reply swiped, message 10 told another way from then on. */
    const SWIPED = { retoldFrom: 10 };

    it('is not read again while it stays as it is', async () => {
        await readTheOpening();
        await turnSwitch(true);
        expect(await autoSyncAt(12)).toEqual([]);
        expect(await autoSyncAt(14)).toEqual([[11, 12]]);
    });

    it.each([['before', 1], ['after', 0]])('is read again with its turn, swiped %s auto-sync was turned on, once the next message settles it', async (_name, isSwipedFirst) => {
        await readTheOpening();
        if (isSwipedFirst) growStoryTo(11, SWIPED);
        await turnSwitch(true);
        expect(await autoSyncAt(11, SWIPED)).toEqual([]);
        expect(await autoSyncAt(12, SWIPED)).toEqual([[9, 10]]);
        expect(await autoSyncAt(14, SWIPED)).toEqual([[11, 12]]);
    });

    it('is read again in one window with the next turn, at an Auto-sync window of 2 turns', async () => {
        await setWindowTurns(2);
        await readTheOpening();
        await turnSwitch(true);
        expect(await autoSyncAt(12, SWIPED)).toEqual([]);
        expect(await autoSyncAt(14, SWIPED)).toEqual([[9, 12]]);
    });

    it('is read again when Catch up now read it, and it was swiped after', async () => {
        await readTheOpening();
        growStoryTo(31);
        state.answer = 'newer';
        await turnSwitch(true);
        expect(windowsRead()).toEqual([[11, 20], [21, 30]]);
        expect(await autoSyncAt(32, { retoldFrom: 30 })).toEqual([[29, 30]]);
    });

    it('is read again when the turn after it was deleted, and it was swiped after', async () => {
        await readTheOpening();
        await turnSwitch(true);
        expect(await autoSyncAt(9)).toEqual([]);
        expect(await autoSyncAt(9, { retoldFrom: 8 })).toEqual([]);
        expect(await autoSyncAt(10, { retoldFrom: 8 })).toEqual([[7, 8]]);
    });
});
