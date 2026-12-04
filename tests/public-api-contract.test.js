/**
 * The public API's contract (A3 of InternalProject/Vectfox/plans/executed/vectfox-public-api.md): every name another extension
 * reads, pinned in CONTRACT. The test goes red when a member of the `VectFox` object or of one of its groups, an event, a
 * payload field, a capability, a reason, a field of a call's answer, a setting of the snapshot, a field of an EventBase
 * event listEvents or search gives or of a collection listCollections gives, a field of a read's or a write's request, one it may
 * give, one that names an entry, or a change updateEvent takes, a field of a book or selection listBooks gives or of an
 * entry readBook gives, a state an entry's keys or vectors stand in, a field of a character listCharacters gives or of
 * its entry, a state a character stands in, a value an LLM call's report names, a field of a message source or of what
 * it is asked with, how deep story order opens summaries, or the key, place, fields or label of the mark on VectFox's own
 * requests is renamed, removed or added, when `apiVersion` differs from the contract's, and when the developer page
 * (Doc/developers/public-api.md) leaves a name out or names an event VectFox does not emit. A field a request may give is checked
 * with a value it can hold and with one it cannot, so a rename of it goes red as one of a field it needs does. A change
 * to CONTRACT follows the version rule (§4.4, D3): an added name raises apiVersion's minor version; a removed, renamed
 * or changed one raises its major version.
 */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const CONTRACT = Object.freeze({
    apiVersion: '1.6.0',
    // Each member of globalThis.VectFox and what it is.
    members: {
        apiVersion: 'string',
        extensionVersion: 'getter',
        capabilities: 'list',
        isReady: 'method',
        whenReady: 'method',
        on: 'method',
        off: 'method',
        chat: 'group',
        getSettingsSnapshot: 'method',
        eventBase: 'group',
        loreBase: 'group',
        entityLore: 'group',
    },
    // Each group's members.
    groups: {
        chat: { getChatId: 'method', getCollectionInUse: 'method', registerMessageSource: 'method' },
        eventBase: { listEvents: 'method', listCollections: 'method', search: 'method', updateEvent: 'method', deleteEvents: 'method' },
        loreBase: {
            listBooks: 'method', readBook: 'method', setSelection: 'method', setLock: 'method', newSelection: 'method', renameSelection: 'method',
            deleteSelection: 'method', setKeys: 'method', regenerateKeys: 'method', writeMissing: 'method',
        },
        entityLore: { listCharacters: 'method', lock: 'method', allowAgain: 'method', writeNow: 'method', catchUp: 'method', runNow: 'method' },
    },
    capabilities: [
        'events', 'chat', 'settings', 'eventbase.read', 'chat.messageSource', 'eventbase.collections', 'eventbase.write', 'lorebase.read',
        'lorebase.write', 'entitylore.read', 'entitylore.write', 'eventbase.search',
    ],
    // A message source (§5.4): the fields registerMessageSource takes, the fields of what originalsOf is asked with
    // beside the message, and how many summaries deep story order opens.
    messageSource: { registration: ['owner', 'originalsOf'], asked: ['chatMetadata'], maxSummaryDepth: 64 },
    // Why a call answers no (§4.2, and §5 of the writes plan).
    reasons: [
        'not-ready', 'no-chat', 'no-collection', 'backend-unsupported', 'read-failed', 'declined', 'no-event', 'write-failed', 'no-book',
        'busy', 'no-selection', 'no-entry', 'entry-changed', 'last-selection', 'entitylore-blocked', 'no-character',
    ],
    // The fields of each answer: a refusal, and each call's answer of yes.
    answers: {
        refusal: ['ok', 'reason'],
        getChatId: ['ok', 'chatId'],
        getCollectionInUse: ['ok', 'collectionId'],
        getSettingsSnapshot: ['ok', 'settings'],
        listEvents: ['ok', 'schemaVersion', 'collectionId', 'events', 'removedEventIds', 'emptied', 'cursor', 'hasMore'],
        listCollections: ['ok', 'chatId', 'collections'],
        search: ['ok', 'chatId', 'injectionText', 'events'],
        updateEvent: ['ok'],
        deleteEvents: ['ok'],
        listBooks: ['ok', 'books'],
        readBook: ['ok', 'bookName', 'entries'],
        setSelection: ['ok'],
        setLock: ['ok'],
        newSelection: ['ok', 'selectionId', 'name'],
        renameSelection: ['ok'],
        deleteSelection: ['ok'],
        setKeys: ['ok', 'keys'],
        regenerateKeys: ['ok', 'keys'],
        writeMissing: ['ok', 'keysWritten', 'vectorsWritten', 'failed', 'stopped'],
        listCharacters: ['ok', 'chatId', 'bookName', 'isBookMade', 'characters'],
        lock: ['ok'],
        allowAgain: ['ok'],
        writeNow: ['ok', 'written', 'caughtUp', 'rewritten', 'failed'],
        catchUp: ['ok', 'written', 'caughtUp', 'rewritten', 'failed'],
        runNow: ['ok', 'written', 'caughtUp', 'rewritten', 'failed'],
    },
    // The fields of each collection listCollections() gives.
    collectionFields: ['collectionId', 'name', 'isInUse'],
    // The fields of each book listBooks() gives, of each of its selections, and of each entry readBook() gives, with the
    // states an entry's keys and vectors stand in.
    bookFields: ['bookName', 'selections'],
    selectionFields: ['selectionId', 'name', 'entryUids', 'lockedToChatFileNames', 'lockedToCharacterAvatars', 'isInUse'],
    entryFields: ['uid', 'title', 'isDecided', 'keys', 'keyState', 'vectorState', 'isReady'],
    entryStates: {
        keyState: ['ready', 'writing', 'failed', 'missing'],
        vectorState: ['ready', 'writing', 'failed', 'other-model', 'missing', 'unknown'],
    },
    // The fields of each character listCharacters() gives and of its entry, and the states a character stands in.
    characterFields: ['name', 'otherNames', 'eventCount', 'state', 'isLocked', 'entry'],
    characterEntryFields: ['bookName', 'uid'],
    characterStates: [
        'waiting', 'due', 'written', 'catch-up-due', 'rewrite-due', 'edited-by-user', 'deleted-by-user', 'not-named', 'same-as', 'in-lorebook',
        'excluded', 'locked',
    ],
    // The fields of each read's request that takes one, every one needed; and the fields a read's request may give,
    // all that listEvents, listCollections and search take.
    readRequests: { readBook: ['bookName'] },
    readRequestOptions: { listEvents: ['chatId', 'collectionId', 'after'], listCollections: ['chatId'], search: ['text', 'chatId'] },
    // The fields of each write's request, every one needed; the fields a request may give beside them, newSelection's
    // selection to copy and setLock's character in place of its chat; the fields that name an entry, in setSelection's
    // entries; and the changes updateEvent() takes, by their public names.
    writeRequests: {
        updateEvent: ['owner', 'collectionId', 'eventId', 'changes'],
        deleteEvents: ['owner', 'collectionId', 'eventIds'],
        setSelection: ['owner', 'bookName', 'selectionId', 'entries'],
        setLock: ['owner', 'bookName', 'selectionId', 'chatFileName', 'isLocked'],
        newSelection: ['owner', 'bookName'],
        renameSelection: ['owner', 'bookName', 'selectionId', 'name'],
        deleteSelection: ['owner', 'bookName', 'selectionId'],
        setKeys: ['owner', 'bookName', 'uid', 'title', 'keys'],
        regenerateKeys: ['owner', 'bookName', 'uid', 'title'],
        writeMissing: ['owner', 'bookNames'],
        lock: ['owner', 'name', 'isLocked'],
        allowAgain: ['owner', 'name'],
        writeNow: ['owner', 'name'],
        catchUp: ['owner', 'name'],
        runNow: ['owner'],
    },
    writeRequestOptions: { newSelection: ['fromSelectionId'], setLock: ['characterAvatar'] },
    entryNameFields: ['uid', 'title'],
    eventChanges: ['summary', 'cause', 'result', 'characters', 'locations', 'importance', 'storyTime', 'sceneTime'],
    // The settings getSettingsSnapshot() gives, by their public names.
    settings: [
        'enabled', 'ghostingEnabled', 'ghostingKeepRecent', 'ghostingBatchSize', 'summarizerInjectionEnabled',
        'summarizerInjectionCount', 'summarizerInjectionFullDetail', 'summarizerInjectionMaxChars', 'autoSyncWindowTurns',
        'autoSyncSettleLag', 'requestMarkEnabled', 'writeQuestionsSuppressed',
    ],
    // The fields of each EventBase event listEvents() and search() give.
    eventFields: [
        'eventId', 'summary', 'cause', 'result', 'characters', 'locations', 'importance', 'storyTime', 'sceneTime',
        'windowStart', 'windowEnd', 'cursor',
    ],
    // Each event and the fields of its payload.
    events: {
        vectfox_ready: ['apiVersion'],
        vectfox_eventbase_synced: ['chatId', 'collectionId', 'eventsAdded', 'windowsProcessed'],
        vectfox_eventbase_events_deleted: ['chatId', 'collectionId', 'eventIds'],
        vectfox_eventbase_collection_changed: ['chatId', 'collectionId'],
        vectfox_llm_call_finished: ['feature', 'connection', 'profileName', 'provider', 'model', 'durationMs', 'outcome', 'usage'],
        vectfox_lorebase_book_changed: ['bookName'],
        vectfox_entitylore_changed: ['chatId'],
    },
    llmCallUsage: ['promptTokens', 'completionTokens', 'totalTokens', 'cachedTokens'],
    // The values an LLM call's report gives its fields.
    llmCallValues: {
        feature: ['eventbase', 'lorebase', 'storyarc', 'agent'],
        connection: ['profile', 'manual'],
        outcome: ['ok', 'timed-out', 'cancelled', 'failed'],
    },
    // The mark on VectFox's own requests: its Symbol.for key, where a fetch wrapper reads it, the fields of its value,
    // and its label, with the call's feature in place of <feature>.
    ownRequestMark: { key: 'vectfox.internal-request', readFrom: 'init.signal', fields: ['label'], label: 'VectFox <feature>' },
});

