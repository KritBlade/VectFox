/**
 * @vitest-environment jsdom
 *
 * StoryArc's Entity tab and the everyday words of a chat's names, on the page's real code and markup: once a name check
 * has sorted them, the open page shows the names, and its web the events, as the saved answers have them read, and
 * leaves a panel open under a row with what is typed in it.
 *
 * Names are made up and match no story.
 */
/* global document -- this file runs under the jsdom environment */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { storyArcPageMarkup } from '../src/features/eventbase/story-arc-page-markup.js';

const NO_RULES = { merges: {}, categories: {}, wordKinds: {} };
const host = vi.hoisted(() => ({
    events: [
        { _hash: 1, event_id: 'e1', text: '[other] Mara lands.', characters: ['Mara'], locations: [], source_window_start: 4 },
        { _hash: 2, event_id: 'e2', text: '[other] Tobin calls Mara Captain.', characters: ['Mara', 'Tobin'], locations: [], source_window_start: 6 },
        { _hash: 3, event_id: 'e3', text: '[other] The Captain sleeps.', characters: ['Captain'], locations: [], source_window_start: 8 },
    ],
    savedRules: null,
    webLines: [],
}));

vi.mock('../src/sillytavern/log.js', () => ({ log: { error: () => {}, warn: () => {} } }));
vi.mock('../src/features/eventbase/story-arc-web.js', () => ({
    drawStoryWeb: async () => ({ destroy: () => {}, setPaused: () => {}, setLines: lines => host.webLines.push([...lines.values()]) }),
}));
vi.mock('../src/features/eventbase/story-arc-links.js', () => ({
    readChatStoryEvents: async () => ({ events: host.events, registryKey: 'qdrant:a-collection', problem: '' }),
}));
vi.mock('../src/features/eventbase/story-arc-entities.js', () => ({
    readEntityNameRules: vi.fn(() => host.savedRules),
    saveEntityMerges: () => {},
    saveEntityCategories: () => {},
    readHiddenEntityNames: () => [],
    saveHiddenEntityNames: () => {},
}));
vi.mock('../src/features/eventbase/story-arc-retrieval.js', () => ({ findStoryWebEvents: async () => ({}) }));

const rowNames = () => [...document.querySelectorAll('#VectFox_story_arc_entity_list .vfx-row-name')].map(name => name.textContent);
const press = (action, name) => [...document.querySelectorAll(`[data-entity-action="${action}"]`)].find(button => button.dataset.name === name).click();
const mergeTarget = () => document.getElementById('VectFox_story_arc_entity_merge_target');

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
    host.webLines = [];
    document.body.innerHTML = storyArcPageMarkup();
    page = await import('../src/features/eventbase/story-arc-page.js');
    ({ readEntityNameRules } = await import('../src/features/eventbase/story-arc-entities.js'));
});

describe('the StoryArc page, once a name check has sorted the names', () => {
    const MERGED = { ...NO_RULES, merges: { Mara: ['Captain'] } };
    const SORTED = { ...MERGED, wordKinds: { captain: 'everyday_word', mara: 'name', tobin: 'name' } };

    it('writes the web\'s lines again by the saved answers: an everyday word stays as its event has it', async () => {
        await openPage(MERGED, 'linkgraph');
        host.savedRules = SORTED;
        page.showSortedNames();
        expect(readEntityNameRules).toHaveBeenLastCalledWith(['qdrant:a-collection']);
        expect(host.webLines).toHaveLength(1);
        expect(host.webLines[0].some(line => line.includes('The Captain sleeps'))).toBe(true);
        expect(host.webLines[0].some(line => line.includes('The Mara sleeps'))).toBe(false);
    });

    it('lists the names again by the saved rules', async () => {
        await openPage(NO_RULES);
        expect(rowNames()).toEqual(['Mara', 'Captain', 'Tobin']);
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
        expect(rowNames()).toEqual(['Mara', 'Captain', 'Tobin']);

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
