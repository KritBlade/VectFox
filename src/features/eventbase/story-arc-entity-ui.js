/**
 * ============================================================================
 * STORY ARC ENTITY TAB, ROWS
 * ============================================================================
 * The Entity tab's list, as markup from the gene builders: a page of rows, one per
 * entity, each with its category's icon, and the Merge, Split or Change category panel
 * under the row that opened it, as the mvu-helper Roster draws them. A row's buttons
 * carry data-entity-action and the entity's name. Hidden names have a list of their
 * own, where each row can be shown again. Pure: builds strings.
 * ============================================================================
 */

import { button, controlRow, emptyState, field, hint, iconButton, listRow, notice, pager, recordCard, select, selectOption, statusPill } from '../../shared/gui-dna/gui-dna-core.js';
import { counted } from '../../shared/counted.js';
import { escapeHtmlAttribute } from '../../shared/html-escape.js';
import { ENTITY_CATEGORIES } from './story-arc-entity-core.js';

export const ENTITY_ROWS_PER_PAGE = 20;
export const ENTITY_MERGE_TARGET_ID = 'VectFox_story_arc_entity_merge_target';
export const ENTITY_SPLIT_NAME_ID = 'VectFox_story_arc_entity_split_name';
export const ENTITY_CHOSEN_CATEGORY_ID = 'VectFox_story_arc_entity_chosen_category';
const ENTITY_NAME_CHOICES_ID = 'VectFox_story_arc_entity_names';

/** Every word merged into a row's name: its other names, then its everyday words. */
const mergedWordsOf = row => [...row.otherNames, ...row.everydayWords];

/** A dropdown of the other names that can also be typed into, since a name can live only inside longer tags. */
function mergeTargetInput(choices) {
    const options = choices.map(name => `<option value="${escapeHtmlAttribute(name)}"></option>`).join('');
    return `<input type="text" id="${ENTITY_MERGE_TARGET_ID}" class="vfx-input" list="${ENTITY_NAME_CHOICES_ID}" placeholder="Name to keep" title="Name to keep"><datalist id="${ENTITY_NAME_CHOICES_ID}">${options}</datalist>`;
}

function mergePanel(row, nameChoices) {
    return recordCard({
        icon: 'fa-code-merge',
        text: 'Merge into another name',
        body: field([
            controlRow([
                mergeTargetInput(nameChoices.filter(name => name !== row.name)),
                button({ text: 'Merge', icon: 'fa-code-merge', kind: 'primary', data: { 'entity-action': 'merge-confirm', name: row.name } }),
                button({ text: 'Cancel', data: { 'entity-action': 'close-panel' } }),
            ]),
            hint({ text: 'Pick or type the name to keep. This name then reads as that one.' }),
        ]),
    });
}

function splitPanel(row) {
    return recordCard({
        icon: 'fa-code-branch',
        text: 'Split a name off',
        body: field([
            controlRow([
                select({ id: ENTITY_SPLIT_NAME_ID, title: 'Name to split off', options: mergedWordsOf(row).map(name => selectOption({ value: name, name })) }),
                button({ text: 'Split', icon: 'fa-code-branch', kind: 'primary', data: { 'entity-action': 'split-confirm', name: row.name } }),
                button({ text: 'Cancel', data: { 'entity-action': 'close-panel' } }),
            ]),
            hint({ text: 'That name goes back to being its own entity.' }),
        ]),
    });
}

function categoryPanel(row) {
    const categories = Object.entries(ENTITY_CATEGORIES)
        .map(([category, { name }]) => selectOption({ value: category, text: name, isSelected: row.isCategoryChosen && category === row.category }));
    return recordCard({
        icon: 'fa-tag',
        text: 'Change category',
        body: field([
            controlRow([
                select({ id: ENTITY_CHOSEN_CATEGORY_ID, title: 'Category', options: [selectOption({ value: '', text: 'As its events tag it', isSelected: !row.isCategoryChosen }), ...categories] }),
                button({ text: 'Change', icon: 'fa-tag', kind: 'primary', data: { 'entity-action': 'category-confirm', name: row.name } }),
                button({ text: 'Cancel', data: { 'entity-action': 'close-panel' } }),
            ]),
            hint({ text: 'This name then shows under that category alone. Stored events stay as they are.' }),
        ]),
    });
}

/** The panels a row's buttons open under it, by the action that opens each. */
const PANEL_MARKUP = { merge: mergePanel, split: splitPanel, category: categoryPanel };

