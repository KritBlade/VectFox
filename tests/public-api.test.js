/**
 * The `VectFox` object (A1 of InternalProject/Vectfox/plans/executed/vectfox-public-api.md, §4.1): there as soon as
 * src/index.js is evaluated, frozen, ready once initialization ends, and `vectfox_ready` emitted once, without
 * waiting for its listeners; its events (A2, §4.3); its chat group and settings snapshot (R1, §5.2); its eventBase
 * group, the feed of a collection's events and removals (R2, §5.3), which answer `not-ready` until then; and the marker
 * that marks the LLM calls' requests while the PublicAPI page's switch is on (U1). Its writes (W2 and W6 of
 * InternalProject/Vectfox/plans/executed/public-api-writes.md): the open chat's collections, an event's edit and delete, each
 * after the user's answer, and Suppress all warnings; and the answers the PublicAPI page lists, denies at once and asks
 * again (W7). Its LoreBase reads (W3): every book with a record and its
 * selections, and one book's entries with where their keys and vectors stand. The emitter here behaves as
 * SillyTavern's does: it awaits each listener in turn. EventBase's feed, its route for an edit of its events, LoreBase's
 * records and its reader of a book's entries, and SillyTavern's popup are stand-ins.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({
    listeners: {},
    manifest: { version: '3.6.300' },
    manifestError: null,
    // The open chat's metadata, as SillyTavern keeps it: one object, its integrity the chat's UUID.
    chatMetadata: {},
    inUse: { chatId: null, collectionId: null },
    inUseAskedWith: [],
    // EventBase's feed: what it answers, or the error it throws, and what it was asked.
    feed: null,
    feedError: null,
    feedAskedWith: [],
    // The open chat's own collections, as EventBase lists them, and the settings it was asked with.
    ownCollections: [],
    ownCollectionsAskedWith: [],
    // The events EventBase's route holds, by event ID, and what it was asked to read, write and delete.
    storedEvents: {},
    eventReads: [],
    fieldWrites: [],
    deletes: [],
    readError: null,
    writeError: null,
    // What EventBase's search as a reply finds, or the error it throws, and what it was asked.
    found: null,
    searchError: null,
    searches: [],
    // The questions the popup opened, each answered at once with `answer`, or held open when it is null.
    questions: [],
    answer: true,
    // LoreBase's records, the selection each book uses in the open chat by its ID, and each book's entries as
    // LoreBase's reader gives them (none for a book SillyTavern lacks), with the reads it was asked for.
    loreBooks: [],
    selectionsInUse: {},
    bookStates: {},
    bookReadError: null,
    bookReads: [],
}));

vi.mock('../src/sillytavern/events.js', () => ({
    eventSource: {
        on: (event, listener) => { (host.listeners[event] ??= []).push(listener); },
        removeListener: (event, listener) => {
            const listeners = host.listeners[event] ?? [];
            const index = listeners.indexOf(listener);
            if (index > -1) listeners.splice(index, 1);
        },
        emit: async (event, ...args) => {
            for (const listener of (host.listeners[event] ?? []).slice()) {
                await listener(...args);
            }
        },
    },
    event_types: {},
}));
vi.mock('../src/sillytavern/log.js', () => ({ log: { warn: vi.fn(), error: vi.fn(), lifecycle: vi.fn(), verbose: vi.fn(), trace: vi.fn() } }));
vi.mock('../src/shared/extension-manifest.js', () => ({
    loadExtensionManifest: async () => {
        if (host.manifestError) throw host.manifestError;
        return host.manifest;
    },
}));
// The real collection IDs read a chat's UUID from an ID, and the open chat's from its metadata.
vi.mock('../src/sillytavern/chat.js', () => ({ getContext: () => ({}), getCurrentChatId: () => null, chat_metadata: host.chatMetadata }));
// VectFox's switch is read from the settings the public calls are handed, never from SillyTavern's store.
vi.mock('../src/sillytavern/settings.js', () => ({ extension_settings: {} }));
// The route VectFox's own readers ask for the open chat and the collection it uses, and EventBase's feed.
vi.mock('../src/features/eventbase/index.js', () => ({
    openChatCollectionInUse: (settings) => {
        host.inUseAskedWith.push(settings);
        return host.inUse;
    },
    readEventFeed: async (settings, read) => {
        host.feedAskedWith.push({ settings, read });
        if (host.feedError) throw host.feedError;
        return host.feed;
    },
    chatOwnCollections: (settings) => {
        host.ownCollectionsAskedWith.push(settings);
        return host.ownCollections;
    },
    readEventsById: async (collectionId, eventIds) => {
        host.eventReads.push({ collectionId, eventIds });
        if (host.readError) throw host.readError;
        return eventIds.map(eventId => host.storedEvents[eventId] ?? null);
    },
    writeEventFields: async (collectionId, eventId, fields) => {
        host.fieldWrites.push({ collectionId, eventId, fields });
        if (host.writeError) throw host.writeError;
        return Object.hasOwn(host.storedEvents, eventId);
    },
    deleteEventPoints: async (collectionId, points) => {
        host.deletes.push({ collectionId, points });
        if (host.writeError) throw host.writeError;
    },
    searchEventBaseAsReply: async (settings, request) => {
        host.searches.push({ settings, request });
        if (host.searchError) throw host.searchError;
        return host.found;
    },
}));
// The name the Database Browser gives a collection, by its registry key.
vi.mock('../src/features/collections/index.js', () => ({ collectionNameOf: registryKey => `Harbor events (${registryKey})` }));
// LoreBase's records and its reader of a book's entries; a selection's uid runs and an entry's title are read by the
// real pure functions.
vi.mock('../src/features/lorebase/index.js', async () => {
    const { selectedUidsOf } = await import('../src/features/lorebase/lorebase-selections-core.js');
    const { entryTitle } = await import('../src/features/lorebase/lorebase-splitter.js');
    return {
        isLoreBaseBackend: settings => settings?.vector_backend === 'qdrant',
        loreBookRecords: () => host.loreBooks,
        selectionInUseHere: bookName => host.loreBooks.find(book => book.bookName === bookName)
            ?.selections.find(selection => selection.id === host.selectionsInUse[bookName]) ?? null,
        selectedUidsOf,
        entryTitle,
        readBookEntryStates: async (bookName, settings) => {
            host.bookReads.push({ bookName, settings });
            if (host.bookReadError) throw host.bookReadError;
            return host.bookStates[bookName] ?? null;
        },
    };
});
// SillyTavern's popup: each question kept with its lines as the dialog shows them.
// Entity-Lore, none of whose calls this file makes: its buttons' names, which the entityLore group reads as it loads.
vi.mock('../src/features/entity-lore/index.js', async () => ({ ENTITY_LORE_ACTION: (await import('../src/features/entity-lore/entity-lore-ui.js')).ENTITY_LORE_ACTION }));
vi.mock('../src/sillytavern/popup.js', () => ({
    confirmPopup: (lines, options) => new Promise((resolve) => {
        const text = lines.map(line => (line.parts ? line.parts.map(part => part.text ?? part.name).join('') : [line.text, line.name].filter(Boolean).join(' ')));
        host.questions.push({ text, options, answer: resolve });
        if (host.answer !== null) resolve(host.answer);
    }),
}));

const HARBOR_UUID = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const HARBOR_EVENTS = `vf_eventbase_qdrant_wren_harbor_${HARBOR_UUID}`;
const HARBOR_LATER_EVENTS = `${HARBOR_EVENTS}_mwpopqxs`;
const ARCHIVE_UUID = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const HARBOR_ARCHIVE = `vf_archiveevent_qdrant_wren_harbor_${ARCHIVE_UUID}`;
const HARBOR_LORE = 'vf_lorebase_qdrant_wren_harbor_atlas_19qag9zxydm';

/** The modules fresh, as a page load gives them: one readiness, nothing published. */
async function loadPublicApi() {
    vi.resetModules();
    const { log } = await import('../src/sillytavern/log.js');
    const publicApi = await import('../src/features/public-api/index.js');
    const { PUBLIC_API_CAPABILITIES, PUBLIC_API_VERSION } = await import('../src/features/public-api/public-api-core.js');
    return { log, PUBLIC_API_CAPABILITIES, PUBLIC_API_VERSION, ...publicApi };
}

/** Whether a promise has settled after pending work runs. */
async function hasSettled(promise) {
    let settled = false;
    promise.then(() => { settled = true; });
    await new Promise(resolve => setTimeout(resolve, 0));
    return settled;
}

beforeEach(() => {
    host.listeners = {};
    host.manifest = { version: '3.6.300' };
    host.manifestError = null;
    delete host.chatMetadata.integrity;
    host.inUse = { chatId: null, collectionId: null };
    host.inUseAskedWith = [];
    host.feed = null;
    host.feedError = null;
    host.feedAskedWith = [];
    host.ownCollections = [];
    host.ownCollectionsAskedWith = [];
    host.storedEvents = {};
    host.eventReads = [];
    host.fieldWrites = [];
    host.deletes = [];
    host.readError = null;
    host.writeError = null;
    host.found = null;
    host.searchError = null;
    host.searches = [];
    host.questions = [];
    host.answer = true;
    host.loreBooks = [];
    host.selectionsInUse = {};
    host.bookStates = {};
    host.bookReadError = null;
    host.bookReads = [];
    delete globalThis.VectFox;
});

