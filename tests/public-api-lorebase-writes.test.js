/**
 * The `loreBase` group's writes (W4 of InternalProject/Vectfox/plans/public-api-writes.md, §4.1): a selection's
 * entries, pins and locks, a new, renamed and deleted selection, one entry's keys set or written anew by LoreBase's
 * model, and LoreBase's writing of what selected entries lack. Each asks the `lorebase` group's question once for an
 * extension, a delete and the writing every time; each is refused before anything is asked for what it cannot change,
 * and again once the question is answered, as a run or the selection screen may have come meanwhile; and
 * `vectfox_lorebase_book_changed` carries the book's name. LoreBase's record is the real one (lorebase-books.js), in a
 * settings object of the test's; SillyTavern's books, LoreBase's keys, vectors, runs and the selection screen are
 * stand-ins, and the words are the real questions' and the selection delete's.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({
    listeners: {},
    // SillyTavern's settings, where LoreBase keeps each book's record, its lorebook names, a live list replaced in
    // place, and its books as it loads them.
    extensionSettings: { vectfox: {} },
    worldNames: [],
    books: {},
    // LoreBase as the writes see it: whether it writes now, the book the selection screen shows, and what each
    // stand-in was asked.
    isWriting: false,
    screenBook: null,
    prunes: [],
    keyWrites: [],
    keyWriteError: null,
    modelKeys: [],
    modelError: null,
    writingProblem: null,
    pending: null,
    pendingError: null,
    pendingReads: [],
    runs: [],
    outcome: null,
    runError: null,
    // The questions the popup opened, each answered at once with `answer`, or held open when it is null.
    questions: [],
    answer: true,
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
vi.mock('../src/sillytavern/chat.js', () => ({ getContext: () => ({}), getCurrentChatId: () => null, chat_metadata: {} }));
vi.mock('../src/sillytavern/settings.js', () => ({ extension_settings: host.extensionSettings, saveSettingsDebounced: vi.fn() }));
vi.mock('../src/sillytavern/world-info.js', () => ({ loadWorldInfo: async bookName => host.books[bookName] ?? null, world_names: host.worldNames }));
vi.mock('../src/shared/model-config-notifier.js', () => ({ notifyInvalidModel: vi.fn() }));
vi.mock('../src/features/eventbase/index.js', () => ({
    openChatCollectionInUse: () => ({ chatId: null, collectionId: null }), readEventFeed: vi.fn(), chatOwnCollections: () => [],
    readEventsById: vi.fn(), writeEventFields: vi.fn(), deleteEventPoints: vi.fn(),
}));
vi.mock('../src/features/collections/index.js', () => ({ collectionNameOf: () => 'Harbor events' }));
// LoreBase: its record, an entry's title, the keys the edit dialog takes, the selection delete's words and the kinds
// of writing are the real ones; the rest stand in.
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
        setLoreBookPins: books.setLoreBookPins,
        setLoreBookSelection: books.setLoreBookSelection,
        setLoreSelectionLock: books.setLoreSelectionLock,
        selectedUidsOf: (await import('../src/features/lorebase/lorebase-selections-core.js')).selectedUidsOf,
        entryTitle: (await import('../src/features/lorebase/lorebase-splitter.js')).entryTitle,
        editedKeys: (await import('../src/features/lorebase/lorebase-keys-core.js')).editedKeys,
        deleteSelectionLines: (await import('../src/features/lorebase/lorebase-selection-markup.js')).deleteSelectionLines,
        BOTH_KINDS: storageCore.BOTH_KINDS,
        KEYS: storageCore.KEYS,
        kindsLacking: storageCore.kindsLacking,
        missingCountsOf: storageCore.missingCountsOf,
        isLoreBaseBackend: settings => settings?.vector_backend === 'qdrant',
        isLoreBaseWriting: () => host.isWriting,
        selectionScreenBookName: () => host.screenBook,
        selectionInUseHere: () => null,
        readBookEntryStates: async () => null,
        pruneBookVectors: async (bookName) => { host.prunes.push({ bookName, selectedEntries: books.loreSelectionsOf(bookName).map(selection => selection.selectedEntries) }); },
        deleteLoreSelectionWithVectors: async (bookName, selectionId) => {
            const { name } = books.getLoreSelection(bookName, selectionId);
            books.deleteLoreSelection(bookName, selectionId);
            host.prunes.push({ bookName, selectedEntries: books.loreSelectionsOf(bookName).map(selection => selection.selectedEntries) });
            return { bookName, selectionName: name };
        },
        saveEditedKeys: async (bookName, entry, keys) => {
            if (host.keyWriteError) throw host.keyWriteError;
            host.keyWrites.push({ bookName, uid: entry.uid, comment: entry.comment, keys });
        },
        regenerateKeys: async () => {
            if (host.modelError) throw host.modelError;
            return host.modelKeys;
        },
        writingProblem: () => host.writingProblem,
        selectedEntriesNotReady: async (settings, options) => {
            host.pendingReads.push(options);
            if (host.pendingError) throw host.pendingError;
            return host.pending;
        },
        writeMissing: async (settings, kinds, options) => {
            host.runs.push({ kinds, options });
            if (host.runError) throw host.runError;
            return host.outcome;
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

const BOOK = 'Harbor Atlas';
const GROUP_QUESTION = 'Lore Organizer wants to change your LoreBase selections, pins, locks and keys.';

/** The book as SillyTavern loads it, and its record with two selections, the first locked to a chat. */
function harborBook() {
    host.books[BOOK] = {
        entries: {
            0: { uid: 0, comment: '[Places] Lighthouse', content: 'The lamp burns over the strait.' },
            1: { uid: 1, comment: 'Tidewardens', content: 'The tidewardens read the harbor bells.' },
            2: { uid: 2, comment: 'Tide clock', content: 'It counts the tides.' },
            4: { uid: 4, comment: '', content: 'Fog closes the strait each spring.' },
        },
    };
    host.extensionSettings.vectfox.lorebase_books = {
        [BOOK]: {
            selections: [
                { id: 'first', name: BOOK, selectedEntries: ['0'], pinnedSections: [], lockedToChatIds: ['Mara - 2026-11-20'], lockedToCharacterAvatars: [] },
                { id: 'night', name: 'Night watch', selectedEntries: ['1-2'], pinnedSections: ['Tides'], lockedToChatIds: [], lockedToCharacterAvatars: ['Mara.png'] },
            ],
        },
    };
}

