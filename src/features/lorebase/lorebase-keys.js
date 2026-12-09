/**
 * The keys and the description LoreBase's model writes for each entry the user turns on, in one call (plan D15, D17
 * and §5.2 of InternalProject/Vectfox/plans/executed/lorebook-semantic-overhaul-passage-index.md; T49 and T52 of
 * InternalProject/Vectfox/plans/lorebase-vector-test.md), kept in Qdrant through Similharity's LoreBase key routes
 * (lorebase-routes.js), each SillyTavern user's own, every entry's with its title (D11 of InternalProject/Vectfox/
 * plans/executed/vectfox-multi-collection-per-chat.md). An entry's keys, title and description are one record that a
 * write replaces whole, so every write here sends the description: the one the model or the user wrote, else the one
 * stored. A book's keys are written as many calls at once as the WorldInfo page's Entries at once (1 to 8), each
 * entry's state kept for this session and told to the key listeners. lorebase-storage.js runs them on the progress
 * panel, whose Stop drops the calls not yet sent (stopKeyRun), stores a keys file's keys (writeImportedKeys), and
 * deletes one book's keys or every book's (deleteBookKeys, deleteAllKeys). As SillyTavern saves a book, the keys of the
 * entries it no longer holds are deleted (pruneBookKeys), since SillyTavern gives a new entry the first free uid, often
 * a deleted entry's. The user can also edit one entry's keys and description, or have the model write them again to
 * read first; nothing rewrites keys on its own. While an entry's keys are written or after they fail, the selection
 * screen says so for its row. Every change of where a book's keys stand notes the book as changed for the books card
 * and the public API (noteLoreBookChanged).
 */
import { log } from '../../sillytavern/log.js';
import { extension_settings } from '../../sillytavern/settings.js';
import { loadWorldInfo } from '../../sillytavern/world-info.js';
import { CallQueue } from '../../shared/call-queue.js';
import { notifyInvalidModel } from '../../shared/model-config-notifier.js';
import { PLUGIN_UPDATE_INSTRUCTIONS, similharityStanding } from '../../shared/similharity-plugin.js';
import { noteLoreBookChanged } from './lorebase-book-changes.js';
import { askOnLoreBase, resolveLoreBaseLlmConfig } from './lorebase-connection.js';
import {
    KEYS_ASKS, KEYS_MAX_TOKENS, KEYS_REASONING_EFFORT, keyCallsAtOnceOf, keyCount, keysMessages, readKeysAnswer, writingFailuresMessage,
} from './lorebase-keys-core.js';
import { postLoreBaseRoute } from './lorebase-routes.js';
import { keyWritingProblem } from './lorebase-setup.js';
import { entryTitle } from './lorebase-splitter.js';

// Similharity takes at most this many entries in one write or delete (MOST_ENTRIES_PER_WRITE in its lorebase-keys.js).
const ENTRIES_PER_WRITE = 2000;
const UNREADABLE_ANSWER = 'its answer did not hold a list of keys and a description';

// What Qdrant holds, as last read or written in this session: book name -> uid -> keys, and book name -> uid ->
// description for each entry stored with one.
const storedKeys = new Map();
const storedDescriptions = new Map();
// The books whose keys and descriptions this session read whole from Similharity, so their descriptions are known.
const readBookNames = new Set();
// Entries being written or whose writing failed: book name -> uid -> {status: 'writing'} | {status: 'failed', detail}.
const writeStates = new Map();
const stateListeners = new Set();
// The entries whose keys are being written or wait their turn, Entries at once at a time: read each time an entry may
// start, so a change applies as calls end.
const keyCalls = new CallQueue({ limitsOf: () => ({ callsAtOnce: keyCallsAtOnceOf(extension_settings.vectfox?.lorebase_key_calls_at_once) }) });
// Each bulk run's stop (stopKeyRun), which ends the wait of its entries not yet sent.
const runStops = new WeakMap();

const mapOf = (maps, bookName) => {
    if (!maps.has(bookName)) maps.set(bookName, new Map());
    return maps.get(bookName);
};

