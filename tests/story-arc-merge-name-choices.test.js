/**
 * @vitest-environment jsdom
 *
 * StoryArc's Entity tab, on the page's real code and markup: a row's Merge panel offers as the name to keep the other
 * names of the category shown, or of every one under All, all of them whatever the search, never the row's own name, and
 * never a person known only by a title (sub_tags "title"), who gets no row. Before it saves, Merge asks with the longer
 * names that stay entities of their own, never a name of the entity being merged.
 */
/* global document -- this file runs under the jsdom environment */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { storyArcPageMarkup } from '../src/features/eventbase/story-arc-page-markup.js';

const host = vi.hoisted(() => ({
    merges: {},
    questions: [],
    events: [
        { _hash: 1, event_id: 'e1', text: 'Mara and Tobin meet the Tide Queen at the Harbor Library.', characters: ['Mara', 'Tobin', 'the Tide Queen'], locations: ['Harbor Library'], sub_tags: { 'the Tide Queen': ['title'] } },
        { _hash: 2, event_id: 'e2', text: 'Elsie climbs the Lighthouse.', characters: ['Elsie'], locations: ['Lighthouse'], sub_tags: {} },
        { _hash: 3, event_id: 'e3', text: 'Tobin sells flour at the Old Mill.', characters: ['Tobin'], locations: ['Old Mill'], sub_tags: {} },
    ],
}));

vi.mock('../src/sillytavern/log.js', () => ({ log: { error: () => {}, warn: () => {} } }));
vi.mock('../src/sillytavern/popup.js', () => ({ confirmPopup: async (lines) => { host.questions.push(lines); return false; } }));
vi.mock('../src/features/eventbase/story-arc-web.js', () => ({
    drawStoryWeb: async () => ({ destroy: () => {}, setPaused: () => {}, setLines: () => {} }),
}));
vi.mock('../src/features/eventbase/story-arc-links.js', () => ({
    readChatStoryEvents: async () => ({ events: host.events, registryKey: 'a-collection', problem: '' }),
}));
vi.mock('../src/features/eventbase/story-arc-entities.js', () => ({
    readEntityNameRules: () => ({ merges: host.merges, categories: {}, wordKinds: {} }),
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

function press(action, rowName) {
    [...document.querySelectorAll(`[data-entity-action="${action}"]`)].find(button => button.dataset.name === rowName).click();
}

function showCategory(category) {
    const choice = document.getElementById('VectFox_story_arc_entity_category');
    choice.value = category;
    choice.dispatchEvent(new Event('change'));
}

/** Open the Merge panel of a row, and read the names it offers. */
function namesOfferedToKeep(rowName) {
    press('merge', rowName);
    return [...document.querySelectorAll('#VectFox_story_arc_entity_names option')].map(option => option.value).sort();
}

async function openEntityTab() {
    vi.resetModules();
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    document.body.innerHTML = storyArcPageMarkup();
    const { showStoryArcPage, wireStoryArcPage } = await import('../src/features/eventbase/story-arc-page.js');
    wireStoryArcPage({});
    await showStoryArcPage();
}

describe('StoryArc Merge panel, the names offered to keep', () => {
    beforeEach(openEntityTab);

    it('lists the people by name, a person known only by a title not among them', () => {
        showCategory('people');
        expect(rowNames()).toEqual(['Tobin', 'Elsie', 'Mara']);
    });

    it('are the other names of the category shown', () => {
        showCategory('people');
        expect(namesOfferedToKeep('Elsie')).toEqual(['Mara', 'Tobin']);
        showCategory('locations');
        expect(namesOfferedToKeep('Old Mill')).toEqual(['Harbor Library', 'Lighthouse']);
    });

    it('are those of every category under All', () => {
        expect(namesOfferedToKeep('Elsie')).toEqual(['Harbor Library', 'Lighthouse', 'Mara', 'Old Mill', 'Tobin']);
    });

    it('are every other name of the category, the ones the search hides included', () => {
        showCategory('people');
        typeSearch('Tob');
        expect(namesOfferedToKeep('Tobin')).toEqual(['Elsie', 'Mara']);
    });
});

describe('StoryArc Merge, the longer names its question says stay their own', () => {
    /** Merge a row's name into another on a tab opened with these merges, and read the names the question says stay. */
    async function namesSaidToStay({ merges, sourceName, targetName }) {
        Object.assign(host, { merges, questions: [] });
        await openEntityTab();
        press('merge', sourceName);
        document.getElementById('VectFox_story_arc_entity_merge_target').value = targetName;
        press('merge-confirm', sourceName);
        await vi.waitFor(() => expect(host.questions).toHaveLength(1));
        return host.questions[0].find(line => line.text.startsWith('Stays its own entity'))?.name;
    }

    it('are another entity\'s kept name that holds the name', async () => {
        expect(await namesSaidToStay({ merges: { 'Mara Vell': ['Marigold'] }, sourceName: 'Mara', targetName: 'Tobin' })).toBe('Mara Vell');
    });

    it('are never the kept name, nor a name already merged into it', async () => {
        expect(await namesSaidToStay({ merges: {}, sourceName: 'Mara', targetName: 'Mara Vell' })).toBeUndefined();
        const characters = ['石頭', '石頭君', '小石頭'];
        host.events = Array.from({ length: 3 }, (_, place) => ({ _hash: place, event_id: `s${place}`, text: characters.join(' '), characters, sub_tags: {} }));
        expect(await namesSaidToStay({ merges: { 大石頭: ['石頭君'] }, sourceName: '石頭', targetName: '大石頭' })).toBe('小石頭');
    });
});