afterEach(() => {
    delete globalThis.VectFox;
    vi.clearAllMocks();
});

describe('the VectFox object', () => {
    it('is there once published, frozen, at the API\'s version, and not ready until initialization ends', async () => {
        const { publishPublicApi, PUBLIC_API_CAPABILITIES, PUBLIC_API_VERSION } = await loadPublicApi();
        publishPublicApi();
        const api = globalThis.VectFox;

        expect(Object.isFrozen(api)).toBe(true);
        expect(api.apiVersion).toBe(PUBLIC_API_VERSION);
        expect(api.capabilities).toBe(PUBLIC_API_CAPABILITIES);
        expect(Object.isFrozen(api.capabilities)).toBe(true);
        expect(Object.isFrozen(api.chat)).toBe(true);
        expect(Object.isFrozen(api.eventBase)).toBe(true);
        expect(Object.isFrozen(api.loreBase)).toBe(true);
        expect(api.isReady()).toBe(false);
        expect(api.extensionVersion).toBeNull();
        expect(() => { api.apiVersion = '2.0.0'; }).toThrow(TypeError);
        expect(() => { api.on = () => {}; }).toThrow(TypeError);
        expect(await hasSettled(api.whenReady())).toBe(false);
    });

    it('turns ready once, and a consumer loaded before VectFox hears vectfox_ready once, frozen', async () => {
        const { publishPublicApi, announcePublicApiReady, PUBLIC_API_VERSION } = await loadPublicApi();
        const heard = [];
        // A consumer loaded before VectFox listens on SillyTavern's eventSource, as no VectFox object exists yet.
        host.listeners.vectfox_ready = [payload => heard.push(payload)];
        publishPublicApi();
        const api = globalThis.VectFox;
        const waiting = api.whenReady();

        await announcePublicApiReady();
        await announcePublicApiReady();

        expect(api.isReady()).toBe(true);
        expect(await hasSettled(waiting)).toBe(true);
        expect(api.whenReady()).toBe(waiting);
        expect(heard).toEqual([{ apiVersion: PUBLIC_API_VERSION }]);
        expect(Object.isFrozen(heard[0])).toBe(true);
        expect(api.extensionVersion).toBe('3.6.300');
    });

    it('does not wait for a listener that never resolves', async () => {
        const { publishPublicApi, announcePublicApiReady } = await loadPublicApi();
        host.listeners.vectfox_ready = [() => new Promise(() => {})];
        publishPublicApi();

        expect(await hasSettled(announcePublicApiReady())).toBe(true);
        expect(globalThis.VectFox.isReady()).toBe(true);
    });

    it('turns ready with extensionVersion null when the manifest cannot be read, and says so', async () => {
        const { publishPublicApi, announcePublicApiReady, log } = await loadPublicApi();
        host.manifestError = new Error('manifest.json answered HTTP 404');
        const heard = [];
        host.listeners.vectfox_ready = [payload => heard.push(payload)];
        publishPublicApi();

        await announcePublicApiReady();

        expect(globalThis.VectFox.isReady()).toBe(true);
        expect(globalThis.VectFox.extensionVersion).toBeNull();
        expect(heard).toHaveLength(1);
        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('extensionVersion stays null'), host.manifestError);
    });

    it('says so when it replaces the object of another copy of VectFox', async () => {
        const { publishPublicApi, log } = await loadPublicApi();
        const other = Object.freeze({ apiVersion: '1.0.0' });
        globalThis.VectFox = other;

        publishPublicApi();

        expect(globalThis.VectFox).not.toBe(other);
        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('another copy of VectFox'));
    });
});

describe('VectFox.on and VectFox.off', () => {
    it('on subscribes and returns its own unsubscribe, and off unsubscribes', async () => {
        const { publishPublicApi, announcePublicApiReady, PUBLIC_API_VERSION } = await loadPublicApi();
        publishPublicApi();
        const api = globalThis.VectFox;
        const kept = vi.fn();
        const unsubscribed = vi.fn();
        const offed = vi.fn();

        api.on('vectfox_ready', kept);
        const unsubscribe = api.on('vectfox_ready', unsubscribed);
        api.on('vectfox_ready', offed);
        unsubscribe();
        api.off('vectfox_ready', offed);
        await announcePublicApiReady();

        expect(kept).toHaveBeenCalledTimes(1);
        expect(kept).toHaveBeenCalledWith({ apiVersion: PUBLIC_API_VERSION });
        expect(unsubscribed).not.toHaveBeenCalled();
        expect(offed).not.toHaveBeenCalled();
    });

    it('subscribes nothing to an event this VectFox does not emit, and says so', async () => {
        const { publishPublicApi, log } = await loadPublicApi();
        publishPublicApi();

        const unsubscribe = globalThis.VectFox.on('vectfox_not_an_event', () => {});

        expect(typeof unsubscribe).toBe('function');
        expect(host.listeners.vectfox_not_an_event).toBeUndefined();
        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("'vectfox_not_an_event'"));
        expect(() => unsubscribe()).not.toThrow();
    });

    it('throws a TypeError for a handler that is not a function', async () => {
        const { publishPublicApi } = await loadPublicApi();
        publishPublicApi();

        expect(() => globalThis.VectFox.on('vectfox_ready', 'not a function')).toThrow(TypeError);
        expect(host.listeners.vectfox_ready).toBeUndefined();
    });

    it('subscribes to every event of §4.3', async () => {
        const { publishPublicApi, log } = await loadPublicApi();
        publishPublicApi();
        const names = ['vectfox_ready', 'vectfox_eventbase_synced', 'vectfox_eventbase_events_deleted', 'vectfox_eventbase_collection_changed', 'vectfox_llm_call_finished'];
        for (const name of names) globalThis.VectFox.on(name, () => {});
        expect(names.map(name => host.listeners[name]?.length)).toEqual([1, 1, 1, 1, 1]);
        expect(log.warn).not.toHaveBeenCalled();
    });
});

/** What one event's listeners heard, each payload once. */
function heardOn(name) {
    const heard = [];
    host.listeners[name] = [payload => heard.push(payload)];
    return heard;
}

describe('the EventBase events', () => {
    it('vectfox_eventbase_synced: a run ended, with the chat the collection belongs to, the events it stored and the windows it read', async () => {
        const { announceEventBaseRunEnded } = await loadPublicApi();
        const heard = heardOn('vectfox_eventbase_synced');

        announceEventBaseRunEnded({ collectionId: HARBOR_LATER_EVENTS, eventsAdded: 4, windowsProcessed: 2, insertedEventIds: ['e1'] });

        expect(heard).toEqual([{ chatId: HARBOR_UUID, collectionId: HARBOR_LATER_EVENTS, eventsAdded: 4, windowsProcessed: 2 }]);
        expect(Object.isFrozen(heard[0])).toBe(true);
    });

    it('vectfox_eventbase_events_deleted: the removed events of an EventBase or archive collection, frozen, and nothing for another kind', async () => {
        const { announceEventBaseEventsRemoved } = await loadPublicApi();
        const heard = heardOn('vectfox_eventbase_events_deleted');
        const removed = ['evt-gate', 'evt-tide'];

        announceEventBaseEventsRemoved(HARBOR_EVENTS, removed);
        announceEventBaseEventsRemoved(HARBOR_ARCHIVE, ['evt-old']);
        announceEventBaseEventsRemoved(HARBOR_LORE, ['part-1']);
        announceEventBaseEventsRemoved('vf_lorebook_harbor', ['entry-1']);
        removed.push('evt-later');

        expect(heard).toEqual([
            { chatId: HARBOR_UUID, collectionId: HARBOR_EVENTS, eventIds: ['evt-gate', 'evt-tide'] },
            { chatId: ARCHIVE_UUID, collectionId: HARBOR_ARCHIVE, eventIds: ['evt-old'] },
        ]);
        expect(Object.isFrozen(heard[0].eventIds)).toBe(true);
    });

    it('a purged EventBase collection is announced as emptied, with eventIds null, and any other purge says nothing', async () => {
        const { announcePurgedCollection } = await loadPublicApi();
        const heard = heardOn('vectfox_eventbase_events_deleted');

        announcePurgedCollection(HARBOR_EVENTS);
        announcePurgedCollection(HARBOR_LORE);
        announcePurgedCollection('vf_lorebook_harbor');

        expect(heard).toEqual([{ chatId: HARBOR_UUID, collectionId: HARBOR_EVENTS, eventIds: null }]);
    });

    it('vectfox_eventbase_collection_changed: the open chat and the collection it uses, each null with none', async () => {
        const { announceCollectionInUseChanged } = await loadPublicApi();
        const heard = heardOn('vectfox_eventbase_collection_changed');

        announceCollectionInUseChanged({ chatId: HARBOR_UUID, collectionId: HARBOR_LATER_EVENTS });
        announceCollectionInUseChanged({ chatId: HARBOR_UUID, collectionId: null });
        announceCollectionInUseChanged({ chatId: null, collectionId: null });

        expect(heard).toEqual([
            { chatId: HARBOR_UUID, collectionId: HARBOR_LATER_EVENTS },
            { chatId: HARBOR_UUID, collectionId: null },
            { chatId: null, collectionId: null },
        ]);
        expect(heard.every(Object.isFrozen)).toBe(true);
    });
});