const host = vi.hoisted(() => ({
    listeners: {}, chatMetadata: {}, context: {}, inUse: { chatId: null, collectionId: null }, feed: null, feedError: null, found: null,
    ownCollections: [], storedEvents: {}, writeError: null, answer: true, bookStates: {}, bookReadError: null,
    // SillyTavern's settings, where LoreBase keeps each book's record, its lorebook names and its books, and whether
    // LoreBase writes now.
    extensionSettings: { vectfox: {} }, worldNames: [], worldBooks: {}, isLoreBaseWriting: false,
    // The open chat's characters as Entity-Lore's card reads them.
    entityLoreReading: null,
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
            for (const listener of (host.listeners[event] ?? []).slice()) await listener(...args);
        },
    },
    event_types: {},
}));
vi.mock('../src/sillytavern/log.js', () => ({ log: { warn: vi.fn(), error: vi.fn(), lifecycle: vi.fn(), verbose: vi.fn(), trace: vi.fn() } }));
vi.mock('../src/shared/extension-manifest.js', () => ({ loadExtensionManifest: async () => ({ version: '3.6.300' }) }));
// The real collection IDs read a chat's UUID from an ID, and the open chat's from its metadata.
vi.mock('../src/sillytavern/chat.js', () => ({ getContext: () => host.context, getCurrentChatId: () => null, chat_metadata: host.chatMetadata }));
vi.mock('../src/sillytavern/settings.js', () => ({ extension_settings: host.extensionSettings, saveSettingsDebounced: () => {} }));
vi.mock('../src/sillytavern/world-info.js', () => ({ loadWorldInfo: async bookName => host.worldBooks[bookName] ?? null, world_names: host.worldNames }));
vi.mock('../src/features/eventbase/index.js', () => ({
    openChatCollectionInUse: () => host.inUse,
    readEventFeed: async () => {
        if (host.feedError) throw host.feedError;
        return host.feed;
    },
    chatOwnCollections: () => host.ownCollections,
    readEventsById: async (collectionId, eventIds) => eventIds.map(eventId => host.storedEvents[eventId] ?? null),
    writeEventFields: async (collectionId, eventId) => {
        if (host.writeError) throw host.writeError;
        return Object.hasOwn(host.storedEvents, eventId);
    },
    deleteEventPoints: async () => {
        if (host.writeError) throw host.writeError;
    },
    searchEventBaseAsReply: async () => host.found,
}));
vi.mock('../src/features/collections/index.js', () => ({ collectionNameOf: () => 'Lantern events' }));
// SillyTavern's popup, its every question answered with host.answer.
vi.mock('../src/sillytavern/popup.js', () => ({ confirmPopup: async () => host.answer }));
// LoreBase's records, a selection's uids, an entry's title, the keys a write takes and the selection delete's words, as
// LoreBase keeps and reads them; its reader of a book's entries, its keys, vectors and runs stand in.
vi.mock('../src/features/lorebase/index.js', async () => {
    const books = await import('../src/features/lorebase/lorebase-books.js');
    const storageCore = await import('../src/features/lorebase/lorebase-storage-core.js');
    return {
        hasSillyTavernBook: books.hasSillyTavernBook,
        loadBookEntries: books.loadBookEntries,
        loreBookRecords: books.loreBookRecords,
        loreSelectionsOf: books.loreSelectionsOf,
        newLoreSelection: books.newLoreSelection,
        renameLoreSelection: books.renameLoreSelection,
        setLoreBookSelection: books.setLoreBookSelection,
        setLoreSelectionLock: books.setLoreSelectionLock,
        deleteLoreSelectionWithVectors: async (bookName, selectionId) => {
            const { name } = books.getLoreSelection(bookName, selectionId);
            books.deleteLoreSelection(bookName, selectionId);
            return { bookName, selectionName: name };
        },
        selectedUidsOf: (await import('../src/features/lorebase/lorebase-selections-core.js')).selectedUidsOf,
        entryTitle: (await import('../src/features/lorebase/lorebase-splitter.js')).entryTitle,
        editedKeys: (await import('../src/features/lorebase/lorebase-keys-core.js')).editedKeys,
        deleteSelectionLines: (await import('../src/features/lorebase/lorebase-selection-markup.js')).deleteSelectionLines,
        BOTH_KINDS: storageCore.BOTH_KINDS,
        KEYS: storageCore.KEYS,
        kindsLacking: storageCore.kindsLacking,
        missingCountsOf: storageCore.missingCountsOf,
        isLoreBaseBackend: settings => settings?.vector_backend === 'qdrant',
        isLoreBaseWriting: () => host.isLoreBaseWriting,
        selectionScreenBookName: () => null,
        selectionInUseHere: () => null,
        readBookEntryStates: async (bookName) => {
            if (host.bookReadError) throw host.bookReadError;
            return host.bookStates[bookName] ?? null;
        },
        pruneBookVectors: async () => {},
        saveEditedKeys: async () => {},
        regenerateKeys: async () => ({ keys: ['wick', 'lantern'], description: 'The lantern wick; use when the lamp is lit.' }),
        writingProblem: () => null,
        selectedEntriesNotReady: async () => ({ books: [{ bookName: 'Lantern Atlas', keyEntries: [{ uid: 0 }], vectorEntries: [{ uid: 0 }] }], count: 1, unreadBooks: 0 }),
        writeMissing: async () => ({ keysWritten: 1, vectorsWritten: 1, failed: 0, stopped: 0, unreadBooks: 0, chatLock: null }),
    };
});

