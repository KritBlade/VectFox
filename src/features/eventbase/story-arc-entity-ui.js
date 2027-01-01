/**
 * ============================================================================
 * STORY ARC ENTITY TAB, ROWS
 * ============================================================================
 * The Entity tab's list, as markup from the gene builders: a page of rows, one per
 * entity, each with its category's icon, and the Merge, Split or Change category panel
 * under the row that opened it, as the mvu-helper Roster draws them. A row's buttons
 * carry data-entity-action and the entity's name. Hidden names have a list of their
 * own, where each row can be shown again, and so have everyday words, where each can be
 * merged, or called a name. Pure: builds strings.
 * ============================================================================
 */

import { button, controlRow, emptyState, field, hint, iconButton, listRow, notice, pager, recordCard, select, selectOption, statusPill } from '../../shared/gui-dna/gui-dna-core.js';
import { counted } from '../../shared/counted.js';
import { escapeHtmlAttribute } from '../../shared/html-escape.js';
import { ENTITY_CATEGORIES } from './story-arc-entity-core.js';

export const ENTITY_ROWS_PER_PAGE = 20;
export const ENTITY_MERGE_TARGET_ID = 'VectFox_story_arc_entity_merge_target';
export const ENTITY_CHOSEN_CATEGORY_ID = 'VectFox_story_arc_entity_chosen_category';
const ENTITY_NAME_CHOICES_ID = 'VectFox_story_arc_entity_names';

/** The lists of the tab, which shows one at a time (separateEntityRows), by the data-list of the button that opens each. */
export const ENTITY_LIST = Object.freeze({ names: 'names', everydayWords: 'everyday-words', hidden: 'hidden' });

/** Every word merged into a row's name: its other names, then its everyday words. */
const mergedWordsOf = row => [...row.otherNames, ...row.everydayWords];

const EVERYDAY_WORD_PILL = statusPill({ text: 'Everyday word' });

/** The button that calls a word the other kind than it is. */
function wordKindButton(word, isEverydayWord) {
    return isEverydayWord
        ? iconButton({ icon: 'fa-signature', title: 'This is a name', data: { 'entity-action': 'mark-name', name: word } })
        : iconButton({ icon: 'fa-font', title: 'This is an everyday word', data: { 'entity-action': 'mark-everyday-word', name: word } });
}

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
            hint({
                text: row.isEverydayWord
                    ? 'Pick or type the name to keep. It gets this word\'s events, and the text stays as written.'
                    : 'Pick or type the name to keep. This name then reads as that one.',
            }),
        ]),
    });
}

