/**
 * @vitest-environment jsdom
 *
 * StoryArc's Entity tab lists names by category, on the page's real code and markup: it opens on All, which lists every
 * name once with its category's icon, each time the page shows; the dropdown lists one category's names; and a row's
 * Change category puts its name in one category alone, saved for the chat's collection, or back where its events tag
 * it. Concepts says which events it leaves out.
 *
 * Names are made up and match no story.
 */
/* global document -- this file runs under the jsdom environment */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { storyArcPageMarkup } from '../src/features/eventbase/story-arc-page-markup.js';

const host = vi.hoisted(() => ({
    events: [
        { _hash: 1, event_id: 'e1', text: 'Mara reaches Vell Harbor.', characters: ['Mara'], locations: ['Vell Harbor'], concepts: ['hope'], schema_version: 1.3, source_window_start: 4, source_window_end: 5 },
        { _hash: 2, event_id: 'e2', text: 'Mara joins the Tidewatch at Vell Harbor.', characters: ['Mara'], locations: ['Vell Harbor'], concepts: ['Tidewatch'], schema_version: 1.4 },
        { _hash: 3, event_id: 'e3', text: 'The Tidewatch sails from Vell Harbor.', characters: [], locations: ['Vell Harbor'], concepts: ['Tidewatch'], schema_version: 1.4 },
    ],
    nameRules: { merges: {}, categories: {}, wordKinds: {} },
    savedCategories: [],
}));

vi.mock('../src/sillytavern/log.js', () => ({ log: { error: () => {}, warn: () => {} } }));
vi.mock('../src/features/eventbase/story-arc-web.js', () => ({
    drawStoryWeb: async () => ({ destroy: () => {}, setPaused: () => {}, setLines: () => {} }),
}));
vi.mock('../src/features/eventbase/story-arc-links.js', () => ({
    readChatStoryEvents: async () => ({ events: host.events, registryKey: 'qdrant:a-collection', problem: '' }),
}));
vi.mock('../src/features/eventbase/story-arc-entities.js', () => ({
    readEntityNameRules: () => host.nameRules,
    saveEntityMerges: () => {},
    saveEntityCategories: (key, categories) => host.savedCategories.push({ key, categories }),
    hasCheckedNames: () => true,
    saveWordKindByUser: () => {},
    readHiddenEntityNames: () => [],
    saveHiddenEntityNames: () => {},
}));
vi.mock('../src/features/eventbase/story-arc-retrieval.js', () => ({ findStoryWebEvents: async () => ({}) }));

const list = () => document.getElementById('VectFox_story_arc_entity_list');
const rowNames = () => [...list().querySelectorAll('.vfx-row-name')].map(name => name.textContent);
const iconOf = name => [...list().querySelectorAll('.vfx-row')].find(row => row.querySelector('.vfx-row-name').textContent === name).querySelector('.vfx-row-icon').className;
const categoryChoice = () => document.getElementById('VectFox_story_arc_entity_category');

function showCategory(category) {
    categoryChoice().value = category;
    categoryChoice().dispatchEvent(new Event('change'));
}

function press(action, name) {
    [...document.querySelectorAll(`[data-entity-action="${action}"]`)].find(button => button.dataset.name === name).click();
}

/** Open a row's Change category, pick a category ('' for as its events tag it) and press Change. */
function changeCategory(name, category) {
    press('category', name);
    document.getElementById('VectFox_story_arc_entity_chosen_category').value = category;
    press('category-confirm', name);
}

let showStoryArcPage;
let hideStoryArcPage;

beforeEach(async () => {
    vi.resetModules();
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    host.savedCategories = [];
    document.body.innerHTML = storyArcPageMarkup();
    let wireStoryArcPage;
    ({ showStoryArcPage, hideStoryArcPage, wireStoryArcPage } = await import('../src/features/eventbase/story-arc-page.js'));
    wireStoryArcPage({});
    await showStoryArcPage();
});