/** Keep what a write stored for one entry: its keys, and its description, or none. */
function keepStored(bookName, uid, keys, description) {
    mapOf(storedKeys, bookName).set(uid, keys);
    if (typeof description === 'string') mapOf(storedDescriptions, bookName).set(uid, description);
    else storedDescriptions.get(bookName)?.delete(uid);
}

/**
 * The description an entry is stored with, read from Similharity first when this session has not read its book: a
 * write replaces the entry's whole record, so one that leaves the description out deletes it.
 * @returns {Promise<string|undefined>} None when the entry has no description
 */
async function descriptionToKeep(bookName, uid) {
    if (!readBookNames.has(bookName)) await readBookKeys([bookName]);
    return storedDescriptions.get(bookName)?.get(String(uid));
}

/** One write's record of an entry: its uid, keys and title, and its description when it has one. */
const keysRecord = (uid, keys, entry, description) => ({ uid, keys, title: entryTitle(entry), ...(typeof description === 'string' ? { description } : {}) });

/** Tell the key listeners of a change to one book's keys, and note the book as changed (noteLoreBookChanged). */
function tellListeners(bookName) {
    noteLoreBookChanged(bookName);
    for (const listener of stateListeners) {
        try {
            listener(bookName);
        } catch (error) {
            log.warn('LoreBase: a key listener failed:', error);
        }
    }
}

/**
 * Call `listener` with a book's name each time one of its entries' keys is written, starts being written or fails.
 * @param {(bookName: string) => void} listener
 * @returns {() => void} Stops the calls
 */
export function onKeyStateChange(listener) {
    stateListeners.add(listener);
    return () => stateListeners.delete(listener);
}

function postKeysRoute(action, body, request = {}) {
    return postLoreBaseRoute(`keys/${action}`, body, `${action} LoreBase's keys`, request);
}

/** Keep a read's keys and descriptions of the named books, replacing what this session knew of them. */
function keepRead(bookNames, { books, descriptions }) {
    for (const bookName of bookNames) {
        storedKeys.set(bookName, new Map(Object.entries(books?.[bookName] ?? {})));
        storedDescriptions.set(bookName, new Map(Object.entries(descriptions?.[bookName] ?? {})));
        readBookNames.add(bookName);
    }
}

/**
 * Read the keys and descriptions Qdrant holds for the entries of the named books, and keep them for the selection
 * screen and the pick (storedDescriptionsOf).
 * @param {string[]} bookNames
 * @param {{signal?: AbortSignal|null}} [request] - signal: cancels the read, as a reply's pick does when its run ends
 * @returns {Promise<Record<string, Record<string, string[]>>>} {book: {uid: keys}}, every named book present
 * @throws {Error} When Similharity cannot read them
 */
export async function readBookKeys(bookNames, { signal = null } = {}) {
    if (!bookNames.length) return {};
    const answer = await postKeysRoute('read', { books: bookNames }, { signal });
    keepRead(bookNames, answer);
    return Object.fromEntries(bookNames.map(bookName => [bookName, answer.books?.[bookName] ?? {}]));
}

/**
 * Read one book's keys with the title and the description stored beside each, for its keys file, and keep the keys and
 * descriptions for the selection screen. Keys written before Similharity 3.4.14 have no title.
 * @param {string} bookName
 * @returns {Promise<{keys: Record<string, string[]>, titles: Record<string, string>, descriptions: Record<string, string>}>}
 *   uid -> keys, uid -> title, and uid -> description
 * @throws {Error} When Similharity cannot read them
 */
export async function readBookKeyRecords(bookName) {
    const answer = await postKeysRoute('read', { books: [bookName] });
    keepRead([bookName], answer);
    return { keys: answer.books?.[bookName] ?? {}, titles: answer.titles?.[bookName] ?? {}, descriptions: answer.descriptions?.[bookName] ?? {} };
}

/**
 * The descriptions of a book's entries, as this session last read or wrote them (readBookKeys first): those stored
 * with one.
 * @param {string} bookName
 * @returns {Record<string, string>} uid -> description
 */
