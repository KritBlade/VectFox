/**
 * The one notification that a lorebook's LoreBase record or keys changed (§6 of
 * InternalProject/Vectfox/plans/executed/public-api-writes.md): its selections, their entries and locks, or its entries'
 * keys and where they stand, through VectFox's own pages or the public API. lorebase-books.js notes each record it
 * saves and lorebase-keys.js each key change; each book is told once its changes settle, so a call that sets a
 * selection, its name and its lock one after the other tells it once. The WorldInfo page's books card draws its list
 * again on it, and the public API sends it on as `vectfox_lorebase_book_changed`.
 */
import { log } from '../../sillytavern/log.js';

// How long after a book's last change its listeners are told, so a burst of changes tells them once.
const BOOK_CHANGE_SETTLE_MS = 1000;

// Each book waiting to be told, by name: the timer that tells it.
const settleTimers = new Map();
const changeListeners = new Set();

/**
 * Call `listener` with a book's name once its record or keys changed and the changes settled.
 * @param {(bookName: string) => void} listener
 * @returns {() => void} Stops the calls
 */
export function onLoreBookChange(listener) {
    changeListeners.add(listener);
    return () => changeListeners.delete(listener);
}

/**
 * Note that a book's record or keys changed: its listeners are told once no change of it came for
 * BOOK_CHANGE_SETTLE_MS.
 * @param {string} bookName
 */
export function noteLoreBookChanged(bookName) {
    clearTimeout(settleTimers.get(bookName));
    settleTimers.set(bookName, setTimeout(() => {
        settleTimers.delete(bookName);
        for (const listener of changeListeners) {
            try {
                listener(bookName);
            } catch (error) {
                log.warn(`LoreBase: a listener to the changes of lorebook "${bookName}" failed:`, error);
            }
        }
    }, BOOK_CHANGE_SETTLE_MS));
}
