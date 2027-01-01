/**
 * Tests for the StoryArc page's markup (src/features/eventbase/story-arc-page-markup.js and story-arc-entity-ui.js).
 *
 * Guards that:
 *   - the page holds every control the settings handlers find by id, so moving them to the page kept their wiring,
 *   - the story web has each action its handlers read,
 *   - its tabs are the Sub-tabs gene, opening on Main,
 *   - only the DNA's own classes, state classes and Font Awesome icons are used,
 *   - the entity list pages, opens one panel under its row, draws each row with its category's icon, and escapes names,
 *   - the Entity tab offers every category of ENTITY_CATEGORIES, All first and chosen,
 *   - the list says which events' concepts it leaves out, and the messages to read again for the story's own,
 *   - Regenerate links' question says what each choice sends, costs and replaces, and offers the names' choice by
 *     whether any waits to be sorted.
 */

import { describe, it, expect } from 'vitest';
import {
    STORY_ARC_ELEMENT_ID, linkEstimateText, linkPassQuestionOf, storyArcPageMarkup, storyLinkPill, storyLinkStatusMarkup,
} from '../src/features/eventbase/story-arc-page-markup.js';
import { ENTITY_CATEGORIES } from '../src/features/eventbase/story-arc-entity-core.js';
import { estimateStoryLinkPass } from '../src/features/eventbase/story-arc-links-core.js';
import { estimateNameCheck } from '../src/features/eventbase/story-arc-name-check-core.js';
import { ENTITY_LIST, ENTITY_ROWS_PER_PAGE, entityListButtons, entityListMarkup } from '../src/features/eventbase/story-arc-entity-ui.js';

const rowOf = (name, others = {}) => ({ name, otherNames: [], everydayWords: [], isEverydayWord: false, eventCount: 1, category: 'people', isCategoryChosen: false, ...others });
const rowsOf = count => Array.from({ length: count }, (_, place) => rowOf(`Name ${place}`, { eventCount: count - place }));
const listParams = { pageIndex: 0, openPanel: null, nameChoices: [] };
/** The actions of a list's buttons, in order, each with the word or list it is for. */
const actionsIn = list => [...list.matchAll(/data-entity-action="([^"]*)"(?: data-name="([^"]*)")?(?: data-word="([^"]*)")?/g)].map(([, action, name, word]) => [action, name, word].filter(Boolean).join(' '));