export function storedDescriptionsOf(bookName) {
    return Object.fromEntries(storedDescriptions.get(bookName) ?? []);
}

/**
 * Where an entry's keys stand, as this session knows them.
 * @param {string} bookName
 * @param {string} uid
 * @returns {{status: 'ready', keys: string[]}|{status: 'writing'}|{status: 'failed', detail: string}|{status: 'missing'}}
 */
export function keyStateOf(bookName, uid) {
    const state = writeStates.get(bookName)?.get(String(uid));
    if (state?.status === 'writing') return state;
    const keys = storedKeys.get(bookName)?.get(String(uid));
    if (keys) return { status: 'ready', keys };
    return state ?? { status: 'missing' };
}

/**
 * Whether an entry's keys are stored, as this session last read or wrote them, while they are written anew too: half of
 * whether it is ready (isEntryReady in lorebase-readiness.js). "No keys found" counts as stored.
 * @param {string} bookName
 * @param {string|number} uid
 * @returns {boolean}
 */
export function hasStoredKeys(bookName, uid) {
    return storedKeys.get(bookName)?.has(String(uid)) ?? false;
}

async function askForKeys(entry, ask) {
    const count = keyCount(entry);
    let lastProblem = UNREADABLE_ANSWER;
    for (let asks = 1; asks <= KEYS_ASKS; asks += 1) {
        try {
            const answer = readKeysAnswer(await ask(keysMessages(entry), { maxTokens: KEYS_MAX_TOKENS, reasoningEffort: KEYS_REASONING_EFFORT, identKeys: ['keys'] }), count);
            if (answer) return answer;
            lastProblem = UNREADABLE_ANSWER;
        } catch (error) {
            // A model the provider refuses fails every ask the same way.
            if (error?.kind === 'model_config') throw error;
            lastProblem = String(error?.message || error).replace(/\s+/g, ' ').trim();
            log.warn(`LoreBase: ask ${asks} of ${KEYS_ASKS} for the keys of "${entryTitle(entry)}" failed:`, error);
        }
    }
    throw new Error(lastProblem);
}

async function writeOne({ bookName, entry, ask, failures, onEntryDone }) {
    const uid = String(entry.uid);
    let failure = null;
    try {
        const { keys, description } = await askForKeys(entry, ask);
        // The model found nothing in the entry to key: kept as an empty list, so it is not asked again.
        if (!keys.length) log.verbose(`LoreBase: the model found nothing to key in "${entryTitle(entry)}" of lorebook "${bookName}"`);
        await postKeysRoute('write', { book: bookName, entries: [keysRecord(uid, keys, entry, description)] });
        keepStored(bookName, uid, keys, description);
        mapOf(writeStates, bookName).delete(uid);
    } catch (error) {
        log.warn(`LoreBase: the keys of "${entryTitle(entry)}" in lorebook "${bookName}" could not be written:`, error);
        if (error?.kind === 'model_config') notifyInvalidModel(error.message);
        failure = { title: entryTitle(entry), detail: String(error?.message || error) };
        mapOf(writeStates, bookName).set(uid, { status: 'failed', detail: failure.detail });
        failures.push(failure);
    }
    tellListeners(bookName);
    onEntryDone?.(failure, entry);
}

/**
 * The signal a bulk run's stop aborts, aborted already for a run stopped before.
 * @param {{isStopped: boolean}} run
 * @returns {AbortSignal}
 */
function stopSignalOf(run) {
    let stop = runStops.get(run);
    if (!stop) {
        stop = new AbortController();
        runStops.set(run, stop);
    }
    if (run.isStopped) stop.abort();
    return stop.signal;
}

/**
 * Whether any entry's keys are still being asked for or wait to be, which a delete would leave half done.
 * @returns {boolean}
 */
export function isWritingKeys() {
    return keyCalls.size > 0;
}

