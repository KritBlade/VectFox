/**
 * ============================================================================
 * ENTITY-LORE, THE RUN
 * ============================================================================
 * Writes a lorebook entry for each named character StoryArc counts often
 * (InternalProject/Vectfox/plans/entity-lore.md §3, §4, §5, §7): after an
 * EventBase run that added events to the open chat's collection in use, at most
 * 5 entries; on Run now, every entry due, once the user says yes; from a row of
 * the Entity-Lore card, one character's entry, new, caught up or rewritten.
 * One run at a time: an EventBase run that ends during one runs one more after
 * it. The card
 * reads each character's state as a run reads it, the last run's outcome, and
 * what keeps Entity-Lore from running; its Allow again clears a name's record,
 * keeping a name cleared off an entry apart from that entry's character for
 * good (D18), and its Lock keeps a character from every run (T3).
 * Names merged on StoryArc's Entity tab make an entry written under any of them
 * the kept name's at once (D14), keyed by every name and due to be rewritten
 * (D17), as a name the name check matches to an entry makes it (D23); a
 * name split off one comes off its keys at once, and the split asks whether its
 * entry is written afresh at the next run, from the events of the names it has
 * then, or kept as it is (D17, D21); the entry a name was matched to is written
 * afresh once Allow again clears that name. Each waits for a run under way. The
 * changes to the record made outside a run go one at a time, and the record is
 * read for a run or the card once those under way are made.
 *
 * A run reads the chat's stored events and the record in the collection's
 * metadata, starts the record over when its book is gone (D13) and marks
 * deleted each entry the user deleted, then asks the name check about every
 * name due, shown the titles of its own entries and of every other book the
 * chat loads, and writes the entries due, new, then rewrites, then catch-ups,
 * most events first, 3 at a time, on the progress panel, with one time to each
 * event: a new entry or a rewrite from every event naming the character, a
 * catch-up from the entry as it stands and the events after the newest one its
 * last write read (D23); one with none waits. A name the check links to an entry of
 * another book gets no entry: the record keeps the link, and the name joins
 * that entry's LoreBase keys at the run's end, again at every run while the
 * link holds, as a Regenerate keys rewrites them; Allow again takes it off
 * (E2 of InternalProject/Vectfox/plans/executed/entity-lore-names-across-languages.md).
 * The first entry creates the
 * chat's book and adds it to the chat (D1, D11), only while that chat is open;
 * each new entry joins the selection in use there, and LoreBase writes the
 * book's keys and vectors after the run, on its own panel, or at the next run
 * while it writes others. A catch-up or a rewrite saves through LoreBase's entry
 * save, which writes its vectors, then has its keys written again. The book's saves go one
 * at a time, as each saves a loaded copy of the whole book. Each run is a timed run
 * with no time limit (src/shared/timed-run.js), which switching chats, Stop, an
 * invalid model or a failed save of the book ends: every call waits its turn on
 * LoreBase's connection with the run's signal, so none starts after it, an entry's
 * next notes call included, an entry whose last call was sent is written, and the
 * book's keys and vectors wait for the next run. Every call of a run may write
 * the Max tokens set as the run starts; one whose model spends them before its
 * answer ends fails, and its popup says to raise them, but the run goes on. The
 * panel ends on what the run did and the names it left due, after "Stopped by
 * you" when Stop ended it.
 *
 * Run now, a row's Write now and Catch up answer once their run ends, with
 * what it wrote, caught up, rewrote and failed; Run now asks its question
 * through the asker it is given, as the public API asks it through its write
 * questions. Each run's end, and each change to the record outside a run
 * (Allow again, Lock, a merge or a split), is told to the change listeners
 * with the chat's UUID (onEntityLoreChange): the card reads its characters
 * again, and the public API sends vectfox_entitylore_changed.
 * ============================================================================
 */

import { log } from '../../sillytavern/log.js';
import { getContext, getCurrentChatId } from '../../sillytavern/chat.js';
import { eventSource, event_types } from '../../sillytavern/events.js';
import { confirmPopup } from '../../sillytavern/popup.js';
import { extension_settings } from '../../sillytavern/settings.js';
import { createLorebook, createLorebookEntry, loadWorldInfo, saveLorebookEntry, world_names } from '../../sillytavern/world-info.js';
import { CallQueue, StoppedWaitingError } from '../../shared/call-queue.js';
import { chatMessages } from '../../shared/chat-messages.js';
import { getChatUUID } from '../../shared/collection-ids.js';
import { counted } from '../../shared/counted.js';
import { isInvalidModelConfigError, notifyInvalidModel } from '../../shared/model-config-notifier.js';
import { progressTracker } from '../../shared/progress-tracker.js';
import { startTimedRun } from '../../shared/timed-run.js';
import { getCollectionMeta, setCollectionMeta } from '../collections/index.js';
import {
    buildEntityNameWriter, chineseScriptNameOf, collectionInUse, eventsNamingEntity, everydayWordNotes, everydayWordsOfPeople, formatStoryLine,
    holdsName, inTimelineOrder, isStoryArcActive, listEntities, readChatStoryEvents, readEntityNameRules, readStoryLanguage, shownEntityRows,
    timelineValueOf, withKeptEntityNames,
} from '../eventbase/index.js';
import { llmConnectionLabel, parseJsonArrayFromLlm } from '../llm-provider/index.js';
import {
    ADD_TO_CHAT, BOTH_KINDS, addLoreBookToChat, askTextOnLoreBase, chatBookNames, chatCharacters, decidedUidsHere,
    deleteEntryWithVectors, ensureLoreSelection, estimatedTokens, isLoreBaseSwitchedOn, isLoreBaseWriting, loreBaseInactiveReason, regenerateKeysOfEntries,
    resolveLoreBaseLlmConfig, saveEntryWithVectors, selectedUidsOf, selectionInUse, setLoreBookSelection, setLoreSelectionLock,
    setNamesInLoreBaseKeys, writeMissing,
} from '../lorebase/index.js';
import {
    ENTITY_LORE_SETTING, ENTITY_STATE, ENTRIES_PER_AUTOMATIC_RUN, ENTRY_UPDATE, RECORD_STATE, callTimeLimitMs, catchUpEveryEventsOf, dueCounts,
    entityLoreBlocker as blockerOf, entityLoreMaxTokensOf, entityLoreStates, entriesForName, entriesForRun, entryContentHash, entryKeysOf,
    eventsAfterLastRead, heldLinks, isEntityLoreOn, isSameName, isWrittenAfreshAfter, nameCheckTitles, namesMatchedTo, npcBookName,
    readEntityLoreRecord, recordOfName, runNowQuestion, runOutcomeText, sliceEventLines, splitQuestion, tokenLimitSpentText, withBookName,
    withBookStartedOver, withCharacterLocked, withMergedEntry, withMissingEntriesDeleted, withNameAllowedAgain, withNameCheckAnswer,
    withNameDisallowedAgain, withNameInLorebook, withNameMatchedToEntry, withOneEventTime, withSplitName, withWrittenEntry, writeAtEventsOf,
    writtenEntryUids,
} from './entity-lore-core.js';
import {
    NAME_CHECK_ANSWER, entryMessages, nameCheckMessages, notesMessages, readEntryAnswer, readNameCheck, readNotesAnswer,
} from './entity-lore-prompts.js';

const LOG = '[VectFox-EntityLore]';
const CONTEXT_LABEL = 'Entity-Lore';
// Entries whose calls run at once (§4.1).
const ENTRIES_AT_ONCE = 3;
// The reasoning effort of each kind of call: the name check only sorts names; an entry and its notes take the model's own.
const NAME_CHECK_EFFORT = 'low';
const ENTRY_EFFORT = null;
// The category of StoryArc's names that entries are written for (ENTITY_CATEGORIES).
const WRITTEN_CATEGORY = 'people';

const WRITING_ALREADY = 'Entity-Lore is writing already; the progress panel shows it.';
const TOAST_TITLE = 'VectFox Entity-Lore';
// What the progress panel says a run does to each entry it picks.
const PICK_DOING = Object.freeze({ [ENTITY_STATE.due]: 'Writing', [ENTITY_STATE.catchUpDue]: 'Catching up', [ENTITY_STATE.rewriteDue]: 'Rewriting' });