function entityRow(row, isShowingHidden) {
    const forName = action => ({ 'entity-action': action, name: row.name });
    const mergedWords = mergedWordsOf(row);
    const actions = isShowingHidden
        ? [button({ text: 'Show again', icon: 'fa-eye', data: forName('unhide') })]
        : [
            iconButton({ icon: 'fa-code-merge', title: 'Merge into another name', data: forName('merge') }),
            ...(mergedWords.length ? [iconButton({ icon: 'fa-code-branch', title: 'Split a name off', data: forName('split') })] : []),
            iconButton({ icon: 'fa-tag', title: 'Change category', data: forName('category') }),
            iconButton({ icon: 'fa-eye-slash', title: 'Hide this name from the list', data: forName('hide') }),
        ];
    return listRow({
        icon: ENTITY_CATEGORIES[row.category].icon,
        name: row.name,
        sub: mergedWords.length ? { text: 'Also known as', name: mergedWords.join(' · ') } : null,
        pills: [statusPill({ name: `${row.eventCount} ${row.eventCount === 1 ? 'event' : 'events'}`, status: mergedWords.length ? 'accent' : 'neutral' })],
        actions,
    });
}

/**
 * The button that opens the list of hidden names and goes back from it: none while this category hides no name.
 *
 * @param {object} params
 * @param {boolean} params.isShowingHidden - Whether the list shows the hidden names
 * @param {boolean} params.hasHiddenNames - Whether this category hides any name
 * @returns {string}
 */
export function hiddenNamesButton({ isShowingHidden, hasHiddenNames }) {
    if (!hasHiddenNames) return '';
    return isShowingHidden
        ? button({ text: 'Back to names', icon: 'fa-arrow-left', data: { 'entity-action': 'toggle-hidden' } })
        : button({ text: 'Show hidden', icon: 'fa-eye', data: { 'entity-action': 'toggle-hidden' } });
}

/**
 * Why the concepts of these events are not on the list, and how to add the story's own terms from their messages: none
 * without such events. They hold themes, as a concept was before schema 1.4 (ENTITY_CATEGORIES).
 */
function themesNotice(events) {
    if (!events.length) return '';
    const messages = events.flatMap(event => [event.source_window_start, event.source_window_end]).filter(Number.isInteger).sort((a, b) => a - b);
    const where = messages.length ? `messages ${messages[0]} to ${messages.at(-1)}` : 'their messages';
    return notice({
        status: 'info',
        name: `${counted(events.length, 'event')} from an older VectFox ${events.length === 1 ? 'is' : 'are'} left out, as concepts were themes then, such as trust. `
            + `To add the story's own terms, read ${where} again in Vectorize Content.`,
    });
}

/**
 * The list's markup for one page of rows.
 *
 * @param {object} params
 * @param {{name: string, otherNames: string[], everydayWords: string[], eventCount: number, category: string, isCategoryChosen: boolean}[]} params.rows
 *        - From listEntities, after any search
 * @param {number} params.pageIndex
 * @param {{panel: string, name: string}|null} params.openPanel - The panel open and the name of its row: panel is the
 *        action that opens it (PANEL_MARKUP)
 * @param {string[]} params.nameChoices - The names of the category shown, all of them whatever the search, which the
 *        Merge panel offers as the name to keep; any other name can still be typed
 * @param {object[]} [params.themeEvents] - The events whose concepts the list leaves out as themes (eventsBeforeCategory)
 * @param {boolean} [params.isShowingHidden] - The rows are hidden names, each with Show again and no panel
 * @returns {{list: string, pagerMarkup: string, pageIndex: number}} pageIndex is within the pages there are
 */
export function entityListMarkup({ rows, pageIndex, openPanel, nameChoices, themeEvents = [], isShowingHidden = false }) {
    const listNotice = isShowingHidden
        ? notice({ status: 'info', text: 'Hidden names. StoryArc still reads them in every search. Show again puts a name back on the list.' })
        : themesNotice(themeEvents);
    if (!rows.length) return { list: listNotice + emptyState({ icon: 'fa-tags', text: 'No names here.' }), pagerMarkup: '', pageIndex: 0 };
    const pageCount = Math.ceil(rows.length / ENTITY_ROWS_PER_PAGE);
    const shownPage = Math.min(pageIndex, pageCount - 1);
    const list = rows
        .slice(shownPage * ENTITY_ROWS_PER_PAGE, (shownPage + 1) * ENTITY_ROWS_PER_PAGE)
        .map((row) => {
            const panel = !isShowingHidden && row.name === openPanel?.name ? PANEL_MARKUP[openPanel.panel](row, nameChoices) : '';
            return entityRow(row, isShowingHidden) + panel;
        })
        .join('');
    const pagerMarkup = pageCount > 1
        ? pager({ page: shownPage, pageCount, previousData: { 'entity-action': 'page-previous' }, nextData: { 'entity-action': 'page-next' } })
        : '';
    return { list: listNotice + list, pagerMarkup, pageIndex: shownPage };
}