describe('storyArcPageMarkup', () => {
    const markup = storyArcPageMarkup();

    it('does not say StoryArc needs AgentMode', () => {
        expect(markup).not.toContain('VectFox_story_arc_needs_agent_mode');
        expect(markup).not.toContain('AgentMode');
    });

    it('says the link model also routes each message', () => {
        expect(markup).toContain('Adds one small LLM call per message, on the link model. Needs Qdrant.');
    });

    it.each(['find', 'clear', 'back', 'pause', 'reload'])('holds the story web action %s', (action) => {
        expect(markup).toContain(`data-web-action="${action}"`);
    });

    it.each([
        'VectFox_story_arc_mode_enabled',
        'VectFox_story_arc_link_provider',
        'VectFox_story_arc_link_model',
        'VectFox_story_arc_regenerate_links',
        'VectFox_story_arc_link_status',
        'VectFox_story_arc_link_pill',
        'VectFox_story_arc_block_scale',
        'VectFox_story_arc_max_tokens',
    ])('holds the control %s', (id) => {
        expect(markup).toContain(`id="${id}"`);
    });

    it('offers the Block size slider from 0.4 to 1.0 on the Main tab, beside the number that owns its value', () => {
        const mainPanel = markup.slice(markup.indexOf('data-vfx-subtab-panel="main"'), markup.indexOf('data-vfx-subtab-panel="linkgraph"'));
        const range = /<input type="range" class="vfx-range" data-vfx-slider-for="VectFox_story_arc_block_scale"[^>]*>/.exec(mainPanel)?.[0];
        expect(range).toContain('min="0.4"');
        expect(range).toContain('max="1.0"');
        expect(range).toContain('step="0.05"');
        const box = /<input type="number" id="VectFox_story_arc_block_scale"[^>]*>/.exec(mainPanel)?.[0];
        expect(box).toContain('min="0.4"');
        expect(box).toContain('max="1.0"');
    });

    it('offers the Max tokens slider from 1,000 to 32,000 on the Main tab, right under Block size', () => {
        const mainPanel = markup.slice(markup.indexOf('data-vfx-subtab-panel="main"'), markup.indexOf('data-vfx-subtab-panel="linkgraph"'));
        const range = /<input type="range" class="vfx-range" data-vfx-slider-for="VectFox_story_arc_max_tokens"[^>]*>/.exec(mainPanel)?.[0];
        expect(range).toContain('min="1000"');
        expect(range).toContain('max="32000"');
        expect(range).toContain('step="500"');
        expect(mainPanel).toContain('id="VectFox_story_arc_max_tokens"');
        expect(mainPanel.indexOf('id="VectFox_story_arc_block_scale"')).toBeLessThan(mainPanel.indexOf('id="VectFox_story_arc_max_tokens"'));
    });

    it('holds no Route rules switch: StoryArc logs on the Action page\'s Verbosity', () => {
        expect(markup).not.toContain('VectFox_story_arc_debug');
    });

    it('holds every element the page paints', () => {
        for (const id of Object.values(STORY_ARC_ELEMENT_ID)) expect(markup).toContain(`id="${id}"`);
    });

    it('has the Main, LinkGraph and Entity tabs, in that order, on the Sub-tabs gene, Main shown first, with the story web on LinkGraph', () => {
        expect(markup).toContain('data-vfx-subtabs="VectFox_story_arc_tabs"');
        const tabs = [...markup.matchAll(/data-vfx-subtab="([^"]+)"/g)].map(match => match[1]);
        expect(tabs).toEqual(['main', 'linkgraph', 'entity']);
        const shownPanels = [...markup.matchAll(/data-vfx-subtab-panel="([^"]+)"(?! hidden)/g)].map(match => match[1]);
        expect(shownPanels).toEqual(['main']);
        const linkGraphPanel = markup.slice(markup.indexOf('data-vfx-subtab-panel="linkgraph"'), markup.indexOf('data-vfx-subtab-panel="entity"'));
        expect(linkGraphPanel).toContain(`id="${STORY_ARC_ELEMENT_ID.webCanvas}"`);
        const mainPanel = markup.slice(markup.indexOf('data-vfx-subtab-panel="main"'), markup.indexOf('data-vfx-subtab-panel="linkgraph"'));
        expect(mainPanel).not.toContain(`id="${STORY_ARC_ELEMENT_ID.webCanvas}"`);
    });

    it('uses only its own classes, state classes and Font Awesome icons', () => {
        const classes = [...markup.matchAll(/class="([^"]*)"/g)].flatMap(match => match[1].split(/\s+/)).filter(Boolean);
        const strangers = classes.filter(name => !/^(vfx-|is-|fa-)/.test(name));
        expect(strangers).toEqual([]);
    });
});

describe('the Entity tab\'s choice of category', () => {
    it('offers All first and chosen, then every category', () => {
        const categorySelect = storyArcPageMarkup().match(new RegExp(`<select id="${STORY_ARC_ELEMENT_ID.entityCategory}"[^>]*>(.*?)</select>`))[1];
        const options = [...categorySelect.matchAll(/<option value="([^"]*)"[^>]*?( selected)?>([^<]*)<\/option>/g)].map(([, value, selected, text]) => [value, text, Boolean(selected)]);
        expect(options).toEqual([['all', 'All', true], ['people', 'People', false], ['locations', 'Locations', false], ['concepts', 'Concepts', false]]);
    });
});