const recordOf = bookName => host.extensionSettings.vectfox.lorebase_books?.[bookName] ?? null;
const selectionOf = (selectionId, bookName = BOOK) => recordOf(bookName)?.selections.find(selection => selection.id === selectionId);
const owned = parts => ({ owner: 'Lore Organizer', bookName: BOOK, ...parts });
const lighthouse = { uid: 0, title: 'Lighthouse' };
const tideClock = { uid: 2, title: 'Tide clock' };

/** The modules fresh, as a page load gives them, published and ready with the store given. */
async function readyApi(storeParts = {}) {
    vi.resetModules();
    const { log } = await import('../src/sillytavern/log.js');
    const publicApi = await import('../src/features/public-api/index.js');
    publicApi.publishPublicApi();
    const store = { enabled: true, vector_backend: 'qdrant', ...storeParts };
    await publicApi.announcePublicApiReady(store);
    return { api: globalThis.VectFox, log, publicApi, store };
}

/** Let every question that can open do so. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

beforeEach(() => {
    host.listeners = {};
    host.extensionSettings.vectfox = {};
    host.worldNames.splice(0, host.worldNames.length, 'Tide Tables', BOOK);
    host.books = {};
    host.isWriting = false;
    host.screenBook = null;
    host.prunes = [];
    host.keyWrites = [];
    host.keyWriteError = null;
    host.modelKeys = ['lighthouse', 'lamp'];
    host.modelError = null;
    host.writingProblem = null;
    host.pending = null;
    host.pendingError = null;
    host.pendingReads = [];
    host.runs = [];
    host.outcome = { keysWritten: 2, vectorsWritten: 3, failed: 1, stopped: 0, unreadBooks: 0, chatLock: null };
    host.runError = null;
    host.questions = [];
    host.answer = true;
    harborBook();
    delete globalThis.VectFox;
});

afterEach(() => {
    delete globalThis.VectFox;
    vi.clearAllMocks();
});

describe("a selection's entries, pins and locks", () => {
    it("asks the lorebase question once for an extension, then sets a selection's entries as uid runs and prunes the vectors no selection holds", async () => {
        const { api, log } = await readyApi();

        const first = await api.loreBase.setSelection(owned({ selectionId: 'night', entries: [lighthouse, tideClock, { uid: 4, title: 'entry 4' }] }));
        const second = await api.loreBase.setSelection(owned({ selectionId: 'first', entries: [] }));

        expect([first, second]).toEqual([{ ok: true }, { ok: true }]);
        expect([first, second].every(Object.isFrozen)).toBe(true);
        expect(host.questions.map(question => question.text)).toEqual([[
            GROUP_QUESTION, 'It can change them until you reload SillyTavern.', 'Allow lets it. Deny refuses this change and the next ones.',
        ]]);
        expect([selectionOf('night').selectedEntries, selectionOf('first').selectedEntries]).toEqual([['0', '2', '4'], []]);
        expect(host.prunes).toEqual([
            { bookName: BOOK, selectedEntries: [['0'], ['0', '2', '4']] },
            { bookName: BOOK, selectedEntries: [[], ['0', '2', '4']] },
        ]);
        expect(log.lifecycle).toHaveBeenCalledWith(`VectFox public API: Lore Organizer set selection night of lorebook "${BOOK}" to 3 entries`);
    });

    it('sets the pins, trimmed and each once, and locks a selection to a chat, taking that lock off the others, or unlocks it from a character', async () => {
        const { api } = await readyApi();

        expect(await api.loreBase.setPins(owned({ selectionId: 'first', sectionNames: [' Secrets ', 'Secrets', 'Keepers'] }))).toEqual({ ok: true });
        expect(await api.loreBase.setLock(owned({ selectionId: 'night', chatFileName: 'Mara - 2026-11-20', isLocked: true }))).toEqual({ ok: true });
        expect(await api.loreBase.setLock(owned({ selectionId: 'night', characterAvatar: 'Mara.png', isLocked: false }))).toEqual({ ok: true });

        expect(selectionOf('first')).toMatchObject({ pinnedSections: ['Secrets', 'Keepers'], lockedToChatIds: [] });
        expect(selectionOf('night')).toMatchObject({ lockedToChatIds: ['Mara - 2026-11-20'], lockedToCharacterAvatars: [] });
        expect(host.questions).toHaveLength(1);
    });

    it('answers declined after Deny, changing nothing, with no question for that extension\'s later writes', async () => {
        const { api } = await readyApi();
        host.answer = false;

        const denied = await api.loreBase.setSelection(owned({ selectionId: 'night', entries: [] }));
        const deniedAgain = await api.loreBase.setPins(owned({ selectionId: 'night', sectionNames: [] }));

        expect([denied, deniedAgain]).toEqual([{ ok: false, reason: 'declined' }, { ok: false, reason: 'declined' }]);
        expect(host.questions).toHaveLength(1);
        expect(selectionOf('night')).toMatchObject({ selectedEntries: ['1-2'], pinnedSections: ['Tides'] });
    });

    it('answers no-book, no-selection, no-entry and entry-changed before asking, changing nothing', async () => {
        const { api } = await readyApi();

        const answers = [
            await api.loreBase.setSelection(owned({ bookName: 'Lost Atlas', selectionId: 'first', entries: [] })),
            await api.loreBase.setSelection(owned({ selectionId: 'gone', entries: [] })),
            await api.loreBase.setSelection(owned({ selectionId: 'night', entries: [lighthouse, { uid: 9, title: 'Ferry' }] })),
            await api.loreBase.setSelection(owned({ selectionId: 'night', entries: [{ uid: 1, title: 'Tide wardens' }] })),
            await api.loreBase.setPins(owned({ bookName: 'Tide Tables', selectionId: 'first', sectionNames: [] })),
        ];

        expect(answers.map(answer => answer.reason)).toEqual(['no-book', 'no-selection', 'no-entry', 'entry-changed', 'no-selection']);
        expect(host.questions).toEqual([]);
        expect(selectionOf('night').selectedEntries).toEqual(['1-2']);
        expect(host.prunes).toEqual([]);
    });

    it('answers busy while LoreBase writes, and while the selection screen shows the book, asking nothing; the screen on another book holds nothing back', async () => {
        const { api } = await readyApi();

        host.isWriting = true;
        const whileWriting = await api.loreBase.setLock(owned({ selectionId: 'night', chatFileName: 'Mara - 2026-11-20', isLocked: true }));
        host.isWriting = false;
        host.screenBook = BOOK;
        const whileShown = await api.loreBase.renameSelection(owned({ selectionId: 'night', name: 'Dawn watch' }));
        host.screenBook = 'Tide Tables';
        const elsewhere = await api.loreBase.renameSelection(owned({ selectionId: 'night', name: '  Dawn watch ' }));

        expect([whileWriting, whileShown, elsewhere]).toEqual([{ ok: false, reason: 'busy' }, { ok: false, reason: 'busy' }, { ok: true }]);
        expect(host.questions).toHaveLength(1);
        expect(selectionOf('night')).toMatchObject({ name: 'Dawn watch', lockedToChatIds: [] });
    });

    it('refuses once the question is answered what changed while it waited: the selection screen opened on the book, or the selection deleted', async () => {
        const { api } = await readyApi();
        host.answer = null;

        const shown = api.loreBase.setSelection(owned({ selectionId: 'night', entries: [lighthouse] }));
        await settle();
        host.screenBook = BOOK;
        host.questions[0].answer(true);
        expect(await shown).toEqual({ ok: false, reason: 'busy' });

        host.screenBook = null;
        const pins = api.loreBase.setPins(owned({ owner: 'Tide Sorter', selectionId: 'night', sectionNames: ['Secrets'] }));
        await settle();
        const night = selectionOf('night');
        recordOf(BOOK).selections.splice(1, 1);
        host.questions[1].answer(true);
        expect(await pins).toEqual({ ok: false, reason: 'no-selection' });
        expect(night).toMatchObject({ selectedEntries: ['1-2'], pinnedSections: ['Tides'] });
        expect(host.questions.map(question => question.text[0])).toEqual([GROUP_QUESTION, GROUP_QUESTION.replace('Lore Organizer', 'Tide Sorter')]);
        expect(host.prunes).toEqual([]);
    });

    it('answers not-ready before VectFox is ready, and backend-unsupported off Qdrant, each with no question', async () => {
        vi.resetModules();
        const publicApi = await import('../src/features/public-api/index.js');
        publicApi.publishPublicApi();
        const notReady = await globalThis.VectFox.loreBase.setSelection(owned({ selectionId: 'night', entries: [] }));
        await publicApi.announcePublicApiReady({ enabled: true, vector_backend: 'standard' });
        const offQdrant = await globalThis.VectFox.loreBase.setSelection(owned({ selectionId: 'night', entries: [] }));

        expect([notReady, offQdrant]).toEqual([{ ok: false, reason: 'not-ready' }, { ok: false, reason: 'backend-unsupported' }]);
        expect(host.questions).toEqual([]);
        expect(selectionOf('night').selectedEntries).toEqual(['1-2']);
    });
});

describe('a new, renamed or deleted selection', () => {
    it('makes a copy of the selection named, its entries and pins but no lock, and on a book with no record its first, named after it', async () => {
        const { api } = await readyApi();
        host.books['Tide Tables'] = { entries: { 0: { uid: 0, comment: 'High water', content: 'Twice a day.' } } };

        const copy = await api.loreBase.newSelection(owned({ fromSelectionId: 'night' }));
        const first = await api.loreBase.newSelection(owned({ bookName: 'Tide Tables' }));

        expect(copy).toEqual({ ok: true, selectionId: expect.any(String), name: 'Harbor Atlas 2' });
        expect(first).toEqual({ ok: true, selectionId: expect.any(String), name: 'Tide Tables' });
        expect([copy, first].every(Object.isFrozen)).toBe(true);
        expect(selectionOf(copy.selectionId)).toMatchObject({ selectedEntries: ['1-2'], pinnedSections: ['Tides'], lockedToChatIds: [], lockedToCharacterAvatars: [] });
        expect(recordOf('Tide Tables').selections).toEqual([expect.objectContaining({ id: first.selectionId, selectedEntries: [] })]);
        expect(await api.loreBase.newSelection(owned({ fromSelectionId: 'gone' }))).toEqual({ ok: false, reason: 'no-selection' });
    });

    it('renames a selection, trimmed', async () => {
        const { api } = await readyApi();
        expect(await api.loreBase.renameSelection(owned({ selectionId: 'night', name: ' Dawn watch ' }))).toEqual({ ok: true });
        expect(selectionOf('night').name).toBe('Dawn watch');
    });

    it("asks every time before deleting one, after the group's Allow too, in the selection delete's own words, then deletes it and prunes the vectors", async () => {
        const { api, log } = await readyApi();
        await api.loreBase.renameSelection(owned({ selectionId: 'first', name: 'Day watch' }));
        await api.loreBase.newSelection(owned({ fromSelectionId: 'night' }));

        const deleted = await api.loreBase.deleteSelection(owned({ selectionId: 'night' }));

        expect(deleted).toEqual({ ok: true });
        expect(host.questions.map(question => question.options.okButton)).toEqual(['Allow', 'Delete']);
        expect(host.questions[1].text[0]).toBe(`Lore Organizer wants to delete a selection of the lorebook ${BOOK}.`);
        expect(host.questions[1].text).toContain('Selection: Night watch');
        expect(host.questions[1].options).toEqual({ okButton: 'Delete', cancelButton: 'Cancel', isDestructive: true });
        expect(recordOf(BOOK).selections.map(selection => selection.name)).toEqual(['Day watch', 'Harbor Atlas 2']);
        expect(host.prunes).toEqual([{ bookName: BOOK, selectedEntries: [['0'], ['1-2']] }]);
        expect(log.lifecycle).toHaveBeenCalledWith(`VectFox public API: Lore Organizer deleted selection "Night watch" of lorebook "${BOOK}"`);
    });

    it("keeps a book's last selection with no question, deletes nothing on Cancel, and declines with no question after a Deny of the group", async () => {
        const { api } = await readyApi();
        recordOf(BOOK).selections.splice(1, 1);
        const last = await api.loreBase.deleteSelection(owned({ selectionId: 'first' }));
        harborBook();
        host.answer = false;
        const cancelled = await api.loreBase.deleteSelection(owned({ selectionId: 'night' }));
        await api.loreBase.setPins(owned({ selectionId: 'night', sectionNames: [] }));
        const afterDeny = await api.loreBase.deleteSelection(owned({ selectionId: 'night' }));

        expect([last, cancelled, afterDeny].map(answer => answer.reason)).toEqual(['last-selection', 'declined', 'declined']);
        expect(host.questions.map(question => question.options.okButton)).toEqual(['Delete', 'Allow']);
        expect(recordOf(BOOK).selections).toHaveLength(2);
        expect(host.prunes).toEqual([]);
    });
});

describe("an entry's keys", () => {
    it('stores the keys given, trimmed and each once, for the entry named by uid and title, even while the selection screen shows the book', async () => {
        const { api } = await readyApi();
        host.screenBook = BOOK;

        const answer = await api.loreBase.setKeys(owned({ ...lighthouse, keys: [' lighthouse ', 'lamp', 'lighthouse'] }));

        expect(answer).toEqual({ ok: true, keys: ['lighthouse', 'lamp'] });
        expect([answer, answer.keys].every(Object.isFrozen)).toBe(true);
        expect(host.keyWrites).toEqual([{ bookName: BOOK, uid: 0, comment: '[Places] Lighthouse', keys: ['lighthouse', 'lamp'] }]);
        expect(host.questions.map(question => question.text[0])).toEqual([GROUP_QUESTION]);
    });

    it('has LoreBase\'s model write an entry\'s keys anew and stores them, none when it found nothing to key', async () => {
        const { api } = await readyApi();
        const written = await api.loreBase.regenerateKeys(owned(tideClock));
        host.modelKeys = [];
        const nothing = await api.loreBase.regenerateKeys(owned({ uid: 4, title: 'entry 4' }));

        expect([written, nothing]).toEqual([{ ok: true, keys: ['lighthouse', 'lamp'] }, { ok: true, keys: [] }]);
        expect(host.keyWrites.map(write => [write.uid, write.keys])).toEqual([[2, ['lighthouse', 'lamp']], [4, []]]);
    });

    it('answers entry-changed and no-entry for an entry its uid no longer holds as named, and busy while LoreBase writes, asking nothing', async () => {
        const { api } = await readyApi();
        const changed = await api.loreBase.setKeys(owned({ uid: 0, title: '[Places] Lighthouse', keys: ['lamp'] }));
        const missing = await api.loreBase.regenerateKeys(owned({ uid: 3, title: 'Fog season' }));
        host.isWriting = true;
        const busy = await api.loreBase.setKeys(owned({ ...lighthouse, keys: ['lamp'] }));

        expect([changed, missing, busy].map(answer => answer.reason)).toEqual(['entry-changed', 'no-entry', 'busy']);
        expect(host.questions).toEqual([]);
        expect(host.keyWrites).toEqual([]);
    });

    it('answers write-failed with no question when LoreBase cannot write keys now, and when the model or the store fails, saying why', async () => {
        const { api, log } = await readyApi();
        const { notifyInvalidModel } = await import('../src/shared/model-config-notifier.js');
        host.writingProblem = "Set LoreBase's model on the WorldInfo page first.";
        const unset = await api.loreBase.regenerateKeys(owned(lighthouse));
        host.writingProblem = null;
        host.modelError = Object.assign(new Error('The model openai/gpt-7 does not exist.'), { kind: 'model_config' });
        const refused = await api.loreBase.regenerateKeys(owned(lighthouse));
        host.modelError = null;
        host.keyWriteError = new Error("Similharity could not write LoreBase's keys (HTTP 500)");
        const unstored = await api.loreBase.setKeys(owned({ ...lighthouse, keys: ['lamp'] }));

        expect([unset, refused, unstored].map(answer => answer.reason)).toEqual(['write-failed', 'write-failed', 'write-failed']);
        expect(host.questions).toHaveLength(1);
        expect(notifyInvalidModel).toHaveBeenCalledWith('The model openai/gpt-7 does not exist.');
        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("LoreBase cannot write keys now: Set LoreBase's model"));
        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining(`Lore Organizer's setKeys of entry 0 in lorebook "${BOOK}" did not get through`), host.keyWriteError);
    });
});

describe('writing what selected entries lack', () => {
    const missingOf = parts => ({
        books: [
            { bookName: BOOK, decidedEntries: [], keyEntries: [{ uid: 1 }, { uid: 2 }], vectorEntries: [{ uid: 1 }, { uid: 2 }, { uid: 0 }] },
        ],
        count: 3, readyCount: 0, decidedCount: 3, unreadBooks: 0, ...parts,
    });

    it('asks every time with what it writes, then runs on the progress panel for the books named, locking none, and answers what the run did', async () => {
        const { api, log } = await readyApi();
        host.pending = missingOf();
        await api.loreBase.renameSelection(owned({ selectionId: 'night', name: 'Night watch' }));

        const answer = await api.loreBase.writeMissing({ owner: 'Lore Organizer', bookNames: [BOOK, BOOK] });

        expect(answer).toEqual({ ok: true, keysWritten: 2, vectorsWritten: 3, failed: 1, stopped: 0 });
        expect(Object.isFrozen(answer)).toBe(true);
        expect(host.questions.map(question => question.options.okButton)).toEqual(['Allow', 'Write']);
        expect(host.questions[1].text).toEqual([
            'Lore Organizer wants LoreBase to write what 3 selected entries lack.',
            `Lorebooks: ${BOOK}`,
            "Keys: 2 calls to LoreBase's model, one for each entry without keys, once.",
            "Vectors: 3 entries, from VectFox's embedding model.",
            'A progress panel shows the writing, and its Stop drops what is not yet sent.',
            'Write starts it. Cancel writes nothing.',
        ]);
        expect(host.questions[1].options).toEqual({ okButton: 'Write', cancelButton: 'Cancel', isCostly: true });
        expect(host.pendingReads).toEqual([{ isRereading: true, bookNames: [BOOK] }]);
        expect(host.runs).toEqual([{ kinds: ['keys', 'vectors'], options: { pending: host.pending, booksWithChosenLocks: [BOOK], bookNames: [BOOK] } }]);
        expect(log.lifecycle).toHaveBeenCalledWith(`VectFox public API: Lore Organizer's writeMissing wrote the keys of 2 entries and the vectors of 3 entries in lorebooks "${BOOK}"`);
    });

    it('answers zeros with no question when nothing is missing, and no-book or busy before reading anything', async () => {
        const { api } = await readyApi();
        host.pending = missingOf({ books: [], count: 0 });
        const nothing = await api.loreBase.writeMissing({ owner: 'Lore Organizer', bookNames: [BOOK] });
        const lacking = await api.loreBase.writeMissing({ owner: 'Lore Organizer', bookNames: [BOOK, 'Lost Atlas'] });
        host.isWriting = true;
        const busy = await api.loreBase.writeMissing({ owner: 'Lore Organizer', bookNames: [BOOK] });

        expect(nothing).toEqual({ ok: true, keysWritten: 0, vectorsWritten: 0, failed: 0, stopped: 0 });
        expect([lacking, busy].map(answer => answer.reason)).toEqual(['no-book', 'busy']);
        expect(host.pendingReads).toHaveLength(1);
        expect(host.questions).toEqual([]);
        expect(host.runs).toEqual([]);
    });

    it('answers write-failed with no question when what is missing cannot be read, a book cannot be loaded, or LoreBase cannot write it now', async () => {
        const { api, log } = await readyApi();
        const readError = new Error('Similharity is not answering');
        host.pendingError = readError;
        const unread = await api.loreBase.writeMissing({ owner: 'Lore Organizer', bookNames: [BOOK] });
        host.pendingError = null;
        host.pending = missingOf({ unreadBooks: 1 });
        const unloaded = await api.loreBase.writeMissing({ owner: 'Lore Organizer', bookNames: [BOOK] });
        host.pending = missingOf();
        host.writingProblem = 'Choose an embedding model on the Core page first.';
        const unset = await api.loreBase.writeMissing({ owner: 'Lore Organizer', bookNames: [BOOK] });

        expect([unread, unloaded, unset].map(answer => answer.reason)).toEqual(['write-failed', 'write-failed', 'write-failed']);
        expect(host.questions).toEqual([]);
        expect(host.runs).toEqual([]);
        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('could not read what the selected entries'), readError);
        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('1 lorebook of lorebooks'));
        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('LoreBase cannot write what lorebooks "Harbor Atlas" lack now: Choose an embedding model'));
    });

    it('runs nothing on Cancel, after a Deny of the group, or when a run began while the question waited, and answers write-failed when the run fails', async () => {
        const { api, log } = await readyApi();
        host.pending = missingOf();
        host.answer = false;
        const cancelled = await api.loreBase.writeMissing({ owner: 'Lore Organizer', bookNames: [BOOK] });
        const denied = await api.loreBase.setPins(owned({ selectionId: 'night', sectionNames: [] }));
        const afterDeny = await api.loreBase.writeMissing({ owner: 'Lore Organizer', bookNames: [BOOK] });

        host.answer = null;
        const waiting = api.loreBase.writeMissing({ owner: 'Tide Sorter', bookNames: [BOOK] });
        await settle();
        host.isWriting = true;
        host.questions.at(-1).answer(true);
        const begunMeanwhile = await waiting;

        host.isWriting = false;
        host.answer = true;
        host.runError = new Error('LoreBase is already writing keys or vectors; the progress panel shows them.');
        const failed = await api.loreBase.writeMissing({ owner: 'Tide Sorter', bookNames: [BOOK] });

        expect([cancelled, denied, afterDeny, begunMeanwhile, failed].map(answer => answer.reason))
            .toEqual(['declined', 'declined', 'declined', 'busy', 'write-failed']);
        expect(host.runs).toHaveLength(1);
        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining("Tide Sorter's writeMissing in lorebooks"), host.runError);
    });
});

describe('Suppress all warnings and the event', () => {
    it("lets the group's writes, a delete and the writing through with no question while it is on", async () => {
        const { api } = await readyApi({ public_api_write_questions_suppressed: true });
        host.pending = { books: [{ bookName: BOOK, keyEntries: [{ uid: 1 }], vectorEntries: [] }], count: 1, readyCount: 0, decidedCount: 1, unreadBooks: 0 };

        const answers = [
            await api.loreBase.setSelection(owned({ selectionId: 'night', entries: [tideClock] })),
            await api.loreBase.deleteSelection(owned({ selectionId: 'night' })),
            await api.loreBase.writeMissing({ owner: 'Lore Organizer', bookNames: [BOOK] }),
        ];

        expect(answers.map(answer => answer.ok)).toEqual([true, true, true]);
        expect(host.questions).toEqual([]);
        expect(host.runs).toHaveLength(1);
    });

    it('sends vectfox_lorebase_book_changed with the book\'s name, frozen', async () => {
        const { api, publicApi } = await readyApi();
        const heard = [];
        api.on('vectfox_lorebase_book_changed', payload => heard.push(payload));

        publicApi.announceLoreBookChanged(BOOK);
        await settle();

        expect(heard).toEqual([{ bookName: BOOK }]);
        expect(Object.isFrozen(heard[0])).toBe(true);
    });
});

describe('a write that cannot be right', () => {
    it('rejects with a TypeError, ready or not, asking and writing nothing', async () => {
        vi.resetModules();
        const publicApi = await import('../src/features/public-api/index.js');
        publicApi.publishPublicApi();
        const { loreBase } = globalThis.VectFox;
        const wrong = [
            ['setSelection', undefined], ['setSelection', owned({ owner: '', selectionId: 'night', entries: [] })],
            ['setSelection', owned({ bookName: '', selectionId: 'night', entries: [] })], ['setSelection', owned({ selectionId: '', entries: [] })],
            ['setSelection', owned({ selectionId: 'night' })], ['setSelection', owned({ selectionId: 'night', entries: [0] })],
            ['setSelection', owned({ selectionId: 'night', entries: [{ uid: '0', title: 'Lighthouse' }] })],
            ['setSelection', owned({ selectionId: 'night', entries: [{ uid: -1, title: 'Lighthouse' }] })],
            ['setSelection', owned({ selectionId: 'night', entries: [{ uid: 0 }] })],
            ['setPins', owned({ selectionId: 'night', sectionNames: 'Tides' })], ['setPins', owned({ selectionId: 'night', sectionNames: ['Tides\nSecrets'] })],
            ['setLock', owned({ selectionId: 'night', isLocked: true })],
            ['setLock', owned({ selectionId: 'night', chatFileName: 'Mara - 2026-11-20', characterAvatar: 'Mara.png', isLocked: true })],
            ['setLock', owned({ selectionId: 'night', chatFileName: '', isLocked: true })],
            ['setLock', owned({ selectionId: 'night', characterAvatar: 7, isLocked: true })],
            ['setLock', owned({ selectionId: 'night', chatFileName: 'Mara - 2026-11-20', isLocked: 'yes' })],
            ['newSelection', owned({ fromSelectionId: '' })], ['newSelection', { bookName: BOOK }],
            ['renameSelection', owned({ selectionId: 'night', name: '   ' })], ['renameSelection', owned({ selectionId: 'night', name: 'Night\nwatch' })],
            ['renameSelection', owned({ selectionId: 'night' })], ['deleteSelection', owned({})],
            ['setKeys', owned({ ...lighthouse, keys: [] })], ['setKeys', owned({ ...lighthouse, keys: 'lamp' })],
            ['setKeys', owned({ ...lighthouse, keys: ['lamp\nlight'] })], ['setKeys', owned({ ...lighthouse, keys: [3] })],
            ['setKeys', owned({ ...lighthouse, keys: Array.from({ length: 201 }, (_, index) => `key ${index}`) })],
            ['setKeys', owned({ uid: 0, keys: ['lamp'] })], ['regenerateKeys', owned({ title: 'Lighthouse' })],
            ['writeMissing', { owner: 'Lore Organizer' }], ['writeMissing', { owner: 'Lore Organizer', bookNames: [] }],
            ['writeMissing', { owner: 'Lore Organizer', bookNames: [BOOK, ''] }], ['writeMissing', { bookNames: [BOOK] }],
        ];

        for (const [call, request] of wrong) await expect(loreBase[call](request), `${call} ${JSON.stringify(request)}`).rejects.toThrow(TypeError);
        await publicApi.announcePublicApiReady({ enabled: true, vector_backend: 'qdrant' });
        for (const [call, request] of wrong) await expect(loreBase[call](request), `${call} ${JSON.stringify(request)}`).rejects.toThrow(TypeError);
        await expect(loreBase.setKeys(owned({ ...lighthouse, keys: [] }))).rejects.toThrow('An entry needs at least one key');
        expect(host.questions).toEqual([]);
        expect(host.keyWrites).toEqual([]);
        expect(selectionOf('night').selectedEntries).toEqual(['1-2']);
    });
});
