// world-info.js — SillyTavern's lorebooks: their names (`world_names`, a live binding), the globally selected books
// (`selected_world_info`, a live binding) and the chat metadata key of a chat's book, loading one, the entries in
// activation order, a scan of the books (`checkWorldInfo`) and whether it reads each message with its speaker's name
// (`world_info_include_names`, a live binding), the World Info settings, the budget and the loops they give a scan, what
// a loop of it can be (`scan_state`), and the list of entries it reads last. And adding a book to a character's
// Additional Lorebooks, and taking one out of them, the way SillyTavern's own controls do; taking one off a chat as its
// Chat Lorebook, as its Chat Lore button does, and out of the global list every chat loads; creating a book, adding an
// entry to one, saving one entry's title, text and keys, and deleting one entry, the way its World Info commands do; and
// saving a whole book over the one of its name, or as a new one, as a LoreBase lorebook file's import does. The rest of
// VectFox imports these here, never from SillyTavern (tools/check-host-imports.mjs).
import {
    METADATA_KEY, charSetAuxWorlds, charUpdateAddAuxWorld, createWorldInfoEntry, deleteWorldInfoEntry, getWorldInfoSettings, loadWorldInfo,
    reloadEditor, saveWorldInfo, selected_world_info, updateWorldInfoList, world_info_insertion_strategy, world_names,
} from '../../../../../world-info.js';
import { chat_metadata, getMaxContextSize, saveMetadata } from '../../../../../../script.js';
import { equalsIgnoreCaseAndAccents } from '../../../../../utils.js';
import { getSanitizedFilename } from './identifiers.js';

export {
    METADATA_KEY, checkWorldInfo, getSortedEntries, getWorldInfoSettings, loadWorldInfo, scan_state, selected_world_info, world_info_include_names,
    world_names,
} from '../../../../../world-info.js';

/**
 * SillyTavern's World Info budget, as its scan works it out (checkWorldInfo): Context % of the most tokens a prompt may
 * take, the context size less the response's, and no more than Budget Cap when one is set.
 * @returns {{tokens: number, setBy: 'context_percent'|'budget_cap'|'context_size'}} setBy: what the user would raise for
 *   a bigger one, the context size itself once Context % is all of it
 */
export function worldInfoBudget() {
    const { world_info_budget: contextPercent, world_info_budget_cap: budgetCap } = getWorldInfoSettings();
    const tokens = Math.round(contextPercent * getMaxContextSize() / 100) || 1;
    if (budgetCap > 0 && tokens > budgetCap) return { tokens: budgetCap, setBy: 'budget_cap' };
    return { tokens, setBy: contextPercent >= 100 ? 'context_size' : 'context_percent' };
}

/**
 * The most loops a World Info scan takes: SillyTavern's Max Recursion Steps, which sets no limit at 0.
 * @returns {number} Infinity for no limit
 */
export function scanLoopLimit() {
    return Number(getWorldInfoSettings().world_info_max_recursion_steps) || Infinity;
}

/**
 * The list of a scan's entries SillyTavern reads last, by its Insertion Strategy (getSortedEntries): the chat's and the
 * persona's lore always come first, then the character's and the global, whichever the strategy puts last. Sorted evenly,
 * the character's is added after the global and the two are put in Order as one list.
 * @returns {'characterLore'|'globalLore'}
 */
export function loreListReadLast() {
    const strategy = Number(getWorldInfoSettings().world_info_character_strategy);
    return strategy === world_info_insertion_strategy.character_first ? 'globalLore' : 'characterLore';
}

/**
 * Add a lorebook to a character's Additional Lorebooks, as the character's World Info button in SillyTavern does: the
 * book loads in that character's chats only, and SillyTavern saves the list with its settings.
 * @param {string} characterAvatar - The character's avatar file name, which SillyTavern keys the list by
 * @param {string} bookName
 * @returns {Promise<void>}
 */
export async function addCharacterLorebook(characterAvatar, bookName) {
    await charUpdateAddAuxWorld(characterAvatar, bookName);
}

/**
 * Take a lorebook out of a character's Additional Lorebooks, as unticking it at the character's World Info button in
 * SillyTavern does: the character's list without it, set through charSetAuxWorlds, which saves it with SillyTavern's
 * settings and drops the character's entry once its list is empty.
 * @param {string} characterFileName - The character's file name, its avatar's without the extension (getCharaFilename),
 *   which SillyTavern keys the list by
 * @param {string} bookName
 */