/** A row's merged words, each with what it is, and with Split and the switch of its kind. */
function splitPanel(row) {
    const wordRow = (word) => {
        const isEverydayWord = row.everydayWords.includes(word);
        return listRow({
            name: word,
            pills: isEverydayWord ? [EVERYDAY_WORD_PILL] : [],
            actions: [
                button({ text: 'Split', icon: 'fa-code-branch', data: { 'entity-action': 'split-confirm', name: row.name, word } }),
                wordKindButton(word, isEverydayWord),
            ],
        });
    };
    return recordCard({
        icon: 'fa-code-branch',
        text: 'Split a name off',
        actions: [button({ text: 'Close', data: { 'entity-action': 'close-panel' } })],
        body: field([
            `<div class="vfx-list">${mergedWordsOf(row).map(wordRow).join('')}</div>`,
            hint({ text: 'Split makes a name its own entity again.' }),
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

/** A row's buttons, by the list it is on. */
function rowActions(row, listShown) {
    const forName = action => ({ 'entity-action': action, name: row.name });
    if (listShown === ENTITY_LIST.hidden) return [button({ text: 'Show again', icon: 'fa-eye', data: forName('unhide') })];
    const mergeAndSplit = [
        iconButton({ icon: 'fa-code-merge', title: 'Merge into another name', data: forName('merge') }),
        ...(mergedWordsOf(row).length ? [iconButton({ icon: 'fa-code-branch', title: 'Split a name off', data: forName('split') })] : []),
    ];
    if (listShown === ENTITY_LIST.everydayWords) return [...mergeAndSplit, button({ text: 'This is a name', icon: 'fa-signature', data: forName('mark-name') })];
    return [
        ...mergeAndSplit,
        iconButton({ icon: 'fa-tag', title: 'Change category', data: forName('category') }),
        wordKindButton(row.name, row.isEverydayWord),
        iconButton({ icon: 'fa-eye-slash', title: 'Hide this name from the list', data: forName('hide') }),
    ];
}

function entityRow(row, listShown) {
    const isMarkedEverydayWord = row.isEverydayWord && listShown !== ENTITY_LIST.everydayWords;
    return listRow({
        icon: ENTITY_CATEGORIES[row.category].icon,
        name: row.name,
        sub: [{ text: 'Also known as', name: row.otherNames.join(' · ') }, { text: 'Everyday words', name: row.everydayWords.join(' · ') }],
        pills: [
            ...(isMarkedEverydayWord ? [EVERYDAY_WORD_PILL] : []),
            statusPill({ name: counted(row.eventCount, 'event'), status: mergedWordsOf(row).length ? 'accent' : 'neutral' }),
        ],
        actions: rowActions(row, listShown),
    });
}

/**
 * The buttons that open the tab's other lists, each while this category has rows for it, or the one that goes back to
 * the names from such a list.
 *
 * @param {object} params
 * @param {string} params.listShown - Of ENTITY_LIST
 * @param {boolean} params.hasEverydayWords - Whether this category has a row of everyday words
 * @param {boolean} params.hasHiddenNames - Whether this category hides any name
 * @returns {string}
 */
export function entityListButtons({ listShown, hasEverydayWords, hasHiddenNames }) {
    const toList = (list, text, icon) => button({ text, icon, data: { 'entity-action': 'show-list', list } });
    if (listShown !== ENTITY_LIST.names) return toList(ENTITY_LIST.names, 'Back to names', 'fa-arrow-left');
    return (hasEverydayWords ? toList(ENTITY_LIST.everydayWords, 'Show everyday words', 'fa-font') : '')
        + (hasHiddenNames ? toList(ENTITY_LIST.hidden, 'Show hidden', 'fa-eye') : '');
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

/** What the list says above its rows. */
function listNotice({ listShown, rows, areNamesSorted, themeEvents }) {
    if (listShown === ENTITY_LIST.hidden) {
        return notice({ status: 'info', text: 'Hidden names. StoryArc still reads them in every search. Show again puts a name back on the list.' });
    }
    if (listShown === ENTITY_LIST.everydayWords) {
        return notice({
            status: 'info',
            text: 'Words anyone or any place can be called by. Merge one into the name it means in this story, and its events count there, with their text as written.',
        });
    }
    const unsortedNotice = areNamesSorted || !rows.length ? '' : notice({
        status: 'info',
        text: 'Names and everyday words, such as Master, are not told apart in this chat yet. On the Main tab, press Regenerate links and pick Sort names only.',
    });
    return unsortedNotice + themesNotice(themeEvents);
}

/**
 * The list's markup for one page of rows.
 *
 * @param {object} params
 * @param {{name: string, otherNames: string[], everydayWords: string[], isEverydayWord: boolean, eventCount: number, category: string,
 *        isCategoryChosen: boolean}[]} params.rows - From listEntities, those of the list shown, after any search
 * @param {number} params.pageIndex
 * @param {{panel: string, name: string}|null} params.openPanel - The panel open and the name of its row: panel is the
 *        action that opens it (PANEL_MARKUP)
 * @param {string[]} params.nameChoices - The names of the category shown, all of them whatever the search, which the
 *        Merge panel offers as the name to keep; any other name can still be typed
 * @param {object[]} [params.themeEvents] - The events whose concepts the list leaves out as themes (eventsBeforeCategory)
 * @param {boolean} [params.areNamesSorted] - Whether a name check has run on the collection
 * @param {string} [params.listShown] - Of ENTITY_LIST. The hidden names' rows have Show again and no panel
 * @returns {{list: string, pagerMarkup: string, pageIndex: number}} pageIndex is within the pages there are
 */
export function entityListMarkup({ rows, pageIndex, openPanel, nameChoices, themeEvents = [], areNamesSorted = true, listShown = ENTITY_LIST.names }) {
    const aboveRows = listNotice({ listShown, rows, areNamesSorted, themeEvents });
    if (!rows.length) return { list: aboveRows + emptyState({ icon: 'fa-tags', text: 'No names here.' }), pagerMarkup: '', pageIndex: 0 };
    const pageCount = Math.ceil(rows.length / ENTITY_ROWS_PER_PAGE);
    const shownPage = Math.min(pageIndex, pageCount - 1);
    const list = rows
        .slice(shownPage * ENTITY_ROWS_PER_PAGE, (shownPage + 1) * ENTITY_ROWS_PER_PAGE)
        .map((row) => {
            const panel = listShown !== ENTITY_LIST.hidden && row.name === openPanel?.name ? PANEL_MARKUP[openPanel.panel](row, nameChoices) : '';
            return entityRow(row, listShown) + panel;
        })
        .join('');
    const pagerMarkup = pageCount > 1
        ? pager({ page: shownPage, pageCount, previousData: { 'entity-action': 'page-previous' }, nextData: { 'entity-action': 'page-next' } })
        : '';
    return { list: aboveRows + list, pagerMarkup, pageIndex: shownPage };
}
