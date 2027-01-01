/**
 * @vitest-environment jsdom
 *
 * StoryArc's Entity tab, on the page's real code and markup: a search word shows its first page, and clearing the word
 * shows again the page the list was on when it was typed, whatever pages the search went through. A word of spaces
 * searches nothing and moves no page. Another category opens on its first page, the word kept.
 */
/* global document -- this file runs under the jsdom environment */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { storyArcPageMarkup } from '../src/features/eventbase/story-arc-page-markup.js';

const host = vi.hoisted(() => ({
    // 50 people, one event each: 3 pages of 20 rows.
    events: Array.from({ length: 50 }, (_, index) => {
        const name = `Person ${String(index + 1).padStart(2, '0')}`;
        return { _hash: index + 1, event_id: `e${index + 1}`, text: `${name} walks home.`, characters: [name] };
    }),
}));

vi.mock('../src/sillytavern/log.js', () => ({ log: { error: () => {}, warn: () => {} } }));
vi.mock('../src/features/eventbase/story-arc-web.js', () => ({
    drawStoryWeb: async () => ({ destroy: () => {}, setPaused: () => {}, setLines: () => {} }),
}));
vi.mock('../src/features/eventbase/story-arc-links.js', () => ({
    readChatStoryEvents: async () => ({ events: host.events, registryKey: 'a-collection', problem: '' }),
}));
vi.mock('../src/features/eventbase/story-arc-entities.js', () => ({
    readEntityNameRules: () => ({ merges: {}, categories: {}, wordKinds: {} }),
    saveEntityMerges: () => {},
    saveEntityCategories: () => {},
    hasCheckedNames: () => true,
    saveWordKindByUser: () => {},
    readHiddenEntityNames: () => [],
    saveHiddenEntityNames: () => {},
}));
vi.mock('../src/features/eventbase/story-arc-retrieval.js', () => ({ findStoryWebEvents: async () => ({}) }));

const rowNames = () => [...document.querySelectorAll('#VectFox_story_arc_entity_list .vfx-row-name')].map(name => name.textContent);

function typeSearch(word) {
    const search = document.getElementById('VectFox_story_arc_entity_search');
    search.value = word;
    search.dispatchEvent(new Event('input'));
}

const pressNextPage = () => document.querySelector('[data-entity-action="page-next"]').click();

describe('StoryArc Entity tab, the page a search leaves', () => {
    let firstPageRows;
    let thirdPageRows;

    beforeEach(async () => {
        vi.resetModules();
        vi.stubGlobal('matchMedia', () => ({ matches: false }));
        document.body.innerHTML = storyArcPageMarkup();
        const { showStoryArcPage, wireStoryArcPage } = await import('../src/features/eventbase/story-arc-page.js');
        wireStoryArcPage({});
        await showStoryArcPage();
        firstPageRows = rowNames();
        pressNextPage();
        pressNextPage();
        thirdPageRows = rowNames();
    });

    it('starts on page 3 of 3 for these tests', () => {
        expect(firstPageRows).toHaveLength(20);
        expect(thirdPageRows).toHaveLength(10);
        expect(thirdPageRows).not.toEqual(firstPageRows);
    });

    it('shows a search on its first page, and page 3 again once the word is cleared', () => {
        typeSearch('Person');
        expect(rowNames()).toEqual(firstPageRows);

        typeSearch('');
        expect(rowNames()).toEqual(thirdPageRows);
    });

    it('goes back to page 3 after the search changed its word and its page', () => {
        typeSearch('Pers');
        pressNextPage();
        typeSearch('Person');
        expect(rowNames()).toEqual(firstPageRows);
        pressNextPage();

        typeSearch('');
        expect(rowNames()).toEqual(thirdPageRows);
    });

    it('moves no page for a word of spaces', () => {
        typeSearch('   ');
        expect(rowNames()).toEqual(thirdPageRows);
    });

    it('opens another category on its first page, which clearing a word kept from before shows too', () => {
        typeSearch('Person');
        const category = document.getElementById('VectFox_story_arc_entity_category');
        category.value = 'people';
        category.dispatchEvent(new Event('change'));
        expect(rowNames()).toEqual(firstPageRows);

        typeSearch('');
        expect(rowNames()).toEqual(firstPageRows);
        pressNextPage();
        category.dispatchEvent(new Event('change'));
        expect(rowNames()).toEqual(firstPageRows);
    });
});
