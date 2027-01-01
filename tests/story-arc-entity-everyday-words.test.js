/**
 * @vitest-environment jsdom
 *
 * StoryArc's Entity tab and the everyday words of a chat's names, on the page's real code and markup. Everyday words
 * have a list of their own, which Show everyday words opens, each with Merge and This is a name. A name's row, and each
 * word merged into it, can be called the other kind, saved for the chat's collection as the user's own answer. Merge
 * asks with what each word it adds does. Once a name check has sorted the names, the open page shows them, and its web
 * the events, as the saved answers have them read, and leaves a panel open under a row with what is typed in it.
 *
 * Names are made up and match no story.
 */
/* global document -- this file runs under the jsdom environment */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { storyArcPageMarkup } from '../src/features/eventbase/story-arc-page-markup.js';

const NO_RULES = { merges: {}, categories: {}, wordKinds: {} };
const EVENTS = [
    { _hash: 1, event_id: 'e1', text: '[other] Mara lands.', characters: ['Mara'], locations: [], source_window_start: 4 },
    { _hash: 2, event_id: 'e2', text: '[other] Tobin calls Mara Captain.', characters: ['Mara', 'Tobin'], locations: [], source_window_start: 6 },
    { _hash: 3, event_id: 'e3', text: '[other] The Captain sleeps.', characters: ['Captain'], locations: ['kitchen'], source_window_start: 8 },
];
const host = vi.hoisted(() => ({
    events: [],
    savedRules: null,
    savedHiddenNames: [],
    saves: [],
    hadCheck: true,
    questions: [],
    webLines: [],
}));

vi.mock('../src/sillytavern/log.js', () => ({ log: { error: () => {}, warn: () => {} } }));
vi.mock('../src/sillytavern/popup.js', () => ({ confirmPopup: async (lines) => { host.questions.push(lines.map(({ text, name }) => [text, name].filter(Boolean).join(' '))); return true; } }));
vi.mock('../src/features/eventbase/story-arc-web.js', () => ({
    drawStoryWeb: async () => ({ destroy: () => {}, setPaused: () => {}, setLines: lines => host.webLines.push([...lines.values()]) }),
}));
vi.mock('../src/features/eventbase/story-arc-links.js', () => ({
    readChatStoryEvents: async () => ({ events: host.events, registryKey: 'qdrant:a-collection', problem: '' }),
}));
vi.mock('../src/features/eventbase/story-arc-entities.js', () => ({
    readEntityNameRules: vi.fn(() => host.savedRules),
    saveEntityMerges: (key, merges) => { host.savedRules = { ...host.savedRules, merges }; },
    saveEntityCategories: () => {},
    hasCheckedNames: () => host.hadCheck,
    saveWordKindByUser: (key, name, wordKind) => {
        host.saves.push([key, name, wordKind]);
        host.savedRules = { ...host.savedRules, wordKinds: { ...host.savedRules.wordKinds, [name.toLowerCase()]: wordKind } };
    },
    readHiddenEntityNames: () => host.savedHiddenNames,
    saveHiddenEntityNames: (key, names) => { host.savedHiddenNames = names; },
}));
vi.mock('../src/features/eventbase/story-arc-retrieval.js', () => ({ findStoryWebEvents: async () => ({}) }));

const list = () => document.getElementById('VectFox_story_arc_entity_list');
const textOf = element => element.textContent;
const rowNames = () => [...list().querySelectorAll(':scope > .vfx-row .vfx-row-name')].map(textOf);
const rowOf = name => [...list().querySelectorAll(':scope > .vfx-row')].find(row => textOf(row.querySelector('.vfx-row-name')) === name);
const linesOf = name => [...rowOf(name).querySelectorAll('.vfx-row-sub')].map(textOf);
const listButtons = () => [...document.querySelectorAll('#VectFox_story_arc_entity_list_buttons button')].map(textOf);
const press = (action, name) => [...document.querySelectorAll(`[data-entity-action="${action}"]`)].find(button => button.dataset.name === name).click();
const openList = text => [...document.querySelectorAll('#VectFox_story_arc_entity_list_buttons button')].find(button => textOf(button) === text).click();
const mergeTarget = () => document.getElementById('VectFox_story_arc_entity_merge_target');

