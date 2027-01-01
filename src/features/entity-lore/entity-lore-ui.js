/**
 * ============================================================================
 * ENTITY-LORE, THE CARD'S CONTENT
 * ============================================================================
 * What the WorldInfo page's Entity-Lore card draws from a reading of the open
 * chat (InternalProject/Vectfox/plans/entity-lore.md §3): the notice naming
 * what keeps Entity-Lore from running, with the button to where it is fixed;
 * the line naming the chat's book; the last run's line; and the character
 * list, a page of rows, each with its event count, its state and the buttons
 * that state offers, the names Allow again kept it apart from, why an entry is
 * due again when its names changed, on StoryArc's Entity tab or by Allow
 * again, and the entry of another book a row's name is in, by its own title or
 * key or by the name check's link, with whether LoreBase reads a link's key in
 * this chat. Where Entity-Lore would write the character, and once it is
 * locked, Lock is a toggle whose padlock shows which: open in the success
 * ink, or closed and pressed. A button carries data-entity-lore-action, and a
 * row's its character's name and entry uid. What each state's row offers is
 * one table (entityLoreRowActions), which the public API's writes on a
 * character take too. Rewrite anyway and Catch up anyway ask first, as they
 * write over an entry the user edited (anywayQuestionOf), and Disallow again
 * does, on a name the user named, when it deletes the name's entry
 * (disallowQuestionOf). Pure: builds strings.
 * ============================================================================
 */

import { button, emptyState, iconButton, listRow, notice, pager, statusPill } from '../../shared/gui-dna/gui-dna-core.js';
import {
    CATCH_UP_ANYWAY_TEXT, ENTITY_LORE_FIX_AT, ENTITY_LORE_NEED, ENTITY_STATE, EXCLUSION, NAMES_CHANGED_BY, REWRITE_ANYWAY_TEXT,
} from './entity-lore-core.js';

export const ENTITY_LORE_ROWS_PER_PAGE = 20;
/** What a button of the card does, as its data-entity-lore-action says. */
export const ENTITY_LORE_ACTION = Object.freeze({
    write: 'write',
    catchUp: 'catch-up',
    rewrite: 'rewrite',
    catchUpAnyway: 'catch-up-anyway',
    rewriteAnyway: 'rewrite-anyway',
    openEntry: 'open-entry',
    allowAgain: 'allow-again',
    disallowAgain: 'disallow-again',
    lock: 'lock',
    unlock: 'unlock',
    previousPage: 'page-previous',
    nextPage: 'page-next',
    fix: 'fix',
});

const eventsText = count => `${count} ${count === 1 ? 'event' : 'events'}`;

const FIX_BUTTONS = {
    [ENTITY_LORE_FIX_AT.storyArcPage]: { text: 'Open StoryArc', icon: 'fa-timeline' },
    [ENTITY_LORE_FIX_AT.worldInfoMain]: { text: 'Open Main', icon: 'fa-sliders' },
};

/**
 * Whether what keeps Entity-Lore from running disables its switch while it is off (§3): StoryArc mode, or LoreBase,
 * not acting. LoreBase's model not set leaves the switch free, as the notice says what to set.
 * @param {{need: string}|null} blocker - From entityLoreBlocker
 * @returns {boolean}
 */
export function isSwitchGatedBy(blocker) {
    return Boolean(blocker) && blocker.need !== ENTITY_LORE_NEED.loreBaseModel;
}

/**
 * The notice over the card's settings (§3): with Entity-Lore off, what to turn on first; on, that it is paused and
 * why. Each with the button to where it is fixed, when one place of the panel fixes it. Nothing while nothing keeps it.
 * @param {{blocker: {reason: string, fix: string, fixAt: string|null}|null, isOn: boolean}} standing - blocker from
 *   entityLoreBlocker, isOn from isEntityLoreOn
 * @returns {string}
 */
export function entityLoreNoticeMarkup({ blocker, isOn }) {
    if (!blocker) return '';
    const fixButton = FIX_BUTTONS[blocker.fixAt];
    const action = fixButton ? button({ ...fixButton, data: { 'entity-lore-action': ENTITY_LORE_ACTION.fix, 'fix-at': blocker.fixAt } }) : '';
    return isOn
        ? notice({ status: 'warning', text: 'Entity-Lore is paused', name: blocker.reason, action })
        : notice({ status: 'info', name: blocker.fix, action });
}

/**
 * The line naming the chat's book (§3): the book it writes into, added to this chat; before the first entry, the book
 * that entry makes; and a book the user unlinked from the chat, which the next entry adds again.
 * @param {{bookName: string, isBookMade: boolean, isBookInChat: boolean}} book - From readEntityLoreCharacters
 * @returns {string}
 */