describe('StoryArc Entity tab, the category shown', () => {
    it('opens on All: every name once, each with its category\'s icon', () => {
        expect(categoryChoice().value).toBe('all');
        expect(rowNames()).toEqual(['Vell Harbor', 'Mara', 'Tidewatch']);
        expect(['Vell Harbor', 'Mara', 'Tidewatch'].map(iconOf)).toEqual([
            expect.stringContaining('fa-location-dot'), expect.stringContaining('fa-user'), expect.stringContaining('fa-lightbulb'),
        ]);
    });

    it('lists one category\'s names alone', () => {
        showCategory('people');
        expect(rowNames()).toEqual(['Mara']);
        showCategory('locations');
        expect(rowNames()).toEqual(['Vell Harbor']);
        showCategory('concepts');
        expect(rowNames()).toEqual(['Tidewatch']);
    });

    it('opens on All again the next time the page shows', async () => {
        showCategory('locations');
        hideStoryArcPage();
        await showStoryArcPage();

        expect(categoryChoice().value).toBe('all');
        expect(rowNames()).toEqual(['Vell Harbor', 'Mara', 'Tidewatch']);
    });

    it('lists the names again from the events Reload events reads', async () => {
        const readBefore = host.events;
        host.events = [...readBefore, { _hash: 4, event_id: 'e4', text: 'Tobin waits.', characters: ['Tobin'], locations: [] }];
        document.querySelector('[data-web-action="reload"]').click();

        await vi.waitFor(() => expect(rowNames()).toEqual(['Vell Harbor', 'Mara', 'Tidewatch', 'Tobin']));
        host.events = readBefore;
    });

    it('says under Concepts alone which events it leaves out', () => {
        expect(list().textContent).not.toContain('Vectorize Content');
        showCategory('concepts');
        expect(list().textContent).toContain('1 event from an older VectFox is left out, as concepts were themes then, such as trust. To add the story\'s own terms, read messages 4 to 5 again in Vectorize Content.');
        showCategory('locations');
        expect(list().textContent).not.toContain('Vectorize Content');
    });

    it('closes a panel left open in another category', () => {
        press('merge', 'Mara');
        showCategory('people');
        expect(document.getElementById('VectFox_story_arc_entity_merge_target')).toBeNull();
    });
});

describe('StoryArc Entity tab, Change category', () => {
    it('puts the name in that category alone, saves it for the chat\'s collection, and closes', () => {
        changeCategory('Tidewatch', 'people');

        expect(host.savedCategories).toEqual([{ key: 'qdrant:a-collection', categories: { tidewatch: 'people' } }]);
        expect(iconOf('Tidewatch')).toContain('fa-user');
        expect(document.getElementById('VectFox_story_arc_entity_chosen_category')).toBeNull();
        showCategory('people');
        expect(rowNames()).toEqual(['Mara', 'Tidewatch']);
        showCategory('concepts');
        expect(rowNames()).toEqual([]);
    });

    it('opens on the name\'s choice, and puts it back where its events tag it', () => {
        changeCategory('Tidewatch', 'people');
        press('category', 'Tidewatch');
        expect(document.getElementById('VectFox_story_arc_entity_chosen_category').value).toBe('people');
        press('category', 'Tidewatch');
        changeCategory('Tidewatch', '');

        expect(host.savedCategories.at(-1).categories).toEqual({});
        expect(iconOf('Tidewatch')).toContain('fa-lightbulb');
    });

    it('opens one panel at a time, and the same button closes it', () => {
        press('merge', 'Mara');
        press('category', 'Mara');
        expect(document.getElementById('VectFox_story_arc_entity_merge_target')).toBeNull();
        expect(document.getElementById('VectFox_story_arc_entity_chosen_category')).not.toBeNull();
        press('category', 'Mara');
        expect(document.getElementById('VectFox_story_arc_entity_chosen_category')).toBeNull();
        expect(host.savedCategories).toEqual([]);
    });
});