describe('entityListMarkup', () => {
    it('shows one page of rows and a pager', () => {
        const { list, pagerMarkup } = entityListMarkup({ ...listParams, rows: rowsOf(ENTITY_ROWS_PER_PAGE + 1) });
        expect(list).toContain('Name 0');
        expect(list).not.toContain(`Name ${ENTITY_ROWS_PER_PAGE}<`);
        expect(pagerMarkup).toContain('1 / 2');
    });

    it('draws no pager for one page', () => {
        expect(entityListMarkup({ ...listParams, rows: rowsOf(2) }).pagerMarkup).toBe('');
    });

    it('holds a page past the end at the last page', () => {
        const { pageIndex, list } = entityListMarkup({ ...listParams, rows: rowsOf(ENTITY_ROWS_PER_PAGE + 1), pageIndex: 7 });
        expect(pageIndex).toBe(1);
        expect(list).toContain(`Name ${ENTITY_ROWS_PER_PAGE}<`);
    });

    it('says so when nothing is left', () => {
        expect(entityListMarkup({ ...listParams, rows: [] }).list).toContain('No names here.');
    });

    it('draws each row with the icon of its category', () => {
        for (const [category, { icon }] of Object.entries(ENTITY_CATEGORIES)) {
            expect(entityListMarkup({ ...listParams, rows: [rowOf('Vell', { category })] }).list).toContain(`fa-solid ${icon} vfx-row-icon`);
        }
    });

    it('offers Split only on a merged entity', () => {
        const merged = [rowOf('Rose', { otherNames: ['Rosie', 'Rosa'] })];
        expect(entityListMarkup({ ...listParams, rows: merged }).list).toContain('data-entity-action="split"');
        expect(entityListMarkup({ ...listParams, rows: rowsOf(1) }).list).not.toContain('data-entity-action="split"');
    });

    it('shows other names as written', () => {
        const merged = [rowOf('Rose', { otherNames: ['Rosie', 'Rosa'] })];
        expect(entityListMarkup({ ...listParams, rows: merged }).list).toContain('Rosie · Rosa');
    });

    it('shows the everyday words merged into a row on a line of their own, and marks the count for them too', () => {
        const linesOf = row => [...entityListMarkup({ ...listParams, rows: [row] }).list.matchAll(/<div class="vfx-row-sub">(.*?)<\/div>/g)].map(([, line]) => line.replace(/<[^>]*>/g, ''));
        expect(linesOf(rowOf('Rose', { otherNames: ['Rosie', 'Rosa'], everydayWords: ['the baker', 'I'] }))).toEqual(['Also known as: Rosie · Rosa', 'Everyday words: the baker · I']);
        expect(linesOf(rowOf('Rose', { everydayWords: ['the baker'] }))).toEqual(['Everyday words: the baker']);
        expect(linesOf(rowOf('Rose'))).toEqual([]);
        expect(entityListMarkup({ ...listParams, rows: [rowOf('Rose', { everydayWords: ['the baker'] })] }).list).toContain('vfx-pill is-accent');
        expect(entityListMarkup({ ...listParams, rows: [rowOf('Rose')] }).list).not.toContain('is-accent');
    });

    it('offers on a name to call it an everyday word, and on an everyday word that keeps a name to call it a name, marked', () => {
        const ofName = entityListMarkup({ ...listParams, rows: [rowOf('Rose')] }).list;
        expect(actionsIn(ofName)).toEqual(['merge Rose', 'category Rose', 'mark-everyday-word Rose', 'hide Rose']);
        expect(ofName).not.toContain('>Everyday word<');
        const ofWord = entityListMarkup({ ...listParams, rows: [rowOf('the baker', { otherNames: ['Rose'], isEverydayWord: true })] }).list;
        expect(actionsIn(ofWord)).toEqual(['merge the baker', 'split the baker', 'category the baker', 'mark-name the baker', 'hide the baker']);
        expect(ofWord).toContain('>Everyday word<');
    });

    it('opens the Merge panel under its row, offering other names', () => {
        const { list } = entityListMarkup({ ...listParams, rows: rowsOf(2), openPanel: { panel: 'merge', name: 'Name 0' }, nameChoices: ['Name 0', 'Name 1'] });
        expect(list).toContain('data-entity-action="merge-confirm"');
        expect(list.indexOf('merge-confirm')).toBeLessThan(list.indexOf('>Name 1<'));
        expect(list).toContain('<option value="Name 1">');
        expect(list).not.toContain('<option value="Name 0">');
    });

    it('opens the Split panel with each merged word: what it is, its Split, and the switch of its kind', () => {
        const merged = [rowOf('Rose', { otherNames: ['Rosie'], everydayWords: ['the baker'] })];
        const { list } = entityListMarkup({ ...listParams, rows: merged, openPanel: { panel: 'split', name: 'Rose' } });
        const panel = list.slice(list.indexOf('vfx-record'));
        expect(actionsIn(panel)).toEqual(['close-panel', 'split-confirm Rose Rosie', 'mark-everyday-word Rosie', 'split-confirm Rose the baker', 'mark-name the baker']);
        expect(panel.match(/>Everyday word</g)).toHaveLength(1);
        expect(panel.indexOf('>the baker<')).toBeLessThan(panel.indexOf('>Everyday word<'));
        expect(panel.indexOf('>Everyday word<')).toBeGreaterThan(panel.indexOf('>Rosie<'));
    });

    it('says in the Merge panel what merging does: to a name, and to an everyday word', () => {
        const hintOf = row => entityListMarkup({ ...listParams, rows: [row], openPanel: { panel: 'merge', name: row.name } }).list.match(/>(Pick or type the name to keep\.[^<]*)</)[1];
        expect(hintOf(rowOf('Rose'))).toBe('Pick or type the name to keep. This name then reads as that one.');
        expect(hintOf(rowOf('the baker', { isEverydayWord: true }))).toBe('Pick or type the name to keep. It gets this word&#39;s events, and the text stays as written.');
    });

    it('opens the Change category panel on the category the row goes by: its own choice, or its events\' tags', () => {
        const chosenIn = (row) => {
            const { list } = entityListMarkup({ ...listParams, rows: [row], openPanel: { panel: 'category', name: 'Vell' } });
            return [...list.matchAll(/<option value="([^"]*)"[^>]* selected>/g)].map(([, value]) => value);
        };
        expect(chosenIn(rowOf('Vell', { category: 'locations' }))).toEqual(['']);
        expect(chosenIn(rowOf('Vell', { category: 'locations', isCategoryChosen: true }))).toEqual(['locations']);
    });

    it('escapes a name', () => {
        const { list } = entityListMarkup({ ...listParams, rows: [rowOf('<i>Rose</i>')] });
        expect(list).not.toContain('<i>Rose</i>');
        expect(list).toContain('&lt;i&gt;Rose&lt;/i&gt;');
    });

    it('offers Hide on every row', () => {
        const { list } = entityListMarkup({ ...listParams, rows: rowsOf(2) });
        expect(list.match(/data-entity-action="hide"/g)).toHaveLength(2);
        expect(list).not.toContain('data-entity-action="unhide"');
    });

    it('lists hidden names with Show again only, under a notice, and opens no panel', () => {
        const merged = [rowOf('Rose', { otherNames: ['Rosie'] })];
        const { list } = entityListMarkup({ ...listParams, rows: merged, listShown: ENTITY_LIST.hidden, openPanel: { panel: 'merge', name: 'Rose' } });
        expect(list).toContain('data-entity-action="unhide"');
        expect(list).toContain('Show again');
        expect(list).toContain('StoryArc still reads them in every search.');
        expect(list).toContain('Rosie');
        expect(actionsIn(list)).toEqual(['unhide Rose']);
    });

    it('lists everyday words with Merge, Split for one that keeps others, and This is a name, under a notice, and opens their panels', () => {
        const rows = [rowOf('the captain', { everydayWords: ['the boss'], isEverydayWord: true }), rowOf('kitchen', { category: 'locations', isEverydayWord: true })];
        const { list } = entityListMarkup({ ...listParams, rows, listShown: ENTITY_LIST.everydayWords });
        expect(actionsIn(list)).toEqual(['merge the captain', 'split the captain', 'mark-name the captain', 'merge kitchen', 'mark-name kitchen']);
        expect(list).toContain('Words anyone or any place can be called by.');
        expect(list).toContain('<span data-i18n="This is a name">');
        // Every word of this list is one, so no row says it.
        expect(list).not.toContain('>Everyday word<');

        const open = entityListMarkup({ ...listParams, rows, listShown: ENTITY_LIST.everydayWords, openPanel: { panel: 'merge', name: 'kitchen' }, nameChoices: ['Rose'] }).list;
        expect(open).toContain('<option value="Rose">');
        expect(open).toContain('data-entity-action="merge-confirm"');
    });

    it('says how to tell names from everyday words while no check has run, above a list of names alone', () => {
        const toldIn = params => entityListMarkup({ ...listParams, rows: rowsOf(1), ...params }).list.includes('pick Sort names only.');
        expect(toldIn({ areNamesSorted: false })).toBe(true);
        expect(toldIn({ areNamesSorted: true })).toBe(false);
        expect(toldIn({})).toBe(false);
        expect(toldIn({ areNamesSorted: false, rows: [] })).toBe(false);
        for (const listShown of [ENTITY_LIST.hidden, ENTITY_LIST.everydayWords]) expect(toldIn({ areNamesSorted: false, listShown })).toBe(false);
    });

    it('says which events\' concepts are left out as themes, and the messages to read again, on an empty list too', () => {
        const themeEvents = [{ source_window_start: 12, source_window_end: 13 }, { source_window_start: 2, source_window_end: 3 }];
        const noticeIn = params => entityListMarkup({ ...listParams, rows: [], ...params }).list;
        expect(noticeIn({ themeEvents })).toContain('2 events from an older VectFox are left out, as concepts were themes then, such as trust. To add the story&#39;s own terms, read messages 2 to 13 again in Vectorize Content.');
        expect(noticeIn({ themeEvents: [themeEvents[0]], rows: rowsOf(1) })).toContain('1 event from an older VectFox is left out');
        expect(noticeIn({ themeEvents, rows: rowsOf(1), areNamesSorted: false })).toMatch(/pick Sort names only\..*2 events from an older VectFox/);
        expect(noticeIn({ themeEvents: [{ source_window_start: null }] })).toContain('read their messages again in Vectorize Content.');
        expect(noticeIn({})).not.toContain('Vectorize Content');
        for (const listShown of [ENTITY_LIST.hidden, ENTITY_LIST.everydayWords]) expect(noticeIn({ themeEvents, listShown })).not.toContain('Vectorize Content');
    });
});