export function entityLoreBookLine({ bookName, isBookMade, isBookInChat }) {
    if (!isBookMade) return `The first entry creates ${bookName} and adds it to this chat.`;
    if (!isBookInChat) return `Writes into ${bookName}, which the next entry adds to this chat again.`;
    return `Writes into ${bookName}, added to this chat.`;
}

/**
 * The status line after a run (§3), as the progress panel ended on it.
 * @param {{text: string}} run - From lastEntityLoreRun
 * @returns {string}
 */
export function entityLoreLastRunText(run) {
    return `Last run: ${run.text}.`;
}

const EXCLUSION_TEXTS = {
    [EXCLUSION.chatCharacter]: "This chat's character",
    [EXCLUSION.persona]: 'Your persona',
    [EXCLUSION.lorebook]: 'Already in a lorebook',
    [EXCLUSION.cardDescription]: 'In the character card',
};

// Why an entry is due to be rewritten before Catch up every: its character's names changed, on StoryArc's Entity tab, by
// the name check matching another name to it (D23), or by Allow again on a name the name check matched to it (D17).
const NAMES_CHANGED_HINTS = {
    [NAMES_CHANGED_BY.merge]: "Names were merged on StoryArc's Entity tab, so the next run rewrites it with every name's events.",
    [NAMES_CHANGED_BY.match]: "The name check found another name of this character, so the next run rewrites it with every name's events.",
    [NAMES_CHANGED_BY.split]: "A name was split off on StoryArc's Entity tab, so the next run writes it again from scratch, from the events of the names shown on this row.",
    [NAMES_CHANGED_BY.allowAgain]: "A name marked Same as this one was allowed again, so the next run writes it again from scratch, from the events of the names shown on this row.",
};

// Each state's pill (§3's table).
const STATE_PILLS = {
    [ENTITY_STATE.waiting]: row => ({ name: `Waiting, ${row.eventCount} of ${eventsText(row.writeAt)}`, icon: 'fa-hourglass-half' }),
    [ENTITY_STATE.due]: () => ({ text: 'Due', icon: 'fa-pen-nib', status: 'accent' }),
    [ENTITY_STATE.written]: row => ({ name: `Written at ${eventsText(row.writtenAtEvents)}`, icon: 'fa-check', status: 'success' }),
    [ENTITY_STATE.catchUpDue]: () => ({ text: 'Catch-up due', icon: 'fa-forward', status: 'accent' }),
    [ENTITY_STATE.rewriteDue]: () => ({ text: 'Rewrite due', icon: 'fa-rotate', status: 'accent' }),
    [ENTITY_STATE.editedByUser]: () => ({ text: 'Edited by you', icon: 'fa-user-pen', status: 'warning' }),
    [ENTITY_STATE.deletedByUser]: () => ({ text: 'Deleted by you', icon: 'fa-trash-can' }),
    [ENTITY_STATE.notNamed]: () => ({ text: 'Not a named character', icon: 'fa-user-slash' }),
    [ENTITY_STATE.sameAs]: row => ({ name: `Same as ${row.sameAs}`, icon: 'fa-link' }),
    [ENTITY_STATE.inLorebook]: () => ({ text: EXCLUSION_TEXTS[EXCLUSION.lorebook], icon: 'fa-link' }),
    [ENTITY_STATE.excluded]: row => ({ text: EXCLUSION_TEXTS[row.exclusion], icon: 'fa-ban' }),
    [ENTITY_STATE.locked]: () => ({ text: 'Locked', icon: 'fa-lock' }),
};

const actionData = (row, action) => ({ 'entity-lore-action': action, name: row.name, uid: row.uid });
const openEntryButton = row => iconButton({ icon: 'fa-pen-to-square', title: 'Open entry', data: actionData(row, ENTITY_LORE_ACTION.openEntry) });
// Catch up and Rewrite, now or, for an entry the user edited, anyway (D23, D4).
const catchUpButton = (row, action = ENTITY_LORE_ACTION.catchUp) => button({
    text: action === ENTITY_LORE_ACTION.catchUpAnyway ? 'Catch up anyway' : 'Catch up now', icon: 'fa-forward', data: actionData(row, action),
});
const rewriteButton = (row, action = ENTITY_LORE_ACTION.rewrite) => button({
    text: action === ENTITY_LORE_ACTION.rewriteAnyway ? 'Rewrite anyway' : 'Rewrite now', icon: 'fa-rotate', data: actionData(row, action),
});
const allowAgainButton = row => button({ text: 'Allow again', icon: 'fa-rotate-left', data: actionData(row, ENTITY_LORE_ACTION.allowAgain) });
const disallowAgainButton = row => button({ text: 'Disallow again', icon: 'fa-user-slash', data: actionData(row, ENTITY_LORE_ACTION.disallowAgain) });
// Lock, a toggle whose padlock shows the character's state (D16): open, in the success ink, while Entity-Lore writes its
// entry; closed and pressed once it is locked, when pressing it unlocks. Its title, the toggle's name, stays the same, as
// aria-pressed says which.
const lockToggle = row => {
    const isLocked = row.state === ENTITY_STATE.locked;
    return iconButton({
        icon: isLocked ? 'fa-lock' : 'fa-lock-open',
        title: "Lock: Entity-Lore leaves this character's entry as it is",
        isPressed: isLocked,
        status: isLocked ? '' : 'success',
        data: actionData(row, isLocked ? ENTITY_LORE_ACTION.unlock : ENTITY_LORE_ACTION.lock),
    });
};