/** @type {import('../../shared/timed-run.js').TimedRun|null} */
let activeRun = null;
let isRunAgain = false;
/** @type {{chatId: string, text: string, isClean: boolean}|null} */
let lastRun = null;
const runEndedListeners = new Set();
// Who hears each change of a chat's Entity-Lore (onEntityLoreChange).
const changeListeners = new Set();
// What StoryArc's Entity tab changed of the names during a run, merges and splits, each made the record's once the run
// ends, as the run saves the record it read.
const nameChangesAfterRun = [];
// The changes to a chat's record made outside a run, one at a time: StoryArc's merges and splits, Allow again, Lock and
// Unlock. A run, Run now's count and the card read the record once those under way are made. A change never waits for
// its own turn, which would wait for it.
const recordChanges = new CallQueue({ callsAtOnce: 1 });
const storedRecordOf = collectionKey => readEntityLoreRecord(getCollectionMeta(collectionKey).entityLore);

/**
 * What a run writes: the entries it picks from the states, and the due names its name check asks about. A run after an
 * EventBase run and Run now ask about every name due, so the record fills up (§4.3); a row's button about its own,
 * caught up or rewritten as the button says (ENTRY_UPDATE). A name the user named (D24) is never asked about.
 * @typedef {{pickFrom: (states: object[]) => object[], dueToCheck: (states: object[]) => object[]}} RunScope
 */

/**
 * What a run wrote, as its progress panel ended on it: the summary and whether the run finished clean, with nothing
 * failed, left due or stopped by the user, the entries written new, caught up and rewritten, those whose call failed,
 * and why the book could not be saved, which stops the run.
 * @typedef {{text: string, isClean: boolean, written: number, caughtUp: number, rewritten: number, failed: number,
 *   bookProblem: string|null}} RunOutcome
 */

// A new entry due whose name the name check is asked about: every one but a name the user named (D24).
const needsNameCheck = each => each.state === ENTITY_STATE.due && !each.isNamedByUser;
const wholeRun = limit => ({ pickFrom: states => entriesForRun(states, limit), dueToCheck: states => states.filter(needsNameCheck) });
const oneNameRun = (name, update) => ({
    pickFrom: states => entriesForName(states, name, update),
    dueToCheck: states => entriesForName(states, name, update).filter(needsNameCheck),
});

/**
 * What keeps Entity-Lore from running now, its own switch aside (§3, D8), or null when nothing does: LoreBase not
 * acting, StoryArc mode off, or LoreBase's model not set, each with what to do and where (entityLoreBlocker in
 * entity-lore-core.js). The card shows it; a run is refused with its fix.
 * @param {object} [settings] - VectFox settings, the live ones by default
 * @returns {{need: string, reason: string, fix: string, fixAt: string|null}|null}
 */
export function entityLoreBlocker(settings = extension_settings.vectfox) {
    const connection = resolveLoreBaseLlmConfig(settings);
    return blockerOf({
        loreBaseReason: loreBaseInactiveReason(settings),
        isLoreBaseSwitchedOn: isLoreBaseSwitchedOn(settings),
        isStoryArcActive: isStoryArcActive(settings),
        modelProblem: connection.ok ? null : connection.problem ?? "Set LoreBase's model on the Main tab first.",
    });
}

/**
 * Why Entity-Lore does not run now, or null when it does: its switch on, and nothing else keeping it (entityLoreBlocker).
 * The public API reads it before it asks the user about a write that runs.
 * @param {object} settings - VectFox settings
 * @returns {string|null}
 */
export function entityLoreProblem(settings) {
    if (!isEntityLoreOn(settings)) return 'Use Entity-Lore is off.';
    return entityLoreBlocker(settings)?.fix ?? null;
}

/**
 * After an EventBase run (§4.1): a run of at most 5 entries when it added events to the open chat's collection in use
 * and Entity-Lore runs; during a run, one more after it.
 * @param {{collectionId: string, eventsAdded: number}} run - What EventBase announces
 */
export function onEventBaseRunEnded({ collectionId, eventsAdded }) {
    const settings = extension_settings.vectfox;
    if (!(eventsAdded > 0) || entityLoreProblem(settings)) return;
    if (collectionInUse(settings).collection?.collectionId !== collectionId) return;
    if (activeRun) {
        isRunAgain = true;
        return;
    }
    void runEntityLore(settings, wholeRun(ENTRIES_PER_AUTOMATIC_RUN));
}

/**
 * Run now (§4.1): every entry due, once the user says yes to Run now's question, which says what it writes, into which
 * lorebook, and the requests it makes, and opens on Cancel, as yes spends them. The question opens in VectFox's popup,
 * or goes to the asker given, as the public API asks it through its write questions. During a run, its progress panel
 * comes to the front instead.
 * @param {{askToRun?: (lines: object[], options: {okButton: string, isCostly: boolean}) => Promise<unknown>}} [options] -
 *   askToRun: asks the question in place of the popup, the run starting on a truthy answer
 * @returns {Promise<{problem: string|null, isNothingDue?: boolean, isDeclined?: boolean, outcome?: RunOutcome|null}>}
 *   Why nothing ran, with isNothingDue when no entry was due, which turning the switch on says nothing of; else null,
 *   with isDeclined when the answer was no, or the run's outcome once it ended (runEntityLore)
 */
export async function runEntityLoreNow({ askToRun = confirmPopup } = {}) {
    const { problem, settings, chat } = await chatToRunNow();
    if (problem) return { problem };
    const counts = dueCounts(chat.states);
    if (!counts.newCount && !counts.catchUpCount && !counts.rewriteCount) return { problem: 'No entry is due now.', isNothingDue: true };
    const question = runNowQuestion({ ...counts, bookName: chat.record.bookName || npcBookName(getCurrentChatId()), isBookMade: Boolean(chat.record.bookName) });
    if (!await askToRun(question, { okButton: runNowButtonOf(counts), isCostly: true })) return { problem: null, isDeclined: true };
    return { problem: null, outcome: await runEntityLore(settings, wholeRun(Number.POSITIVE_INFINITY)) };
}

/** Run now's yes: Catch up or Rewrite when that is all it does, else Write. */
function runNowButtonOf({ newCount, catchUpCount, rewriteCount }) {
    if (!newCount && !rewriteCount) return 'Catch up';
    if (!newCount && !catchUpCount) return 'Rewrite';
    return 'Write';
}

/**
 * Why Run now or a row's button starts no run: one is under way, whose progress panel comes to the front, or what keeps
 * Entity-Lore from running (entityLoreProblem); null when one can start.
 * @param {object} settings - VectFox settings
 * @returns {string|null}
 */
function whyNoRunNow(settings) {
    if (activeRun) {
        progressTracker.reopen();
        return WRITING_ALREADY;
    }
    return entityLoreProblem(settings);
}

/**
 * The live settings and the open chat's characters (readChatEntities) for Run now or a row's Catch up, or why no run
 * starts (whyNoRunNow) or the chat cannot be read.
 * @returns {Promise<{problem: string}|{problem: null, settings: object, chat: object}>}
 */
async function chatToRunNow() {
    const settings = extension_settings.vectfox;
    const problem = whyNoRunNow(settings);
    if (problem) return { problem };
    const chat = await readChatEntities(settings);
    return chat.problem ? { problem: chat.problem } : { problem: null, settings, chat };
}

/**
 * A row's Write now, Rewrite now or Rewrite anyway (§3): one character's entry, new after the name check on that name,
 * or rewritten, due or not, from the entry as it stands and every event naming the character, as the user left it for
 * one they edited (D4). Nothing for a row in another state. During a run, its progress panel comes to the front instead.
 * @param {string} name - The row's kept name
 * @returns {Promise<{problem: string|null, outcome?: RunOutcome|null}>} Why nothing ran, or null with the run's outcome
 *   once it ended (runEntityLore)
 */
export async function writeEntityLoreEntryNow(name) {
    const settings = extension_settings.vectfox;
    const problem = whyNoRunNow(settings);
    if (problem) return { problem };
    return { problem: null, outcome: await runEntityLore(settings, oneNameRun(name, ENTRY_UPDATE.rewrite)) };
}