describe('vectfox_llm_call_finished', () => {
    const call = {
        feature: 'lorebase', connection: 'profile', profileName: 'Harbor Luna', provider: 'openrouter', model: 'openai/gpt-6-luna',
        durationMs: 812, outcome: 'ok', usage: { prompt_tokens: 120, completion_tokens: 30, total_tokens: 150, cached_tokens: 64 },
    };

    it('names the call and its tokens, camelCased and frozen, and takes no other field, a key ID included', async () => {
        const { announceLlmCallFinished } = await loadPublicApi();
        const heard = heardOn('vectfox_llm_call_finished');

        announceLlmCallFinished({ ...call, secret_id: 'or-harbor', messages: [{ role: 'user', content: 'Who keeps the lamp?' }] });

        expect(heard).toEqual([{
            feature: 'lorebase', connection: 'profile', profileName: 'Harbor Luna', provider: 'openrouter', model: 'openai/gpt-6-luna',
            durationMs: 812, outcome: 'ok', usage: { promptTokens: 120, completionTokens: 30, totalTokens: 150, cachedTokens: 64 },
        }]);
        expect(Object.isFrozen(heard[0])).toBe(true);
        expect(Object.isFrozen(heard[0].usage)).toBe(true);
    });

    it('leaves usage out when the reply reported no tokens, and says null for a manual call\'s profile', async () => {
        const { announceLlmCallFinished } = await loadPublicApi();
        const heard = heardOn('vectfox_llm_call_finished');

        announceLlmCallFinished({ ...call, connection: 'manual', profileName: null, outcome: 'timed-out', usage: null });

        expect(heard).toHaveLength(1);
        expect(heard[0]).not.toHaveProperty('usage');
        expect(heard[0]).toMatchObject({ connection: 'manual', profileName: null, outcome: 'timed-out' });
    });

    it('does not wait for a listener that never resolves', async () => {
        const { announceLlmCallFinished } = await loadPublicApi();
        let didNextListenerRun = false;
        host.listeners.vectfox_llm_call_finished = [() => new Promise(() => {}), () => { didNextListenerRun = true; }];

        expect(announceLlmCallFinished(call)).toBeUndefined();
        await new Promise(resolve => setTimeout(resolve, 0));

        // SillyTavern's emit waits for each listener in turn, so the next one waits too, but VectFox goes on.
        expect(didNextListenerRun).toBe(false);
    });
});

describe('the mark on VectFox\'s own requests, by the PublicAPI page\'s switch', () => {
    const OWN_REQUEST_MARK = Symbol.for('vectfox.internal-request');
    const markedBy = (marker, feature) => {
        const signal = new AbortController().signal;
        marker(signal, feature);
        return Object.hasOwn(signal, OWN_REQUEST_MARK) ? signal[OWN_REQUEST_MARK] : null;
    };

    it('marks a signal only while the switch is on, read at each call, and none before VectFox is ready', async () => {
        const { announcePublicApiReady, markOwnRequestWhenSwitchedOn, publishPublicApi } = await loadPublicApi();
        publishPublicApi();
        const store = { ...settingsStore(), own_request_mark_enabled: true };
        expect(markedBy(markOwnRequestWhenSwitchedOn, 'eventbase')).toBeNull();

        await announcePublicApiReady(store);
        expect(markedBy(markOwnRequestWhenSwitchedOn, 'storyarc')).toEqual({ label: 'VectFox storyarc' });
        store.own_request_mark_enabled = false;
        expect(markedBy(markOwnRequestWhenSwitchedOn, 'storyarc')).toBeNull();
        store.own_request_mark_enabled = true;
        expect(markedBy(markOwnRequestWhenSwitchedOn, 'agent')).toEqual({ label: 'VectFox agent' });
    });

    it('leaves the signal unmarked for a store that never saved the switch, or holds anything but true', async () => {
        const { announcePublicApiReady, markOwnRequestWhenSwitchedOn, publishPublicApi } = await loadPublicApi();
        publishPublicApi();
        const store = settingsStore();
        await announcePublicApiReady(store);
        expect(markedBy(markOwnRequestWhenSwitchedOn, 'lorebase')).toBeNull();
        store.own_request_mark_enabled = 'true';
        expect(markedBy(markOwnRequestWhenSwitchedOn, 'lorebase')).toBeNull();
    });
});

/** VectFox's settings store as start-up leaves it, with keys beside the listed settings, as a real store holds them. */
function settingsStore() {
    return {
        enabled: true,
        eventbase_ghost_enabled: true,
        eventbase_ghost_keep_recent: 4,
        eventbase_ghost_batch_size: 6,
        summarizer_injection_enabled: true,
        summarizer_injection_count: 15,
        summarizer_injection_full_detail: false,
        summarizer_injection_max_chars: 10000,
        eventbase_autosync_window_turns: 1,
        eventbase_autosync_settle_lag: true,
        openrouter_api_key: 'sk-or-made-up-lantern',
        chat_connection_profile_id: 'profile-lantern',
        qdrant_api_key: 'made-up-qdrant-key',
    };
}

describe('the chat group and the settings snapshot (R1, §5.2)', () => {
    it('answers not-ready from every call until VectFox is ready, frozen, and throws for none', async () => {
        const { publishPublicApi } = await loadPublicApi();
        publishPublicApi();
        host.chatMetadata.integrity = HARBOR_UUID;
        host.inUse = { chatId: HARBOR_UUID, collectionId: HARBOR_EVENTS };
        const api = globalThis.VectFox;

        const answers = [api.chat.getChatId(), api.chat.getCollectionInUse(), api.getSettingsSnapshot()];

        expect(answers).toEqual([{ ok: false, reason: 'not-ready' }, { ok: false, reason: 'not-ready' }, { ok: false, reason: 'not-ready' }]);
        expect(answers.every(Object.isFrozen)).toBe(true);
        expect(host.inUseAskedWith).toEqual([]);
    });

    it('chat.getChatId: the open chat\'s UUID, or no-chat with none open', async () => {
        const { publishPublicApi, announcePublicApiReady } = await loadPublicApi();
        publishPublicApi();
        await announcePublicApiReady(settingsStore());
        const api = globalThis.VectFox;

        host.chatMetadata.integrity = HARBOR_UUID;
        const open = api.chat.getChatId();
        delete host.chatMetadata.integrity;
        const none = api.chat.getChatId();

        expect(open).toEqual({ ok: true, chatId: HARBOR_UUID });
        expect(none).toEqual({ ok: false, reason: 'no-chat' });
        expect([open, none].every(Object.isFrozen)).toBe(true);
    });

    it('chat.getCollectionInUse: the collection the open chat uses, from the route VectFox reads by, or why there is none', async () => {
        const { publishPublicApi, announcePublicApiReady } = await loadPublicApi();
        publishPublicApi();
        const store = settingsStore();
        await announcePublicApiReady(store);
        const api = globalThis.VectFox;

        host.inUse = { chatId: HARBOR_UUID, collectionId: HARBOR_LATER_EVENTS };
        const inUse = api.chat.getCollectionInUse();
        host.inUse = { chatId: HARBOR_UUID, collectionId: null };
        const noCollection = api.chat.getCollectionInUse();
        host.inUse = { chatId: null, collectionId: null };
        const noChat = api.chat.getCollectionInUse();

        expect(inUse).toEqual({ ok: true, collectionId: HARBOR_LATER_EVENTS });
        expect(noCollection).toEqual({ ok: false, reason: 'no-collection' });
        expect(noChat).toEqual({ ok: false, reason: 'no-chat' });
        expect([inUse, noCollection, noChat].every(Object.isFrozen)).toBe(true);
        expect(host.inUseAskedWith.every(settings => settings === store)).toBe(true);
    });

    it('getSettingsSnapshot: the listed settings by their public names, as they are when asked, frozen', async () => {
        const { publishPublicApi, announcePublicApiReady } = await loadPublicApi();
        publishPublicApi();
        const store = settingsStore();
        await announcePublicApiReady(store);
        const api = globalThis.VectFox;

        const before = api.getSettingsSnapshot();
        store.eventbase_ghost_batch_size = 10;
        delete store.summarizer_injection_max_chars;
        const after = api.getSettingsSnapshot();

        expect(before).toEqual({
            ok: true,
            settings: {
                enabled: true, ghostingEnabled: true, ghostingKeepRecent: 4, ghostingBatchSize: 6, summarizerInjectionEnabled: true,
                summarizerInjectionCount: 15, summarizerInjectionFullDetail: false, summarizerInjectionMaxChars: 10000,
                autoSyncWindowTurns: 1, autoSyncSettleLag: true, requestMarkEnabled: false, writeQuestionsSuppressed: false,
            },
        });
        expect(after.settings).toMatchObject({ ghostingBatchSize: 10, summarizerInjectionMaxChars: null });
        expect(before.settings.ghostingBatchSize).toBe(6);
        expect(Object.isFrozen(before) && Object.isFrozen(before.settings)).toBe(true);
        expect(() => { before.settings.ghostingEnabled = false; }).toThrow(TypeError);
    });

    it('getSettingsSnapshot reads VectFox\'s switch as its gate does: on unless set to false', async () => {
        const { publishPublicApi, announcePublicApiReady } = await loadPublicApi();
        publishPublicApi();
        const store = settingsStore();
        await announcePublicApiReady(store);
        const api = globalThis.VectFox;

        delete store.enabled;
        const unset = api.getSettingsSnapshot().settings.enabled;
        store.enabled = false;
        const off = api.getSettingsSnapshot().settings.enabled;

        expect([unset, off]).toEqual([true, false]);
    });

    it('getSettingsSnapshot reads the mark\'s switch as the marker does, on only when set to true, and a write to it changes nothing', async () => {
        const { publishPublicApi, announcePublicApiReady, markOwnRequestWhenSwitchedOn } = await loadPublicApi();
        publishPublicApi();
        const store = settingsStore();
        await announcePublicApiReady(store);
        const api = globalThis.VectFox;

        const readings = [];
        for (const value of [undefined, false, 'true', 1, true]) {
            if (value === undefined) delete store.own_request_mark_enabled;
            else store.own_request_mark_enabled = value;
            const signal = new AbortController().signal;
            markOwnRequestWhenSwitchedOn(signal, 'eventbase');
            readings.push([api.getSettingsSnapshot().settings.requestMarkEnabled, Object.hasOwn(signal, Symbol.for('vectfox.internal-request'))]);
        }
        expect(readings).toEqual([[false, false], [false, false], [false, false], [false, false], [true, true]]);

        const { settings } = api.getSettingsSnapshot();
        expect(() => { settings.requestMarkEnabled = false; }).toThrow(TypeError);
        expect(store.own_request_mark_enabled).toBe(true);
        expect(api.getSettingsSnapshot().settings.requestMarkEnabled).toBe(true);
    });

    it('the snapshot holds no key or key ID, and only plain values', async () => {
        const { publishPublicApi, announcePublicApiReady } = await loadPublicApi();
        const { PUBLIC_SETTINGS } = await import('../src/features/public-api/public-api-core.js');
        publishPublicApi();
        await announcePublicApiReady(settingsStore());

        const { settings } = globalThis.VectFox.getSettingsSnapshot();
        const written = JSON.stringify(settings);

        expect(Object.entries(PUBLIC_SETTINGS).filter(([name, key]) => /key|secret|token|password|profile/i.test(`${name} ${key}`))).toEqual([]);
        expect(written).not.toMatch(/made-up|sk-or|profile-lantern/);
        expect(Object.values(settings).every(value => value === null || ['boolean', 'number'].includes(typeof value))).toBe(true);
    });
});