// Entity-Lore: its states, its rows' buttons and Write now's question are the real ones; its reads, record and runs
// stand in, Run now asking through the asker it is given as the real one does.
vi.mock('../src/features/entity-lore/index.js', async () => {
    const core = await import('../src/features/entity-lore/entity-lore-core.js');
    const ui = await import('../src/features/entity-lore/entity-lore-ui.js');
    const outcome = { text: '1 entry written', isClean: true, written: 1, caughtUp: 0, rewritten: 0, failed: 0, bookProblem: null };
    return {
        ENTITY_LORE_ACTION: ui.ENTITY_LORE_ACTION,
        ENTITY_STATE: core.ENTITY_STATE,
        entityLoreRowActions: ui.entityLoreRowActions,
        isSameName: core.isSameName,
        writeNowQuestion: core.writeNowQuestion,
        entityLoreBlocker: () => null,
        entityLoreProblem: () => null,
        isEntityLoreWriting: () => false,
        readEntityLoreCharacters: async () => structuredClone(host.entityLoreReading),
        lockEntityLoreCharacter: async () => ({ problem: null }),
        allowEntityLoreAgain: async () => ({ problem: null }),
        writeEntityLoreEntryNow: async () => ({ problem: null, outcome }),
        catchUpEntityLoreEntryNow: async () => ({ problem: null, outcome }),
        runEntityLoreNow: async ({ askToRun }) => {
            if (!await askToRun([{ text: 'Write lorebook entries for 1 character?' }], { okButton: 'Write', isCostly: true })) return { problem: null, isDeclined: true };
            return { problem: null, outcome };
        },
    };
});

const LANTERN_UUID = 'cccccccc-3333-4333-8333-cccccccccccc';
const LANTERN_EVENTS = `vf_eventbase_qdrant_wren_lantern_${LANTERN_UUID}`;

/**
 * A value no field a request may give can hold, as each takes a string or, `after`, a whole number of 0 or more: a
 * call given it in one rejects with a TypeError, which shows the call reads that field by its name.
 */
const IMPOSSIBLE_OPTION_VALUE = -1;

/** What every write of the contract's checks names: who writes, and the collection. */
const LAMP_WRITE = Object.freeze({ owner: 'Lantern Keeper', collectionId: LANTERN_EVENTS });