/**
 * A row's Catch up now or Catch up anyway (§3, D23): one character's entry caught up, due or not, from the entry as it
 * stands, as the user left it for one they edited (D4), and the events after the newest one its last write read. With
 * none, nothing is asked of the model, and the user is told why. Nothing for a row in another state. During a run, its
 * progress panel comes to the front instead.
 * @param {string} name - The row's kept name
 * @returns {Promise<{problem: string|null, outcome?: RunOutcome|null}>} Why nothing ran, or null with the run's outcome
 *   once it ended (runEntityLore)
 */
export async function catchUpEntityLoreEntryNow(name) {
    const { problem, settings, chat } = await chatToRunNow();
    if (problem) return { problem };
    const [pick] = entriesForName(chat.states, name, ENTRY_UPDATE.catchUp);
    if (pick && !eventsToRead(chat, chat.record, pick).length) return { problem: `No event names ${pick.name} since their entry was last written.` };
    return { problem: null, outcome: await runEntityLore(settings, oneNameRun(name, ENTRY_UPDATE.catchUp)) };
}

/**
 * A change a row's button makes to the open chat's record, in the record's turn, after the changes under way. Refused
 * while a run writes, as the run saves the record it read.
 * @param {(collectionKey: string) => {problem: string|null}|Promise<{problem: string|null}>} change - Reads the
 *   collection's record and saves it changed
 * @returns {Promise<{problem: string|null}>}
 */
async function changeChatRecord(change) {
    if (activeRun) return { problem: WRITING_ALREADY };
    const { collection } = collectionInUse(extension_settings.vectfox);
    if (!collection) return { problem: 'This chat has no collection in use.' };
    return recordChanges.run(() => change(collection.registryKey));
}

/**
 * Save a chat's record changed outside a run, by Allow again, Lock, or a merge or split of StoryArc's Entity tab, and
 * tell the change listeners, with the open chat's UUID. A run saves its own (saveRecord), and tells them once it ends.
 * @param {string} collectionKey - The collection's registry key
 * @param {object} record
 */
function saveChatRecord(collectionKey, record) {
    setCollectionMeta(collectionKey, { entityLore: record });
    tellChanged(getChatUUID() ?? null);
}

/**
 * Allow again (§3, §6): the open chat's record forgets a kept name, so it is counted as if new, due at Write at and
 * asked about by the next name check. A name the name check said is not named is named by the user instead, due at
 * Write at with no name check, which would answer the same (D24). A name the name check matched to an entry (Same as)
 * also comes off that entry's keys at once, in any case, with no model call, and the entry is written afresh at the next
 * run, without that name's events (D17); the two are kept apart, so the name check never matches them again (D18). A
 * name it linked to an entry of another book comes off that entry's LoreBase keys at once, and is kept apart from its
 * title (E2). Refused while a run writes, and, for a link, while LoreBase writes.
 * @param {string} name - The row's kept name
 * @returns {Promise<{problem: string|null}>}
 */
export function allowEntityLoreAgain(name) {
    return changeChatRecord(collectionKey => allowAgainIn(collectionKey, name));
}

/**
 * Allow again's change: the entry the name was matched to keyed without it, or the entry of another book it was linked
 * to without it in LoreBase's keys, then the record. What fails is logged and said.
 */
async function allowAgainIn(collectionKey, name) {
    try {
        const book = await recordWithBookEntries(collectionKey);
        const allowed = withNameAllowedAgain(book?.record ?? storedRecordOf(collectionKey), name, book?.bookEntries.map(entry => entry.uid) ?? []);
        if (allowed.matchedEntryUid) await saveKeyedWithout(book, allowed.matchedEntryUid, name);
        if (allowed.lorebookEntry) await setNamesInLoreBaseKeys([{ ...allowed.lorebookEntry, name, isHeld: false }]);
        saveChatRecord(collectionKey, allowed.record);
        if (allowed.isNamedByUser) log.lifecycle(`${LOG} ${name}: allowed again as a named character, so the name check is not asked about it`);
        if (allowed.keptApartFrom) {
            log.lifecycle(`${LOG} ${name}: allowed again and kept apart from ${allowed.keptApartFrom}`
                + `${allowed.matchedEntryUid ? ', whose entry is keyed without it and written afresh at the next run' : ''}`
                + `${allowed.lorebookEntry ? `, whose entry in "${allowed.lorebookEntry.bookName}" is keyed without it in LoreBase` : ''}`);
        }
        return { problem: null };
    } catch (error) {
        log.warn(`${LOG} ${name}: Allow again failed, so its record is as it was:`, error);
        return { problem: `Allow again failed: ${String(error?.message ?? error).slice(0, 200)}` };
    }
}

/**
 * Disallow again (§3, D24): a name the user named reads as not named again, as the name check had answered, so no entry
 * is written for it, and its written entry, still in its book, is deleted with its LoreBase keys and vectors
 * (deleteEntryWithVectors), which the card asks about first (disallowQuestionOf). Refused while a run writes, and, with
 * an entry to delete, while LoreBase writes.
 * @param {string} name - The row's kept name
 * @returns {Promise<{problem: string|null}>}
 */
export function disallowEntityLoreAgain(name) {
    return changeChatRecord(collectionKey => disallowAgainIn(collectionKey, name));
}

/** Disallow again's change: the entry deleted first, so a delete that fails leaves the record as it was. */
async function disallowAgainIn(collectionKey, name) {
    try {
        const book = await recordWithBookEntries(collectionKey);
        const record = book?.record ?? storedRecordOf(collectionKey);
        const disallowed = withNameDisallowedAgain(record, name);
        if (!disallowed) return { problem: `${name} was never allowed again, so there is nothing to disallow.` };
        const isEntryHeld = disallowed.entryUid !== null && Boolean(book?.bookEntries.some(entry => String(entry.uid) === disallowed.entryUid));
        if (isEntryHeld) await deleteEntryWithVectors(record.bookName, disallowed.entryUid, extension_settings.vectfox);
        saveChatRecord(collectionKey, disallowed.record);
        log.lifecycle(`${LOG} ${name}: disallowed again, so it reads as not a named character${isEntryHeld ? `; its entry in "${record.bookName}" is deleted` : ''}`);
        return { problem: null };
    } catch (error) {
        log.warn(`${LOG} ${name}: Disallow again failed, so its record is as it was:`, error);
        return { problem: `Disallow again failed: ${String(error?.message ?? error).slice(0, 200)}` };
    }
}

/**
 * Lock or Unlock (§3, T3): a locked character is never due, so neither a run nor Run now writes its first entry or
 * writes it again, and its entry stays as it is; unlocked, it is due again as its counts say. Refused while a run
 * writes.
 * @param {{name: string, otherNames?: string[], everydayWords?: string[]}} row - The card's row
 * @param {boolean} isLocked
 * @returns {Promise<{problem: string|null}>}
 */
export function lockEntityLoreCharacter(row, isLocked) {
    return changeChatRecord((collectionKey) => {
        saveChatRecord(collectionKey, withCharacterLocked(storedRecordOf(collectionKey), row, isLocked));
        return { problem: null };
    });
}

/**
 * The open chat's characters for the Entity-Lore card (§3): each person's state, as a run reads it, so a row says what
 * the next run does, none for a name StoryArc's Entity tab hides (D25), and the chat's book: its name, whether it is
 * made yet, and whether this chat loads it. Saves nothing.
 * @param {object} [settings] - VectFox settings, the live ones by default
 * @returns {Promise<{problem: string}|{chatId: string, bookName: string, isBookMade: boolean, isBookInChat: boolean, states: object[]}>}
 */
export async function readEntityLoreCharacters(settings = extension_settings.vectfox) {
    const chat = await readChatEntities(settings);
    if (chat.problem) return { problem: chat.problem };
    const chatId = getCurrentChatId();
    const bookName = chat.record.bookName || npcBookName(chatId);
    return { chatId, bookName, isBookMade: Boolean(chat.record.bookName), isBookInChat: chatBookNames().includes(bookName), states: chat.states };
}

/**
 * The last run that wrote or tried an entry since the page loaded: its chat and its outcome, as the progress panel said
 * it (§3's status line). Null before one.
 * @returns {{chatId: string, text: string, isClean: boolean}|null}
 */
export function lastEntityLoreRun() {
    return lastRun;
}

/**
 * Hear each run end, whatever it wrote: the card clears the line of its last button.
 * @param {() => void} listener
 */
export function onEntityLoreRunEnded(listener) {
    runEndedListeners.add(listener);
}