describe('entityListButtons', () => {
    const buttonsOf = params => [...entityListButtons(params).matchAll(/data-entity-action="show-list" data-list="([^"]*)".*?<span[^>]*>([^<]*)<\/span>/g)].map(([, list, text]) => `${text}: ${list}`);

    it('opens from the names each list the category has rows for', () => {
        expect(buttonsOf({ listShown: ENTITY_LIST.names, hasEverydayWords: false, hasHiddenNames: false })).toEqual([]);
        expect(buttonsOf({ listShown: ENTITY_LIST.names, hasEverydayWords: false, hasHiddenNames: true })).toEqual(['Show hidden: hidden']);
        expect(buttonsOf({ listShown: ENTITY_LIST.names, hasEverydayWords: true, hasHiddenNames: false })).toEqual(['Show everyday words: everyday-words']);
        expect(buttonsOf({ listShown: ENTITY_LIST.names, hasEverydayWords: true, hasHiddenNames: true })).toEqual(['Show everyday words: everyday-words', 'Show hidden: hidden']);
    });

    it('goes back to the names from either of them, and nowhere else', () => {
        for (const listShown of [ENTITY_LIST.hidden, ENTITY_LIST.everydayWords]) {
            expect(buttonsOf({ listShown, hasEverydayWords: true, hasHiddenNames: true })).toEqual(['Back to names: names']);
        }
    });
});