/** A made-up event as EventBase's feed gives one. */
const LANTERN_EVENT = Object.freeze({
    event_id: 'evt-lamp', summary: 'Wren trims the lantern wick', cause: '', result: '', characters: ['Wren'], locations: ['the lighthouse'],
    importance: 4, DateTime: null, scene_time: '', source_window_start: 2, source_window_end: 3, change_number: 8,
});

/** EventBase's feed of the collection, holding that event and one removed. */
const LANTERN_FEED = Object.freeze({
    supported: true, schemaVersion: 1.3, events: [LANTERN_EVENT], removedEventIds: ['evt-wick'], emptied: false, cursor: 8, hasMore: false,
});

/** A made-up lorebook as SillyTavern loads it, and one of its entries as LoreBase's reader gives it. */
const LANTERN_BOOK = Object.freeze({ bookName: 'Lantern Atlas', entries: { 0: { uid: 0, comment: 'Lantern wick', content: 'Wren trims the wick each night.' } } });
const LANTERN_ENTRY_STATE = Object.freeze({
    entry: { uid: 0, comment: 'Lantern wick', content: 'Wren trims the wick each night.' },
    isDecided: true, keys: ['wick'], keyState: { status: 'ready', keys: ['wick'] }, vectorState: { status: 'ready' }, isReady: true,
});

/** What every LoreBase write of the contract's checks names: who writes, and the book. */
const LANTERN_LORE_WRITE = Object.freeze({ owner: 'Lantern Keeper', bookName: LANTERN_BOOK.bookName });

/** A selection of a book's LoreBase record, as LoreBase keeps it. */
const loreSelection = (id, name) => ({ id, name, selectedEntries: ['0'], lockedToChatIds: [], lockedToCharacterAvatars: [] });

/**
 * The made-up lorebooks in SillyTavern and their LoreBase records: the Lantern Atlas with 3 selections, enough for the
 * calls to delete one, and Wick Notes with its only one.
 */
function putLanternBooks() {
    host.worldNames.splice(0, host.worldNames.length, LANTERN_BOOK.bookName, 'Wick Notes');
    host.worldBooks = { [LANTERN_BOOK.bookName]: { entries: LANTERN_BOOK.entries }, 'Wick Notes': { entries: {} } };
    host.extensionSettings.vectfox = {
        lorebase_books: {
            [LANTERN_BOOK.bookName]: { selections: [loreSelection('first', 'Lantern Atlas'), loreSelection('dusk', 'Dusk'), loreSelection('dawn', 'Dawn')] },
            'Wick Notes': { selections: [loreSelection('only', 'Wick Notes')] },
        },
    };
}

/** Each LoreBase write's request with every field it needs, the entry and selections the Lantern Atlas holds. */
const LORE_WRITE_REQUESTS = Object.freeze({
    setSelection: { ...LANTERN_LORE_WRITE, selectionId: 'first', entries: [{ uid: 0, title: 'Lantern wick' }] },
    setLock: { ...LANTERN_LORE_WRITE, selectionId: 'first', chatFileName: 'Wren - 2026-11-28', isLocked: true },
    newSelection: { ...LANTERN_LORE_WRITE },
    renameSelection: { ...LANTERN_LORE_WRITE, selectionId: 'dusk', name: 'Dusk watch' },
    deleteSelection: { ...LANTERN_LORE_WRITE, selectionId: 'dawn' },
    setKeys: { ...LANTERN_LORE_WRITE, uid: 0, title: 'Lantern wick', keys: ['wick'] },
    regenerateKeys: { ...LANTERN_LORE_WRITE, uid: 0, title: 'Lantern wick' },
    writeMissing: { owner: LANTERN_LORE_WRITE.owner, bookNames: [LANTERN_BOOK.bookName] },
});

/** The open chat's characters, as Entity-Lore's card reads them: one in each state the contract's writes take. */
const LANTERN_CHARACTERS = Object.freeze({
    chatId: 'Wren - 2026-11-28', bookName: 'VectFox NPCs - Wren', isBookMade: true, isBookInChat: true,
    states: [
        { name: 'Wren', otherNames: ['the keeper'], eventCount: 14, state: 'due' },
        { name: 'Oren', otherNames: [], eventCount: 30, state: 'written', uid: '2', writtenAtEvents: 12 },
        { name: 'the lamplighter', otherNames: [], eventCount: 12, state: 'not_named' },
    ],
});

/** Each Entity-Lore write's request with every field it needs, the characters the open chat holds. */
const ENTITY_LORE_WRITE_REQUESTS = Object.freeze({
    lock: { owner: 'Lantern Keeper', name: 'Wren', isLocked: true },
    allowAgain: { owner: 'Lantern Keeper', name: 'the lamplighter' },
    writeNow: { owner: 'Lantern Keeper', name: 'Wren' },
    catchUp: { owner: 'Lantern Keeper', name: 'Oren' },
    runNow: { owner: 'Lantern Keeper' },
});

/**
 * A call's answer as a promise, so a call that is not async rejects with its TypeError as an async one does.
 * @param {() => unknown} call
 * @returns {Promise<unknown>}
 */
const answerOf = async call => call();

/** The modules fresh, as a page load gives them, and the object published. */
async function loadPublishedApi() {
    vi.resetModules();
    const publicApi = await import('../src/features/public-api/index.js');
    const core = await import('../src/features/public-api/public-api-core.js');
    const llmCallReport = await import('../src/features/llm-provider/llm-call-report.js');
    publicApi.publishPublicApi();
    return { api: globalThis.VectFox, publicApi, core, llmCallReport };
}

/** What a member of the object or of a group is, in CONTRACT's words. */
function kindOf(owner, name) {
    const descriptor = Object.getOwnPropertyDescriptor(owner, name);
    if (descriptor.get) return 'getter';
    if (typeof descriptor.value === 'function') return 'method';
    if (Array.isArray(descriptor.value)) return 'list';
    if (descriptor.value && typeof descriptor.value === 'object') return 'group';
    return typeof descriptor.value;
}