/**
 * Hear each change of a chat's Entity-Lore, with the chat's UUID, null with no chat: a run's end, whatever it wrote,
 * with the chat it ran in, and each change to the record outside a run, by Allow again, Lock, or a merge or split of
 * StoryArc's Entity tab, with the open chat. The card reads its characters again; the public API sends
 * vectfox_entitylore_changed.
 * @param {(chatId: string|null) => void} listener
 * @returns {() => void} Stops it
 */
export function onEntityLoreChange(listener) {
    changeListeners.add(listener);
    return () => changeListeners.delete(listener);
}

/**
 * Whether a run writes now, which refuses Run now, a row's buttons and the public API's writes until it ends.
 * @returns {boolean}
 */
export function isEntityLoreWriting() {
    return activeRun !== null;
}

/** Tell each of a set of listeners; one that throws is logged, the others still told. */
function tellEach(listeners, what, ...args) {
    for (const listener of listeners) {
        try {
            listener(...args);
        } catch (error) {
            log.warn(`${LOG} A listener to ${what} failed:`, error);
        }
    }
}

const tellRunEnded = () => tellEach(runEndedListeners, "a run's end");
const tellChanged = chatId => tellEach(changeListeners, "Entity-Lore's changes", chatId);

/**
 * One run, then the merges and splits StoryArc's Entity tab made during it, in the record's turn, then its end told,
 * to the run's listeners and to the change listeners with the chat it ran in, then one more run when an EventBase run
 * ended during it. Never throws: what fails is logged.
 * @param {object} settings - VectFox settings
 * @param {RunScope} scope - What it writes
 * @returns {Promise<RunOutcome|null>} What this run wrote, as its progress panel ended on it; null when nothing was due,
 *   the chat could not be read, or it failed
 */
async function runEntityLore(settings, scope) {
    const run = startTimedRun({ name: 'Entity-Lore run', timeLimitMs: null });
    const chatId = getCurrentChatId();
    const chatUUID = getChatUUID() ?? null;
    activeRun = run;
    eventSource.on(event_types.CHAT_CHANGED, run.end);
    let outcome = null;
    try {
        outcome = await writeDueEntries(settings, { run, chatId }, scope);
        if (outcome) lastRun = { chatId, text: outcome.text, isClean: outcome.isClean };
    } catch (error) {
        log.error(`${LOG} The run failed:`, error);
    } finally {
        eventSource.removeListener(event_types.CHAT_CHANGED, run.end);
        activeRun = null;
    }
    for (const adopt of nameChangesAfterRun.splice(0)) void recordChanges.run(adopt);
    // In its turn, so after the changes queued before it.
    await recordChanges.run(() => {});
    tellRunEnded();
    tellChanged(chatUUID);
    if (isRunAgain) {
        isRunAgain = false;
        if (!entityLoreProblem(settings)) await runEntityLore(settings, wholeRun(ENTRIES_PER_AUTOMATIC_RUN));
    }
    return outcome;
}

/**
 * Make a change StoryArc's Entity tab made to the names the record's, in the record's turn: after the changes under
 * way, or once the run under way ends, as the run saves the record it read.
 */
function adoptNameChange(adopt) {
    if (activeRun) nameChangesAfterRun.push(adopt);
    else void recordChanges.run(adopt);
}

/** A collection's record and its book's entries, or null while the record names no book SillyTavern holds. */
async function recordWithBookEntries(collectionKey) {
    const record = storedRecordOf(collectionKey);
    if (!record.bookName || !world_names.includes(record.bookName)) return null;
    return { record, bookEntries: Object.values((await loadWorldInfo(record.bookName))?.entries ?? {}) };
}

/**
 * Names StoryArc's Entity tab merged into one entity (D14): the entity's entry, written under any of the names and still
 * in its book, becomes the kept name's in the record, so the merged row reads it as its entry and never as a new one
 * due; it gets every name as a key, and the kept name as its title when it moved from a name it was titled by; and it
 * is due again, rewritten with every name's events (D17). At once, with no model call, LoreBase and Entity-Lore on or
 * off; during a run, once it ends. An everyday word merged into it, such as Master, is no key, as others can be called
 * so.
 * @param {{collectionKey: string, keptName: string, otherNames: string[], everydayWords: string[]}} merge -
 *   collectionKey: the collection's registry key; otherNames and everydayWords: every other name of the entity now, and
 *   every everyday word
 */
export function onEntityNamesMerged(merge) {
    adoptNameChange(() => adoptMergedEntry(merge));
}

/** onEntityNamesMerged's work: the book's entry saved, then the record. Never throws: what fails is logged. */
async function adoptMergedEntry({ collectionKey, keptName, otherNames, everydayWords }) {
    try {
        const book = await recordWithBookEntries(collectionKey);
        const merged = book && withMergedEntry(book.record, { keptName, otherNames, everydayWords }, book.bookEntries.map(entry => entry.uid));
        if (!merged) return;
        const { bookName } = book.record;
        const entry = book.bookEntries.find(each => String(each.uid) === merged.uid);
        const keys = entryKeysOf({ name: keptName, otherNames }, entry.key ?? []);
        const comment = merged.movedFrom !== null && isSameName(String(entry.comment ?? ''), merged.movedFrom) ? keptName : entry.comment;
        if (comment !== entry.comment || keys.length !== (entry.key ?? []).length) {
            await saveLorebookEntry(bookName, merged.uid, { comment, content: entry.content, keys });
        }
        saveChatRecord(collectionKey, merged.record);
        log.lifecycle(`${LOG} ${keptName}: its entry${merged.movedFrom === null ? '' : `, written as ${merged.movedFrom},`} is keyed by every merged name, and due again`);
        if (merged.alsoWritten.length) {
            // toastr is SillyTavern's page global, absent where no page is loaded.
            globalThis.toastr?.warning(`${merged.alsoWritten.join(', ')} also ${merged.alsoWritten.length === 1 ? 'has an entry' : 'have entries'} in "${bookName}". `
                + `Entity-Lore keeps writing ${keptName}'s; delete the other in World Info if it says the same.`, TOAST_TITLE);
        }
    } catch (error) {
        log.warn(`${LOG} ${keptName}: after the names merged into it, its entry could not be made its own:`, error);
    }
}

/**
 * A name StoryArc's Entity tab split off an entity (D17): the entity's entry, written and still in its book, loses that
 * name from its keys. The split asks at once whether the entry is written again from scratch at the next run, from the
 * events of the names it keeps, as its text, and so LoreBase's keys and vectors of it, hold the split name's too, or
 * kept as it is (D21); an entry the user edited stays theirs (D4), so it is not asked about. With no model call,
 * LoreBase and Entity-Lore on or off; during a run, the change waits for its end. Nothing while the name check matches
 * the split name to the entry (§4.3), which then reads that name's events still.
 * @param {{collectionKey: string, keptName: string, splitName: string}} split - collectionKey: the collection's
 *   registry key; keptName: the entity's; splitName: the name split off it
 */
export function onEntityNameSplit(split) {
    void askThenAdoptSplit(split);
}

/** onEntityNameSplit's work: the question at the split, then the change, in the record's turn or once a run ends. */
async function askThenAdoptSplit(split) {
    const isWrittenAgain = await isSplitEntryWrittenAgain(split);
    adoptNameChange(() => adoptSplitName(split, isWrittenAgain));
}

/**
 * Whether the entry a split touches is written again from scratch (D21): asked when it is Entity-Lore's own text still,
 * the question opening on Keep as it is, as yes costs requests; yes, unasked, when it is none or the user's (D4), which
 * no run rewrites. Never throws: a record that cannot be read is logged, and the entry kept as it is.
 * @returns {Promise<boolean>}
 */
async function isSplitEntryWrittenAgain({ collectionKey, keptName, splitName }) {
    try {
        const book = await recordWithBookEntries(collectionKey);
        const split = book && withSplitName(book.record, { keptName, splitName }, book.bookEntries.map(entry => entry.uid));
        const bookEntry = split && book.bookEntries.find(entry => String(entry.uid) === split.uid);
        if (!bookEntry || entryContentHash(bookEntry.content) !== recordOfName(book.record, split.title)?.contentHash) return true;
        const question = splitQuestion({ title: split.title, splitName });
        return Boolean(await confirmPopup(question, { okButton: 'Write again', cancelButton: 'Keep as it is', isCostly: true }));
    } catch (error) {
        log.warn(`${LOG} ${keptName}: after ${splitName} split off, its record could not be read to ask about its entry, so the entry is kept as it is:`, error);
        return false;
    }
}