export function removeCharacterLorebook(characterFileName, bookName) {
    charSetAuxWorlds(characterFileName, characterLorebooks(characterFileName).filter(name => name !== bookName));
}

/**
 * A character's Additional Lorebooks, as its World Info button in SillyTavern lists them.
 * @param {string} characterFileName - The character's file name, its avatar's without the extension (getCharaFilename),
 *   which SillyTavern keys the list by
 * @returns {string[]}
 */
export function characterLorebooks(characterFileName) {
    return getWorldInfoSettings().world_info?.charLore?.find(item => item.name === characterFileName)?.extraBooks ?? [];
}

/**
 * Set SillyTavern's global list, which every chat loads, as choosing books in the World Info panel does: the panel's
 * list (`#world_info`, each option valued by its book's place in `world_names`) gets these books on and the rest off,
 * and the list's change handler sets `selected_world_info`, saves the settings and tells the extensions. A book
 * SillyTavern no longer has drops off it, as any change made in the panel drops it.
 * @param {string[]} bookNames
 * @throws {Error} When the panel's list is not on the page
 */
function setGlobalLorebooks(bookNames) {
    const list = document.getElementById('world_info');
    if (!(list instanceof HTMLSelectElement)) throw new Error("SillyTavern's World Info panel is not on the page.");
    const turnedOn = new Set(bookNames.map(name => String(world_names.indexOf(name))));
    for (const option of list.options) option.selected = turnedOn.has(option.value);
    list.dispatchEvent(new Event('change', { bubbles: true }));
}

/**
 * Turn a lorebook off in SillyTavern's global list, the others left on (setGlobalLorebooks).
 * @param {string} bookName
 * @throws {Error} When the panel's list is not on the page
 */
export function removeGlobalLorebook(bookName) {
    setGlobalLorebooks(selected_world_info.filter(name => name !== bookName));
}

/**
 * Take a lorebook off the open chat as its Chat Lorebook, as choosing None in SillyTavern's Chat Lorebook popup does
 * (assignLorebookToChat): the chat's metadata without its book, the Chat Lore buttons no longer marked as set, and the
 * chat's metadata saved. A chat whose Chat Lorebook is another book is left as it is.
 * @param {string} bookName
 * @returns {Promise<void>}
 */
export async function removeChatLorebook(bookName) {
    if (chat_metadata[METADATA_KEY] !== bookName) return;
    delete chat_metadata[METADATA_KEY];
    for (const button of document.querySelectorAll('.chat_lorebook_button')) button.classList.remove('world_set');
    await saveMetadata();
}

/**
 * Create an empty lorebook under the name nearest `bookName` that SillyTavern allows: the name as its server saves a
 * file, then with " (2)", " (3)" and so on while SillyTavern has a book of that name, matched as SillyTavern matches
 * book names, in any case and accents. The book is saved at once and SillyTavern's list of books read again, as its
 * own New button does (createNewWorldInfo), without that button's two steps for the user at the panel: the World Info
 * editor switched to the new book, and the toast for a name taken, which a free name never meets.
 * @param {string} bookName
 * @returns {Promise<string>} The name the book was saved under
 * @throws {Error} When the name cannot be made a file name (SillyTavern's own toast says why), or SillyTavern's list
 *   lacks the book once saved, as its save does not read the server's answer
 */
export async function createLorebook(bookName) {
    const fileName = await getSanitizedFilename(bookName);
    const isTaken = name => world_names.some(existing => equalsIgnoreCaseAndAccents(existing, name));
    let name = fileName;
    for (let number = 2; isTaken(name); number += 1) name = `${fileName} (${number})`;
    await saveWorldInfo(name, { entries: {} }, true);
    await updateWorldInfoList();
    if (!world_names.includes(name)) throw new Error(`SillyTavern did not save the lorebook "${name}".`);
    return name;
}

/**
 * The name a lorebook is saved under: its own when SillyTavern has a lorebook of that name, else the file name
 * SillyTavern makes of it, as its own import names a book after its file.
 * @param {string} bookName
 * @returns {Promise<string>}
 * @throws {Error} When the name cannot be made a file name (SillyTavern's own toast says why)
 */
export async function lorebookNameFor(bookName) {
    return world_names.includes(bookName) ? bookName : getSanitizedFilename(bookName);
}