/** An event as EventBase's feed gives one, made up. */
function feedEvent(eventId, changeNumber, windowStart = 4) {
    return {
        event_id: eventId,
        summary: `Mara finds a brass key under the pier (${eventId})`,
        cause: 'A storm broke the pier lamps',
        result: 'Tobin keeps the key',
        characters: ['Mara', 'Tobin'],
        locations: ['Saltmarsh harbor'],
        importance: 6,
        DateTime: '1802-04-11T21:00:00.000Z',
        scene_time: 'the night the lighthouse went dark',
        source_window_start: windowStart,
        source_window_end: windowStart + 1,
        change_number: changeNumber,
    };
}

/** That event by the public names listEvents gives it. */
function publicEvent(event) {
    return {
        eventId: event.event_id,
        summary: event.summary,
        cause: event.cause,
        result: event.result,
        characters: event.characters,
        locations: event.locations,
        importance: event.importance,
        storyTime: event.DateTime,
        sceneTime: event.scene_time,
        windowStart: event.source_window_start,
        windowEnd: event.source_window_end,
        cursor: event.change_number,
    };
}

/** What the feed answers for a read. */
const feedPage = parts => ({ supported: true, schemaVersion: 1.3, events: [], removedEventIds: [], emptied: false, cursor: 0, hasMore: false, ...parts });

/** The object published and ready, with the settings store it answers from. */
async function readyPublicApi() {
    const loaded = await loadPublicApi();
    loaded.publishPublicApi();
    const store = settingsStore();
    await loaded.announcePublicApiReady(store);
    return { ...loaded, api: globalThis.VectFox, store };
}

describe('the eventBase group: EventBase\'s feed (R2, §5.3)', () => {
    it('answers not-ready until VectFox is ready, frozen, and reads nothing', async () => {
        const { publishPublicApi } = await loadPublicApi();
        publishPublicApi();
        host.inUse = { chatId: HARBOR_UUID, collectionId: HARBOR_EVENTS };

        const answer = await globalThis.VectFox.eventBase.listEvents();

        expect(answer).toEqual({ ok: false, reason: 'not-ready' });
        expect(Object.isFrozen(answer)).toBe(true);
        expect(host.feedAskedWith).toEqual([]);
    });

    it('rejects with a TypeError a request that cannot be right, ready or not, and reads nothing', async () => {
        const { publishPublicApi, announcePublicApiReady } = await loadPublicApi();
        publishPublicApi();
        const { listEvents } = globalThis.VectFox.eventBase;
        const wrong = [
            'harbor', null, [], { after: -1 }, { after: 1.5 }, { after: '3' }, { collectionId: HARBOR_LORE }, { collectionId: 42 },
            { chatId: '' }, { chatId: 7 },
        ];

        for (const request of wrong) await expect(listEvents(request), JSON.stringify(request)).rejects.toThrow(TypeError);
        await announcePublicApiReady(settingsStore());
        for (const request of wrong) await expect(listEvents(request), JSON.stringify(request)).rejects.toThrow(TypeError);
        expect(host.feedAskedWith).toEqual([]);
    });

    it('reads the collection the open chat uses, every event with no after, by public names, frozen throughout', async () => {
        const { api, store } = await readyPublicApi();
        host.inUse = { chatId: HARBOR_UUID, collectionId: HARBOR_EVENTS };
        const pier = feedEvent('eb-pier', 0, 0);
        const ferry = feedEvent('eb-ferry', 5);
        host.feed = feedPage({ events: [pier, ferry], cursor: 7 });

        const answer = await api.eventBase.listEvents();

        expect(host.feedAskedWith).toEqual([{ settings: store, read: { collectionId: HARBOR_EVENTS, after: null } }]);
        expect(answer).toEqual({
            ok: true, schemaVersion: '1.3', collectionId: HARBOR_EVENTS, events: [publicEvent(pier), publicEvent(ferry)],
            removedEventIds: [], emptied: false, cursor: 7, hasMore: false,
        });
        expect([answer, answer.events, answer.removedEventIds, ...answer.events].every(Object.isFrozen)).toBe(true);
        expect(answer.events.every(event => Object.isFrozen(event.characters) && Object.isFrozen(event.locations))).toBe(true);
        expect(answer.events[0].characters).not.toBe(pier.characters);
    });

    it('reads after a number: the events written since, the removals and the cursor to read on from', async () => {
        const { api } = await readyPublicApi();
        host.inUse = { chatId: HARBOR_UUID, collectionId: HARBOR_EVENTS };
        const storm = feedEvent('eb-storm', 9);
        host.feed = feedPage({ events: [storm], removedEventIds: ['eb-pier'], cursor: 10, hasMore: true });

        const answer = await api.eventBase.listEvents({ after: 7 });

        expect(host.feedAskedWith[0].read).toEqual({ collectionId: HARBOR_EVENTS, after: 7 });
        expect(answer).toMatchObject({ ok: true, events: [publicEvent(storm)], removedEventIds: ['eb-pier'], emptied: false, cursor: 10, hasMore: true });
    });

    it('says a collection emptied since was emptied, with only what was written after', async () => {
        const { api } = await readyPublicApi();
        host.inUse = { chatId: HARBOR_UUID, collectionId: HARBOR_EVENTS };
        const restored = feedEvent('eb-restored', 12);
        host.feed = feedPage({ events: [restored], emptied: true, cursor: 12 });

        const answer = await api.eventBase.listEvents({ after: 9 });

        expect(answer).toMatchObject({ ok: true, emptied: true, events: [publicEvent(restored)], cursor: 12 });
    });

    it('reads a collection named, with no chat open, and refuses one that is not the chat named', async () => {
        const { api } = await readyPublicApi();
        host.feed = feedPage({ cursor: 3 });

        const named = await api.eventBase.listEvents({ collectionId: HARBOR_ARCHIVE, after: 0 });
        const ofItsChat = await api.eventBase.listEvents({ chatId: ARCHIVE_UUID, collectionId: HARBOR_ARCHIVE });
        const ofAnotherChat = await api.eventBase.listEvents({ chatId: HARBOR_UUID, collectionId: HARBOR_ARCHIVE });

        expect(named).toMatchObject({ ok: true, collectionId: HARBOR_ARCHIVE, cursor: 3 });
        expect(ofItsChat).toMatchObject({ ok: true, collectionId: HARBOR_ARCHIVE });
        expect(ofAnotherChat).toEqual({ ok: false, reason: 'no-collection' });
        expect(host.feedAskedWith.map(({ read }) => read)).toEqual([
            { collectionId: HARBOR_ARCHIVE, after: 0 },
            { collectionId: HARBOR_ARCHIVE, after: null },
        ]);
        expect(host.inUseAskedWith).toEqual([]);
    });

    it('with no collection named: no-chat with none open or another open than the chat named, no-collection with none in use', async () => {
        const { api } = await readyPublicApi();
        host.feed = feedPage({ cursor: 4 });

        const noneOpen = await api.eventBase.listEvents();
        host.inUse = { chatId: HARBOR_UUID, collectionId: HARBOR_EVENTS };
        const anotherOpen = await api.eventBase.listEvents({ chatId: ARCHIVE_UUID });
        const thisOneOpen = await api.eventBase.listEvents({ chatId: HARBOR_UUID });
        host.inUse = { chatId: HARBOR_UUID, collectionId: null };
        const noneInUse = await api.eventBase.listEvents({ chatId: HARBOR_UUID });

        expect([noneOpen, anotherOpen, noneInUse]).toEqual([
            { ok: false, reason: 'no-chat' }, { ok: false, reason: 'no-chat' }, { ok: false, reason: 'no-collection' },
        ]);
        expect(thisOneOpen).toMatchObject({ ok: true, collectionId: HARBOR_EVENTS });
        expect(host.feedAskedWith).toHaveLength(1);
    });

    it('answers backend-unsupported for a backend without change numbers and read-failed for a read that failed, each said in the console', async () => {
        const { api, log } = await readyPublicApi();
        host.inUse = { chatId: HARBOR_UUID, collectionId: HARBOR_EVENTS };

        host.feed = { supported: false, reason: 'Change numbers are kept on Qdrant only, and StandardBackend keeps none.' };
        const unsupported = await api.eventBase.listEvents();
        host.feedError = new Error('Qdrant not initialized');
        const failed = await api.eventBase.listEvents({ after: 3 });

        expect(unsupported).toEqual({ ok: false, reason: 'backend-unsupported' });
        expect(failed).toEqual({ ok: false, reason: 'read-failed' });
        expect([unsupported, failed].every(Object.isFrozen)).toBe(true);
        expect(log.verbose).toHaveBeenCalledWith(expect.stringContaining('StandardBackend keeps none'));
        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining(HARBOR_EVENTS), host.feedError);
    });

    it('reads the chat\'s other collection once a lock moves it there, which vectfox_eventbase_collection_changed announces', async () => {
        const { api, announceCollectionInUseChanged } = await readyPublicApi();
        host.inUse = { chatId: HARBOR_UUID, collectionId: HARBOR_EVENTS };
        host.feed = feedPage({ cursor: 2 });
        const reads = [];
        api.on('vectfox_eventbase_collection_changed', () => { reads.push(api.eventBase.listEvents()); });

        host.inUse = { chatId: HARBOR_UUID, collectionId: HARBOR_LATER_EVENTS };
        announceCollectionInUseChanged(host.inUse);
        const [answer] = await Promise.all(reads);

        expect(answer).toMatchObject({ ok: true, collectionId: HARBOR_LATER_EVENTS });
        expect(host.feedAskedWith.map(({ read }) => read.collectionId)).toEqual([HARBOR_LATER_EVENTS]);
    });
});