/** Each member of an object and what it is. */
const kindsOf = owner => Object.fromEntries(Object.getOwnPropertyNames(owner).map(name => [name, kindOf(owner, name)]));

/** The payload each event's listener hears through VectFox.on, as another extension hears it. */
async function heardPayloads(api, publicApi) {
    const heard = {};
    for (const name of Object.keys(CONTRACT.events)) api.on(name, payload => { (heard[name] ??= []).push(payload); });
    await publicApi.announcePublicApiReady({});
    publicApi.announceEventBaseRunEnded({ collectionId: LANTERN_EVENTS, eventsAdded: 3, windowsProcessed: 1 });
    publicApi.announceEventBaseEventsRemoved(LANTERN_EVENTS, ['evt-lamp']);
    publicApi.announceCollectionInUseChanged({ chatId: LANTERN_UUID, collectionId: LANTERN_EVENTS });
    publicApi.announceLlmCallFinished({
        feature: 'eventbase', connection: 'profile', profileName: 'Lantern Luna', provider: 'openrouter', model: 'openai/gpt-6-luna',
        durationMs: 640, outcome: 'ok', usage: { prompt_tokens: 90, completion_tokens: 12, total_tokens: 102, cached_tokens: null },
    });
    publicApi.announceLoreBookChanged(LANTERN_BOOK.bookName);
    publicApi.announceEntityLoreChanged(LANTERN_UUID);
    await new Promise(resolve => setTimeout(resolve, 0));
    return heard;
}

const sorted = names => [...names].sort();

beforeEach(() => {
    host.listeners = {};
    delete host.chatMetadata.integrity;
    host.context = {};
    host.inUse = { chatId: null, collectionId: null };
    host.feed = null;
    host.feedError = null;
    // What a search as a reply finds: the block, holding the made-up event.
    host.found = { injectionText: '<VectFoxMemory>\nWren trims the lantern wick\n</VectFoxMemory>', events: [LANTERN_EVENT], searchedCollectionCount: 1, failureMessage: '' };
    host.ownCollections = [];
    host.storedEvents = {};
    host.writeError = null;
    host.answer = true;
    host.bookStates = {};
    host.bookReadError = null;
    host.isLoreBaseWriting = false;
    host.entityLoreReading = structuredClone(LANTERN_CHARACTERS);
    putLanternBooks();
    delete globalThis.VectFox;
});

afterEach(() => {
    delete globalThis.VectFox;
    vi.clearAllMocks();
});

describe('the contract of the VectFox object', () => {
    it('is at the contract\'s apiVersion', async () => {
        const { api, core } = await loadPublishedApi();
        expect(core.PUBLIC_API_VERSION).toBe(CONTRACT.apiVersion);
        expect(api.apiVersion).toBe(CONTRACT.apiVersion);
    });

    it('has exactly the contract\'s members, each of its kind, and is frozen', async () => {
        const { api } = await loadPublishedApi();
        expect(kindsOf(api)).toEqual(CONTRACT.members);
        expect(Object.isFrozen(api)).toBe(true);
    });

    it('has exactly the contract\'s groups, each with the contract\'s members, frozen', async () => {
        const { api } = await loadPublishedApi();
        for (const [group, members] of Object.entries(CONTRACT.groups)) {
            expect(kindsOf(api[group]), group).toEqual(members);
            expect(Object.isFrozen(api[group]), group).toBe(true);
        }
    });

    it('answers as the contract says: isReady a boolean, whenReady a promise, on its own unsubscribe, off nothing', async () => {
        const { api } = await loadPublishedApi();
        expect(typeof api.isReady()).toBe('boolean');
        expect(api.whenReady()).toBeInstanceOf(Promise);
        const handler = () => {};
        expect(typeof api.on('vectfox_ready', handler)).toBe('function');
        expect(api.off('vectfox_ready', handler)).toBeUndefined();
        expect(api.extensionVersion).toBeNull();
    });

    it('serves exactly the contract\'s capabilities', async () => {
        const { api } = await loadPublishedApi();
        expect(api.capabilities).toEqual(CONTRACT.capabilities);
        expect(Object.isFrozen(api.capabilities)).toBe(true);
    });
});