/**
 * Save a whole lorebook, every entry and field, under its name: over SillyTavern's lorebook of that name, which keeps
 * its links to characters, chats, a persona and the global list, as it is saved over and never deleted first; or as a
 * new one. Then SillyTavern's list is read again, and its World Info editor drawn again when it shows that book, so the
 * editor never saves its older copy over this one. SillyTavern tells its listeners the book was updated.
 * @param {string} bookName - From lorebookNameFor
 * @param {{entries: object}} book - Kept by SillyTavern as its loaded copy, so the caller passes one of its own
 * @returns {Promise<void>}
 * @throws {Error} When SillyTavern's list lacks the book once saved, as its save does not read the server's answer
 */
export async function saveWholeLorebook(bookName, book) {
    await saveWorldInfo(bookName, book, true);
    await updateWorldInfoList();
    reloadEditor(bookName);
    if (!world_names.includes(bookName)) throw new Error(`SillyTavern did not save the lorebook "${bookName}".`);
}

const noSuchBook = bookName => `SillyTavern has no lorebook named "${bookName}".`;

// Save a book changed on its loaded copy at once, which tells SillyTavern's listeners it was updated, then draw its
// World Info editor again when it shows that book, so the editor never saves its older copy over this one.
async function saveBookNow(bookName, book) {
    await saveWorldInfo(bookName, book, true);
    reloadEditor(bookName);
}

/**
 * Add an entry to a lorebook as SillyTavern's /createentry command does: the book loaded (a copy of SillyTavern's), a
 * new entry from SillyTavern's template at the book's first free uid, so every field not set here keeps SillyTavern's
 * default, not constant, and the user's World Info settings decide its scan depth and whole-word matching; its title
 * shown as its memo, its keys and its text set; then the book saved at once and its editor drawn again.
 * SillyTavern's save does not read the server's answer, so a save the server refused goes unseen here.
 * @param {string} bookName
 * @param {{comment: string, keys: string[], content: string}} fields - Its title, as SillyTavern's Title/Memo, its keys
 *   and its text
 * @returns {Promise<string>} The new entry's uid
 * @throws {Error} When SillyTavern has no such book, or finds the entry no uid
 */
export async function createLorebookEntry(bookName, { comment, keys, content }) {
    const book = await loadWorldInfo(bookName);
    if (!book?.entries) throw new Error(noSuchBook(bookName));
    const entry = createWorldInfoEntry(bookName, book);
    if (!entry) throw new Error(`SillyTavern found no uid for a new entry in lorebook "${bookName}".`);
    Object.assign(entry, { comment, addMemo: true, key: [...keys], content });
    await saveBookNow(bookName, book);
    return String(entry.uid);
}

/**
 * Save one entry's title and text in a lorebook, and its keys when given, as SillyTavern's World Info commands do: the
 * book loaded (a copy of SillyTavern's), the entry changed, then the book saved at once and its editor drawn again.
 * SillyTavern's save does not read the server's answer, so a save the server refused goes unseen here too.
 * @param {string} bookName
 * @param {string} uid - The entry's uid
 * @param {{comment: string, content: string, keys?: string[]}} fields - Its title, as SillyTavern's Title/Memo, its
 *   text, and its keys, which stay as they are when not given
 * @returns {Promise<void>}
 * @throws {Error} When SillyTavern has no such book, or the book no such entry
 */
export async function saveLorebookEntry(bookName, uid, { comment, content, keys }) {
    const book = await loadWorldInfo(bookName);
    if (!book?.entries) throw new Error(noSuchBook(bookName));
    const entry = Object.values(book.entries).find(candidate => String(candidate.uid) === String(uid));
    if (!entry) throw new Error(`Lorebook "${bookName}" has no entry ${uid} any more.`);
    entry.comment = comment;
    entry.content = content;
    if (keys) entry.key = [...keys];
    await saveBookNow(bookName, book);
}

/**
 * Delete one entry from a lorebook as SillyTavern's /delentry command does, with no question of its own, as the caller
 * asked one: the book loaded (a copy of SillyTavern's), the entry deleted, then the book saved at once and its editor
 * drawn again. SillyTavern's save does not read the server's answer, so a save the server refused goes unseen here too.
 * @param {string} bookName
 * @param {string} uid - The entry's uid
 * @returns {Promise<void>}
 * @throws {Error} When SillyTavern has no such book, or the book no such entry
 */
export async function deleteLorebookEntry(bookName, uid) {
    const book = await loadWorldInfo(bookName);
    if (!book?.entries) throw new Error(noSuchBook(bookName));
    const key = Object.keys(book.entries).find(each => String(book.entries[each].uid) === String(uid));
    if (key === undefined || !await deleteWorldInfoEntry(book, key, { silent: true })) throw new Error(`Lorebook "${bookName}" has no entry ${uid} any more.`);
    await saveBookNow(bookName, book);
}