/**
 * Stop a run: its keys not yet asked for leave the queue, their entries back to having no keys, each counted as
 * stopped, and `run.isStopped` tells its vector batches not yet sent to stay unsent (writeBookVectors).
 * @param {{isStopped: boolean}} run - The run writeKeys was given
 */
export function stopKeyRun(run) {
    run.isStopped = true;
    runStops.get(run)?.abort();
}

function showKeyFailures(bookName, failures) {
    if (!failures.length) return;
    const message = writingFailuresMessage({ what: 'keys', bookName, failures, remedy: 'Open Choose entries, tick them and use Regenerate keys.' });
    // toastr is SillyTavern's page global, absent where no page is loaded.
    globalThis.toastr?.warning(message, 'VectFox — LoreBase keys', { timeOut: 30000, extendedTimeOut: 10000 });
}

/**
 * Write the keys of a book's entries, Entries at once calls at a time: those with none, or every one given when `isRegenerating`.
 * A bulk run passes its `run`, whose stop drops the entries not yet sent, and `onEntryDone`, called with null or the
 * failure, and the entry, as each entry is done.
 * Entries already being written are left to that writing. Never throws: a failed entry is marked failed, logged, and
 * named in one toast for the book once its writing is done.
 * @param {string} bookName
 * @param {object[]} entries - The book's entries, as loadWorldInfo returns them
 * @param {object} settings - VectFox settings
 * @param {{isRegenerating?: boolean, run?: {isStopped: boolean}, onEntryDone?: (failure: object|null, entry: object) => void}} [options]
 *   isRegenerating: Regenerate keys, which rewrites hand-edited keys too
 * @returns {Promise<{written: number, failed: number, stopped: number}>} Once every entry given is written, failed or stopped
 */
export async function writeKeys(bookName, entries, settings, { isRegenerating = false, run = null, onEntryDone = null } = {}) {
    const problem = keyWritingProblem(settings);
    if (problem) {
        log.warn(`LoreBase: no keys written in lorebook "${bookName}": ${problem}`);
        return { written: 0, failed: 0, stopped: 0 };
    }
    if (!isRegenerating && !storedKeys.has(bookName)) {
        try {
            await readBookKeys([bookName]);
        } catch (error) {
            log.warn(`LoreBase: the keys of lorebook "${bookName}" could not be read, so none were written:`, error);
            showKeyFailures(bookName, entries.map(entry => ({ title: entryTitle(entry), detail: String(error?.message || error) })));
            return { written: 0, failed: entries.length, stopped: 0 };
        }
    }
    const states = mapOf(writeStates, bookName);
    const stored = mapOf(storedKeys, bookName);
    const wanted = entries.filter(entry => states.get(String(entry.uid))?.status !== 'writing' && (isRegenerating || !stored.has(String(entry.uid))));
    if (!wanted.length) return { written: 0, failed: 0, stopped: 0 };
    for (const entry of wanted) states.set(String(entry.uid), { status: 'writing' });
    tellListeners(bookName);
    const ask = askOnLoreBase(resolveLoreBaseLlmConfig(settings));
    const failures = [];
    const stopTally = { stopped: 0 };
    const stop = run ? stopSignalOf(run) : null;
    const leaveOnStop = (entry, error) => {
        if (!stop?.aborted || error?.name !== 'AbortError') throw error;
        mapOf(writeStates, bookName).delete(String(entry.uid));
        stopTally.stopped += 1;
        tellListeners(bookName);
    };
    await Promise.all(wanted.map(entry => keyCalls.run(() => writeOne({ bookName, entry, ask, failures, onEntryDone }), { signal: stop })
        .catch(error => leaveOnStop(entry, error))));
    showKeyFailures(bookName, failures);
    const written = wanted.length - failures.length - stopTally.stopped;
    log.lifecycle(`LoreBase: wrote the keys of ${written} of ${wanted.length} entries in lorebook "${bookName}"`
        + (stopTally.stopped ? `, ${stopTally.stopped} stopped` : ''));
    return { written, failed: failures.length, stopped: stopTally.stopped };
}