describe('the links line and pill: how far the collection in use is linked', () => {
    const coverage = (decidedCount, totalCount = 12, linkedCount = Math.max(0, decidedCount - 2)) => ({
        collectionName: 'Harbor <b>Keeper</b> 3',
        totalCount,
        decidedCount,
        linkedCount,
        isMostlyDecided: decidedCount >= totalCount * 0.9,
        hasUsableLinks: linkedCount > 0 && decidedCount >= totalCount * 0.9,
    });

    it('is green with every event decided', () => {
        const line = storyLinkStatusMarkup(coverage(12));
        expect(line).toContain('vfx-result-line is-success');
        expect(line).toContain('12 of 12 events decided, 10 with links. StoryArc follows threads through these links.');
        expect(line).not.toContain('Regenerate links');
        expect(storyLinkPill(coverage(12))).toEqual({ status: 'success', text: '12 of 12 events decided' });
    });

    it('is yellow with some decided, for Regenerate links to catch up', () => {
        const line = storyLinkStatusMarkup(coverage(8));
        expect(line).toContain('vfx-result-line is-warning');
        expect(line).toContain('8 of 12 events decided, 6 with links. StoryArc searches without links until 90% of events are decided.'
            + ' Regenerate links catches up the events not decided.');
        expect(storyLinkPill(coverage(8))).toEqual({ status: 'warning', text: '8 of 12 events decided' });
    });

    // A small collection's one call can find nothing to link: its pass is done, so the line must not say it is under way.
    it('says why there are no links with every event decided and none linked', () => {
        const line = storyLinkStatusMarkup(coverage(2, 2, 0));
        expect(line).toContain('vfx-result-line is-success');
        expect(line).toContain('2 of 2 events decided, 0 with links. No event links to an earlier one yet, so StoryArc searches without links.');
    });

    it('counts one event as one', () => {
        expect(storyLinkPill(coverage(0, 1))).toEqual({ status: 'danger', text: '0 of 1 event decided' });
        expect(storyLinkStatusMarkup(coverage(1, 1, 0))).toContain('1 of 1 event decided, 0 with links.');
    });

    it('is red with none decided, as a new collection is until Regenerate links links it', () => {
        const line = storyLinkStatusMarkup(coverage(0));
        expect(line).toContain('vfx-result-line is-danger');
        expect(line).toContain('0 of 12 events decided, 0 with links. StoryArc searches without links until Regenerate links links them, after showing the cost.');
        expect(storyLinkPill(coverage(0))).toEqual({ status: 'danger', text: '0 of 12 events decided' });
    });

    it('names the collection as text', () => {
        expect(storyLinkStatusMarkup(coverage(12))).toContain('&quot;Harbor &lt;b&gt;Keeper&lt;/b&gt; 3&quot;: 12 of 12');
    });

    it('says why, uncoloured, with no collection to read', () => {
        const line = storyLinkStatusMarkup({ problem: 'No collection is in use in this chat, so StoryArc has no events or links here.' });
        expect(line).toContain('No collection is in use in this chat, so StoryArc has no events or links here.');
        expect(line).not.toMatch(/is-(success|warning|danger)/);
    });
});