/** The split's change: the book's entry saved without the split name, then the record, when the entry is written again. Never throws: what fails is logged. */
async function adoptSplitName({ collectionKey, keptName, splitName }, isWrittenAgain) {
    try {
        const book = await recordWithBookEntries(collectionKey);
        const split = book && withSplitName(book.record, { keptName, splitName }, book.bookEntries.map(entry => entry.uid));
        if (!split) return;
        await saveKeyedWithout(book, split.uid, splitName);
        if (!isWrittenAgain) {
            log.lifecycle(`${LOG} ${keptName}: ${splitName} split off, so its entry is keyed without it and kept as it is, as the user chose`);
            return;
        }
        saveChatRecord(collectionKey, split.record);
        log.lifecycle(`${LOG} ${keptName}: ${splitName} split off, so its entry is keyed without it and written afresh at the next run`);
    } catch (error) {
        log.warn(`${LOG} ${keptName}: after ${splitName} split off, its entry could not be keyed without it:`, error);
    }
}

/** Save a book's entry keyed without a name, in any case, its title and text as they are; nothing when no key is that name. */
async function saveKeyedWithout(book, uid, name) {
    const entry = book.bookEntries.find(each => String(each.uid) === String(uid));
    const keys = (entry.key ?? []).filter(key => !isSameName(key, name));
    if (keys.length !== (entry.key ?? []).length) await saveLorebookEntry(book.record.bookName, uid, { comment: entry.comment, content: entry.content, keys });
}

/**
 * The open chat's characters as Entity-Lore sees them: its collection in use and stored events, how StoryArc reads their
 * names and its people, the record, once the changes to it under way are made (recordChanges), its book's entries, what excludes a name
 * here, and each person's state (§4.2, statesOf). A record whose book is gone starts over (D13), and each entry gone
 * from its book reads as deleted (§6).
 * @param {object} settings - VectFox settings
 * @returns {Promise<{problem: string}|{registryKey: string, events: object[], nameRules: object, rows: object[], record: object,
 *   bookEntries: object[], exclusions: object, states: object[]}>}
 */
async function readChatEntities(settings) {
    const story = await readChatStoryEvents(settings);
    if (story.problem) return { problem: story.problem };
    const { registryKey, events } = story;
    const nameRules = readEntityNameRules([registryKey]);
    const rows = listEntities(events, nameRules, WRITTEN_CATEGORY);
    // In its turn, so after the changes queued before it.
    await recordChanges.run(() => {});
    let record = storedRecordOf(registryKey);
    let bookEntries = [];
    if (record.bookName && !world_names.includes(record.bookName)) {
        record = withBookStartedOver(record);
    } else if (record.bookName) {
        bookEntries = Object.values((await loadWorldInfo(record.bookName))?.entries ?? {});
        record = withMissingEntriesDeleted(record, bookEntries.map(entry => entry.uid));
    }
    const exclusions = await chatExclusions(record.bookName);
    const states = statesOf(settings, { registryKey, events, nameRules, rows, record, exclusions, bookEntries });
    return { registryKey, events, nameRules, rows, record, bookEntries, exclusions, states };
}

/**
 * Each person's state (entityLoreStates), as the card and a run read it, before and after the name check. An entry due
 * to catch up whose character no event names since its last write reads as written: the count it is due at can rise
 * with events read again in the past, and a catch-up then has nothing to read. A name StoryArc's Entity tab hides has
 * no state (shownEntityRows, D25), and neither has an everyday word, so the card, Run now, a run and the name check skip
 * it, and its written entry stays as it is; the states are read among every person first, so another's keptApartFrom
 * still names it.
 */
function statesOf(settings, { registryKey, events, nameRules, rows, record, exclusions, bookEntries }) {
    const states = entityLoreStates(rows, {
        record,
        writeAt: writeAtEventsOf(settings[ENTITY_LORE_SETTING.writeAtEvents]),
        catchUpEvery: catchUpEveryEventsOf(settings[ENTITY_LORE_SETTING.catchUpEveryEvents]),
        chat: exclusions,
        bookEntries,
    });
    const hasNothingToRead = state => state.state === ENTITY_STATE.catchUpDue && !eventsToRead({ events, nameRules }, record, state).length;
    return shownEntityRows(registryKey, states.map(state => (hasNothingToRead(state) ? { ...state, state: ENTITY_STATE.written } : state)));
}

/**
 * What excludes a name in the open chat (§4.2): its characters, the persona, the entries of every book it loads but
 * Entity-Lore's own, by their titles and keys, and its characters' card descriptions. Those entries are also the titles
 * the name check is shown and the entries a link names (E1, E2). A book that cannot be read is logged and excludes
 * nothing.
 * @param {string} ownBookName - Entity-Lore's book, '' while it has none
 * @returns {Promise<object>} What exclusionOf reads
 */
async function chatExclusions(ownBookName) {
    const characters = chatCharacters();
    const loreEntries = [];
    for (const bookName of chatBookNames().filter(name => name !== ownBookName)) {
        try {
            const book = await loadWorldInfo(bookName);
            const decidedUids = decidedUidsHere(bookName, book);
            for (const entry of Object.values(book?.entries ?? {})) loreEntries.push(loreEntryOf(bookName, entry, decidedUids));
        } catch (error) {
            log.warn(`${LOG} Lorebook "${bookName}" could not be read, so its names exclude no one this run:`, error);
        }
    }
    return {
        characterNames: characters.map(character => character.name),
        personaName: String(getContext().name1 ?? ''),
        loreEntries,
        isInCardDescription: name => characters.some(character => holdsName(character.description, name)),
    };
}

const isText = value => typeof value === 'string' && Boolean(value.trim());

/**
 * An entry of a book Entity-Lore did not write, as the exclusions, the name check and a link read it (LoreEntry in
 * entity-lore-core.js).
 * @param {string} bookName
 * @param {object} entry - As loadWorldInfo gives it
 * @param {Set<string>} decidedUids - From decidedUidsHere
 * @returns {import('./entity-lore-core.js').LoreEntry}
 */
function loreEntryOf(bookName, entry, decidedUids) {
    return {
        bookName,
        uid: String(entry.uid),
        title: isText(entry.comment) ? entry.comment.trim() : '',
        names: [entry.comment, ...(entry.key ?? [])].filter(isText),
        keys: (entry.key ?? []).filter(isText),
        isDecidedHere: decidedUids.has(String(entry.uid)),
        isConstant: entry.constant === true,
    };
}

/**
 * The run's steps on the progress panel: the name check, then each entry, then LoreBase's keys and vectors.
 * @param {object} settings - VectFox settings
 * @param {{run: import('../../shared/timed-run.js').TimedRun, chatId: string}} running - The run, which every call
 *   waits its turn with, and the chat it runs in
 * @param {RunScope} scope
 * @returns {Promise<RunOutcome|null>} What the panel said and the run's counts, null when no entry was due or the chat
 *   could not be read
 */
async function writeDueEntries(settings, { run, chatId }, scope) {
    const chat = await readChatEntities(settings);
    if (chat.problem) {
        log.verbose(`${LOG} Nothing to write: ${chat.problem}`);
        return null;
    }
    const connection = resolveLoreBaseLlmConfig(settings);
    const maxTokens = entityLoreMaxTokensOf(settings[ENTITY_LORE_SETTING.maxTokens]);
    const job = {
        settings, run, chatId, chat, record: chat.record, updatedUids: [], connection, maxTokens,
        outcome: { written: 0, caughtUp: 0, rewritten: 0, failed: 0, bookProblem: null },
        ask: askTextOnLoreBase(connection, { timeoutMs: callTimeLimitMs(maxTokens), contextLabel: CONTEXT_LABEL, signal: run.signal }),
        nameWriter: buildEntityNameWriter(chat.nameRules, chat.events),
        everydayWords: everydayWordsOfPeople(chat.events, chat.nameRules),
        languageName: chineseScriptNameOf(readStoryLanguage(chatMessages(), settings)),
        // The run's saves of its book, one at a time, as each saves a loaded copy of the whole book. A save never
        // waits for its own turn, which would wait for it.
        bookSaves: new CallQueue({ callsAtOnce: 1 }),
    };
    if (JSON.stringify(job.record) !== JSON.stringify(storedRecordOf(chat.registryKey))) saveRecord(job);
    const planned = scope.pickFrom(chat.states);
    const due = scope.dueToCheck(chat.states);
    const outcome = planned.length ? await writeOnPanel(job, { planned, due, scope }) : null;
    await writeLoreBaseKeysAndVectors(job);
    await keyLinkedEntries(heldLinks(job.record, job.chat.exclusions.loreEntries));
    return outcome;
}

