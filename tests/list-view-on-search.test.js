/**
 * listViewAfterSearchWord (src/shared/list-view-on-search.js), what a list with a search box shows as its word changes:
 * a word typed into an empty box starts the search and keeps the list's view; another word starts the search again and
 * keeps that view; clearing the word shows it again; a word of spaces is no search and changes nothing. The view is
 * any value the list keeps, a page index or how many rows it shows and how far it is scrolled.
 */
import { describe, expect, it } from 'vitest';
import { listViewAfterSearchWord } from '../src/shared/list-view-on-search.js';

describe('listViewAfterSearchWord', () => {
    it('starts a search on its start view and keeps the view the list had', () => {
        expect(listViewAfterSearchWord({ previousWord: '', word: 'Mara', view: 2, viewBeforeSearch: 0, startView: 0 }))
            .toEqual({ view: 0, viewBeforeSearch: 2 });
    });

    it('starts another word on the start view and keeps the view from before the search', () => {
        expect(listViewAfterSearchWord({ previousWord: 'Mar', word: 'Mara', view: 1, viewBeforeSearch: 2, startView: 0 }))
            .toEqual({ view: 0, viewBeforeSearch: 2 });
    });

    it('shows the view from before the search once the word is cleared, spaces counting as cleared', () => {
        expect(listViewAfterSearchWord({ previousWord: 'Mara', word: '', view: 1, viewBeforeSearch: 2, startView: 0 }))
            .toEqual({ view: 2, viewBeforeSearch: 2 });
        expect(listViewAfterSearchWord({ previousWord: 'Mara', word: '  ', view: 1, viewBeforeSearch: 2, startView: 0 }))
            .toEqual({ view: 2, viewBeforeSearch: 2 });
    });

    it('changes nothing for a word of spaces typed into an empty box', () => {
        expect(listViewAfterSearchWord({ previousWord: '', word: '   ', view: 2, viewBeforeSearch: 0, startView: 0 }))
            .toEqual({ view: 2, viewBeforeSearch: 0 });
    });

    it('keeps a view of rows shown and scroll as it is, whole', () => {
        const startView = { shownLimit: 100, scrollTop: 0 };
        const browsed = { shownLimit: 300, scrollTop: 4321 };
        const searching = listViewAfterSearchWord({ previousWord: '', word: 'bell', view: browsed, viewBeforeSearch: startView, startView });
        expect(searching).toEqual({ view: startView, viewBeforeSearch: browsed });
        expect(listViewAfterSearchWord({ previousWord: 'bell', word: '', view: { shownLimit: 200, scrollTop: 90 }, viewBeforeSearch: searching.viewBeforeSearch, startView }).view)
            .toBe(browsed);
    });
});
