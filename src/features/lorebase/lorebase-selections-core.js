/**
 * A lorebook's selections, the pure half (§3.7 of InternalProject/Vectfox/plans/executed/vectfox-multi-collection-per-chat.md):
 * a book holds one or more selections, each its own selected entries and locks on chats and characters. A chat uses one selection of a book at a time: the one locked to the chat, else the one locked to its
 * character (selectionInUseOf). Putting one in use at a place takes that place's lock off the book's others, by the
 * rule EventBase's collections follow too (oneInUseLockChanges in src/shared/one-in-use-locks.js), and New selection
 * names its copy and gives it its ID as EventBase's New collection does (numberedName and newTimeId in
 * src/shared/new-group-member.js). LoreBase writes keys and vectors for every entry any selection holds
 * (unionOfSelections), so the selections of a book share them. A selection keeps its entries short, as uid runs
 * (lorebase-uid-runs-core.js); selectedUidsOf reads them out. Pure: no settings, no host.
 */

import { numberedName } from '../../shared/new-group-member.js';
import { uidRunsOf, uidsOfRuns } from './lorebase-uid-runs-core.js';

/**
 * The names selections added to a book take, in order: each its own, unless one of the book's selections or one added
 * before it has it, when it is numbered (numberedName), as "Harbor Atlas 2".
 * @param {Iterable<string>} namesHere - The names of the book's selections now
 * @param {string[]} names - The names the added selections ask for
 * @returns {string[]}
 */
export function addedSelectionNames(namesHere, names) {
    const taken = [...namesHere];
    return names.map(name => {
        const given = taken.includes(name) ? numberedName(name, taken) : name;
        taken.push(given);
        return given;
    });
}

/**
 * @typedef {object} LoreSelection
 * @property {string} id - The time it was made in base 36 (newTimeId), never made twice in its book
 * @property {string} name - What the pages show; a book's first selection is named after the book
 * @property {string[]} selectedEntries - The entries LoreBase decides while the selection is in use, as uid runs
 *   (uidRunsOf); selectedUidsOf reads their uids
 * @property {string[]} lockedToChatIds - The chats using it, each by its file name
 * @property {string[]} lockedToCharacterAvatars - The characters using it, each by its avatar file name
 */

/**
 * A selection with nothing selected or locked.
 * @param {string} id
 * @param {string} name
 * @returns {LoreSelection}
 */
export function emptySelection(id, name) {
    return { id, name, selectedEntries: [], lockedToChatIds: [], lockedToCharacterAvatars: [] };
}

/**
 * The uids of the entries a selection holds, each once; none for no selection.
 * @param {{selectedEntries?: string[]}|null|undefined} selection - A selection, or the union of a book's
 * @returns {string[]}
 */
export function selectedUidsOf(selection) {
    return uidsOfRuns(selection?.selectedEntries);
}

/**
 * Whether a selection is locked to the chat or the character given.
 * @param {LoreSelection} selection
 * @param {{chatId?: string|null, characterAvatar?: string|null}} where
 * @returns {boolean}
 */
export function isSelectionLockedTo(selection, { chatId = null, characterAvatar = null }) {
    return (chatId != null && selection.lockedToChatIds.includes(String(chatId)))
        || (characterAvatar != null && selection.lockedToCharacterAvatars.includes(String(characterAvatar)));
}

/**
 * The selection of a book a chat uses: the one locked to the chat, else the one locked to its character, else none.
 * @param {{selections: LoreSelection[]}|null} record - The book's record
 * @param {{chatId?: string|null, characterAvatar?: string|null}} where
 * @returns {LoreSelection|null}
 */
export function selectionInUseOf(record, { chatId = null, characterAvatar = null }) {
    const selections = record?.selections ?? [];
    return selections.find(selection => isSelectionLockedTo(selection, { chatId }))
        ?? selections.find(selection => isSelectionLockedTo(selection, { characterAvatar }))
        ?? null;
}

/**
 * Every entry any of a book's selections holds, each once, in the shape of a selection's: what LoreBase writes keys and
 * vectors for, and deletes the vectors of no other entry while the book is written.
 * @param {{selections: LoreSelection[]}|null} record - The book's record
 * @returns {{selectedEntries: string[]}}
 */
export function unionOfSelections(record) {
    return { selectedEntries: uidRunsOf((record?.selections ?? []).flatMap(selectedUidsOf)) };
}
