/**
 * @vitest-environment jsdom
 *
 * StoryArc's Entity tab, on the page's real code and markup: a row's Merge panel offers as the name to keep the other
 * people's names, all of them whatever the search, never the row's own name, and never a person known only by a title
 * (sub_tags "title"), who gets no row. With people the only kind of name, the tab offers no choice of kind.
 */
/* global document -- this file runs under the jsdom environment */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { storyArcPageMarkup } from '../src/features/eventbase/story-arc-page-markup.js';

const host = vi.hoisted(() => ({
    events: [
        { _hash: 1, event_id: 'e1', text: 'Mara and Tobin meet the Tide Queen at the Harbor Library.', characters: ['Mara', 'Tobin', 'the Tide Queen'], locations: ['Harbor Library'], sub_tags: { 'the Tide Queen': ['title'] } },
        { _hash: 2, event_id: 'e2', text: 'Elsie climbs the Lighthouse.', characters: ['Elsie'], locations: ['Lighthouse'], sub_tags: {} },
        { _hash: 3, event_id: 'e3', text: 'Tobin sells flour at the Old Mill.', characters: ['Tobin'], locations: ['Old Mill'], sub_tags: {} },
    ],
}));

vi.mock('../src/sillytavern/log.js', () => ({ log: { error: () => {}, warn: () => {} } }));
vi.mock('../src/features/eventbase/story-arc-web.js', () => ({
    drawStoryWeb: async () => ({ destroy: () => {}, setPaused: () => {}, setLines: () => {} }),
}));
vi.mock('../src/features/eventbase/story-arc-links.js', () => ({
    readChatStoryEvents: async () => ({ events: host.events, registryKey: 'a-collection', problem: '' }),
}));
vi.mock('../src/features/eventbase/story-arc-entities.js', () => ({
    readEntityMerges: () => ({}),
    saveEntityMerges: () => {},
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

/** Open the Merge panel of a row, and read the names it offers. */
function namesOfferedToKeep(rowName) {
    const mergeButton = [...document.querySelectorAll('[data-entity-action="merge"]')].find(button => button.dataset.name === rowName);
    mergeButton.click();
    return [...document.querySelectorAll('#VectFox_story_arc_entity_names option')].map(option => option.value).sort();
}

describe('StoryArc Merge panel, the names offered to keep', () => {
    beforeEach(async () => {
        vi.resetModules();
        vi.stubGlobal('matchMedia', () => ({ matches: false }));
        document.body.innerHTML = storyArcPageMarkup();
        const { showStoryArcPage, wireStoryArcPage } = await import('../src/features/eventbase/story-arc-page.js');
        wireStoryArcPage({});
        await showStoryArcPage();
    });

    it('lists the people by name, a person known only by a title not among them, with no choice of kind', () => {
        expect(rowNames()).toEqual(['Tobin', 'Elsie', 'Mara']);
        expect(document.getElementById('VectFox_story_arc_entity_kind')).toBeNull();
    });

    it('are the other people only', () => {
        expect(namesOfferedToKeep('Elsie')).toEqual(['Mara', 'Tobin']);
    });

    it('are every other person, the ones the search hides included', () => {
        typeSearch('Tob');
        expect(namesOfferedToKeep('Tobin')).toEqual(['Elsie', 'Mara']);
    });
});