describe("Regenerate links' question", () => {
    const PRICE = { input: 0.000000125, output: 0.0000005 };
    /** A pass as describeStoryLinkPass gives it: so many events, decided or not, and the names to sort, if any. */
    const passOf = ({ decidedCount, undecidedCount, nameCheck = null }) => ({
        collectionName: 'Harbor Keeper',
        coverage: { decidedCount, totalCount: decidedCount + undecidedCount },
        allEstimate: estimateStoryLinkPass(decidedCount + undecidedCount, PRICE, 5),
        undecidedEstimate: estimateStoryLinkPass(undecidedCount, PRICE, 5),
        nameCheck,
        model: 'openai/gpt-6-luna',
    });
    const namesToSort = (nameCount, isAgain = false) => ({ isAgain, estimate: estimateNameCheck(nameCount, PRICE, { maxTokens: 9000, parallelCalls: 5 }) });
    const choicesOf = pass => linkPassQuestionOf(passOf(pass)).choices;
    /** The question as the popup reads, a line for each. */
    const textOf = pass => linkPassQuestionOf(passOf(pass)).lines
        .map(({ text, name, parts }) => parts?.map(part => part.text ?? part.name).join('') ?? [text, name].filter(Boolean).join(' '));

    it('offers Link with none decided', () => {
        expect(choicesOf({ decidedCount: 0, undecidedCount: 12 })).toEqual([{ text: 'Link 12 events', value: 'undecided' }]);
    });

    it('offers Catch up beside Relink all with some decided', () => {
        expect(choicesOf({ decidedCount: 11, undecidedCount: 4 })).toEqual([
            { text: 'Catch up 4 events', value: 'undecided' },
            { text: 'Relink all 15 events', value: 'all' },
        ]);
    });

    it('offers Relink all alone with every one decided', () => {
        expect(choicesOf({ decidedCount: 11, undecidedCount: 0 })).toEqual([{ text: 'Relink all 11 events', value: 'all' }]);
    });

    // A turn synced with StoryArc mode off leaves one new event for Catch up.
    it('counts one event as one', () => {
        expect(choicesOf({ decidedCount: 2, undecidedCount: 1 })).toEqual([
            { text: 'Catch up 1 event', value: 'undecided' },
            { text: 'Relink all 3 events', value: 'all' },
        ]);
        expect(choicesOf({ decidedCount: 0, undecidedCount: 1 })).toEqual([{ text: 'Link 1 event', value: 'undecided' }]);
    });

    it('offers names waiting to be sorted after the links that wait too', () => {
        expect(choicesOf({ decidedCount: 11, undecidedCount: 4, nameCheck: namesToSort(30) }).map(({ value }) => value)).toEqual(['undecided', 'all', 'names']);
        expect(choicesOf({ decidedCount: 0, undecidedCount: 4, nameCheck: namesToSort(30) })).toEqual([
            { text: 'Link 4 events', value: 'undecided' },
            { text: 'Sort names only', value: 'names' },
        ]);
    });

    // The first choice is the popup's main button: with every event decided, pressing it must not relink a whole chat.
    it('offers names waiting to be sorted first with every event decided', () => {
        expect(choicesOf({ decidedCount: 1350, undecidedCount: 0, nameCheck: namesToSort(487) })).toEqual([
            { text: 'Sort names only', value: 'names' },
            { text: 'Relink all 1350 events', value: 'all' },
        ]);
    });

    it('offers to sort the names again last, once every one is sorted', () => {
        expect(choicesOf({ decidedCount: 11, undecidedCount: 0, nameCheck: namesToSort(487, true) })).toEqual([
            { text: 'Relink all 11 events', value: 'all' },
            { text: 'Sort names again', value: 'names-again' },
        ]);
        expect(choicesOf({ decidedCount: 11, undecidedCount: 4, nameCheck: namesToSort(487, true) }).map(({ value }) => value)).toEqual(['undecided', 'all', 'names-again']);
    });

    it('says what goes to which model, and what each choice costs and replaces', () => {
        expect(textOf({ decidedCount: 11, undecidedCount: 4, nameCheck: namesToSort(487) })).toEqual([
            'Regenerate StoryArc links?',
            'Collection: Harbor Keeper',
            "Each event's text goes to openai/gpt-6-luna once, along with up to 13 earlier events.",
            'Events with no decision yet: 4 events: under $0.01, about 1 minute, about 7k input and 1k output tokens',
            'All events, replacing their links: 15 events: about $0.01, about 1 minute, about 27k input and 5k output tokens',
            'Names to sort first, whichever you press: 487 names: about $0.02, about 1 minute, about 60k input and 15k output tokens',
            'Sorting tells a name, like Rose, from a word anyone or any place can be called by, like Master or kitchen. Each name goes to the model once, with part of one event.',
            'Estimated from one chat on GPT-6 Luna, and a model that thinks more costs more. You can stop at any time, and what is finished is kept.',
        ]);
    });

    it('names only the events there are', () => {
        const noneDecided = textOf({ decidedCount: 0, undecidedCount: 12 }).join('\n');
        expect(noneDecided).toContain('Events with no decision yet: 12 events');
        expect(noneDecided).not.toContain('All events');
        const allDecided = textOf({ decidedCount: 12, undecidedCount: 0 }).join('\n');
        expect(allDecided).toContain('All events, replacing their links: 12 events');
        expect(allDecided).not.toContain('no decision yet');
    });

    it('says nothing of names with none to ask about', () => {
        expect(textOf({ decidedCount: 0, undecidedCount: 12 }).join('\n')).not.toMatch(/name/i);
    });

    it('says that sorting again replaces the answers, and counts one name as one', () => {
        const text = textOf({ decidedCount: 12, undecidedCount: 0, nameCheck: namesToSort(1, true) });
        expect(text).toContain('Every name sorted again, replacing the answers it has but keeping yours: 1 name: under $0.01, about 1 minute, about 100 input and 100 output tokens');
        expect(text.join('\n')).not.toContain('Names to sort first');
    });
});

describe("Regenerate links' cost line", () => {
    it('counts one event and one minute as one, and shows output under a thousand tokens to the hundred', () => {
        expect(linkEstimateText(estimateStoryLinkPass(1, null, 3))).toBe('1 event: price unknown, about 1 minute, about 2k input and 300 output tokens');
    });

    it('shows thousands from 950 tokens', () => {
        expect(linkEstimateText(estimateStoryLinkPass(3, null, 3))).toBe('3 events: price unknown, about 1 minute, about 5k input and 1k output tokens');
    });

    it('shows the price and the minutes of a larger pass', () => {
        expect(linkEstimateText(estimateStoryLinkPass(15, { input: 0.000001, output: 0.000004 }, 1)))
            .toBe('15 events: about $0.05, about 2 minutes, about 27k input and 5k output tokens');
    });
});