/**
 * The run's name check and entries under the progress panel, with its Stop. The panel ends on what the run did and the
 * names it left due without failing them: the new ones the name check gave no answers, those it never reached as the
 * run had ended, and those whose save waits for the next run; first "Stopped by you" when its Stop ended the run
 * (runOutcomeText).
 * @returns {Promise<RunOutcome>} The summary the panel ends on, whether the run finished clean, and the run's counts
 */
async function writeOnPanel(job, { planned, due, scope }) {
    const { run, outcome } = job;
    let done = 0;
    let stillDue = 0;
    let isStoppedByUser = false;
    const advance = () => {
        done += 1;
        progressTracker.updateProgress(done);
    };
    progressTracker.show(CONTEXT_LABEL, (due.length ? 1 : 0) + planned.length, 'Entries', { unitLabel: 'Entries' });
    // Stop ends the run. Whether it did is kept for the panel's words alone, so a Stop pressed after another end (another
    // chat, a refused model, the book not saved) is not said to have stopped the run.
    progressTracker.setCancelHandler(() => {
        if (run.isCurrent()) isStoppedByUser = true;
        run.end();
    });
    let picks = planned;
    if (due.length) {
        progressTracker.updateCurrentItem(`Checking ${counted(due.length, 'name', 'names')}`);
        if (await checkNames(job, due)) {
            picks = scope.pickFrom(statesOf(job.settings, { ...job.chat, record: job.record }));
        } else {
            picks = planned.filter(each => !needsNameCheck(each));
            // The new entries whose names the check gave no answers, asked about again at the next run.
            stillDue += planned.length - picks.length;
        }
        advance();
        for (let skipped = planned.length - picks.length; skipped > 0; skipped -= 1) advance();
    }
    let position = 0;
    const writeInTurn = async (pick) => {
        if (!run.isCurrent()) {
            stillDue += 1;
            return;
        }
        position += 1;
        progressTracker.updateCurrentItem(`${PICK_DOING[pick.state]} ${pick.name}, ${position} of ${picks.length}`);
        try {
            if (await writeOneEntry(job, pick)) stillDue += 1;
        } catch (error) {
            // A call the run's end kept from starting sent nothing: the entry stays due, as one not reached.
            if (!(error instanceof StoppedWaitingError)) throw error;
            stillDue += 1;
            return;
        }
        advance();
    };
    const entriesAtOnce = new CallQueue({ callsAtOnce: ENTRIES_AT_ONCE });
    await Promise.all(picks.map(pick => entriesAtOnce.run(() => writeInTurn(pick))));
    const text = runOutcomeText(outcome, { stillDue, isStoppedByUser });
    const summary = outcome.bookProblem ? `${text}. ${outcome.bookProblem}` : text;
    const isClean = !outcome.failed && !outcome.bookProblem && !stillDue && !isStoppedByUser;
    progressTracker.complete(isClean, summary);
    log.lifecycle(`${LOG} ${summary}${run.isCurrent() || isStoppedByUser ? '' : ' (stopped)'}`);
    return { text: summary, isClean, ...outcome };
}

/**
 * The name check on every name due (§4.3), each with the names Allow again kept it apart from (D18), shown the titles
 * of Entity-Lore's entries and of every other book the chat loads (E1). When it answers names named and another book's
 * entries have author keys, a second ask about those names alone is shown the keys under the titles (E5 of
 * entity-lore-names-across-languages.md), unless Stop was pressed meanwhile, and each name it reads takes its answer. Then each answer read goes in the
 * record: a same_as naming an entry already written adds the name to that entry's keys and has it rewritten with that
 * name's events too (D23), one naming an entry of another book links the name to it (E2), and a name with no answer
 * read stays due. False when either ask failed, the record as it was, so no new entry whose name it asks about is
 * written this run, one the user named (D24) still is, and every name is asked about again at the next.
 * @returns {Promise<boolean>}
 */
async function checkNames(job, due) {
    const candidates = due.map(row => ({
        name: row.name, eventCount: row.eventCount, eventLine: eventLinesOf(job, [row.name])[0] ?? '', keptApartFrom: row.keptApartFrom ?? [],
    }));
    const { keysByTitle, ...titles } = nameCheckTitles(job.record, job.chat.exclusions.loreEntries);
    const check = { candidates, ...titles };
    let step = 'The name check';
    try {
        let answers = await askNameCheck(job, check, step);
        const keyedAnswers = new Set();
        const named = candidates.filter(candidate => answers.some(each => each.name === candidate.name && each.answer === NAME_CHECK_ANSWER.named));
        if (named.length && keysByTitle.size && job.run.isCurrent()) {
            step = "The name check's second ask";
            progressTracker.updateCurrentItem(`Checking ${counted(named.length, 'name', 'names')} against the keys of the chat's lorebooks`);
            const secondAnswers = await askNameCheck(job, { ...check, candidates: named, keysByTitle }, step);
            for (const answer of secondAnswers) keyedAnswers.add(answer.name);
            answers = answers.map(answer => secondAnswers.find(each => each.name === answer.name) ?? answer);
        }
        const booksOfLinks = new Map();
        for (const answer of answers.filter(each => each.answer !== NAME_CHECK_ANSWER.named)) {
            const lorebookEntry = answer.answer === NAME_CHECK_ANSWER.sameAs ? lorebookEntryTitled(job, answer.sameAs) : null;
            if (lorebookEntry) {
                job.record = withNameInLorebook(job.record, answer.name, lorebookEntry);
                booksOfLinks.set(answer.name, lorebookEntry.bookName);
                continue;
            }
            job.record = withNameCheckAnswer(job.record, answer.name, { state: answer.answer, sameAs: answer.sameAs });
            if (answer.answer !== NAME_CHECK_ANSWER.sameAs) continue;
            job.record = withNameMatchedToEntry(job.record, answer.sameAs, job.chat.bookEntries.map(entry => entry.uid));
            await keyWrittenEntry(job, answer.sameAs, answer.name);
        }
        saveRecord(job);
        log.verbose(`${LOG} The name check: ${counted(answers.length, 'answer', 'answers')}`);
        if (log.enabled('trace')) {
            const answerText = each => `${each.name} ${each.answer}${each.sameAs ? ` ${each.sameAs}` : ''}`
                + `${booksOfLinks.has(each.name) ? ` in "${booksOfLinks.get(each.name)}"` : ''}`
                + `${each.keptApartFrom ? ` (answered same_as ${each.keptApartFrom}, which it is kept apart from)` : ''}`
                + `${keyedAnswers.has(each.name) ? ' (second ask)' : ''}`;
            log.trace(`${LOG} The name check's answers: ${answers.map(answerText).join(', ')}`);
        }
        return true;
    } catch (error) {
        // An ask the run's end kept from starting sent nothing, and every name stays due, as after a failed ask.
        if (!(error instanceof StoppedWaitingError)) failCall(job, step, error);
        return false;
    }
}

/**
 * One ask of the name check (§4.3), its answers read by readNameCheck; how many items it could not read is told, as
 * those names stay due. Throws when the model's call fails, or when its reply holds no JSON to read (parseJsonArrayFromLlm).
 * @param {object} job
 * @param {object} check - What nameCheckMessages asks and readNameCheck reads against
 * @param {string} step - Which ask, for the log
 * @returns {Promise<Array<{name: string, answer: string, sameAs?: string, keptApartFrom?: string}>>}
 */
async function askNameCheck(job, check, step) {
    const answer = await job.ask(nameCheckMessages(check), { maxTokens: job.maxTokens, reasoningEffort: NAME_CHECK_EFFORT });
    const items = parseJsonArrayFromLlm(answer, { label: CONTEXT_LABEL, identKeys: ['name'] });
    const { answers, unreadItemCount } = readNameCheck(items, check);
    if (unreadItemCount) log.warn(`${LOG} ${step}: ${counted(unreadItemCount, 'answer', 'answers')} could not be read; those names stay due`);
    return answers;
}