/**
 * The keys and the description LoreBase's model writes for one entry now, stored nowhere: the edit dialog's
 * Regenerate, which shows them to the user before Save keys stores them.
 * @param {object} entry - The book's entry, as loadWorldInfo returns it
 * @param {object} settings - VectFox settings
 * @returns {Promise<{keys: string[], description: string}>}
 * @throws {Error} Why keys cannot be written now, or what the last of the model's asks reported; a model the provider
 *   refuses keeps its kind, model_config
 */
export async function regenerateKeys(entry, settings) {
    const problem = keyWritingProblem(settings);
    if (problem) throw new Error(problem);
    return askForKeys(entry, askOnLoreBase(resolveLoreBaseLlmConfig(settings)));
}

/**
 * Store the keys the user edited for one entry, with its title and its description, replacing any it had, so its row
 * shows them (D17). With no description given, the one stored stays.
 * @param {string} bookName
 * @param {object} entry - The book's entry, as loadWorldInfo returns it
 * @param {string[]} keys - From editedKeys
 * @param {string} [description] - From editedDescription, or the model's from regenerateKeys
 * @returns {Promise<void>}
 * @throws {Error} When Similharity cannot read the stored description or store them
 */
export async function saveEditedKeys(bookName, entry, keys, description) {
    const uid = String(entry.uid);
    const kept = typeof description === 'string' ? description : await descriptionToKeep(bookName, uid);
    await postKeysRoute('write', { book: bookName, entries: [keysRecord(uid, keys, entry, kept)] });
    keepStored(bookName, uid, keys, kept);
    mapOf(writeStates, bookName).delete(uid);
    tellListeners(bookName);
}

/**
 * Store the keys a keys file holds for some of a book's entries, each with its title, replacing any they had, and keep
 * them for the selection screen, telling the key listeners. Each keeps the description the file gives it, else the one
 * stored. No LLM call.
 * @param {string} bookName
 * @param {Array<{uid: string, title: string, keys: string[], description?: string}>} entries - From planKeysImport
 * @returns {Promise<number>} How many entries' keys were written
 * @throws {Error} When Similharity cannot store them; those written before it stay written
 */
export async function writeImportedKeys(bookName, entries) {
    const states = mapOf(writeStates, bookName);
    let written = 0;
    try {
        for (let start = 0; start < entries.length; start += ENTRIES_PER_WRITE) {
            const batch = await Promise.all(entries.slice(start, start + ENTRIES_PER_WRITE).map(async entry => ({
                ...entry, description: typeof entry.description === 'string' ? entry.description : await descriptionToKeep(bookName, entry.uid),
            })));
            await postKeysRoute('write', {
                book: bookName,
                entries: batch.map(({ uid, title, keys, description }) => ({ uid, title, keys, ...(typeof description === 'string' ? { description } : {}) })),
            });
            for (const { uid, keys, description } of batch) {
                keepStored(bookName, uid, keys, description);
                states.delete(uid);
            }
            written += batch.length;
        }
    } finally {
        tellListeners(bookName);
    }
    log.lifecycle(`LoreBase: wrote the keys of ${written} entries in lorebook "${bookName}" from a keys file`);
    return written;
}

/**
 * Refuse a delete that names what it deletes to a Similharity older than the floor in manifest.json, which reads only
 * part of what it names and would delete more.
 * @param {string} what - The delete, as "Deleting one lorebook's keys"
 * @throws {Error} When Similharity is older than the floor
 */
function refuseOldSimilharity(what) {
    const { isCurrent, version, requiredVersion } = similharityStanding();
    if (isCurrent) return;
    throw new Error(`${what} needs Similharity ${requiredVersion} or later${version ? `, and ${version} is installed` : ''},`
        + ` so nothing was deleted. ${PLUGIN_UPDATE_INSTRUCTIONS}`);
}

/**
 * Delete the LoreBase keys of the named books' entries, of this SillyTavern user, and forget those this session knew,
 * telling the key listeners. lorebase-storage.js calls it once no keys are being written. A Similharity older than the
 * floor in manifest.json does not read the books named and would delete every book's keys, so nothing is sent to one.
 * @param {string[]} bookNames
 * @returns {Promise<number>} How many entries' keys were deleted
 * @throws {Error} When Similharity is older than the floor, or cannot delete them
 */