describe('the eventBase group: the open chat\'s collections (§3.3 of the writes plan)', () => {
    const harbor = { registryKey: `qdrant:${HARBOR_EVENTS}`, collectionId: HARBOR_EVENTS, backend: 'qdrant', name: 'Harbor', isLockedHere: false, isPaused: false, isAutoSyncOn: true };
    const harborLater = { ...harbor, registryKey: `qdrant:${HARBOR_LATER_EVENTS}`, collectionId: HARBOR_LATER_EVENTS, name: 'Harbor, later', isLockedHere: true };

    it('lists the open chat\'s own collections, each by its ID and name, with whether the chat uses it, frozen', async () => {
        const { api, store } = await readyPublicApi();
        host.inUse = { chatId: HARBOR_UUID, collectionId: HARBOR_LATER_EVENTS };
        host.ownCollections = [harbor, harborLater];

        const answer = api.eventBase.listCollections();
        const ofThisChat = api.eventBase.listCollections({ chatId: HARBOR_UUID });

        expect(answer).toEqual({
            ok: true,
            chatId: HARBOR_UUID,
            collections: [
                { collectionId: HARBOR_EVENTS, name: 'Harbor', isInUse: false },
                { collectionId: HARBOR_LATER_EVENTS, name: 'Harbor, later', isInUse: true },
            ],
        });
        expect(ofThisChat).toEqual(answer);
        expect([answer, answer.collections, ...answer.collections].every(Object.isFrozen)).toBe(true);
        expect(host.ownCollectionsAskedWith.every(settings => settings === store)).toBe(true);
    });

    it('answers not-ready until VectFox is ready, and no-chat with none open or another chat named', async () => {
        const { publishPublicApi, announcePublicApiReady } = await loadPublicApi();
        publishPublicApi();
        host.inUse = { chatId: HARBOR_UUID, collectionId: HARBOR_EVENTS };
        const notReady = globalThis.VectFox.eventBase.listCollections();
        await announcePublicApiReady(settingsStore());
        const anotherChat = globalThis.VectFox.eventBase.listCollections({ chatId: ARCHIVE_UUID });
        host.inUse = { chatId: null, collectionId: null };
        const noneOpen = globalThis.VectFox.eventBase.listCollections();

        expect([notReady, anotherChat, noneOpen]).toEqual([
            { ok: false, reason: 'not-ready' }, { ok: false, reason: 'no-chat' }, { ok: false, reason: 'no-chat' },
        ]);
        expect(host.ownCollectionsAskedWith).toEqual([]);
    });

    it('throws a TypeError for a request that cannot be right', async () => {
        const { api } = await readyPublicApi();
        for (const request of ['harbor', null, [], { chatId: '' }, { chatId: 7 }]) {
            expect(() => api.eventBase.listCollections(request), JSON.stringify(request)).toThrow(TypeError);
        }
    });
});

describe('the eventBase group: the search a reply runs (§3.1 of slash-commands.md)', () => {
    const found = parts => ({ injectionText: '<VectFoxMemory>\nMara finds a brass key\n</VectFoxMemory>', events: [], searchedCollectionCount: 1, failureMessage: '', ...parts });

    it('gives the text a reply would inject for the text given, and its events by their public names, frozen', async () => {
        const { api, store } = await readyPublicApi();
        store.vector_backend = 'qdrant';
        host.inUse = { chatId: HARBOR_UUID, collectionId: HARBOR_EVENTS };
        const pier = feedEvent('eb-pier', 7);
        host.found = found({ events: [pier] });

        const answer = await api.eventBase.search({ text: 'who holds the key', chatId: HARBOR_UUID });

        expect(answer).toEqual({ ok: true, chatId: HARBOR_UUID, injectionText: host.found.injectionText, events: [publicEvent(pier)] });
        expect([answer, answer.events, ...answer.events, answer.events[0].characters].every(Object.isFrozen)).toBe(true);
        expect(host.searches).toEqual([{ settings: store, request: { text: 'who holds the key' } }]);
    });

    it('searches with what a reply would when given no text, and answers an empty text when nothing was found', async () => {
        const { api, store } = await readyPublicApi();
        store.vector_backend = 'qdrant';
        host.inUse = { chatId: HARBOR_UUID, collectionId: HARBOR_EVENTS };
        host.found = found({ injectionText: '' });

        expect(await api.eventBase.search()).toEqual({ ok: true, chatId: HARBOR_UUID, injectionText: '', events: [] });
        expect(await api.eventBase.search({ text: null })).toEqual({ ok: true, chatId: HARBOR_UUID, injectionText: '', events: [] });
        host.found = found({ injectionText: '', searchedCollectionCount: null });
        expect((await api.eventBase.search()).ok).toBe(true);
        expect(host.searches.map(({ request }) => request)).toEqual([{ text: '' }, { text: '' }, { text: '' }]);
    });

    it('answers not-ready, no-chat, backend-unsupported off Qdrant, no-collection with none to search and read-failed for a search that failed', async () => {
        const { publishPublicApi, announcePublicApiReady } = await loadPublicApi();
        publishPublicApi();
        const store = settingsStore();
        host.inUse = { chatId: HARBOR_UUID, collectionId: HARBOR_EVENTS };
        host.found = found();
        const answers = [await globalThis.VectFox.eventBase.search()];
        await announcePublicApiReady(store);
        answers.push(await globalThis.VectFox.eventBase.search());
        store.vector_backend = 'qdrant';
        answers.push(await globalThis.VectFox.eventBase.search({ chatId: ARCHIVE_UUID }));
        host.inUse = { chatId: null, collectionId: null };
        answers.push(await globalThis.VectFox.eventBase.search());
        expect(host.searches).toEqual([]);
        host.inUse = { chatId: HARBOR_UUID, collectionId: null };
        host.found = found({ searchedCollectionCount: 0, injectionText: '' });
        answers.push(await globalThis.VectFox.eventBase.search());
        host.found = found({ failureMessage: "Query embedding via 'openrouter' failed: 500" });
        answers.push(await globalThis.VectFox.eventBase.search());
        host.searchError = new Error('Qdrant is down');
        answers.push(await globalThis.VectFox.eventBase.search());

        expect(answers.map(answer => answer.reason)).toEqual(['not-ready', 'backend-unsupported', 'no-chat', 'no-chat', 'no-collection', 'read-failed', 'read-failed']);
        expect(answers.every(answer => answer.ok === false && Object.isFrozen(answer))).toBe(true);
    });

    it('rejects with a TypeError a request that cannot be right', async () => {
        const { api, store } = await readyPublicApi();
        store.vector_backend = 'qdrant';
        host.inUse = { chatId: HARBOR_UUID, collectionId: HARBOR_EVENTS };
        host.found = found();
        for (const request of ['harbor', null, [], { text: 7 }, { text: ['key'] }, { chatId: '' }, { chatId: 7 }]) {
            await expect(api.eventBase.search(request), JSON.stringify(request)).rejects.toThrow(TypeError);
        }
        expect(host.searches).toEqual([]);
    });
});