/**
 * The entry of another book the chat loads that a same_as title names (E2), or null when it names one of Entity-Lore's
 * own entries or another candidate. readNameCheck reads no same_as naming a title of more than one entry, Entity-Lore's
 * own counted (nameCheckTitles), so a title one of its entries holds is no other book's.
 * @returns {import('./entity-lore-core.js').LoreEntry|null}
 */
function lorebookEntryTitled(job, title) {
    return job.chat.exclusions.loreEntries.find(entry => isSameName(entry.title, title)) ?? null;
}

const linkText = ({ name, lorebookEntry }) => `${name} (${lorebookEntry.title} in "${lorebookEntry.bookName}")`;

/**
 * Add each linked name to the LoreBase keys of the entry of another book it is linked to (E2), as the chat writes it,
 * at the end of every run, as a Regenerate keys rewrites them. An entry LoreBase has no keys for yet gets the name at a
 * run after LoreBase writes them, once the entry is selected. While LoreBase writes, the names wait for the next run.
 * Never throws: what fails is logged, and the next run tries again.
 * @param {Array<{name: string, lorebookEntry: import('./entity-lore-core.js').LoreEntry}>} links - From heldLinks
 */
async function keyLinkedEntries(links) {
    if (!links.length) return;
    if (isLoreBaseWriting()) {
        log.verbose(`${LOG} LoreBase is writing, so ${counted(links.length, 'linked name joins', 'linked names join')} LoreBase's keys at the next run`);
        return;
    }
    try {
        const outcomes = await setNamesInLoreBaseKeys(links.map(({ name, lorebookEntry }) => ({ bookName: lorebookEntry.bookName, uid: lorebookEntry.uid, name, isHeld: true })));
        const withOutcome = outcome => links.filter((_, index) => outcomes[index] === outcome);
        const added = withOutcome('changed');
        const waiting = withOutcome('no_keys');
        if (added.length) {
            log.verbose(`${LOG} Linked names added to their entries' LoreBase keys: ${added.length}`);
            if (log.enabled('trace')) log.trace(`${LOG} Linked names added to their entries' LoreBase keys: ${added.map(linkText).join(', ')}`);
        }
        if (waiting.length) {
            log.verbose(`${LOG} Linked names whose entries have no LoreBase keys yet, which they join once LoreBase writes them: ${waiting.length}`);
            if (log.enabled('trace')) log.trace(`${LOG} Linked names whose entries have no LoreBase keys yet: ${waiting.map(linkText).join(', ')}`);
        }
    } catch (error) {
        log.warn(`${LOG} The linked names could not be added to their entries' LoreBase keys; the next run tries again:`, error);
    }
}

/** Add a name the check matched to an entry already written to that entry's keys, in its book. */
async function keyWrittenEntry(job, title, name) {
    const written = recordOfName(job.record, title);
    if (written?.state !== RECORD_STATE.written || !job.record.bookName) return;
    await job.bookSaves.run(async () => {
        const entry = Object.values((await loadWorldInfo(job.record.bookName))?.entries ?? {}).find(each => String(each.uid) === written.uid);
        if (!entry) return;
        const keys = entryKeysOf({ name: title, otherNames: [name] }, entry.key ?? []);
        if (keys.length !== (entry.key ?? []).length) await saveLorebookEntry(job.record.bookName, written.uid, { comment: entry.comment, content: entry.content, keys });
    }).catch(error => log.warn(`${LOG} ${title}: "${name}" could not be added to its keys:`, error));
}

/**
 * Write one entry, new, caught up or rewritten: its text from LoreBase's model, then its save. A catch-up with no event
 * since the entry's last write asks nothing and waits. What fails is logged and counted. A call the run's end kept from
 * starting is thrown (StoppedWaitingError), as it is no failure: the entry is left unwritten and still due.
 * @returns {Promise<boolean>} Whether the entry is still due after its calls were answered: its save waits for the next
 *   run (saveNewEntry, saveUpdatedEntry), or the book could not be saved, which ends the run
 */
async function writeOneEntry(job, pick) {
    const otherNames = [...pick.otherNames, ...namesMatchedTo(job.record, pick.name)];
    const isUpdate = pick.state === ENTITY_STATE.catchUpDue || pick.state === ENTITY_STATE.rewriteDue;
    const events = eventsToRead(job.chat, job.record, pick);
    if (!events.length) {
        log.verbose(`${LOG} ${pick.name}: no event names them since their entry was last written, so its catch-up waits`);
        return false;
    }
    let written;
    try {
        const standingEntry = isUpdate ? (await bookEntryOf(job, pick.uid))?.content ?? null : null;
        if (isUpdate && standingEntry === null) return false;
        // A catch-up and a rewrite keep what the entry holds (§5.2), which after a split, or Allow again on a name
        // matched to it, holds that name's events (D17).
        const content = await entryText(job, pick, { otherNames, events, standingEntry: isWrittenAfreshAfter(pick.namesChangedBy) ? null : standingEntry });
        written = { content, lastReadEventSortKey: timelineValueOf(events.at(-1)) };
    } catch (error) {
        if (error instanceof StoppedWaitingError) throw error;
        failCall(job, pick.name, error);
        return false;
    }
    return job.bookSaves.run(() => (isUpdate ? saveUpdatedEntry(job, pick, otherNames, written) : saveNewEntry(job, pick, otherNames, written)))
        .catch((error) => {
            job.outcome.bookProblem = `The lorebook could not be saved: ${String(error?.message ?? error).slice(0, 200)}`;
            log.error(`${LOG} ${pick.name}: the lorebook could not be saved, so the run stops:`, error);
            job.run.end();
            return true;
        });
}

/**
 * A call that failed, counted, logged and on the panel. One whose model spent Max tokens before its answer ended raises
 * the sticky popup, saying to raise them, and the run goes on: the character with the most events comes first in every
 * run, so ending it there would leave the others, whose calls can fit, unwritten each time. A model the provider refuses
 * fails every call, so it raises the popup and ends the run.
 */
function failCall(job, what, error) {
    job.outcome.failed += 1;
    log.warn(`${LOG} ${what}:`, error);
    if (error?.isTokenLimitSpent) {
        const text = tokenLimitSpentText({ connection: llmConnectionLabel(job.connection), maxTokens: job.maxTokens });
        progressTracker.addError(`${what}: ${text}`);
        notifyInvalidModel(text);
        return;
    }
    progressTracker.addError(`${what}: ${String(error?.message ?? error).slice(0, 200)}`);
    if (!isInvalidModelConfigError(error)) return;
    notifyInvalidModel(error.message);
    job.run.end();
}

/** Every event naming any of `names`, each once, oldest first (§4.4). */
function eventsNaming(chat, names) {
    return inTimelineOrder([...new Set(names.flatMap(name => eventsNamingEntity(chat.events, chat.nameRules, name, WRITTEN_CATEGORY)))]);
}

/**
 * The events an entry is written from (§4.4, §5.2): every one naming its character or a name matched to it, for a new
 * entry and a rewrite; for a catch-up, those after the newest one its last write read (eventsAfterLastRead).
 */
function eventsToRead(chat, record, pick) {
    const events = eventsNaming(chat, [pick.name, ...namesMatchedTo(record, pick.name)]);
    return pick.state === ENTITY_STATE.catchUpDue ? eventsAfterLastRead(events, pick.lastReadEventSortKey, timelineValueOf) : events;
}

/** Events as an entry's call reads them, one line each, as StoryArc reads them, with one time each (§4.4). */
function linesOf(job, events) {
    return withKeptEntityNames(events, job.nameWriter).map(event => formatStoryLine(withOneEventTime(event)));
}

/** The lines of every event naming any of `names`, oldest first (§4.4). */
function eventLinesOf(job, names) {
    return linesOf(job, eventsNaming(job.chat, names));
}

/**
 * An entry's text from LoreBase's model (§4.4, §5.2): from the events given, or, above one slice, from the notes a call
 * writes on each slice, each text with who the story means by the everyday words it holds; a catch-up and a rewrite read
 * the entry as it stands too, unless it is written afresh after a split or Allow again (D17), a catch-up's events being
 * those since its last write.
 * @param {object} job
 * @param {object} pick
 * @param {{otherNames: string[], events: object[], standingEntry: string|null}} read - From eventsToRead, oldest first
 * @returns {Promise<string>}
 * @throws {Error} When a call fails or its answer is no entry or no notes
 */
