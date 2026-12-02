/**
 * ============================================================================
 * LIST VIEW ON SEARCH
 * ============================================================================
 * What a list with a search box shows after the word in the box changes. A list's view is whatever says how far into
 * it someone has gone: the page a paged list shows, or how many rows a list with Show more shows and how far its pane
 * is scrolled. A word typed into an empty box shows the search from its start and keeps the view the list had, which
 * clearing the word shows again, whatever words and pages the search went through. A word of spaces searches nothing,
 * as every list's search ignores spaces, and changes nothing.
 * ============================================================================
 */

/**
 * The view a list shows after its search word changes, and the view it had before the search.
 *
 * @template View
 * @param {object} change
 * @param {string} change.previousWord - The search word the list shows
 * @param {string} change.word - The search word now in the box
 * @param {View} change.view - The view the list shows
 * @param {View} change.viewBeforeSearch - The view the list had when its search word was typed; read only while searching
 * @param {View} change.startView - The view a search starts on
 * @returns {{view: View, viewBeforeSearch: View}}
 */
export function listViewAfterSearchWord({ previousWord, word, view, viewBeforeSearch, startView }) {
    const wasSearching = previousWord.trim() !== '';
    const isSearching = word.trim() !== '';
    if (isSearching) return { view: startView, viewBeforeSearch: wasSearching ? viewBeforeSearch : view };
    if (wasSearching) return { view: viewBeforeSearch, viewBeforeSearch };
    return { view, viewBeforeSearch };
}