/** The object published and ready on Qdrant, where EventBase's events can be written. */
async function writableApi() {
    const ready = await readyPublicApi();
    ready.store.vector_backend = 'qdrant';
    return ready;
}

/** An edit of the pier event by the Lore Organizer, with the parts given in place of its own. */
const pierEdit = parts => ({
    owner: 'Lore Organizer', collectionId: HARBOR_EVENTS, eventId: 'eb-pier', changes: { summary: 'Mara finds a silver key under the pier' }, ...parts,
});

/** An event as EventBase's route reads it by its ID. */
const storedEvent = (hash, summary) => ({ hash, summary, metadata: { event_id: `eb-${hash}`, source_window_start: hash } });

/** Let every question that can open do so. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

describe('the eventBase group: an event\'s edit (§4.3 of the writes plan)', () => {
    it('asks the eventbase question once for an extension, then writes each edit by stored names through EventBase\'s route', async () => {
        const { api, log } = await writableApi();
        host.storedEvents = { 'eb-pier': storedEvent(1, 'Mara finds a brass key under the pier') };

        const first = await api.eventBase.updateEvent(pierEdit({
            changes: { summary: ' Mara finds a silver key under the pier ', storyTime: '1802-04-12T06:00:00Z', characters: [' Mara ', 'Tobin', 'Mara', ''] },
        }));
        const second = await api.eventBase.updateEvent(pierEdit({ changes: { importance: 8, sceneTime: 'dawn after the storm', cause: '', result: 'Tobin keeps the key', locations: ['Saltmarsh harbor'] } }));

        expect([first, second]).toEqual([{ ok: true }, { ok: true }]);
        expect([first, second].every(Object.isFrozen)).toBe(true);
        expect(host.questions.map(question => question.text)).toEqual([[
            'Lore Organizer wants to change your EventBase events.',
            'It can change them until you reload SillyTavern.',
            'Allow lets it. Deny refuses this change and the next ones.',
        ]]);
        expect(host.questions[0].options).toEqual({ okButton: 'Allow', cancelButton: 'Deny', isDestructive: true });
        expect(host.fieldWrites).toEqual([
            { collectionId: HARBOR_EVENTS, eventId: 'eb-pier', fields: { summary: 'Mara finds a silver key under the pier', DateTime: '1802-04-12T06:00:00.000Z', characters: ['Mara', 'Tobin'] } },
            { collectionId: HARBOR_EVENTS, eventId: 'eb-pier', fields: { importance: 8, scene_time: 'dawn after the storm', cause: '', result: 'Tobin keeps the key', locations: ['Saltmarsh harbor'] } },
        ]);
        expect(log.lifecycle).toHaveBeenCalledWith(`VectFox public API: Lore Organizer changed importance, sceneTime, cause, result, locations of event eb-pier in ${HARBOR_EVENTS}`);
    });

    it('clears a story time given as null', async () => {
        const { api } = await writableApi();
        host.storedEvents = { 'eb-pier': storedEvent(1, 'Mara finds a brass key under the pier') };

        expect(await api.eventBase.updateEvent(pierEdit({ changes: { storyTime: null } }))).toEqual({ ok: true });
        expect(host.fieldWrites[0].fields).toEqual({ DateTime: null });
    });

    it('answers declined after Deny, writing nothing, with no question for that extension\'s later edits, while another one is asked its own', async () => {
        const { api } = await writableApi();
        host.storedEvents = { 'eb-pier': storedEvent(1, 'Mara finds a brass key under the pier') };
        host.answer = false;

        const denied = await api.eventBase.updateEvent(pierEdit());
        const deniedAgain = await api.eventBase.updateEvent(pierEdit({ changes: { importance: 3 } }));
        host.answer = true;
        const sorter = await api.eventBase.updateEvent(pierEdit({ owner: 'Tide Sorter' }));

        expect([denied, deniedAgain, sorter]).toEqual([{ ok: false, reason: 'declined' }, { ok: false, reason: 'declined' }, { ok: true }]);
        expect(host.questions.map(question => question.text[0])).toEqual([
            'Lore Organizer wants to change your EventBase events.', 'Tide Sorter wants to change your EventBase events.',
        ]);
        expect(host.fieldWrites.map(write => write.eventId)).toEqual(['eb-pier']);
    });

    it('waits as long as the question stays open, and opens the next extension\'s question once it closes', async () => {
        const { api } = await writableApi();
        host.storedEvents = { 'eb-pier': storedEvent(1, 'Mara finds a brass key under the pier') };
        host.answer = null;

        const organizer = api.eventBase.updateEvent(pierEdit());
        const sorter = api.eventBase.updateEvent(pierEdit({ owner: 'Tide Sorter' }));
        await settle();
        expect(host.questions).toHaveLength(1);
        expect(host.fieldWrites).toEqual([]);

        host.questions[0].answer(true);
        expect(await organizer).toEqual({ ok: true });
        await settle();
        expect(host.questions.map(question => question.text[0])).toEqual([
            'Lore Organizer wants to change your EventBase events.', 'Tide Sorter wants to change your EventBase events.',
        ]);
        host.questions[1].answer(null);
        expect(await sorter).toEqual({ ok: false, reason: 'declined' });
    });

    it('rejects with a TypeError an edit that cannot be right, ready or not, asking and writing nothing', async () => {
        const { publishPublicApi, announcePublicApiReady } = await loadPublicApi();
        publishPublicApi();
        const { updateEvent } = globalThis.VectFox.eventBase;
        const wrong = [
            undefined, 'eb-pier', [], pierEdit({ owner: undefined }), pierEdit({ owner: '  ' }), pierEdit({ collectionId: HARBOR_LORE }),
            pierEdit({ collectionId: undefined }), pierEdit({ eventId: '' }), pierEdit({ eventId: 4 }), pierEdit({ changes: undefined }),
            pierEdit({ changes: {} }), pierEdit({ changes: { story_links: [] } }), pierEdit({ changes: { storyLinks: [] } }),
            pierEdit({ changes: { eventId: 'eb-ferry' } }), pierEdit({ changes: { cursor: 9 } }), pierEdit({ changes: { importance: 11 } }),
            pierEdit({ changes: { importance: 0 } }), pierEdit({ changes: { importance: 2.5 } }), pierEdit({ changes: { importance: '6' } }),
            pierEdit({ changes: { summary: '   ' } }), pierEdit({ changes: { summary: 'Mara finds a key\nTobin keeps it' } }),
            pierEdit({ changes: { cause: 4 } }), pierEdit({ changes: { characters: 'Mara' } }), pierEdit({ changes: { characters: ['Mara', 3] } }),
            pierEdit({ changes: { locations: ['Saltmarsh\nharbor'] } }), pierEdit({ changes: { storyTime: 'the night of the storm' } }),
            pierEdit({ changes: { storyTime: 1802 } }), pierEdit({ changes: { sceneTime: 'dusk'.repeat(26) } }),
        ];

        for (const request of wrong) await expect(updateEvent(request), JSON.stringify(request)).rejects.toThrow(TypeError);
        const store = settingsStore();
        store.vector_backend = 'qdrant';
        await announcePublicApiReady(store);
        for (const request of wrong) await expect(updateEvent(request), JSON.stringify(request)).rejects.toThrow(TypeError);
        await expect(updateEvent(pierEdit({ changes: { story_links: [] } }))).rejects.toThrow("StoryArc's links are not written through it");
        expect(host.questions).toEqual([]);
        expect(host.fieldWrites).toEqual([]);
    });

    it('answers not-ready before VectFox is ready, and backend-unsupported off Qdrant, each with no question', async () => {
        const { publishPublicApi, announcePublicApiReady } = await loadPublicApi();
        publishPublicApi();
        const notReady = await globalThis.VectFox.eventBase.updateEvent(pierEdit());
        await announcePublicApiReady({ ...settingsStore(), vector_backend: 'standard' });
        const offQdrant = await globalThis.VectFox.eventBase.updateEvent(pierEdit());

        expect([notReady, offQdrant]).toEqual([{ ok: false, reason: 'not-ready' }, { ok: false, reason: 'backend-unsupported' }]);
        expect(host.questions).toEqual([]);
        expect(host.fieldWrites).toEqual([]);
    });

    it('answers no-event for an event the collection does not hold, and write-failed for a write that did not get through, saying why', async () => {
        const { api, log } = await writableApi();

        const missing = await api.eventBase.updateEvent(pierEdit());
        host.storedEvents = { 'eb-pier': storedEvent(1, 'Mara finds a brass key under the pier') };
        host.writeError = new Error('[Qdrant] Failed to insert 1 vectors: 500 Internal Server Error');
        const failed = await api.eventBase.updateEvent(pierEdit());

        expect([missing, failed]).toEqual([{ ok: false, reason: 'no-event' }, { ok: false, reason: 'write-failed' }]);
        expect([missing, failed].every(Object.isFrozen)).toBe(true);
        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('Lore Organizer\'s updateEvent of event eb-pier'), host.writeError);
    });
});

/** A delete of events by the Lore Organizer, with the parts given in place of its own. */
const harborDelete = parts => ({ owner: 'Lore Organizer', collectionId: HARBOR_EVENTS, eventIds: ['eb-1'], ...parts });

