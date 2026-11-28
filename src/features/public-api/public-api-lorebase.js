/**
 * The `loreBase` group of the `VectFox` object (§3.1 and §4.1 of InternalProject/Vectfox/plans/public-api-writes.md):
 * every lorebook with a LoreBase record and its selections, one book's entries with where their keys and vectors
 * stand, and the writes of the `lorebase` group: a selection's entries, pins and locks, a new, renamed or deleted
 * selection, one entry's keys, and LoreBase's writing of what selected entries lack. Each write waits on the user's
 * answer (public-api-questions-core.js), then goes through the route VectFox's own pages take for the same change. An
 * entry is named by its uid and its title, as readBook gives them, so an entry whose uid SillyTavern gave to another
 * since writes nothing. LoreBase keeps its keys and vectors on Qdrant only, so every call answers
 * `backend-unsupported` elsewhere. A write answers `busy` while LoreBase writes keys or vectors, as LoreBase's own
 * pages are refused then, and a change to a book's selections also while the selection screen shows that book, as its
 * next click saves its own rows over it.
 */
import { log } from '../../sillytavern/log.js';
import { counted } from '../../shared/counted.js';
import { notifyInvalidModel } from '../../shared/model-config-notifier.js';
import {
    BOTH_KINDS, KEYS, deleteLoreSelectionWithVectors, deleteSelectionLines, editedKeys, entryTitle, hasSillyTavernBook, isLoreBaseBackend,
    isLoreBaseWriting, kindsLacking, loadBookEntries, loreBookRecords, loreSelectionsOf, missingCountsOf, newLoreSelection, pruneBookVectors,
    readBookEntryStates, regenerateKeys, renameLoreSelection, saveEditedKeys, selectedEntriesNotReady, selectedUidsOf, selectionInUseHere,
    selectionScreenBookName, setLoreBookPins, setLoreBookSelection, setLoreSelectionLock, writeMissing, writingProblem,
} from '../lorebase/index.js';
import {
    PUBLIC_API_REASONS, loreBookAnswer, loreBooksAnswer, newSelectionAnswer, refusal, requestObjectOf, storedKeysAnswer, writeMissingAnswer,
    writtenAnswer,
} from './public-api-core.js';
import { deleteSelectionQuestionOf, writeMissingQuestionOf, writeOwnerOf } from './public-api-questions-core.js';

/** The group of writes LoreBase's calls ask under (PUBLIC_WRITE_GROUPS). */
const LOREBASE_WRITE_GROUP = 'lorebase';

/**
 * A lorebook's name a call names.
 * @param {unknown} bookName
 * @param {string} call
 * @returns {string}
 * @throws {TypeError}
 */
function bookNameOf(bookName, call) {
    if (typeof bookName !== 'string' || !bookName) throw new TypeError(`${call}: bookName must be a lorebook's name, as listBooks gives it`);
    return bookName;
}

/**
 * A selection's ID a call names.
 * @param {unknown} selectionId
 * @param {string} call
 * @param {string} [field] - The request's field that names it
 * @returns {string}
 * @throws {TypeError}
 */
function selectionIdOf(selectionId, call, field = 'selectionId') {
    if (typeof selectionId !== 'string' || !selectionId) throw new TypeError(`${call}: ${field} must be a selection's ID, as listBooks gives it`);
    return selectionId;
}

/**
 * A list of names a call gives, each a string on one line.
 * @param {unknown} names
 * @param {string} call
 * @param {string} field - The request's field that holds them, as its TypeError names it
 * @returns {string[]}
 * @throws {TypeError}
 */
function oneLineNamesOf(names, call, field) {
    if (!Array.isArray(names) || names.some(name => typeof name !== 'string' || /[\r\n]/.test(name))) {
        throw new TypeError(`${call}: ${field} must be a list of strings, each on one line`);
    }
    return names;
}

/**
 * An entry a call names, by its uid and title as readBook gives them.
 * @param {unknown} uid
 * @param {unknown} title
 * @param {string} call
 * @returns {{uid: number, title: string}}
 * @throws {TypeError}
 */