async function entryText(job, pick, { otherNames, events, standingEntry }) {
    const lines = linesOf(job, events);
    const slices = sliceEventLines(lines, estimatedTokens);
    const isCatchUp = pick.state === ENTITY_STATE.catchUpDue && Boolean(standingEntry);
    const entry = { name: pick.name, otherNames, standingEntry, isCatchUp, languageName: job.languageName };
    const request = { maxTokens: job.maxTokens, reasoningEffort: ENTRY_EFFORT };
    const wordNotesOn = text => everydayWordNotes(text, job.everydayWords);
    let storyText = lines.join('\n');
    if (slices.length > 1) {
        const notes = [];
        for (const [index, eventLines] of slices.entries()) {
            const slice = { name: pick.name, eventLines, wordNotes: wordNotesOn(eventLines.join('\n')), sliceNumber: index + 1, sliceCount: slices.length, languageName: job.languageName };
            const read = readNotesAnswer(await job.ask(notesMessages(slice), request));
            if (read.problem) throw new Error(`the notes on part ${index + 1} of ${slices.length}: ${read.problem}`);
            notes.push(read.notes);
        }
        storyText = notes.join('\n\n');
    }
    const messages = entryMessages({ ...entry, storyText, wordNotes: wordNotesOn(storyText), isFromNotes: slices.length > 1 });
    const read = readEntryAnswer(await job.ask(messages, request));
    if (read.problem) throw new Error(read.problem);
    return read.entry;
}

async function bookEntryOf(job, uid) {
    return Object.values((await loadWorldInfo(job.record.bookName))?.entries ?? {}).find(entry => String(entry.uid) === String(uid)) ?? null;
}

/**
 * Save a new entry (§4.6): the chat's book made and added to the chat when it has none, or added again when the user
 * unlinked it, which only the run's own chat may be; the entry; it joins the selection in use there
 * (selectWrittenEntry); the record. While another chat is open a book that must be made or added waits, and the entry
 * stays due.
 * @returns {Promise<boolean>} Whether the entry stays due, as its book waits
 */
async function saveNewEntry(job, pick, otherNames, { content, lastReadEventSortKey }) {
    const bookName = await chatBook(job);
    if (!bookName) return true;
    const uid = await createLorebookEntry(bookName, { comment: pick.name, keys: entryKeysOf({ name: pick.name, otherNames }), content });
    selectWrittenEntry(job, uid);
    job.record = withWrittenEntry(job.record, pick.name, { uid, writtenAtEvents: pick.eventCount, lastReadEventSortKey, content });
    saveRecord(job);
    job.outcome.written += 1;
    return false;
}

/**
 * Put an entry Entity-Lore writes, new, caught up or rewritten, in the selection of its book in use in the run's chat,
 * so LoreBase decides it there, an entry the user had turned off included. A book with no selection in use there, as one
 * the user removed from LoreBase, gets its first selection locked to the chat, holding every entry the record says
 * Entity-Lore wrote as well, so the book comes back whole.
 */
function selectWrittenEntry(job, uid) {
    const { bookName } = job.record;
    const { chatId } = job;
    const inUse = selectionInUse(bookName, { chatId });
    const selection = inUse ?? lockedToChat(bookName, chatId);
    const selected = selectedUidsOf(selection);
    const joining = [...(inUse ? [] : writtenEntryUids(job.record)), String(uid)].filter(each => !selected.includes(each));
    if (joining.length) setLoreBookSelection(bookName, selection.id, [...selected, ...new Set(joining)]);
}

/** The book's first selection, locked to the run's chat: a book whose LoreBase record the user removed has none in use there. */
function lockedToChat(bookName, chatId) {
    const selection = ensureLoreSelection(bookName);
    setLoreSelectionLock(bookName, selection.id, { chatId }, true);
    return selection;
}

/** The book of the run's chat, made and added to the chat as needed; null while another chat is open and it must be. */
async function chatBook(job) {
    const isRunChatOpen = getCurrentChatId() === job.chatId;
    let { bookName } = job.record;
    if (!bookName) {
        if (!isRunChatOpen) return null;
        bookName = await createLorebook(npcBookName(job.chatId));
        job.record = withBookName(job.record, bookName);
        saveRecord(job);
        log.verbose(`${LOG} Made the lorebook "${bookName}" for this chat`);
    }
    if (isRunChatOpen && !chatBookNames().includes(bookName)) await addLoreBookToChat(bookName, ADD_TO_CHAT);
    return bookName;
}

/**
 * Save an entry caught up or rewritten (§5.3): the book added to the chat again when the user unlinked it, which only the
 * run's own chat may be; the entry in the selection in use there (selectWrittenEntry); then LoreBase's entry save, which
 * writes its vectors, its keys its names and those it had. An entry the user deleted meanwhile is left gone, and one
 * they edited is left as it is, unless they asked to catch it up or rewrite it anyway (`isEditAccepted`); one LoreBase
 * cannot save while it writes stays due.
 * @returns {Promise<boolean>} Whether the entry stays due, as LoreBase writes
 */
async function saveUpdatedEntry(job, pick, otherNames, { content, lastReadEventSortKey }) {
    const entry = await bookEntryOf(job, pick.uid);
    const written = recordOfName(job.record, pick.name);
    if (!entry || (!pick.isEditAccepted && entryContentHash(entry.content) !== written?.contentHash)) return false;
    const isCatchUp = pick.state === ENTITY_STATE.catchUpDue;
    if (isLoreBaseWriting()) {
        log.verbose(`${LOG} ${pick.name}: LoreBase is writing, so its ${isCatchUp ? 'catch-up' : 'rewrite'} waits for the next run`);
        return true;
    }
    await chatBook(job);
    selectWrittenEntry(job, pick.uid);
    const keys = entryKeysOf({ name: pick.name, otherNames }, entry.key ?? []);
    const { failure } = await saveEntryWithVectors(job.record.bookName, pick.uid, { comment: entry.comment, content, keys }, job.settings);
    if (failure) log.warn(`${LOG} ${pick.name}: its vectors could not be written; LoreBase writes them with the book's next keys and vectors:`, failure.detail);
    job.record = withWrittenEntry(job.record, pick.name, { uid: pick.uid, writtenAtEvents: pick.eventCount, lastReadEventSortKey, content });
    saveRecord(job);
    job.updatedUids.push(String(pick.uid));
    if (isCatchUp) job.outcome.caughtUp += 1;
    else job.outcome.rewritten += 1;
    return false;
}

function saveRecord(job) {
    setCollectionMeta(job.chat.registryKey, { entityLore: job.record });
}

/**
 * LoreBase's keys and vectors for the book's entries that lack them, on LoreBase's own panel, then its keys again for
 * each entry caught up or rewritten (§4.6, §5.3). They wait for the next run once another chat is open, as a key run
 * locks the books it keys to the chat open then; once the run has ended, as nothing starts after its Stop; and while
 * LoreBase writes others.
 */
async function writeLoreBaseKeysAndVectors(job) {
    const { bookName } = job.record;
    if (!bookName || !world_names.includes(bookName)) return;
    let waitReason = '';
    if (getCurrentChatId() !== job.chatId) waitReason = 'another chat is open';
    else if (!job.run.isCurrent()) waitReason = 'the run stopped';
    else if (isLoreBaseWriting()) waitReason = 'LoreBase is writing';
    if (waitReason) {
        log.verbose(`${LOG} ${waitReason}, so the keys and vectors of "${bookName}" wait for the next run`);
        return;
    }
    try {
        await writeMissing(job.settings, BOTH_KINDS, { bookNames: [bookName] });
        if (!job.updatedUids.length) return;
        const entries = Object.values((await loadWorldInfo(bookName))?.entries ?? {}).filter(entry => job.updatedUids.includes(String(entry.uid)));
        if (entries.length) await regenerateKeysOfEntries(bookName, entries, job.settings);
    } catch (error) {
        log.warn(`${LOG} LoreBase could not write the keys and vectors of "${bookName}"; the next run tries again:`, error);
    }
}