describe('the contract of the calls', () => {
    it('answers no with exactly the contract\'s reasons', async () => {
        const { core } = await loadPublishedApi();
        expect(sorted(Object.values(core.PUBLIC_API_REASONS))).toEqual(sorted(CONTRACT.reasons));
    });

    it('answers each call with exactly the contract\'s fields, frozen, the snapshot with exactly its settings, and an event, a collection, a book, a selection and an entry with exactly theirs', async () => {
        const { api, publicApi } = await loadPublishedApi();
        const calls = {
            getChatId: () => api.chat.getChatId(),
            getCollectionInUse: () => api.chat.getCollectionInUse(),
            getSettingsSnapshot: () => api.getSettingsSnapshot(),
            listEvents: () => api.eventBase.listEvents(),
            listCollections: () => api.eventBase.listCollections(),
            search: () => api.eventBase.search({ text: 'who trims the wick' }),
            updateEvent: () => api.eventBase.updateEvent({ ...LAMP_WRITE, eventId: 'evt-lamp', changes: { importance: 5 } }),
            deleteEvents: () => api.eventBase.deleteEvents({ ...LAMP_WRITE, eventIds: ['evt-lamp'] }),
            listBooks: () => api.loreBase.listBooks(),
            readBook: () => api.loreBase.readBook({ bookName: LANTERN_BOOK.bookName }),
            ...Object.fromEntries(Object.entries(LORE_WRITE_REQUESTS).map(([name, request]) => [name, () => api.loreBase[name](request)])),
            listCharacters: () => api.entityLore.listCharacters(),
            ...Object.fromEntries(Object.entries(ENTITY_LORE_WRITE_REQUESTS).map(([name, request]) => [name, () => api.entityLore[name](request)])),
        };
        const refusals = await Promise.all(Object.values(calls).map(call => call()));
        const store = { enabled: true };
        await publicApi.announcePublicApiReady(store);
        const refusedWithNoChat = [calls.getChatId(), calls.getCollectionInUse(), await calls.listEvents(), calls.listCollections(), await calls.search()];
        host.chatMetadata.integrity = LANTERN_UUID;
        host.inUse = { chatId: LANTERN_UUID, collectionId: null };
        refusals.push(calls.getCollectionInUse(), ...refusedWithNoChat);
        host.inUse = { chatId: LANTERN_UUID, collectionId: LANTERN_EVENTS };
        host.feed = { supported: false, reason: 'Change numbers are kept on Qdrant only.' };
        refusals.push(await calls.listEvents());
        host.feedError = new Error('Qdrant not initialized');
        refusals.push(await calls.listEvents());
        host.feedError = null;
        host.feed = LANTERN_FEED;
        refusals.push(await calls.updateEvent(), calls.listBooks(), await calls.readBook());
        store.vector_backend = 'qdrant';
        refusals.push(await calls.readBook());
        host.bookStates = { [LANTERN_BOOK.bookName]: [LANTERN_ENTRY_STATE] };
        // LoreBase's writes, each refused before its question: a selection, an entry and a book's last selection it
        // lacks, an entry its uid no longer holds as named, and LoreBase writing.
        refusals.push(
            await api.loreBase.setLock({ ...LORE_WRITE_REQUESTS.setLock, selectionId: 'gone' }),
            await api.loreBase.setKeys({ ...LORE_WRITE_REQUESTS.setKeys, uid: 7 }),
            await api.loreBase.setKeys({ ...LORE_WRITE_REQUESTS.setKeys, title: 'Lantern glass' }),
            await api.loreBase.deleteSelection({ ...LANTERN_LORE_WRITE, bookName: 'Wick Notes', selectionId: 'only' }),
        );
        host.isLoreBaseWriting = true;
        refusals.push(await calls.writeMissing());
        host.isLoreBaseWriting = false;
        // Entity-Lore's writes, each refused before its question: a name the chat counts no character of, and a
        // character whose row offers no such button.
        refusals.push(
            await api.entityLore.lock({ ...ENTITY_LORE_WRITE_REQUESTS.lock, name: 'Nobody' }),
            await api.entityLore.catchUp({ ...ENTITY_LORE_WRITE_REQUESTS.catchUp, name: 'Wren' }),
        );
        refusals.push(await calls.deleteEvents());
        host.storedEvents = { 'evt-lamp': { hash: 8, summary: LANTERN_EVENT.summary, metadata: { event_id: 'evt-lamp' } } };
        host.answer = false;
        refusals.push(await calls.deleteEvents());
        host.answer = true;
        host.writeError = new Error('Qdrant is down');
        refusals.push(await calls.updateEvent());
        host.writeError = null;
        host.ownCollections = [{ registryKey: `qdrant:${LANTERN_EVENTS}`, collectionId: LANTERN_EVENTS, backend: 'qdrant', name: 'Lantern', isLockedHere: true, isPaused: false, isAutoSyncOn: true }];

        for (const refusal of refusals) {
            expect(sorted(Object.keys(refusal))).toEqual(sorted(CONTRACT.answers.refusal));
            expect(CONTRACT.reasons).toContain(refusal.reason);
            expect(Object.isFrozen(refusal)).toBe(true);
        }
        expect(sorted(new Set(refusals.map(refusal => refusal.reason)))).toEqual(sorted(CONTRACT.reasons));
        for (const [name, call] of Object.entries(calls)) {
            const answer = await call();
            expect(answer.ok, name).toBe(true);
            expect(sorted(Object.keys(answer)), name).toEqual(sorted(CONTRACT.answers[name]));
            expect(Object.isFrozen(answer), name).toBe(true);
        }
        expect(sorted(Object.keys(calls.getSettingsSnapshot().settings))).toEqual(sorted(CONTRACT.settings));
        const [event] = (await calls.listEvents()).events;
        expect(sorted(Object.keys(event))).toEqual(sorted(CONTRACT.eventFields));
        expect(Object.isFrozen(event)).toBe(true);
        const [foundEvent] = (await calls.search()).events;
        expect(sorted(Object.keys(foundEvent))).toEqual(sorted(CONTRACT.eventFields));
        expect(Object.isFrozen(foundEvent)).toBe(true);
        const [collection] = calls.listCollections().collections;
        expect(sorted(Object.keys(collection))).toEqual(sorted(CONTRACT.collectionFields));
        expect(Object.isFrozen(collection)).toBe(true);
        const [book] = calls.listBooks().books;
        const [entry] = (await calls.readBook()).entries;
        const [, character] = (await calls.listCharacters()).characters;
        for (const [name, given, fields] of [
            ['book', book, CONTRACT.bookFields], ['selection', book.selections[0], CONTRACT.selectionFields], ['entry', entry, CONTRACT.entryFields],
            ['character', character, CONTRACT.characterFields], ["character's entry", character.entry, CONTRACT.characterEntryFields],
        ]) {
            expect(sorted(Object.keys(given)), name).toEqual(sorted(fields));
            expect(Object.isFrozen(given), name).toBe(true);
        }
    });

    it('names where an entry\'s keys and vectors stand, and where a character stands, with exactly the contract\'s states, needs every field of each read\'s request, and reads each field it may give', async () => {
        const { api, core, publicApi } = await loadPublishedApi();
        await publicApi.announcePublicApiReady({ enabled: true, vector_backend: 'qdrant' });
        host.bookStates = { [LANTERN_BOOK.bookName]: [LANTERN_ENTRY_STATE] };
        host.inUse = { chatId: LANTERN_UUID, collectionId: LANTERN_EVENTS };
        host.feed = LANTERN_FEED;
        const requests = { readBook: { bookName: LANTERN_BOOK.bookName } };
        // Each read's request with every field it may give, each a value it holds: the open chat and its collection.
        const given = {
            listEvents: { chatId: LANTERN_UUID, collectionId: LANTERN_EVENTS, after: 0 },
            listCollections: { chatId: LANTERN_UUID },
            search: { text: 'who trims the wick', chatId: LANTERN_UUID },
        };

        expect({ keyState: sorted(Object.values(core.PUBLIC_KEY_STATES)), vectorState: sorted(Object.values(core.PUBLIC_VECTOR_STATES)) })
            .toEqual({ keyState: sorted(CONTRACT.entryStates.keyState), vectorState: sorted(CONTRACT.entryStates.vectorState) });
        expect(sorted(Object.values(core.PUBLIC_ENTITY_STATES))).toEqual(sorted(CONTRACT.characterStates));
        for (const [name, request] of Object.entries(requests)) {
            expect(sorted(Object.keys(request)), name).toEqual(sorted(CONTRACT.readRequests[name]));
            expect((await api.loreBase[name](request)).ok, name).toBe(true);
            for (const field of CONTRACT.readRequests[name]) {
                const { [field]: _left, ...without } = request;
                await expect(api.loreBase[name](without), `${name} without ${field}`).rejects.toThrow(TypeError);
            }
        }
        expect(sorted(Object.keys(given))).toEqual(sorted(Object.keys(CONTRACT.readRequestOptions)));
        for (const [name, request] of Object.entries(given)) {
            expect(sorted(Object.keys(request)), name).toEqual(sorted(CONTRACT.readRequestOptions[name]));
            expect((await answerOf(() => api.eventBase[name](request))).ok, name).toBe(true);
            for (const field of CONTRACT.readRequestOptions[name]) {
                await expect(answerOf(() => api.eventBase[name]({ ...request, [field]: IMPOSSIBLE_OPTION_VALUE })), `${name} with a ${field} it cannot hold`)
                    .rejects.toThrow(TypeError);
            }
        }
    });

    it('takes exactly the contract\'s changes in updateEvent, needs every field of each write\'s request, reads each field it may give, and needs both of an entry\'s', async () => {
        const { api, core, publicApi } = await loadPublishedApi();
        await publicApi.announcePublicApiReady({ enabled: true, vector_backend: 'qdrant' });
        host.storedEvents = { 'evt-lamp': { hash: 8, summary: LANTERN_EVENT.summary, metadata: { event_id: 'evt-lamp' } } };
        host.chatMetadata.integrity = LANTERN_UUID;
        const requests = {
            updateEvent: ['eventBase', { ...LAMP_WRITE, eventId: 'evt-lamp', changes: { importance: 5 } }],
            deleteEvents: ['eventBase', { ...LAMP_WRITE, eventIds: ['evt-lamp'] }],
            ...Object.fromEntries(Object.entries(LORE_WRITE_REQUESTS).map(([name, request]) => [name, ['loreBase', request]])),
            ...Object.fromEntries(Object.entries(ENTITY_LORE_WRITE_REQUESTS).map(([name, request]) => [name, ['entityLore', request]])),
        };

        expect(core.PUBLIC_EDITABLE_EVENT_FIELDS).toEqual(CONTRACT.eventChanges);
        expect(sorted(Object.keys(requests))).toEqual(sorted(Object.keys(CONTRACT.writeRequests)));
        for (const [name, [group, request]] of Object.entries(requests)) {
            expect(sorted(Object.keys(request)), name).toEqual(sorted(CONTRACT.writeRequests[name]));
            expect((await api[group][name](request)).ok, name).toBe(true);
            for (const field of CONTRACT.writeRequests[name]) {
                const { [field]: _left, ...without } = request;
                await expect(api[group][name](without), `${name} without ${field}`).rejects.toThrow(TypeError);
            }
        }
        // Each write's request with the fields it may give, each a value it holds: setLock's character in place of its chat.
        const given = {
            newSelection: { ...LORE_WRITE_REQUESTS.newSelection, fromSelectionId: 'first' },
            setLock: { ...LANTERN_LORE_WRITE, selectionId: 'first', characterAvatar: 'Wren.png', isLocked: false },
        };
        expect(sorted(Object.keys(given))).toEqual(sorted(Object.keys(CONTRACT.writeRequestOptions)));
        for (const [name, request] of Object.entries(given)) {
            expect(CONTRACT.writeRequestOptions[name].every(field => Object.hasOwn(request, field)), name).toBe(true);
            expect((await api.loreBase[name](request)).ok, name).toBe(true);
            for (const field of CONTRACT.writeRequestOptions[name]) {
                await expect(api.loreBase[name]({ ...request, [field]: IMPOSSIBLE_OPTION_VALUE }), `${name} with a ${field} it cannot hold`).rejects.toThrow(TypeError);
            }
        }
        for (const field of CONTRACT.entryNameFields) {
            const { [field]: _left, ...entry } = LORE_WRITE_REQUESTS.setSelection.entries[0];
            await expect(api.loreBase.setSelection({ ...LORE_WRITE_REQUESTS.setSelection, entries: [entry] }), `an entry without ${field}`).rejects.toThrow(TypeError);
        }
    });
});