/** Merge a row into the name typed, and wait until the tab shows it. */
async function mergeInto(name, target) {
    press('merge', name);
    mergeTarget().value = target;
    press('merge-confirm', name);
    await vi.waitFor(() => expect(mergeTarget()).toBeNull());
}

function showCategory(category) {
    const choice = document.getElementById('VectFox_story_arc_entity_category');
    choice.value = category;
    choice.dispatchEvent(new Event('change'));
}

let page;
let readEntityNameRules;

/** The page open on a tab, with names read by these rules. */
async function openPage(savedRules, tab = 'entity') {
    host.savedRules = savedRules;
    page.wireStoryArcPage({});
    document.getElementById('VectFox_panel_storyarc').dispatchEvent(new CustomEvent('vfx-subtab-change', { detail: { tab } }));
    await page.showStoryArcPage();
}

beforeEach(async () => {
    vi.resetModules();
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    Object.assign(host, { events: EVENTS, savedHiddenNames: [], saves: [], hadCheck: true, questions: [], webLines: [] });
    document.body.innerHTML = storyArcPageMarkup();
    page = await import('../src/features/eventbase/story-arc-page.js');
    ({ readEntityNameRules } = await import('../src/features/eventbase/story-arc-entities.js'));
});

const SORTED = { ...NO_RULES, wordKinds: { captain: 'everyday_word', kitchen: 'everyday_word', mara: 'name', tobin: 'name' } };

describe('the list of everyday words', () => {
    it('is beside the names, which leave them out, and goes back to the names', async () => {
        await openPage(SORTED);
        expect(rowNames()).toEqual(['Mara', 'Tobin']);
        expect(listButtons()).toEqual(['Show everyday words']);

        openList('Show everyday words');
        expect(rowNames()).toEqual(['Captain', 'kitchen']);
        expect(textOf(list())).toContain('Words anyone or any place can be called by.');
        expect(listButtons()).toEqual(['Back to names']);

        openList('Back to names');
        expect(rowNames()).toEqual(['Mara', 'Tobin']);
    });

    it('holds the words of the category shown, and closes in one with none', async () => {
        await openPage({ ...SORTED, wordKinds: { ...SORTED.wordKinds, kitchen: 'name' } });
        openList('Show everyday words');
        showCategory('people');
        expect(rowNames()).toEqual(['Captain']);
        showCategory('locations');
        expect(rowNames()).toEqual(['kitchen']);
        expect(listButtons()).toEqual([]);
    });

    it('closes with a panel left open, and with the page, which opens on the names', async () => {
        await openPage(SORTED);
        press('merge', 'Mara');
        openList('Show everyday words');
        openList('Back to names');
        expect(mergeTarget()).toBeNull();

        openList('Show everyday words');
        page.hideStoryArcPage();
        await page.showStoryArcPage();
        expect(rowNames()).toEqual(['Mara', 'Tobin']);
    });

    it('opens on its first page, from any page of the names', async () => {
        host.events = Array.from({ length: 50 }, (_, place) => ({ _hash: place, event_id: `e${place}`, text: 'They wait.', characters: [`Mara ${place}`, `guard ${place}`], locations: [] }));
        await openPage({ ...NO_RULES, wordKinds: Object.fromEntries(Array.from({ length: 50 }, (_, place) => [`guard ${place}`, 'everyday_word'])) });
        document.querySelector('[data-entity-action="page-next"]').click();
        expect(textOf(document.getElementById('VectFox_story_arc_entity_pager'))).toContain('2 / 3');
        openList('Show everyday words');
        expect(textOf(document.getElementById('VectFox_story_arc_entity_pager'))).toContain('1 / 3');
    });

    it('stays open when a search finds none of its words', async () => {
        await openPage(SORTED);
        openList('Show everyday words');
        const search = document.getElementById('VectFox_story_arc_entity_search');
        search.value = 'Mara';
        search.dispatchEvent(new Event('input'));
        expect(textOf(list())).toContain('No names here.');
        expect(listButtons()).toEqual(['Back to names']);
    });
});