describe('the eventBase group: an event\'s delete (§4.3 of the writes plan)', () => {
    beforeEach(() => {
        host.storedEvents = Object.fromEntries([1, 2, 3, 4, 5].map(number => [`eb-${number}`, storedEvent(number, `Harbor event ${number}`)]));
    });

    it('asks every time, after the group\'s Allow too, naming the collection, how many go and the first three, then deletes them by their points', async () => {
        const { api, log } = await writableApi();
        await api.eventBase.updateEvent(pierEdit({ eventId: 'eb-1' }));

        const many = await api.eventBase.deleteEvents(harborDelete({ eventIds: ['eb-1', 'eb-2', 'eb-3', 'eb-4', 'eb-5', 'eb-2'] }));
        const one = await api.eventBase.deleteEvents(harborDelete({ eventIds: ['eb-4'] }));

        expect([many, one]).toEqual([{ ok: true }, { ok: true }]);
        expect(host.questions.map(question => question.options.okButton)).toEqual(['Allow', 'Delete', 'Delete']);
        expect(host.questions[1].text).toEqual([
            'Lore Organizer wants to delete 5 events.',
            `Collection: Harbor events (qdrant:${HARBOR_EVENTS})`,
            'Events: Harbor event 1; Harbor event 2; Harbor event 3; and 2 more',
            'Lost: their text and vectors. It cannot be undone.',
            'Delete removes them. Cancel keeps them.',
        ]);
        expect(host.questions[1].options).toEqual({ okButton: 'Delete', cancelButton: 'Cancel', isDestructive: true });
        expect(host.eventReads[0]).toEqual({ collectionId: HARBOR_EVENTS, eventIds: ['eb-1', 'eb-2', 'eb-3', 'eb-4', 'eb-5'] });
        expect(host.deletes[0]).toEqual({
            collectionId: HARBOR_EVENTS,
            points: [1, 2, 3, 4, 5].map(number => ({ hash: number, metadata: { event_id: `eb-${number}`, source_window_start: number } })),
        });
        expect(log.lifecycle).toHaveBeenCalledWith(`VectFox public API: Lore Organizer deleted 5 events from ${HARBOR_EVENTS}`);
    });

    it('declines on Cancel, deleting nothing; and after a Deny of the group, declines with no question', async () => {
        const { api } = await writableApi();
        host.answer = false;

        const cancelled = await api.eventBase.deleteEvents(harborDelete());
        await api.eventBase.updateEvent(pierEdit({ eventId: 'eb-1' }));
        const afterDeny = await api.eventBase.deleteEvents(harborDelete());

        expect([cancelled, afterDeny]).toEqual([{ ok: false, reason: 'declined' }, { ok: false, reason: 'declined' }]);
        expect(host.questions.map(question => question.options.okButton)).toEqual(['Delete', 'Allow']);
        expect(host.deletes).toEqual([]);
    });

    it('answers no-event, asking and deleting nothing, when one event named is not stored', async () => {
        const { api } = await writableApi();

        const answer = await api.eventBase.deleteEvents(harborDelete({ eventIds: ['eb-1', 'eb-gone'] }));

        expect(answer).toEqual({ ok: false, reason: 'no-event' });
        expect(host.questions).toEqual([]);
        expect(host.deletes).toEqual([]);
    });

    it('answers write-failed when the events cannot be read or the delete does not get through, saying why', async () => {
        const { api, log } = await writableApi();

        const readError = new Error('Qdrant not initialized');
        const deleteError = new Error('Qdrant is down');
        host.readError = readError;
        const unread = await api.eventBase.deleteEvents(harborDelete());
        host.readError = null;
        host.writeError = deleteError;
        const undeleted = await api.eventBase.deleteEvents(harborDelete());

        expect([unread, undeleted]).toEqual([{ ok: false, reason: 'write-failed' }, { ok: false, reason: 'write-failed' }]);
        expect(host.questions).toHaveLength(1);
        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('could not read the events'), readError);
        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('nothing was deleted'), deleteError);
    });

    it('rejects with a TypeError a delete that cannot be right, asking and deleting nothing', async () => {
        const { api } = await writableApi();
        const tooMany = Array.from({ length: 101 }, (_, index) => `eb-${index}`);
        const wrong = [
            undefined, harborDelete({ owner: '' }), harborDelete({ collectionId: HARBOR_LORE }), harborDelete({ eventIds: [] }),
            harborDelete({ eventIds: 'eb-1' }), harborDelete({ eventIds: tooMany }), harborDelete({ eventIds: ['eb-1', 7] }),
            harborDelete({ eventIds: [''] }),
        ];

        for (const request of wrong) await expect(api.eventBase.deleteEvents(request), JSON.stringify(request)).rejects.toThrow(TypeError);
        expect(await api.eventBase.deleteEvents(harborDelete({ eventIds: tooMany.slice(0, 100) }))).toEqual({ ok: false, reason: 'no-event' });
        expect(host.questions).toEqual([]);
        expect(host.deletes).toEqual([]);
    });
});

describe('Suppress all warnings (§2.3 of the writes plan)', () => {
    beforeEach(() => {
        host.storedEvents = { 'eb-1': storedEvent(1, 'Harbor event 1') };
    });

    it('lets an edit and a delete through with no question while on, keeps no answer, and the snapshot says so', async () => {
        const { api, store } = await writableApi();
        store.public_api_write_questions_suppressed = true;

        const edited = await api.eventBase.updateEvent(pierEdit({ eventId: 'eb-1' }));
        const deleted = await api.eventBase.deleteEvents(harborDelete());
        const snapshot = api.getSettingsSnapshot();
        store.public_api_write_questions_suppressed = false;
        host.answer = false;
        const askedOnceOff = await api.eventBase.updateEvent(pierEdit({ eventId: 'eb-1' }));

        expect([edited, deleted, askedOnceOff]).toEqual([{ ok: true }, { ok: true }, { ok: false, reason: 'declined' }]);
        expect(snapshot.settings.writeQuestionsSuppressed).toBe(true);
        expect(api.getSettingsSnapshot().settings.writeQuestionsSuppressed).toBe(false);
        expect(host.questions.map(question => question.options.okButton)).toEqual(['Allow']);
    });

    it('reads off for a store that holds anything but true', async () => {
        const { api, store } = await writableApi();
        store.public_api_write_questions_suppressed = 'true';

        await api.eventBase.updateEvent(pierEdit({ eventId: 'eb-1' }));

        expect(api.getSettingsSnapshot().settings.writeQuestionsSuppressed).toBe(false);
        expect(host.questions).toHaveLength(1);
    });

    it('keeps a Deny given before it was turned on', async () => {
        const { api, store } = await writableApi();
        host.answer = false;
        await api.eventBase.updateEvent(pierEdit({ eventId: 'eb-1' }));
        store.public_api_write_questions_suppressed = true;

        const edited = await api.eventBase.updateEvent(pierEdit({ eventId: 'eb-1' }));
        const deleted = await api.eventBase.deleteEvents(harborDelete());

        expect([edited, deleted]).toEqual([{ ok: false, reason: 'declined' }, { ok: false, reason: 'declined' }]);
        expect(host.questions).toHaveLength(1);
        expect(host.fieldWrites).toEqual([]);
        expect(host.deletes).toEqual([]);
    });
});