function namedEntryOf(uid, title, call) {
    if (!Number.isSafeInteger(uid) || uid < 0) throw new TypeError(`${call}: an entry's uid must be a whole number of 0 or more, as readBook gives it`);
    if (typeof title !== 'string') throw new TypeError(`${call}: an entry's title must be a string, as readBook gives it`);
    return { uid, title };
}

/**
 * The entries `setSelection()` selects, each named by its uid and title.
 * @param {unknown} entries
 * @param {string} call
 * @returns {Array<{uid: number, title: string}>}
 * @throws {TypeError}
 */
function selectedEntriesOf(entries, call) {
    if (!Array.isArray(entries)) throw new TypeError(`${call}: entries must list the entries to select, each { uid, title } as readBook gives them, or [] for none`);
    return entries.map((entry) => {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new TypeError(`${call}: name each entry as { uid, title }, as readBook gives them`);
        return namedEntryOf(entry.uid, entry.title, call);
    });
}

/**
 * The place `setLock()` locks a selection to or unlocks it from: a chat by its file name, or a character by its
 * avatar file name, one of the two.
 * @param {{chatFileName?: unknown, characterAvatar?: unknown}} request
 * @param {string} call
 * @returns {{chatId: string}|{characterAvatar: string}} As LoreBase's lock takes it
 * @throws {TypeError}
 */
function lockPlaceOf({ chatFileName, characterAvatar }, call) {
    const given = [chatFileName, characterAvatar].filter(place => place !== undefined && place !== null);
    if (given.length !== 1 || typeof given[0] !== 'string' || !given[0]) {
        throw new TypeError(`${call}: name one place, a chatFileName as SillyTavern's getCurrentChatId() gives it, or a characterAvatar such as 'Mira.png'`);
    }
    return chatFileName ? { chatId: chatFileName } : { characterAvatar };
}

/**
 * The keys `setKeys()` stores, as the edit dialog's Save keys takes them: trimmed, each once, in their order.
 * @param {unknown} keys
 * @param {string} call
 * @returns {string[]}
 * @throws {TypeError} For keys that are not strings on one line, or that Similharity would not store
 */
function editedKeysOf(keys, call) {
    const edited = editedKeys(oneLineNamesOf(keys, call, 'keys').join('\n'));
    if (edited.problem) throw new TypeError(`${call}: ${edited.problem}`);
    return edited.keys;
}

/**
 * Why entries named by uid and title cannot be written, as the book holds them now: `no-entry` for a uid it does not
 * hold, `entry-changed` for one that now holds an entry of another title; null when each is there as named.
 * @param {object[]} bookEntries - The book's entries, as SillyTavern loads it
 * @param {Array<{uid: number, title: string}>} named
 * @returns {string|null}
 */
function namedEntriesRefusalOf(bookEntries, named) {
    const byUid = new Map(bookEntries.map(entry => [Number(entry.uid), entry]));
    for (const { uid, title } of named) {
        const entry = byUid.get(uid);
        if (!entry) return PUBLIC_API_REASONS.noEntry;
        if (entryTitle(entry) !== title) return PUBLIC_API_REASONS.entryChanged;
    }
    return null;
}

/**
 * The `loreBase` group's calls, answering from the readiness and settings store public-api.js keeps, and asking the
 * user through its write questions.
 * @param {object} parts
 * @param {() => boolean} parts.isReady
 * @param {() => object} parts.readSettings - VectFox settings, the store itself
 * @param {{mayWrite: (owner: string, groupId: string) => Promise<boolean>,
 *   mayRunAfterAsking: (owner: string, groupId: string, question: object) => Promise<boolean>}} parts.writeQuestions
 * @returns {{listBooks: Function, readBook: Function, setSelection: Function, setPins: Function, setLock: Function,
 *   newSelection: Function, renameSelection: Function, deleteSelection: Function, setKeys: Function,
 *   regenerateKeys: Function, writeMissing: Function}}
 */