describe('the contract of the events', () => {
    it('emits exactly the contract\'s events', async () => {
        const { core } = await loadPublishedApi();
        expect(sorted(Object.values(core.PUBLIC_EVENTS))).toEqual(sorted(Object.keys(CONTRACT.events)));
    });

    it('sends each event with exactly the contract\'s fields, frozen', async () => {
        const { api, publicApi } = await loadPublishedApi();
        const heard = await heardPayloads(api, publicApi);
        for (const [name, fields] of Object.entries(CONTRACT.events)) {
            expect(heard[name], name).toHaveLength(1);
            expect(sorted(Object.keys(heard[name][0])), name).toEqual(sorted(fields));
            expect(Object.isFrozen(heard[name][0]), name).toBe(true);
        }
        const { usage } = heard.vectfox_llm_call_finished[0];
        expect(sorted(Object.keys(usage))).toEqual(sorted(CONTRACT.llmCallUsage));
        expect(Object.isFrozen(usage)).toBe(true);
    });

    it('names an LLM call\'s feature, connection and outcome with exactly the contract\'s values', async () => {
        const { llmCallReport } = await loadPublishedApi();
        expect({
            feature: sorted(Object.values(llmCallReport.LLM_CALL_FEATURES)),
            connection: sorted(Object.values(llmCallReport.LLM_CALL_CONNECTIONS)),
            outcome: sorted(Object.values(llmCallReport.LLM_CALL_OUTCOMES)),
        }).toEqual(Object.fromEntries(Object.entries(CONTRACT.llmCallValues).map(([field, values]) => [field, sorted(values)])));
    });
});