describe("the PublicAPI page's answers (§2.2 of the writes plan)", () => {
    beforeEach(() => {
        host.storedEvents = { 'eb-1': storedEvent(1, 'Harbor event 1') };
    });

    it('lists each answer as it is kept, denies a group at once with no question, and asks its question again', async () => {
        const { api, askWriteGroupQuestion, denyWriteGroup, listWriteAnswers, onWriteAnswersChange } = await writableApi();
        const told = [];
        const stop = onWriteAnswersChange(() => told.push(listWriteAnswers()[0].groups[0].isAllowed));
        expect(listWriteAnswers()).toEqual([]);

        const allowed = await api.eventBase.updateEvent(pierEdit({ eventId: 'eb-1' }));
        expect(listWriteAnswers()).toEqual([
            { owner: 'Lore Organizer', groups: [{ id: 'eventbase', label: 'EventBase', changes: 'your EventBase events', isAllowed: true }] },
        ]);
        denyWriteGroup('Lore Organizer', 'eventbase');
        const denied = await api.eventBase.updateEvent(pierEdit({ eventId: 'eb-1' }));
        expect(host.questions).toHaveLength(1);
        const askedAgain = await askWriteGroupQuestion('Lore Organizer', 'eventbase');
        const allowedAgain = await api.eventBase.updateEvent(pierEdit({ eventId: 'eb-1' }));

        expect([allowed, denied, askedAgain, allowedAgain]).toEqual([{ ok: true }, { ok: false, reason: 'declined' }, true, { ok: true }]);
        expect(host.questions.map(question => question.text[0])).toEqual([
            'Lore Organizer wants to change your EventBase events.', 'Lore Organizer wants to change your EventBase events.',
        ]);
        expect(host.fieldWrites).toHaveLength(2);
        expect(told).toEqual([true, false, true]);
        stop();
        denyWriteGroup('Lore Organizer', 'eventbase');
        expect(told).toHaveLength(3);
    });

    it('says in the console when a listener throws, and still tells the others', async () => {
        const { denyWriteGroup, log, onWriteAnswersChange } = await writableApi();
        const failure = new Error('the page was taken down');
        let told = 0;
        onWriteAnswersChange(() => { throw failure; });
        onWriteAnswersChange(() => { told += 1; });

        denyWriteGroup('Lore Organizer', 'eventbase');

        expect(told).toBe(1);
        expect(log.warn).toHaveBeenCalledWith("VectFox public API: a listener to the write questions' answers failed:", failure);
    });
});

/** A selection as LoreBase's record keeps it, its entries as uid runs. */
const loreSelection = (id, name, parts = {}) => ({
    id, name, selectedEntries: [], lockedToChatIds: [], lockedToCharacterAvatars: [], ...parts,
});

/** One entry of a book as LoreBase's reader gives it: none of its keys or vectors stored, unless the parts say so. */
const entryState = (uid, comment, parts = {}) => ({
    entry: { uid, comment, content: `${comment} stands by the harbor.` },
    isDecided: true, keys: [], keyState: { status: 'missing' }, vectorState: { status: 'missing' }, isReady: false, ...parts,
});

/** The object published and ready on Qdrant, where LoreBase keeps its keys and vectors. */
async function loreBaseApi() {
    const ready = await readyPublicApi();
    ready.store.vector_backend = 'qdrant';
    return ready;
}

describe('the loreBase group: LoreBase\'s books and entries (§3.1 of the writes plan)', () => {
    const harborBook = {
        bookName: 'Harbor Atlas',
        selections: [
            loreSelection('first', 'Harbor Atlas', { selectedEntries: ['0-2', '7'], lockedToCharacterAvatars: ['Mara.png'] }),
            loreSelection('night', 'Night watch', { selectedEntries: ['3'], lockedToChatIds: ['Mara - 2026-11-20@10h00m00s000ms'] }),
        ],
    };
    const desertBook = { bookName: 'Desert Atlas', selections: [loreSelection('dunes', 'Desert Atlas')] };

    it('lists every book with a record, each selection by its public names with whether the open chat uses it, frozen', async () => {
        const { api } = await loreBaseApi();
        host.loreBooks = [harborBook, desertBook];
        host.selectionsInUse = { 'Harbor Atlas': 'night' };

        const answer = api.loreBase.listBooks();

        const unlocked = { lockedToChatFileNames: [], lockedToCharacterAvatars: [], isInUse: false };
        expect(answer).toEqual({
            ok: true,
            books: [
                {
                    bookName: 'Harbor Atlas',
                    selections: [
                        { ...unlocked, selectionId: 'first', name: 'Harbor Atlas', entryUids: [0, 1, 2, 7], lockedToCharacterAvatars: ['Mara.png'] },
                        { ...unlocked, selectionId: 'night', name: 'Night watch', entryUids: [3], lockedToChatFileNames: ['Mara - 2026-11-20@10h00m00s000ms'], isInUse: true },
                    ],
                },
                { bookName: 'Desert Atlas', selections: [{ ...unlocked, selectionId: 'dunes', name: 'Desert Atlas', entryUids: [] }] },
            ],
        });
        const [first, night] = answer.books[0].selections;
        expect([answer, answer.books, answer.books[0], answer.books[0].selections, first, night, first.entryUids, first.lockedToCharacterAvatars, night.lockedToChatFileNames]
            .every(Object.isFrozen)).toBe(true);
        expect(first.lockedToCharacterAvatars).not.toBe(harborBook.selections[0].lockedToCharacterAvatars);
    });

    it('answers not-ready until VectFox is ready, and backend-unsupported off Qdrant, reading no book', async () => {
        const { publishPublicApi, announcePublicApiReady } = await loadPublicApi();
        publishPublicApi();
        host.loreBooks = [harborBook];
        host.bookStates = { 'Harbor Atlas': [entryState(0, 'Lighthouse')] };
        const readBoth = async () => [globalThis.VectFox.loreBase.listBooks(), await globalThis.VectFox.loreBase.readBook({ bookName: 'Harbor Atlas' })];
        const notReady = await readBoth();
        await announcePublicApiReady(settingsStore());
        const offQdrant = await readBoth();

        expect([...notReady, ...offQdrant]).toEqual([
            { ok: false, reason: 'not-ready' }, { ok: false, reason: 'not-ready' },
            { ok: false, reason: 'backend-unsupported' }, { ok: false, reason: 'backend-unsupported' },
        ]);
        expect([...notReady, ...offQdrant].every(Object.isFrozen)).toBe(true);
        expect(host.bookReads).toEqual([]);
    });

    it('reads every entry of a book, selected or not, by public names: its title, whether LoreBase decides it, its keys and states, frozen', async () => {
        const { api, store } = await loreBaseApi();
        host.bookStates = {
            'Harbor Atlas': [
                entryState(0, '[Places] Lighthouse', {
                    keys: ['lighthouse', 'lamp'], keyState: { status: 'ready', keys: ['lighthouse', 'lamp'] }, vectorState: { status: 'ready' }, isReady: true,
                }),
                entryState(1, 'Tidewardens', { keyState: { status: 'writing' }, vectorState: { status: 'writing' } }),
                entryState(2, 'Tide clock', { keyState: { status: 'failed', detail: 'upstream timeout' }, vectorState: { status: 'other-model' } }),
                entryState(4, '', { isDecided: false, vectorState: { status: 'failed', detail: 'upstream timeout' } }),
                entryState(5, 'Pier', { vectorState: { status: 'unknown' } }),
            ],
        };

        const answer = await api.loreBase.readBook({ bookName: 'Harbor Atlas' });

        const unwritten = { isDecided: true, keys: [], keyState: 'missing', vectorState: 'missing', isReady: false };
        expect(answer).toEqual({
            ok: true,
            bookName: 'Harbor Atlas',
            entries: [
                { uid: 0, title: 'Lighthouse', isDecided: true, keys: ['lighthouse', 'lamp'], keyState: 'ready', vectorState: 'ready', isReady: true },
                { ...unwritten, uid: 1, title: 'Tidewardens', keyState: 'writing', vectorState: 'writing' },
                { ...unwritten, uid: 2, title: 'Tide clock', keyState: 'failed', vectorState: 'other-model' },
                { ...unwritten, uid: 4, title: 'entry 4', isDecided: false, vectorState: 'failed' },
                { ...unwritten, uid: 5, title: 'Pier', vectorState: 'unknown' },
            ],
        });
        expect([answer, answer.entries, ...answer.entries, answer.entries[0].keys].every(Object.isFrozen)).toBe(true);
        expect(host.bookReads).toEqual([{ bookName: 'Harbor Atlas', settings: store }]);
    });

    it('answers no-book for a book SillyTavern lacks, and read-failed for a read that failed or a state with no public name, saying why', async () => {
        const { api, log } = await loreBaseApi();
        const lacking = await api.loreBase.readBook({ bookName: 'Lost Atlas' });
        host.bookStates = { 'Harbor Atlas': [entryState(0, 'Lighthouse', { keyState: { status: 'queued' } })] };
        const unnamed = await api.loreBase.readBook({ bookName: 'Harbor Atlas' });
        host.bookReadError = new Error('Similharity is not answering');
        const failed = await api.loreBase.readBook({ bookName: 'Harbor Atlas' });

        expect([lacking, unnamed, failed]).toEqual([
            { ok: false, reason: 'no-book' }, { ok: false, reason: 'read-failed' }, { ok: false, reason: 'read-failed' },
        ]);
        const said = 'VectFox public API: readBook could not read lorebook "Harbor Atlas", so it answers read-failed:';
        expect(log.warn).toHaveBeenCalledWith(said, expect.objectContaining({ message: expect.stringContaining("'queued'") }));
        expect(log.warn).toHaveBeenCalledWith(said, host.bookReadError);
    });

    it('rejects with a TypeError a read of a book that cannot be right, ready or not, reading no book', async () => {
        const { publishPublicApi } = await loadPublicApi();
        publishPublicApi();
        for (const request of [undefined, null, 'Harbor Atlas', [], {}, { bookName: '' }, { bookName: 7 }]) {
            await expect(globalThis.VectFox.loreBase.readBook(request), JSON.stringify(request)).rejects.toThrow(TypeError);
        }
        expect(host.bookReads).toEqual([]);
    });
});