// Each state's actions, in the order of their buttons (§3's table); a state with none is left out. An entry due to be
// rewritten for a change of its names offers no catch-up, which would read none of the events that change brings (D17).
const { write, catchUp, rewrite, catchUpAnyway, rewriteAnyway, openEntry, allowAgain, disallowAgain, lock, unlock } = ENTITY_LORE_ACTION;
const STATE_ACTIONS = {
    [ENTITY_STATE.waiting]: [lock],
    [ENTITY_STATE.due]: [write, lock],
    [ENTITY_STATE.written]: [openEntry, catchUp, rewrite, lock],
    [ENTITY_STATE.catchUpDue]: [openEntry, catchUp, rewrite, lock],
    [ENTITY_STATE.rewriteDue]: [openEntry, rewrite, lock],
    [ENTITY_STATE.editedByUser]: [openEntry, catchUpAnyway, rewriteAnyway, lock],
    [ENTITY_STATE.locked]: [openEntry, unlock],
    [ENTITY_STATE.deletedByUser]: [allowAgain],
    [ENTITY_STATE.notNamed]: [allowAgain],
    [ENTITY_STATE.sameAs]: [allowAgain],
    [ENTITY_STATE.inLorebook]: [allowAgain],
};

// Each action's button on a row.
const ACTION_BUTTONS = {
    [write]: row => button({ text: 'Write now', icon: 'fa-pen-nib', data: actionData(row, write) }),
    [openEntry]: openEntryButton,
    [catchUp]: row => catchUpButton(row),
    [catchUpAnyway]: row => catchUpButton(row, catchUpAnyway),
    [rewrite]: row => rewriteButton(row),
    [rewriteAnyway]: row => rewriteButton(row, rewriteAnyway),
    [allowAgain]: allowAgainButton,
    [disallowAgain]: disallowAgainButton,
    [lock]: lockToggle,
    [unlock]: lockToggle,
};

/**
 * What a row's buttons do, in their order (§3's table), as its state offers them: Open entry only once the row has an
 * entry, Lock as Unlock while it is locked, and Disallow again, before Lock, on a name the user named (D24). The card
 * draws a button for each, and the public API's writes on a character take only these.
 * @param {{state: string, uid?: string|number, isNamedByUser?: boolean}} row - A character from readEntityLoreCharacters
 * @returns {string[]} ENTITY_LORE_ACTION values
 */
export function entityLoreRowActions(row) {
    const stateActions = STATE_ACTIONS[row.state] ?? [];
    const actions = row.uid === undefined ? stateActions.filter(action => action !== openEntry) : stateActions;
    if (!row.isNamedByUser) return actions;
    const lockAt = actions.findIndex(action => action === lock || action === unlock);
    return lockAt === -1 ? [...actions, disallowAgain] : [...actions.slice(0, lockAt), disallowAgain, ...actions.slice(lockAt)];
}

/**
 * The question before Disallow again deletes the entry of a name the user named (D24): what goes, and its action. None
 * for a row with no entry in its book, which loses nothing. The card asks it as the button is pressed, as a danger.
 * @param {{name: string, state: string, uid?: string|number}} row - A character from readEntityLoreCharacters
 * @returns {{lines: object[], okButton: string}|null}
 */
export function disallowQuestionOf(row) {
    if (row.uid === undefined || row.state === ENTITY_STATE.deletedByUser) return null;
    return {
        lines: [
            { icon: 'fa-user-slash', text: 'Disallow this name again?' },
            { name: row.name },
            { text: "Its entry is deleted from this chat's lorebook, with its LoreBase keys and vectors, and no entry is written for the name again. Allow again on its row names it again." },
        ],
        okButton: 'Delete entry',
    };
}

/**
 * The question before Rewrite anyway or Catch up anyway writes over an entry the user edited (D4): what it does to their
 * text, and its action. The card asks it as the button is pressed.
 * @param {string} action - An ENTITY_LORE_ACTION
 * @param {string} name - The row's kept name
 * @returns {{lines: object[], okButton: string}|null} null for an action that writes over no edit
 */