describe('the contract of a message source', () => {
    it('takes exactly the contract\'s fields, gives its own unregister, and is asked with the message and exactly the contract\'s fields, frozen', async () => {
        const { api, publicApi } = await loadPublishedApi();
        const { setMessageSource, storyMessages } = await import('../src/shared/chat-messages.js');
        const { MAX_SUMMARY_DEPTH } = await import('../src/shared/chat-messages-core.js');
        setMessageSource(publicApi.askMessageSources);
        const lamp = { name: 'Wren', mes: 'Wren trims the lantern wick.' };
        const summary = { name: 'Summary', mes: 'Wren keeps the lighthouse.', fields: [lamp] };
        host.context = { chat: [summary], chatMetadata: { integrity: LANTERN_UUID } };
        const asked = [];
        const registration = {
            owner: 'Lantern summaries',
            originalsOf: (message, context) => {
                asked.push({ message, context });
                return message.fields ?? null;
            },
        };
        expect(sorted(Object.keys(registration))).toEqual(sorted(CONTRACT.messageSource.registration));

        const unregister = api.chat.registerMessageSource(registration);
        expect(typeof unregister).toBe('function');
        expect(storyMessages()).toEqual([lamp]);
        expect(asked.map(({ message }) => message)).toEqual([summary, lamp]);
        for (const { context } of asked) {
            expect(sorted(Object.keys(context))).toEqual(sorted(CONTRACT.messageSource.asked));
            expect(context.chatMetadata).toBe(host.context.chatMetadata);
            expect(Object.isFrozen(context)).toBe(true);
        }
        expect(MAX_SUMMARY_DEPTH).toBe(CONTRACT.messageSource.maxSummaryDepth);
        expect(unregister()).toBeUndefined();
        expect(storyMessages()).toEqual([summary]);
    });
});

describe('the contract of the mark on VectFox\'s own requests', () => {
    it('writes exactly the contract\'s mark for each feature on the request\'s signal: under its key, frozen, not enumerable', async () => {
        const { core } = await loadPublishedApi();
        for (const feature of CONTRACT.llmCallValues.feature) {
            const signal = new AbortController().signal;
            const init = { method: 'POST', body: '{}', signal };
            core.markOwnRequest(signal, feature);
            const key = Symbol.for(CONTRACT.ownRequestMark.key);
            const mark = init.signal[key];
            expect(sorted(Object.keys(mark)), feature).toEqual(sorted(CONTRACT.ownRequestMark.fields));
            expect(mark.label, feature).toBe(CONTRACT.ownRequestMark.label.replace('<feature>', feature));
            expect(Object.isFrozen(mark), feature).toBe(true);
            expect(Object.getOwnPropertyDescriptor(signal, key).enumerable, feature).toBe(false);
        }
    });
});

describe('the developer page', () => {
    // The page's inline code, its examples left out: an example may name anything.
    const page = readFileSync(fileURLToPath(new URL('../Doc/developers/public-api.md', import.meta.url)), 'utf8');
    const inlineCode = [...page.replace(/```[\s\S]*?```/g, '').matchAll(/`([^`\n]+)`/g)].map(match => match[1]);
    const escaped = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const isNamed = name => inlineCode.some(code => new RegExp(`(^|[^A-Za-z0-9_])${escaped(name)}($|[^A-Za-z0-9_])`).test(code));

    it('names every member, group member, capability, reason, answer field, collection, book, selection, entry and character field, entry and character state, request field, field a request may give, entry name field, change, setting, event field, event, payload field, value, message source field and mark of the contract', () => {
        const quoted = value => `'${value}'`;
        const names = [
            ...Object.keys(CONTRACT.members),
            ...Object.values(CONTRACT.groups).flatMap(members => Object.keys(members)),
            ...CONTRACT.capabilities.map(quoted),
            ...CONTRACT.messageSource.registration,
            ...CONTRACT.messageSource.asked,
            ...CONTRACT.reasons.map(quoted),
            ...Object.values(CONTRACT.answers).flat(),
            ...CONTRACT.collectionFields,
            ...CONTRACT.bookFields,
            ...CONTRACT.selectionFields,
            ...CONTRACT.entryFields,
            ...Object.values(CONTRACT.entryStates).flat().map(quoted),
            ...CONTRACT.characterFields,
            ...CONTRACT.characterEntryFields,
            ...CONTRACT.characterStates.map(quoted),
            ...Object.values(CONTRACT.readRequests).flat(),
            ...Object.values(CONTRACT.readRequestOptions).flat(),
            ...Object.values(CONTRACT.writeRequests).flat(),
            ...Object.values(CONTRACT.writeRequestOptions).flat(),
            ...CONTRACT.entryNameFields,
            ...CONTRACT.eventChanges,
            ...CONTRACT.settings,
            ...CONTRACT.eventFields,
            ...Object.entries(CONTRACT.events).flatMap(([name, fields]) => [name, ...fields]),
            ...CONTRACT.llmCallUsage,
            ...Object.values(CONTRACT.llmCallValues).flat().map(quoted),
            CONTRACT.ownRequestMark.key,
            CONTRACT.ownRequestMark.readFrom,
            ...CONTRACT.ownRequestMark.fields,
        ];
        expect([...new Set(names)].filter(name => !isNamed(name))).toEqual([]);
    });

    it('names no event VectFox does not emit', () => {
        const named = new Set(inlineCode.flatMap(code => code.match(/\bvectfox_[a-z]+(?:_[a-z]+)*\b/g) ?? []));
        expect([...named].filter(name => !Object.hasOwn(CONTRACT.events, name))).toEqual([]);
    });
});