export function createLoreBaseGroup({ isReady, readSettings, writeQuestions }) {
    /**
     * `loreBase.listBooks()`: every lorebook with a LoreBase record, each with its selections, in the order they were
     * made, and whether each is the one the open chat uses, as the WorldInfo page reads it.
     * @returns {Readonly<object>} `{ ok: true, books }`, or a refusal with `not-ready` or `backend-unsupported`
     */
    function listBooks() {
        if (!isReady()) return refusal(PUBLIC_API_REASONS.notReady);
        if (!isLoreBaseBackend(readSettings())) return refusal(PUBLIC_API_REASONS.backendUnsupported);
        return loreBooksAnswer(loreBookRecords().map(({ bookName, selections }) => {
            const inUseId = selectionInUseHere(bookName)?.id ?? null;
            return { bookName, selections: selections.map(selection => ({ ...selection, entryUids: selectedUidsOf(selection), isInUse: selection.id === inUseId })) };
        }));
    }

    /**
     * `loreBase.readBook()`: every entry of one lorebook as SillyTavern loads it now, selected or not, with its title,
     * whether LoreBase decides it, its keys, where its keys and vectors stand, and whether it is ready. Its keys and
     * vectors are read at the call, as the selection screen reads them when it opens a book.
     * @param {{bookName: string}} request
     * @returns {Promise<Readonly<object>>} `{ ok: true, bookName, entries }`, or a refusal with `not-ready`,
     *   `backend-unsupported`, `no-book` or `read-failed`
     * @throws {TypeError} When the request cannot be right, as a rejection
     */
    async function readBook(request) {
        const call = 'VectFox.loreBase.readBook()';
        const { bookName } = requestObjectOf(request, call, '{ bookName }');
        bookNameOf(bookName, call);
        if (!isReady()) return refusal(PUBLIC_API_REASONS.notReady);
        const settings = readSettings();
        if (!isLoreBaseBackend(settings)) return refusal(PUBLIC_API_REASONS.backendUnsupported);
        try {
            const states = await readBookEntryStates(bookName, settings);
            if (!states) return refusal(PUBLIC_API_REASONS.noBook);
            return loreBookAnswer({
                bookName,
                entries: states.map(state => ({
                    uid: Number(state.entry.uid),
                    title: entryTitle(state.entry),
                    isDecided: state.isDecided,
                    keys: state.keys,
                    keyStatus: state.keyState.status,
                    vectorStatus: state.vectorState.status,
                    isReady: state.isReady,
                })),
            });
        } catch (error) {
            log.warn(`VectFox public API: readBook could not read lorebook "${bookName}", so it answers read-failed:`, error);
            return refusal(PUBLIC_API_REASONS.readFailed);
        }
    }

    /**
     * Why a write to one book is refused now, the lasting reasons first: `no-book`; `no-selection` for a selection named that
     * the book lacks; `last-selection` for a delete of its only one; `no-entry` or `entry-changed` for an entry named
     * that it no longer holds as named; then `busy` while LoreBase writes, and for a change to the book's selections
     * while the selection screen shows the book.
     * @param {object} target
     * @param {string} target.bookName
     * @param {string|null} [target.selectionId] - A selection the write names
     * @param {Array<{uid: number, title: string}>|null} [target.entries] - Entries the write names
     * @param {boolean} [target.isSelectionChange] - Whether it changes the book's selections, which the screen saves over
     * @param {boolean} [target.isDeletingSelection] - Whether it deletes the selection named
     * @returns {Promise<string|null>}
     * @throws {Error} When SillyTavern cannot load the book's entries
     */
    async function writeRefusalOf({ bookName, selectionId = null, entries = null, isSelectionChange = true, isDeletingSelection = false }) {
        if (!hasSillyTavernBook(bookName)) return PUBLIC_API_REASONS.noBook;
        const selections = loreSelectionsOf(bookName);
        if (selectionId !== null && !selections.some(selection => selection.id === selectionId)) return PUBLIC_API_REASONS.noSelection;
        if (isDeletingSelection && selections.length === 1) return PUBLIC_API_REASONS.lastSelection;
        const entryRefusal = entries ? namedEntriesRefusalOf(await loadBookEntries(bookName), entries) : null;
        if (entryRefusal) return entryRefusal;
        if (isLoreBaseWriting() || (isSelectionChange && selectionScreenBookName() === bookName)) return PUBLIC_API_REASONS.busy;
        return null;
    }

    /**
     * One write of the `lorebase` group: refused before VectFox is ready, off Qdrant, or by its target as it stands;
     * then the user's answer, the group's question or the call's own; then refused again by its target, as a write, a
     * delete or the selection screen may have come while the question waited; then written. A throw answers
     * `write-failed`.
     * @param {object} write
     * @param {string} write.owner
     * @param {string} write.what - The write, as the console names it
     * @param {() => Promise<string|null>} write.refusalOf - Why its target refuses it now, or null
     * @param {(() => object)|null} [write.questionOf] - The call's own question, for a call that asks every time
     * @param {(settings: object) => Promise<Readonly<object>>} write.run - Writes, and gives the answer
     * @returns {Promise<Readonly<object>>}
     */
    async function writeOnAnswer({ owner, what, refusalOf, questionOf = null, run }) {
        if (!isReady()) return refusal(PUBLIC_API_REASONS.notReady);
        const settings = readSettings();
        if (!isLoreBaseBackend(settings)) return refusal(PUBLIC_API_REASONS.backendUnsupported);
        try {
            const before = await refusalOf();
            if (before) return refusal(before);
            const isAllowed = questionOf
                ? await writeQuestions.mayRunAfterAsking(owner, LOREBASE_WRITE_GROUP, questionOf())
                : await writeQuestions.mayWrite(owner, LOREBASE_WRITE_GROUP);
            if (!isAllowed) return refusal(PUBLIC_API_REASONS.declined);
            const after = await refusalOf();
            if (after) return refusal(after);
            return await run(settings);
        } catch (error) {
            log.warn(`VectFox public API: ${owner}'s ${what} did not get through, so it answers write-failed:`, error);
            return refusal(PUBLIC_API_REASONS.writeFailed);
        }
    }

    /**
     * `loreBase.setSelection()`: sets the entries a selection holds, after the group's answer, as the selection screen
     * saves them; the vectors of the entries no selection of the book holds now go, as when the screen closes. An entry
     * LoreBase cannot decide, as a constant one, is held and stays undecided. Keys and vectors of the entries added are
     * not written: `writeMissing` writes them.
     * @param {{owner: string, bookName: string, selectionId: string, entries: Array<{uid: number, title: string}>}} request
     * @returns {Promise<Readonly<object>>} `{ ok: true }`, or a refusal (writeRefusalOf, writeOnAnswer)
     * @throws {TypeError} When the request cannot be right, as a rejection
     */
    async function setSelection(request) {
        const call = 'VectFox.loreBase.setSelection()';
        const { owner, bookName, selectionId, entries } = requestObjectOf(request, call, '{ owner, bookName, selectionId, entries }');
        writeOwnerOf(owner, call);
        bookNameOf(bookName, call);
        selectionIdOf(selectionId, call);
        const named = selectedEntriesOf(entries, call);
        return writeOnAnswer({
            owner,
            what: `setSelection of lorebook "${bookName}"`,
            refusalOf: () => writeRefusalOf({ bookName, selectionId, entries: named }),
            run: async (settings) => {
                setLoreBookSelection(bookName, selectionId, named.map(entry => entry.uid));
                await pruneBookVectors(bookName, settings);
                log.lifecycle(`VectFox public API: ${owner} set selection ${selectionId} of lorebook "${bookName}" to ${counted(named.length, 'entry', 'entries')}`);
                return writtenAnswer();
            },
        });
    }

    /**
     * `loreBase.setPins()`: sets the section names whose parts a selection keeps whenever their entry is picked, after
     * the group's answer.
     * @param {{owner: string, bookName: string, selectionId: string, sectionNames: string[]}} request
     * @returns {Promise<Readonly<object>>} `{ ok: true }`, or a refusal (writeRefusalOf, writeOnAnswer)
     * @throws {TypeError} When the request cannot be right, as a rejection
     */
    async function setPins(request) {
        const call = 'VectFox.loreBase.setPins()';
        const { owner, bookName, selectionId, sectionNames } = requestObjectOf(request, call, '{ owner, bookName, selectionId, sectionNames }');
        writeOwnerOf(owner, call);
        bookNameOf(bookName, call);
        selectionIdOf(selectionId, call);
        const pinned = oneLineNamesOf(sectionNames, call, 'sectionNames');
        return writeOnAnswer({
            owner,
            what: `setPins of lorebook "${bookName}"`,
            refusalOf: () => writeRefusalOf({ bookName, selectionId }),
            run: async () => {
                setLoreBookPins(bookName, selectionId, pinned);
                log.lifecycle(`VectFox public API: ${owner} set the pins of selection ${selectionId} of lorebook "${bookName}"`);
                return writtenAnswer();
            },
        });
    }

    /**
     * `loreBase.setLock()`: locks a selection to a chat or a character, which takes that lock off the book's other
     * selections, or unlocks it, after the group's answer, as the selection screen's lock switches do.
     * @param {{owner: string, bookName: string, selectionId: string, chatFileName?: string, characterAvatar?: string,
     *   isLocked: boolean}} request - One of chatFileName and characterAvatar
     * @returns {Promise<Readonly<object>>} `{ ok: true }`, or a refusal (writeRefusalOf, writeOnAnswer)
     * @throws {TypeError} When the request cannot be right, as a rejection
     */
    async function setLock(request) {
        const call = 'VectFox.loreBase.setLock()';
        const { owner, bookName, selectionId, isLocked, ...place } = requestObjectOf(request, call, '{ owner, bookName, selectionId, chatFileName or characterAvatar, isLocked }');
        writeOwnerOf(owner, call);
        bookNameOf(bookName, call);
        selectionIdOf(selectionId, call);
        const where = lockPlaceOf(place, call);
        if (typeof isLocked !== 'boolean') throw new TypeError(`${call}: isLocked must be true to lock it there, or false to unlock it`);
        return writeOnAnswer({
            owner,
            what: `setLock of lorebook "${bookName}"`,
            refusalOf: () => writeRefusalOf({ bookName, selectionId }),
            run: async () => {
                setLoreSelectionLock(bookName, selectionId, where, isLocked);
                log.lifecycle(`VectFox public API: ${owner} ${isLocked ? 'locked' : 'unlocked'} selection ${selectionId} of lorebook "${bookName}" `
                    + `${isLocked ? 'to' : 'from'} ${where.chatId ? `chat "${where.chatId}"` : `character ${where.characterAvatar}`}`);
                return writtenAnswer();
            },
        });
    }

    /**
     * `loreBase.newSelection()`: a copy of one of the book's selections, its entries and pins but none of its locks, or
     * on a book with none its first, named after the book with nothing selected, after the group's answer. Locked
     * nowhere: setLock puts it in use.
     * @param {{owner: string, bookName: string, fromSelectionId?: string}} request - fromSelectionId: the selection to
     *   copy; left out, the book's first
     * @returns {Promise<Readonly<object>>} `{ ok: true, selectionId, name }`, or a refusal (writeRefusalOf, writeOnAnswer)
     * @throws {TypeError} When the request cannot be right, as a rejection
     */
    async function newSelection(request) {
        const call = 'VectFox.loreBase.newSelection()';
        const { owner, bookName, fromSelectionId = null } = requestObjectOf(request, call, '{ owner, bookName, fromSelectionId }, fromSelectionId optional');
        writeOwnerOf(owner, call);
        bookNameOf(bookName, call);
        const sourceId = fromSelectionId === null ? null : selectionIdOf(fromSelectionId, call, 'fromSelectionId');
        return writeOnAnswer({
            owner,
            what: `newSelection of lorebook "${bookName}"`,
            refusalOf: () => writeRefusalOf({ bookName, selectionId: sourceId }),
            run: async () => {
                const selection = newLoreSelection(bookName, sourceId);
                log.lifecycle(`VectFox public API: ${owner} made selection "${selection.name}" of lorebook "${bookName}"`);
                return newSelectionAnswer(selection);
            },
        });
    }

    /**
     * `loreBase.renameSelection()`: renames a selection, after the group's answer.
     * @param {{owner: string, bookName: string, selectionId: string, name: string}} request
     * @returns {Promise<Readonly<object>>} `{ ok: true }`, or a refusal (writeRefusalOf, writeOnAnswer)
     * @throws {TypeError} When the request cannot be right, as a rejection
     */
    async function renameSelection(request) {
        const call = 'VectFox.loreBase.renameSelection()';
        const { owner, bookName, selectionId, name } = requestObjectOf(request, call, '{ owner, bookName, selectionId, name }');
        writeOwnerOf(owner, call);
        bookNameOf(bookName, call);
        selectionIdOf(selectionId, call);
        if (typeof name !== 'string' || !name.trim() || /[\r\n]/.test(name)) throw new TypeError(`${call}: name must be a selection's new name, on one line`);
        return writeOnAnswer({
            owner,
            what: `renameSelection of lorebook "${bookName}"`,
            refusalOf: () => writeRefusalOf({ bookName, selectionId }),
            run: async () => {
                renameLoreSelection(bookName, selectionId, name);
                log.lifecycle(`VectFox public API: ${owner} renamed selection ${selectionId} of lorebook "${bookName}"`);
                return writtenAnswer();
            },
        });
    }

    /**
     * `loreBase.deleteSelection()`: deletes a selection with its entries, pins and locks, and the vectors of the
     * entries no other selection holds, after a question every time in the selection delete's own words; a Deny of the
     * `lorebase` group answers `declined` with no question. A book's last selection stays: Remove from LoreBase removes
     * the book.
     * @param {{owner: string, bookName: string, selectionId: string}} request
     * @returns {Promise<Readonly<object>>} `{ ok: true }`, or a refusal (writeRefusalOf, writeOnAnswer)
     * @throws {TypeError} When the request cannot be right, as a rejection
     */
    async function deleteSelection(request) {
        const call = 'VectFox.loreBase.deleteSelection()';
        const { owner, bookName, selectionId } = requestObjectOf(request, call, '{ owner, bookName, selectionId }');
        writeOwnerOf(owner, call);
        bookNameOf(bookName, call);
        selectionIdOf(selectionId, call);
        return writeOnAnswer({
            owner,
            what: `deleteSelection of lorebook "${bookName}"`,
            refusalOf: () => writeRefusalOf({ bookName, selectionId, isDeletingSelection: true }),
            questionOf: () => {
                const { name } = loreSelectionsOf(bookName).find(selection => selection.id === selectionId);
                return deleteSelectionQuestionOf(owner, { bookName, selectionLines: deleteSelectionLines(name) });
            },
            run: async (settings) => {
                const { selectionName } = await deleteLoreSelectionWithVectors(bookName, selectionId, settings);
                log.lifecycle(`VectFox public API: ${owner} deleted selection "${selectionName}" of lorebook "${bookName}"`);
                return writtenAnswer();
            },
        });
    }

    /**
     * One entry of a book as SillyTavern loads it now, by its uid, for a key write its refusals let through.
     * @param {string} bookName
     * @param {number} uid
     * @returns {Promise<object>}
     */
    const bookEntryOf = async (bookName, uid) => (await loadBookEntries(bookName)).find(entry => Number(entry.uid) === uid);

    /**
     * `loreBase.setKeys()`: stores one entry's keys, replacing any it had, after the group's answer, as the edit
     * dialog's Save keys does.
     * @param {{owner: string, bookName: string, uid: number, title: string, keys: string[]}} request
     * @returns {Promise<Readonly<object>>} `{ ok: true, keys }`, the keys as stored, or a refusal (writeRefusalOf,
     *   writeOnAnswer)
     * @throws {TypeError} When the request cannot be right, as a rejection
     */
    async function setKeys(request) {
        const call = 'VectFox.loreBase.setKeys()';
        const { owner, bookName, uid, title, keys } = requestObjectOf(request, call, '{ owner, bookName, uid, title, keys }');
        writeOwnerOf(owner, call);
        bookNameOf(bookName, call);
        const named = namedEntryOf(uid, title, call);
        const stored = editedKeysOf(keys, call);
        return writeOnAnswer({
            owner,
            what: `setKeys of entry ${uid} in lorebook "${bookName}"`,
            refusalOf: () => writeRefusalOf({ bookName, entries: [named], isSelectionChange: false }),
            run: async () => {
                await saveEditedKeys(bookName, await bookEntryOf(bookName, uid), stored);
                log.lifecycle(`VectFox public API: ${owner} set the keys of entry ${uid} in lorebook "${bookName}"`);
                return storedKeysAnswer(stored);
            },
        });
    }

    /**
     * `loreBase.regenerateKeys()`: has LoreBase's model write one entry's keys anew, one call, and stores them,
     * replacing any it had, after the group's answer. Keys LoreBase cannot write now, as with no model set, answer
     * `write-failed` with no question, the console saying why; a model the provider refuses shows VectFox's popup.
     * @param {{owner: string, bookName: string, uid: number, title: string}} request
     * @returns {Promise<Readonly<object>>} `{ ok: true, keys }`, the keys as stored, none when the model found nothing to
     *   key, or a refusal (writeRefusalOf, writeOnAnswer)
     * @throws {TypeError} When the request cannot be right, as a rejection
     */
    async function regenerateEntryKeys(request) {
        const call = 'VectFox.loreBase.regenerateKeys()';
        const { owner, bookName, uid, title } = requestObjectOf(request, call, '{ owner, bookName, uid, title }');
        writeOwnerOf(owner, call);
        bookNameOf(bookName, call);
        const named = namedEntryOf(uid, title, call);
        return writeOnAnswer({
            owner,
            what: `regenerateKeys of entry ${uid} in lorebook "${bookName}"`,
            refusalOf: async () => {
                const refused = await writeRefusalOf({ bookName, entries: [named], isSelectionChange: false });
                if (refused) return refused;
                const problem = writingProblem(readSettings(), [KEYS]);
                if (!problem) return null;
                log.warn(`VectFox public API: ${owner}'s regenerateKeys answers write-failed, as LoreBase cannot write keys now: ${problem}`);
                return PUBLIC_API_REASONS.writeFailed;
            },
            run: async (settings) => {
                const entry = await bookEntryOf(bookName, uid);
                let keys;
                try {
                    keys = await regenerateKeys(entry, settings);
                } catch (error) {
                    if (error?.kind === 'model_config') notifyInvalidModel(error.message);
                    throw error;
                }
                await saveEditedKeys(bookName, entry, keys);
                log.lifecycle(`VectFox public API: ${owner} had LoreBase's model write ${counted(keys.length, 'key')} for entry ${uid} in lorebook "${bookName}"`);
                return storedKeysAnswer(keys);
            },
        });
    }

    /**
     * `loreBase.writeMissing()`: writes what the selected entries LoreBase decides in the named books lack, their keys,
     * one call to LoreBase's model each, then their vectors, under the progress panel with its Stop, as Generate all
     * does, after a question every time naming how many; a Deny of the `lorebase` group answers `declined` with no
     * question. It locks no book, as setLock does that. With nothing to write it asks nothing and answers zeros; what
     * cannot be read, or written now, as with no model set, answers `write-failed` with no question, the console saying
     * why. It answers once the run ends.
     * @param {{owner: string, bookNames: string[]}} request
     * @returns {Promise<Readonly<object>>} `{ ok: true, keysWritten, vectorsWritten, failed, stopped }`, or a refusal
     *   with `not-ready`, `backend-unsupported`, `no-book`, `busy`, `declined` or `write-failed`
     * @throws {TypeError} When the request cannot be right, as a rejection
     */
    async function writeMissingOf(request) {
        const call = 'VectFox.loreBase.writeMissing()';
        const { owner, bookNames } = requestObjectOf(request, call, '{ owner, bookNames }');
        writeOwnerOf(owner, call);
        if (!Array.isArray(bookNames) || !bookNames.length) throw new TypeError(`${call}: bookNames must list 1 or more lorebooks' names, as listBooks gives them`);
        const names = [...new Set(bookNames.map(bookName => bookNameOf(bookName, call)))];
        if (!isReady()) return refusal(PUBLIC_API_REASONS.notReady);
        const settings = readSettings();
        if (!isLoreBaseBackend(settings)) return refusal(PUBLIC_API_REASONS.backendUnsupported);
        if (!names.every(hasSillyTavernBook)) return refusal(PUBLIC_API_REASONS.noBook);
        if (isLoreBaseWriting()) return refusal(PUBLIC_API_REASONS.busy);
        const books = `lorebooks ${names.map(name => `"${name}"`).join(', ')}`;
        let pending;
        try {
            pending = await selectedEntriesNotReady(settings, { isRereading: true, bookNames: names });
        } catch (error) {
            log.warn(`VectFox public API: ${owner}'s writeMissing could not read what the selected entries of ${books} lack, so it answers write-failed:`, error);
            return refusal(PUBLIC_API_REASONS.writeFailed);
        }
        if (pending.unreadBooks) {
            log.warn(`VectFox public API: ${owner}'s writeMissing answers write-failed, as ${counted(pending.unreadBooks, 'lorebook')} of ${books} could not be read`);
            return refusal(PUBLIC_API_REASONS.writeFailed);
        }
        if (!pending.count) return writeMissingAnswer({ keysWritten: 0, vectorsWritten: 0, failed: 0, stopped: 0 });
        const missing = missingCountsOf(pending);
        const problem = writingProblem(settings, kindsLacking(missing));
        if (problem) {
            log.warn(`VectFox public API: ${owner}'s writeMissing answers write-failed, as LoreBase cannot write what ${books} lack now: ${problem}`);
            return refusal(PUBLIC_API_REASONS.writeFailed);
        }
        const question = writeMissingQuestionOf(owner, { bookNames: pending.books.map(book => book.bookName), count: pending.count, ...missing });
        if (!await writeQuestions.mayRunAfterAsking(owner, LOREBASE_WRITE_GROUP, question)) return refusal(PUBLIC_API_REASONS.declined);
        // Read again as the run starts: another run may have begun while the question waited.
        if (isLoreBaseWriting()) return refusal(PUBLIC_API_REASONS.busy);
        try {
            const outcome = await writeMissing(settings, BOTH_KINDS, { pending, booksWithChosenLocks: names, bookNames: names });
            log.lifecycle(`VectFox public API: ${owner}'s writeMissing wrote the keys of ${counted(outcome.keysWritten, 'entry', 'entries')} and the vectors of `
                + `${counted(outcome.vectorsWritten, 'entry', 'entries')} in ${books}`);
            return writeMissingAnswer(outcome);
        } catch (error) {
            log.warn(`VectFox public API: ${owner}'s writeMissing in ${books} did not get through, so it answers write-failed:`, error);
            return refusal(PUBLIC_API_REASONS.writeFailed);
        }
    }

    return {
        listBooks, readBook, setSelection, setPins, setLock, newSelection, renameSelection, deleteSelection, setKeys,
        regenerateKeys: regenerateEntryKeys, writeMissing: writeMissingOf,
    };
}