describe('what the user says a name is', () => {
    it('takes a name off the names when it is an everyday word, and saves that for the chat\'s collection', async () => {
        await openPage(NO_RULES);
        press('mark-everyday-word', 'Captain');
        expect(host.saves).toEqual([['qdrant:a-collection', 'Captain', 'everyday_word']]);
        expect(rowNames()).toEqual(['Mara', 'kitchen', 'Tobin']);
        expect(listButtons()).toEqual(['Show everyday words']);
    });

    it('puts an everyday word back among the names, and closes its list once it was the last one', async () => {
        await openPage(SORTED);
        openList('Show everyday words');
        press('mark-name', 'kitchen');
        expect(host.saves).toEqual([['qdrant:a-collection', 'kitchen', 'name']]);
        expect(rowNames()).toEqual(['Captain']);
        press('mark-name', 'Captain');
        expect(rowNames()).toEqual(['Mara', 'Captain', 'kitchen', 'Tobin']);
        expect(listButtons()).toEqual([]);
    });

    it('shows a hidden name again when it is called one, and hides it no longer', async () => {
        host.savedHiddenNames = ['CAPTAIN', 'Tobin'];
        await openPage(SORTED);
        expect(listButtons()).toEqual(['Show everyday words', 'Show hidden']);
        openList('Show everyday words');
        press('mark-name', 'Captain');
        expect(host.savedHiddenNames).toEqual(['Tobin']);
        openList('Back to names');
        expect(rowNames()).toEqual(['Mara', 'Captain']);
    });

    it('leaves the other hidden names alone', async () => {
        host.savedHiddenNames = ['Tobin'];
        await openPage(NO_RULES);
        press('mark-everyday-word', 'Captain');
        expect(host.savedHiddenNames).toEqual(['Tobin']);
    });

    it('switches a word merged into a row in its Split panel, which stays open, and writes the web\'s lines by it', async () => {
        await openPage({ ...NO_RULES, merges: { Mara: ['Captain'] } }, 'linkgraph');
        press('split', 'Mara');
        expect(linesOf('Mara')).toEqual(['Also known as: Captain']);
        press('mark-everyday-word', 'Captain');
        expect(host.saves).toEqual([['qdrant:a-collection', 'Captain', 'everyday_word']]);
        expect(linesOf('Mara')).toEqual(['Everyday words: Captain']);
        expect(host.webLines.at(-1).some(line => line.includes('The Captain sleeps'))).toBe(true);

        press('mark-name', 'Captain');
        expect(linesOf('Mara')).toEqual(['Also known as: Captain']);
        expect(host.webLines.at(-1).some(line => line.includes('The Mara sleeps'))).toBe(true);
    });

    it('shows the other answers saved since the page was read too', async () => {
        await openPage(NO_RULES);
        host.savedRules = { ...NO_RULES, wordKinds: { kitchen: 'everyday_word' } };
        press('mark-everyday-word', 'Captain');
        expect(rowNames()).toEqual(['Mara', 'Tobin']);
    });

    it('splits off the merged word whose Split is pressed', async () => {
        await openPage({ ...SORTED, merges: { Mara: ['Tobin', 'Captain'] } });
        press('split', 'Mara');
        [...document.querySelectorAll('[data-entity-action="split-confirm"]')].find(button => button.dataset.word === 'Captain').click();
        expect(host.savedRules.merges).toEqual({ Mara: ['Tobin'] });
        expect(linesOf('Mara')).toEqual(['Also known as: Tobin']);
    });
});