export function anywayQuestionOf(action, name) {
    if (action !== rewriteAnyway && action !== catchUpAnyway) return null;
    const isCatchUp = action === catchUpAnyway;
    return {
        lines: [
            { icon: 'fa-user-pen', text: isCatchUp ? 'Catch up this entry anyway?' : 'Rewrite this entry anyway?' },
            { name },
            { text: isCatchUp ? CATCH_UP_ANYWAY_TEXT : REWRITE_ANYWAY_TEXT },
        ],
        okButton: isCatchUp ? 'Catch up' : 'Rewrite',
    };
}

// The entry of another book a row's name is in (E3 of entity-lore-names-across-languages.md), by its title as the book
// writes it, or by its uid, as LoreBase names an entry with none.
const lorebookEntryLine = ({ bookName, title, uid }) => ({ parts: [{ text: 'In ' }, { name: bookName }, { text: ': ' }, { name: title || `entry ${uid}` }] });

// What a link of the name check means, and, while LoreBase does not read its key in this chat, what it waits for (E2):
// an entry SillyTavern always sends needs no key.
function linkLines(row) {
    const lines = [{ text: "The name check found this is another name of that entry's character, so LoreBase reads it as one of the entry's keys." }];
    const { isDecidedHere, isConstant } = row.lorebookEntry;
    if (!isDecidedHere && !isConstant) {
        lines.push({
            parts: [
                { text: 'LoreBase reads ' }, { name: row.name },
                { text: ' only while the entry is on and selected for this chat, in Choose entries on the Main tab.' },
            ],
        });
    }
    return lines;
}

function characterRow(row) {
    const mergedWords = [...row.otherNames, ...row.everydayWords];
    const sub = [
        mergedWords.length ? { text: 'Also known as', name: mergedWords.join(' · ') } : null,
        row.keptApartFrom?.length ? { text: 'Kept apart from', name: row.keptApartFrom.join(' · ') } : null,
        row.lorebookEntry ? lorebookEntryLine(row.lorebookEntry) : null,
        ...(row.state === ENTITY_STATE.inLorebook ? linkLines(row) : []),
        row.state === ENTITY_STATE.sameAs ? { text: "To count the two as one, merge their names on StoryArc's Entity tab." } : null,
        row.namesChangedBy ? { text: NAMES_CHANGED_HINTS[row.namesChangedBy] } : null,
        row.isNamedByUser ? { text: 'You allowed this name again, so its entry is written with no name check.' } : null,
    ].filter(Boolean);
    return listRow({
        icon: 'fa-user',
        name: row.name,
        sub,
        pills: [statusPill({ name: eventsText(row.eventCount) }), statusPill(STATE_PILLS[row.state](row))],
        actions: entityLoreRowActions(row).map(action => ACTION_BUTTONS[action](row)),
    });
}

/**
 * The character list's page of rows (§3): each person StoryArc counts, the most events first as listEntities orders
 * them, with the count, the state's pill and the state's buttons; the pager when there is more than one page. An empty
 * state when no row is left, for the search or for the chat.
 * @param {{rows: object[], pageIndex: number, isSearching: boolean}} list - rows from readEntityLoreCharacters, after any search
 * @returns {{list: string, pagerMarkup: string, pageIndex: number}} pageIndex is within the pages there are
 */
export function entityLoreListMarkup({ rows, pageIndex, isSearching }) {
    if (!rows.length) {
        const text = isSearching ? 'No name matches the search.' : 'StoryArc counts no person in this chat yet.';
        return { list: emptyState({ icon: 'fa-user-slash', text }), pagerMarkup: '', pageIndex: 0 };
    }
    const pageCount = Math.ceil(rows.length / ENTITY_LORE_ROWS_PER_PAGE);
    const shownPage = Math.min(Math.max(pageIndex, 0), pageCount - 1);
    const list = rows.slice(shownPage * ENTITY_LORE_ROWS_PER_PAGE, (shownPage + 1) * ENTITY_LORE_ROWS_PER_PAGE).map(characterRow).join('');
    const pagerMarkup = pageCount > 1
        ? pager({
            page: shownPage, pageCount,
            previousData: { 'entity-lore-action': ENTITY_LORE_ACTION.previousPage }, nextData: { 'entity-lore-action': ENTITY_LORE_ACTION.nextPage },
        })
        : '';
    return { list, pagerMarkup, pageIndex: shownPage };
}

/**
 * What the list shows when the chat's characters could not be read: why, as readEntityLoreCharacters says it.
 * @param {string} problem
 * @returns {string}
 */
export function entityLoreProblemMarkup(problem) {
    return notice({ status: 'info', name: problem });
}