export async function deleteBookKeys(bookNames) {
    refuseOldSimilharity("Deleting one lorebook's keys");
    const { deleted } = await postKeysRoute('delete', { books: bookNames });
    for (const bookName of bookNames) {
        storedKeys.set(bookName, new Map());
        storedDescriptions.set(bookName, new Map());
        writeStates.delete(bookName);
        tellListeners(bookName);
    }
    log.lifecycle(`LoreBase: deleted the keys of ${deleted} entries in ${bookNames.length} lorebooks`);
    return deleted;
}

/**
 * Delete the LoreBase keys of some of a book's entries, of this SillyTavern user, and forget those this session knew,
 * telling the key listeners. A Similharity older than the floor in manifest.json does not read the uids and would
 * delete every key of the book, so nothing is sent to one.
 * @param {string} bookName
 * @param {string[]} uids
 * @returns {Promise<number>} How many entries' keys were deleted
 * @throws {Error} When Similharity is older than the floor, or cannot delete them; those deleted before stay deleted
 */
async function deleteEntryKeys(bookName, uids) {
    refuseOldSimilharity("Deleting the keys of a lorebook's deleted entries");
    let deleted = 0;
    try {
        for (let start = 0; start < uids.length; start += ENTRIES_PER_WRITE) {
            const batch = uids.slice(start, start + ENTRIES_PER_WRITE);
            deleted += (await postKeysRoute('delete', { books: [bookName], uids: batch })).deleted;
            for (const uid of batch) {
                storedKeys.get(bookName)?.delete(uid);
                storedDescriptions.get(bookName)?.delete(uid);
                writeStates.get(bookName)?.delete(uid);
            }
        }
    } finally {
        tellListeners(bookName);
    }
    return deleted;
}

/**
 * Delete the keys of the entries a book no longer holds, once SillyTavern saved it without them: SillyTavern gives a
 * new entry the first free uid, often a deleted entry's, which would read as keyed by that entry's keys and get none of
 * its own. The keys of every entry the book holds stay, selected or not. Read from Similharity once a session, then as
 * this session wrote and deleted them. A book SillyTavern cannot load deletes nothing. Never throws: what fails is
 * logged, and the book's next save tries again.
 * @param {string} bookName
 * @returns {Promise<void>}
 */
export async function pruneBookKeys(bookName) {
    try {
        const book = await loadWorldInfo(bookName);
        if (!book?.entries) return;
        const held = new Set(Object.values(book.entries).map(entry => String(entry.uid)));
        if (!storedKeys.has(bookName)) await readBookKeys([bookName]);
        const gone = [...storedKeys.get(bookName).keys()].filter(uid => !held.has(uid));
        if (!gone.length) return;
        const deleted = await deleteEntryKeys(bookName, gone);
        log.lifecycle(`LoreBase: deleted the keys of ${deleted} entries lorebook "${bookName}" no longer holds`);
    } catch (error) {
        log.warn(`LoreBase: the keys of the entries lorebook "${bookName}" no longer holds could not be deleted:`, error);
    }
}

/**
 * Delete every LoreBase key of this SillyTavern user, in every book, and forget those this session knew, telling the
 * key listeners. deleteStored in lorebase-storage.js calls it once no keys are being written.
 * @returns {Promise<number>} How many entries' keys were deleted
 * @throws {Error} When Similharity cannot delete them
 */
export async function deleteAllKeys() {
    const { deleted } = await postKeysRoute('delete', {});
    const bookNames = [...new Set([...storedKeys.keys(), ...writeStates.keys()])];
    storedKeys.clear();
    storedDescriptions.clear();
    readBookNames.clear();
    writeStates.clear();
    for (const bookName of bookNames) tellListeners(bookName);
    log.lifecycle(`LoreBase: deleted the keys of ${deleted} entries`);
    return deleted;
}