describe('merging an everyday word', () => {
    it('offers the names to keep, says what it does, and takes the word off its list', async () => {
        await openPage(SORTED);
        openList('Show everyday words');
        press('merge', 'Captain');
        expect([...document.querySelectorAll('#VectFox_story_arc_entity_names option')].map(option => option.value)).toEqual(['Mara', 'Tobin']);
        press('merge', 'Captain');

        await mergeInto('Captain', 'Mara');
        expect(host.questions).toEqual([[
            'Merge these names?', 'Kept: Mara', 'Everyday words: Captain',
            "An everyday word's events count as the kept name's, and their text stays as written.",
            'StoryArc then sees one entity. Stored events stay as they are, and Split undoes this.',
        ]]);
        expect(rowNames()).toEqual(['kitchen']);
        openList('Back to names');
        expect(linesOf('Mara')).toEqual(['Everyday words: Captain']);
        expect(textOf(rowOf('Mara'))).toContain('3 events');
    });

    it('asks with every word of the row merged, its names and its everyday words apart', async () => {
        await openPage({ ...SORTED, merges: { Mara: ['Captain', 'Marigold'] } });
        await mergeInto('Mara', 'Tobin');
        expect(host.questions[0].slice(1, 4)).toEqual(['Kept: Tobin', 'Reads as the kept name: Mara · Marigold', 'Everyday words: Captain']);
    });

    it('asks as before about a name alone', async () => {
        await openPage(SORTED);
        await mergeInto('Mara', 'Tobin');
        expect(host.questions).toEqual([['Merge these names?', 'Kept: Tobin', 'Reads as the kept name: Mara', 'StoryArc then sees one entity. Stored events stay as they are, and Split undoes this.']]);
    });

    it('does not call an everyday word that holds the name an entity of its own', async () => {
        host.events = [{ _hash: 1, event_id: 'e1', text: '海棠走過海棠樹。', characters: ['海棠', '海棠樹', '雪'], locations: [] }];
        await openPage({ ...NO_RULES, merges: { '海棠花': ['花'] }, wordKinds: { '海棠樹': 'everyday_word' } });
        await mergeInto('海棠', '雪');
        expect(host.questions[0]).toContain('Stays its own entity, unless you merge it too: 海棠花');
    });

    it('names no longer name that only holds the everyday word, which is never written over', async () => {
        await openPage({ ...SORTED, merges: { 'Captain Rook': ['Rook'] } });
        openList('Show everyday words');
        await mergeInto('Captain', 'Mara');
        expect(host.questions[0].join('\n')).not.toContain('Captain Rook');
    });
});

describe('a chat whose names no check has sorted', () => {
    it('says how to sort them above the names', async () => {
        host.hadCheck = false;
        await openPage(NO_RULES);
        expect(textOf(list())).toContain('On the Main tab, press Regenerate links and pick Sort names only.');
        host.hadCheck = true;
        page.showSortedNames();
        expect(textOf(list())).not.toContain('Sort names only');
    });
});

describe('the StoryArc page, once a name check has sorted the names', () => {
    const MERGED = { ...NO_RULES, merges: { Mara: ['Captain'] } };
    const MERGED_AND_SORTED = { ...MERGED, wordKinds: { captain: 'everyday_word', mara: 'name', tobin: 'name' } };

    it('writes the web\'s lines again by the saved answers: an everyday word stays as its event has it', async () => {
        await openPage(MERGED, 'linkgraph');
        host.savedRules = MERGED_AND_SORTED;
        page.showSortedNames();
        expect(readEntityNameRules).toHaveBeenLastCalledWith(['qdrant:a-collection']);
        expect(host.webLines).toHaveLength(1);
        expect(host.webLines[0].some(line => line.includes('The Captain sleeps'))).toBe(true);
        expect(host.webLines[0].some(line => line.includes('The Mara sleeps'))).toBe(false);
    });

    it('lists the names again by the saved rules', async () => {
        await openPage(NO_RULES);
        expect(rowNames()).toEqual(['Mara', 'Captain', 'kitchen', 'Tobin']);
        host.savedRules = SORTED;
        page.showSortedNames();
        expect(rowNames()).toEqual(['Mara', 'Tobin']);
    });

    it('leaves a panel the user has open, with what is typed in it, and lists the names again once it closes', async () => {
        await openPage(NO_RULES);
        press('merge', 'Tobin');
        mergeTarget().value = 'Ma';
        host.savedRules = SORTED;
        page.showSortedNames();
        expect(mergeTarget().value).toBe('Ma');
        expect(rowNames()).toEqual(['Mara', 'Captain', 'kitchen', 'Tobin']);

        document.querySelector('[data-entity-action="close-panel"]').click();
        expect(rowNames()).toEqual(['Mara', 'Tobin']);
    });

    it('does nothing while the page is hidden, which reads the answers when it shows', async () => {
        await openPage(NO_RULES);
        page.hideStoryArcPage();
        readEntityNameRules.mockClear();
        host.savedRules = SORTED;
        page.showSortedNames();
        expect(readEntityNameRules).not.toHaveBeenCalled();
        await page.showStoryArcPage();
        expect(rowNames()).toEqual(['Mara', 'Tobin']);
    });
});
