/**
 * The `loreBase` group of the `VectFox` object (§3.1 of InternalProject/Vectfox/plans/public-api-writes.md): every
 * lorebook with a LoreBase record and its selections, and one book's entries with where their keys and vectors stand,
 * read through the functions LoreBase's own pages read them by, so an answer counts what the WorldInfo page's books
 * card and the selection screen show. Reads ask nothing. LoreBase keeps its keys and vectors on Qdrant only, so
 * elsewhere both calls answer `backend-unsupported`.
 */
import { log } from '../../sillytavern/log.js';
import { entryTitle, isLoreBaseBackend, loreBookRecords, readBookEntryStates, selectedUidsOf, selectionInUseHere } from '../lorebase/index.js';
import { PUBLIC_API_REASONS, loreBookAnswer, loreBooksAnswer, refusal, requestObjectOf } from './public-api-core.js';

/**
 * The `loreBase` group's calls, answering from the readiness and settings store public-api.js keeps.
 * @param {object} parts
 * @param {() => boolean} parts.isReady
 * @param {() => object} parts.readSettings - VectFox settings, the store itself
 * @returns {{listBooks: Function, readBook: Function}}
 */
export function createLoreBaseGroup({ isReady, readSettings }) {
    /**
     * `loreBase.listBooks()`: every lorebook with a LoreBase record, each with its selections, and whether each is the
     * one the open chat uses (selectionInUseHere, the WorldInfo page's), none of them with no chat open.
     * @returns {Readonly<object>} `{ ok: true, books }`, or a refusal with `not-ready` or `backend-unsupported`
     */
    function listBooks() {
        if (!isReady()) return refusal(PUBLIC_API_REASONS.notReady);
        if (!isLoreBaseBackend(readSettings())) return refusal(PUBLIC_API_REASONS.backendUnsupported);
        return loreBooksAnswer(loreBookRecords().map(({ bookName, selections }) => {
            const inUseId = selectionInUseHere(bookName)?.id ?? null;
            return {
                bookName,
                selections: selections.map(selection => ({ ...selection, entryUids: selectedUidsOf(selection), isInUse: selection.id === inUseId })),
            };
        }));
    }

    /**
     * `loreBase.readBook()`: every entry of one lorebook as SillyTavern loads it now, selected or not, each with
     * whether LoreBase decides it, its keys, where its keys and vectors stand, and whether it is ready, its keys and
     * vectors read now, as the selection screen reads them when it opens the book (readBookEntryStates).
     * @param {{bookName: string}} request
     * @returns {Promise<Readonly<object>>} `{ ok: true, bookName, entries }`, or a refusal with `not-ready`,
     *   `backend-unsupported`, `no-book` or `read-failed`
     * @throws {TypeError} When the request cannot be right, as a rejection
     */
    async function readBook(request) {
        const call = 'VectFox.loreBase.readBook()';
        const { bookName } = requestObjectOf(request, call, '{ bookName }');
        if (typeof bookName !== 'string' || !bookName) throw new TypeError(`${call}: bookName must be a lorebook's name, as listBooks gives it`);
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

    return { listBooks, readBook };
}
