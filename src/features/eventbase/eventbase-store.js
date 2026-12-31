/**
 * ============================================================================
 * EVENTBASE STORE
 * ============================================================================
 * Qdrant insert / query / list / delete wrappers for EventBase collections.
 * All operations target a per-chat EventBase collection, isolated from the
 * legacy chunk collection.
 * ============================================================================
 */

import { insertVectorItems, deleteVectorItems, getSavedHashes, qdrantTarget } from '../vector-backend/index.js';
import { saveSettingsDebounced, extension_settings } from '../../sillytavern/settings.js';
import { getRequestHeaders } from '../../sillytavern/requests.js';
import { storyMessages } from '../../shared/chat-messages.js';
import { buildRegistryKey, getRegistryBackend, COLLECTION_PREFIXES, parseCollectionId, parseRegistryKey } from '../../shared/collection-ids.js';
import {
    registerCollection,
    collectionNameOf,
    getCollectionRegistry,
    getCollectionMeta,
    setCollectionMeta,
    setCollectionAutoSync,
} from '../collections/index.js';
import { buildEmbedText } from './eventbase-schema.js';
import { findReplacedEvents, linksMovedToReplacements, mayHoldEarlierEvents, replacementIdsOf, windowSpanOf } from './eventbase-window-replacement-core.js';
import { eventWindowsOf, everyWindowRead, isListingWithPayload, windowFingerprint, windowFingerprintsOf, windowsOnlyOnTheRecord } from './eventbase-window-record-core.js';
import { isMessageKnown, sourceMessageHashes } from './eventbase-message-hash.js';
import { FIRST_TURN_START, GREETING_WINDOW_SIZE, lastChatWindowOf } from './eventbase-window-grid-core.js';
import { log } from '../../sillytavern/log.js';
import { readErrorBody } from '../../shared/server-error-text.js';
import { announceEventsRemoved } from './eventbase-announcements.js';
import { writeStoredFields } from './eventbase-write-turns.js';
import { saveHiddenEntityNames } from './story-arc-entities.js';

// ---------------------------------------------------------------------------
// The pointer: how far EventBase has read a chat into one collection
// ---------------------------------------------------------------------------
// Each EventBase or archive collection keeps its own pointer in its record
// (extension_settings.vectfox.collections[<registry key>].eventbaseProgress), so
// two collections of one chat never share one:
//   vectorizationTip     — one past the last message any extracted window covers
//   extractedWindows     — the fingerprints of the windows read that the collection's events do not show: a window
//                          is read when this holds it or an event read back from the collection carries its
//                          message hashes (the event windows, loadEventWindows), so no message is read twice
//   isTrimmed            — set once a trim left windows to the events: the record cannot be read without them
//   isKnownEmpty         — a run saw the collection hold no event, and none was stored since: the windows on the
//                          record found no event, so the empty collection is no sign that its events were deleted
//   unfinishedWindows    — the fingerprints of the windows that failed, sent again
//   autoSyncStartMarker  — where auto-sync starts: it reads the turns from there (autoSyncReadStart)
//   windowSize           — the window size Vectorize read it with, which Catch up reads with too: set at
//                          the chat's first read, by New collection and by Start over
// Every function below that takes a registryKey reads or writes that collection's
// pointer, and only through readEventBaseProgress and writeEventBaseProgress. The record keeps only what the
// collection cannot show (InternalProject/Vectfox/plans/executed/eventbase-window-record.md): every window a run reads goes
// on it, and each load of the event windows trims from it those the events show.
// Deleting the collection deletes its record, the pointer with it.

// Each extractedWindows array's fingerprints as a Set, and the hashes of the messages they
// hold as another, for O(1) lookups. Keyed by the array itself, so a record whose array is
// replaced (an import, a clear) is read again from the new array.
const _extractedWindowSets = new WeakMap(); // extractedWindows array → Set<fingerprint>
const _readMessageHashSets = new WeakMap(); // extractedWindows array → Set<message hash, as a string>

// The tip, in memory: the pointer's tip once read, or a tip probed from the
// collection's events (ensureVectorizationTip) that is not stored. The Auto-Sync page
// shows it as "vectorized: N messages". Written by the ingestion loop after each
// window it marks extracted; probed only when neither memory nor the record has one,
// and once per page load when the known tip is far behind the chat.
const _vectorizationTipByRegistryKey = new Map(); // registry key → number (tip)

// Collections whose far-behind tip was read against the backend on this page load.
const _tipsCheckedThisPageLoad = new Set();

// The windows each collection's events show, loaded once a page load (loadEventWindows): registry key →
// {fingerprints, messageHashes}. A window is read when the record or these hold it.
const _eventWindowsByRegistryKey = new Map();
// The loads under way, which calls during one share.
const _eventWindowLoads = new Map();
// How many times each collection's windows were forgotten: a load that began before stores nothing.
const _eventWindowGenerations = new Map();

// A record that lists no window.
const NO_WINDOWS = Object.freeze([]);

/**
 * A collection's pointer, from its record: an object holding the parts it has, empty when it has none. Read only:
 * change it through writeEventBaseProgress.
 *
 * @param {string} registryKey - The collection's registry key ("backend:id")
 * @returns {{vectorizationTip?: number, extractedWindows?: string[], isTrimmed?: boolean, isKnownEmpty?: boolean, unfinishedWindows?: string[], autoSyncStartMarker?: number, windowSize?: number}}
 */
export function readEventBaseProgress(registryKey) {
    if (!registryKey) return {};
    const progress = getCollectionMeta(registryKey).eventbaseProgress;
    return progress && typeof progress === 'object' ? progress : {};
}

/**
 * Write parts of a collection's pointer into its record, keeping the parts not named; a part given as undefined is
 * removed. Writes nothing when no part changes, so clearing a collection with no record makes none.
 *
 * @param {string} registryKey - The collection's registry key ("backend:id")
 * @param {object} parts - Parts of the pointer, as readEventBaseProgress returns them
 */
export function writeEventBaseProgress(registryKey, parts) {
    if (!registryKey) return;
    const current = readEventBaseProgress(registryKey);
    const isChanged = Object.entries(parts).some(([part, value]) =>
        value === undefined ? Object.prototype.hasOwnProperty.call(current, part) : current[part] !== value);
    if (!isChanged) return;
    const progress = { ...current };
    for (const [part, value] of Object.entries(parts)) {
        if (value === undefined) delete progress[part];
        else progress[part] = value;
    }
    setCollectionMeta(registryKey, { eventbaseProgress: Object.keys(progress).length ? progress : undefined });
}

/** The fingerprints of an extractedWindows array as a Set, built once per array. */
function extractedWindowSetOf(windows) {
    let fingerprints = _extractedWindowSets.get(windows);
    if (!fingerprints) {
        fingerprints = new Set(windows);
        _extractedWindowSets.set(windows, fingerprints);
    }
    return fingerprints;
}

/**
 * The hashes of every message an extractedWindows array's windows hold, as strings, built once per array: a fingerprint
 * holds one hash per message (windowFingerprint).
 */
function readMessageHashSetOf(windows) {
    let hashes = _readMessageHashSets.get(windows);
    if (!hashes) {
        hashes = new Set(windows.flatMap(fingerprint => fingerprint.split(',')));
        _readMessageHashSets.set(windows, hashes);
    }
    return hashes;
}

/** Whether every message of a window, by its fingerprint, is in a window read already, by isMessageRead. */
const isFingerprintRead = (fingerprint, isMessageRead) => fingerprint.split(',').every(isMessageRead);

/**
 * Whether a message, by one of its hashes as a string (sourceMessageHashes), is in a window a collection has read: on
 * its record, or shown by its events once loaded (loadEventWindows). Ghosting asks it, through isMessageKnown, which
 * messages it may take out of a prompt.
 *
 * @param {string} registryKey - The collection's registry key ("backend:id")
 * @param {Set<string>} [recordHashes] - The record's message hashes, when the caller has them
 * @returns {(hash: string) => boolean}
 */
export function messageReadCheckOf(registryKey, recordHashes = readMessageHashSetOf(readEventBaseProgress(registryKey).extractedWindows ?? NO_WINDOWS)) {
    const eventHashes = _eventWindowsByRegistryKey.get(registryKey)?.messageHashes;
    return hash => recordHashes.has(hash) || Boolean(eventHashes?.has(hash));
}

/**
 * messageReadCheckOf as the collection stands now, on a copy of its record's message hashes: a window read later adds
 * its hashes to the record's own set (markWindowExtracted), and this check does not see them. The windows its events
 * show are listed once and never added to.
 *
 * @param {string} registryKey - The collection's registry key ("backend:id")
 * @returns {(hash: string) => boolean}
 */
export function messageReadCheckAsItStands(registryKey) {
    return messageReadCheckOf(registryKey, new Set(readMessageHashSetOf(readEventBaseProgress(registryKey).extractedWindows ?? NO_WINDOWS)));
}

/**
 * Whole Auto-sync windows behind the sync boundary at which a chat counts as far behind: the
 * auto-sync enable flow asks before spending on the backlog, and ensureVectorizationTip checks the
 * tip against the backend.
 */
export const FAR_BEHIND_WINDOW_COUNT = 5;

/**
 * Whole Auto-sync windows between a tip and the sync boundary.
 *
 * @param {number} commitBoundary - messages eligible for auto-sync (getCommitBoundary)
 * @param {number} tip
 * @param {number} windowSize - messages per Auto-sync window (getAutoSyncWindowSize)
 * @returns {number}
 */
export function countWindowsBehind(commitBoundary, tip, windowSize) {
    return Math.floor(Math.max(0, commitBoundary - tip) / windowSize);
}

/**
 * A collection's tip: from memory, else from its pointer, so it is right at once after a reload with no backend
 * round-trip. Undefined only when nothing is known yet.
 *
 * @param {string} registryKey - The collection's registry key ("backend:id")
 * @returns {number|undefined}
 */
export function getVectorizationTip(registryKey) {
    if (!registryKey) return undefined;
    const cached = _vectorizationTipByRegistryKey.get(registryKey);
    if (typeof cached === 'number') return cached;
    const stored = readEventBaseProgress(registryKey).vectorizationTip;
    if (typeof stored === 'number') {
        _vectorizationTipByRegistryKey.set(registryKey, stored);
        return stored;
    }
    return undefined;
}

/**
 * Raise a collection's tip, in memory and in its pointer. Never lowers it, so calls arriving out of order keep the
 * highest.
 *
 * @param {string} registryKey - The collection's registry key ("backend:id")
 * @param {number} tip
 */
export function setVectorizationTip(registryKey, tip) {
    if (!registryKey || typeof tip !== 'number' || !Number.isFinite(tip)) return;
    const current = _vectorizationTipByRegistryKey.get(registryKey) ?? -1;
    if (tip > current) _vectorizationTipByRegistryKey.set(registryKey, tip);
    if (tip > (readEventBaseProgress(registryKey).vectorizationTip ?? -1)) {
        writeEventBaseProgress(registryKey, { vectorizationTip: tip });
    }
}

/**
 * Forget a collection's tip, in memory and in its pointer.
 *
 * @param {string} registryKey - The collection's registry key ("backend:id")
 */
export function clearVectorizationTip(registryKey) {
    if (!registryKey) return;
    _vectorizationTipByRegistryKey.delete(registryKey);
    writeEventBaseProgress(registryKey, { vectorizationTip: undefined });
}

/** How many points one page of a whole collection's listing holds. */
const WHOLE_COLLECTION_PAGE_SIZE = 50000;

/**
 * Every point a collection holds, as listChunks lists them, a page at a time until the listing says none is left.
 *
 * @param {string} collectionId - Bare or registry-key form; passed straight to listChunks.
 * @param {object} settings
 * @returns {Promise<object[]>}
 * @throws when the backend cannot list the collection, or the listing stops short of the total it gives
 */
async function listWholeCollection(collectionId, settings) {
    const { getBackend } = await import('../vector-backend/index.js');
    const backendInstance = await getBackend(settings);
    const items = [];
    for (;;) {
        const page = await backendInstance.listChunks(collectionId, settings, { offset: items.length, limit: WHOLE_COLLECTION_PAGE_SIZE });
        const pageItems = Array.isArray(page?.items) ? page.items : [];
        items.push(...pageItems);
        if (page?.hasMore === true && pageItems.length > 0) continue;
        if (Number.isSafeInteger(page?.total) && items.length < page.total) {
            throw new Error(`the listing of ${collectionId} stopped at ${items.length} of its ${page.total} points`);
        }
        return items;
    }
}

/**
 * Every event a collection holds, as its stored metadata, with the point hash it is stored under
 * as `_hash`. Without the Similharity plugin the Standard backend lists hashes only, so its events
 * carry no metadata.
 *
 * @param {string} collectionId - Bare or registry-key form; passed straight to listChunks.
 * @param {object} settings
 * @returns {Promise<object[]>}
 * @throws when the backend cannot list the collection, or the listing stops short
 */
export async function readStoredEvents(collectionId, settings) {
    const items = await listWholeCollection(collectionId, settings);
    return items.map(item => ({ ...item?.metadata, _hash: Number(item?.hash) }));
}

/**
 * Reads where a collection's events sit, from their stored source_window_end.
 *
 * @param {string} collectionId - Bare or registry-key form; passed straight to listChunks.
 * @param {object} settings
 * @returns {Promise<{ end: number, createdAt: number|undefined }[]>}
 */
async function _readEventPositions(collectionId, settings) {
    return (await readStoredEvents(collectionId, settings))
        .filter(event => typeof event.source_window_end === 'number')
        .map(event => ({ end: event.source_window_end, createdAt: event.created_at }));
}

/** The tip those positions prove: one past the highest message any event covers, 0 with none. */
function _tipOfPositions(positions) {
    return positions.reduce((tip, { end }) => Math.max(tip, end + 1), 0);
}

/** The later of two event times, either of which an older event may lack. */
function _laterEventTime(first, second) {
    return second === undefined || first > second ? first : second;
}

/**
 * Whether the events at the collection's end are older than events below a tip. Vectorize reads a
 * chat again from the start, replacing each window's events as it reaches the window, so a run
 * stopped part way leaves the windows past its tip with older events, and its tip is the run's own
 * progress. A stale tip does not: the collection's end is newest.
 *
 * @param {{ end: number, createdAt: number|undefined }[]} positions
 * @param {number} tip
 * @returns {boolean}
 */
function _isReExtractionUnfinished(positions, tip) {
    let highestEnd = -1;
    let newestAtHighestEnd;
    let newestBelowTip;
    for (const { end, createdAt } of positions) {
        if (end > highestEnd) {
            highestEnd = end;
            newestAtHighestEnd = createdAt;
        } else if (end === highestEnd) {
            newestAtHighestEnd = _laterEventTime(createdAt, newestAtHighestEnd);
        }
        if (end < tip) newestBelowTip = _laterEventTime(createdAt, newestBelowTip);
    }
    return newestBelowTip > newestAtHighestEnd;
}

/**
 * Checks a far-behind tip against its collection, once per collection per page load. SillyTavern saves
 * the whole settings file from whichever tab saves last, so a tab left open or a restored backup can put
 * back a tip from long before the collection's events, and a known tip is otherwise never re-read.
 *
 * Only ever raises: windows that produced no events leave nothing in the backend, so it can prove a
 * tip too low but never too high. The window record stays: a window read once stays read however old
 * the record, and it alone says so of a window with no event, which ghosting would otherwise keep in
 * every prompt and auto-sync pay to read again. A yellow toast says that the saved position went back,
 * as only old settings put back do that, and the rest of the settings went back with it.
 *
 * @param {string} registryKey - The collection's registry key ("backend:id")
 * @param {object} settings
 * @param {number} knownTip
 * @returns {Promise<number>} the tip to use
 */
async function _checkFarBehindTip(registryKey, settings, knownTip) {
    const { collectionId } = parseRegistryKey(registryKey);
    _tipsCheckedThisPageLoad.add(registryKey);
    let positions;
    try {
        positions = await _readEventPositions(collectionId, settings);
    } catch (err) {
        _tipsCheckedThisPageLoad.delete(registryKey); // the next status read tries again
        log.warn(`[EventBase VectorizationTip] check of far-behind tip ${knownTip} failed for ${collectionId}, keeping it:`, err);
        return knownTip;
    }
    const collectionTip = _tipOfPositions(positions);
    if (collectionTip <= knownTip) return knownTip; // the backlog is real
    if (_isReExtractionUnfinished(positions, knownTip)) {
        log.verbose(`[EventBase VectorizationTip] tip ${knownTip} is an unfinished re-extraction in ${collectionId}, keeping it`);
        return knownTip;
    }
    setVectorizationTip(registryKey, collectionTip);
    log.warn(`[EventBase VectorizationTip] saved tip ${knownTip} was behind ${collectionId}, which reaches ${collectionTip}: raised it. An older SillyTavern tab, or a backup put back, saved over newer settings`);
    globalThis.toastr?.warning(
        `VectFox's saved position in "${collectionNameOf(registryKey)}" went back to message ${knownTip}, while its events reach message ${collectionTip}. VectFox corrected it. `
        + 'Old settings were saved over the new ones, most likely by a SillyTavern tab left open on this or another device, so other settings may have gone back too. Close or reload your other tabs.',
        'VectFox: saved settings went back',
        { timeOut: 30000, extendedTimeOut: 10000 },
    );
    return collectionTip;
}

/**
 * Reads a collection's tip, going to the backend only when the known one cannot answer. On a hit
 * (in memory or in its pointer, via getVectorizationTip), returns the tip with no backend round-trip,
 * unless syncProgress shows it far behind (_checkFarBehindTip). When nothing is known yet it reads
 * the collection's events ONCE, keeps the tip in memory, and returns it. Same shape as
 * stampAutoSyncMarker's scan, so a collection read for the first time costs what stamping its marker
 * does.
 *
 * @param {string} registryKey - The collection's registry key ("backend:id"); its events are read
 *   from the current backend
 * @param {object} settings
 * @param {{ commitBoundary: number, windowSize: number }} [syncProgress] - where the chat stands
 *   (see countWindowsBehind). Without it a known tip is returned as it is.
 * @returns {Promise<number|null>}  Tip, or null if the collection has no events yet.
 */
export async function ensureVectorizationTip(registryKey, settings, syncProgress = null) {
    if (!registryKey) return null;
    const cached = getVectorizationTip(registryKey); // in memory, else from the pointer
    if (typeof cached === 'number') {
        const isFarBehind = syncProgress
            && countWindowsBehind(syncProgress.commitBoundary, cached, syncProgress.windowSize) >= FAR_BEHIND_WINDOW_COUNT;
        if (!isFarBehind || _tipsCheckedThisPageLoad.has(registryKey)) return cached;
        return _checkFarBehindTip(registryKey, settings, cached);
    }
    const { collectionId } = parseRegistryKey(registryKey);
    try {
        const tip = _tipOfPositions(await _readEventPositions(collectionId, settings));
        if (tip === 0) return null;
        _vectorizationTipByRegistryKey.set(registryKey, tip);
        return tip;
    } catch (err) {
        log.warn(`[EventBase VectorizationTip] probe failed for ${collectionId} — falling back to marker:`, err?.message || err);
        return null;
    }
}

// ---------------------------------------------------------------------------
// Insert
// ---------------------------------------------------------------------------

/**
 * Embed and insert a batch of validated EventRecord objects into Qdrant.
 * Each event gets its own Qdrant point (vector = embedText embedding, payload = full record).
 *
 * @param {object[]} events      - Array of full EventRecord objects (with ingestion metadata)
 * @param {object}   settings    - VectFox settings
 * @param {AbortSignal|null} abortSignal
 * @param {string} collectionId - The run's collection (runEventBaseIngestion): never an ID built again here, which
 *   changes with the persona and, in a group chat, with each speaker
 * @returns {Promise<void>}
 * @throws {Error} When no collection is given
 */
export async function insertEvents(events, settings, abortSignal, collectionId) {
    if (!events?.length) return;
    if (!collectionId) throw new Error('EventBase: no collection to write these events into.');

    // Build embed texts for all events at once (for efficient batched embedding)
    const embedTexts = events.map(e => buildEmbedText(e));

    // Per-item embed-text preview log. Goal: when a batched embedding call
    // stalls, we need to know WHICH text was in the payload — so if it's a
    // single-item-induced stall (one unusually-long text, weird tokenization,
    // safety-trigger content) we can re-embed each in isolation to identify
    // the bad apple. Logged BEFORE the call so the preceding console lines
    // tell us the exact payload that the next "FAILED after 120s" refers to.
    // Format: len + first 80 chars (enough to identify, short enough to scan).
    // The previews → Trace. Guarded so the preview loop is skipped when off.
    if (log.enabled('trace')) {
        log.trace(`[EventBase] Preparing embedding batch — ${embedTexts.length} item(s):`);
        for (let i = 0; i < embedTexts.length; i++) {
            const t = embedTexts[i] || '';
            const preview = t.slice(0, 80).replace(/\s+/g, ' ');
            log.trace(`  [${i}] len=${t.length} eventId=${events[i]?.event_id || '(no-id)'} text="${preview}${t.length > 80 ? '...' : ''}"`);
        }
    }

    // Build insertable items. They carry no vector: the backend embeds each text server-side.
    const items = events.map((event, idx) => {
        const embedText = embedTexts[idx];
        const hash = eventPointHash(event.event_id);

        // The summary string lives inside `text` (first line, after the [event_type] prefix).
        // Storing it again as a separate field is pure duplication, so we strip it from both
        // the top-level item and the metadata spread before sending to the backend.
        const { summary: _droppedSummary, ...eventWithoutSummary } = event;

        return {
            hash,
            text: embedText,
            index: event.source_window_end ?? (event.source_window_start != null ? event.source_window_start + 1 : idx + 1), // source_window_end for consistency with message_order injection field
            // Top-level fields read by qdrant.js's payload builder.
            // qdrant.js spreads item.metadata first then explicitly overwrites these
            // fields from the top-level item. Without them defined here, they are
            // undefined → JSON.stringify drops them → Similharity server applies its
            // own defaults (importance=100).
            importance: event.importance,
            keywords: event.keywords || [],
            metadata: {
                ...eventWithoutSummary,
                eventbase: true,        // marker for filter queries
                eventbase_schema_version: event.schema_version,
            },
        };
    });

    // Defensive hash-uniqueness check. Qdrant treats same-ID upserts as
    // overwrites — silently. If two events in this batch produce the same hash,
    // one of them disappears with no error from any layer (plugin logs "Inserted
    // N", Qdrant returns 200, we'd never know). The 53-bit eventPointHash makes a
    // collision statistically rare (expected first collision near 134M points),
    // but "rare" silent-loss bugs are worse than "occasional" loud ones — so we
    // assert it explicitly here, throw if it ever happens, and surface the
    // colliding event_ids to the user instead of dropping their data.
    const hashSeen = new Map();   // hash → event_id (first occurrence)
    for (const item of items) {
        const ev = events.find(e => eventPointHash(e.event_id) === item.hash);
        const evid = ev?.event_id || '(unknown)';
        if (hashSeen.has(item.hash)) {
            const prevId = hashSeen.get(item.hash);
            throw new Error(
                `EventBase: hash collision inside one insert batch — events "${prevId}" and "${evid}" both hash to ${item.hash}. ` +
                `One would have been silently overwritten by Qdrant upsert. Aborting batch to prevent data loss. ` +
                `If this happens repeatedly, the hash function may need to be widened further.`,
            );
        }
        hashSeen.set(item.hash, evid);
    }

    // backend:collectionId format, so the key survives plugin-based discovery
    // (which only knows about vectra/standard collections, not qdrant).
    const registryBackend = getRegistryBackend(settings?.vector_backend);
    const registryKey = `${registryBackend}:${collectionId}`;

    log.lifecycle(`[EventBase] Inserting ${items.length} event(s) into collection "${collectionId}"`);

    // Before the insert, as one that fails can still have stored some of its events.
    writeEventBaseProgress(registryKey, { isKnownEmpty: undefined });
    await insertVectorItems(collectionId, items, settings, null, abortSignal);

    // Register collection so it appears in the registry / DB browser.
    registerCollection(registryKey);

    log.verbose(`[EventBase] Insert complete for collection "${collectionId}"`);
}

// ---------------------------------------------------------------------------
// Window replacement: a window extracted again replaces its earlier events
// ---------------------------------------------------------------------------

/**
 * What one ingestion run uses to replace the events its windows hold from earlier extractions;
 * eventbase-window-replacement-core.js decides which those are. The collection is read once per
 * run, and only when a window may hold such events, so an ordinary turn reads nothing more. The IDs of the events
 * removed go to EventBase's listener (announceEventsRemoved).
 *
 * Neither method throws. A window whose earlier events could not be removed keeps both versions
 * until it is extracted again, and a link left on a removed event is one no walk can follow.
 *
 * @param {{collectionId: string, settings: object, tipAtRunStart: number|null|undefined}} run
 * @returns {{replaceEarlierEvents: (newEvents: object[], windowsReadEmpty?: object[],
 *   readHashesBySpan?: Map<string, Iterable<string>>) => Promise<void>, moveLinksOffReplacedEvents: () => Promise<string[]>}}
 */
export function createWindowReplacement({ collectionId, settings, tipAtRunStart }) {
    const runEvents = [];
    const runWindowsReadEmpty = [];
    const runReadHashesBySpan = new Map();
    let uncheckedEvents = [];
    let uncheckedWindowsReadEmpty = [];
    let storedEventsRead = null;
    const replacementById = new Map();

    return {
        /**
         * After a batch is stored: removes the earlier events of the windows these new events
         * belong to. A window whose new extraction found no events is not among them, so it keeps
         * its earlier events, unless the run reads a stretch again and names it in windowsReadEmpty.
         *
         * @param {object[]} newEvents - The batch's stored events
         * @param {object[]} [windowsReadEmpty] - The batch's windows read again with no event found, as
         *   findReplacedEvents takes them
         * @param {Map<string, Iterable<string>>} [readHashesBySpan] - Every hash of the messages of each window the batch
         *   read, as findReplacedEvents takes them
         */
        async replaceEarlierEvents(newEvents, windowsReadEmpty = [], readHashesBySpan = new Map()) {
            runEvents.push(...newEvents);
            runWindowsReadEmpty.push(...windowsReadEmpty);
            for (const [span, hashes] of readHashesBySpan) runReadHashesBySpan.set(span, hashes);
            uncheckedEvents.push(...newEvents);
            uncheckedWindowsReadEmpty.push(...windowsReadEmpty);
            if (!storedEventsRead && !mayHoldEarlierEvents([...runEvents, ...runWindowsReadEmpty], tipAtRunStart)) return;
            storedEventsRead ??= readStoredEvents(collectionId, settings).catch((err) => {
                log.warn(`[EventBase] Could not read ${collectionId} for the events of earlier extractions, so windows extracted again keep both versions:`, err);
                return null;
            });
            const storedEvents = await storedEventsRead;
            const eventsToCheck = uncheckedEvents;
            const emptyWindowsToCheck = uncheckedWindowsReadEmpty;
            uncheckedEvents = [];
            uncheckedWindowsReadEmpty = [];
            if (!storedEvents) return;

            const replacedEvents = findReplacedEvents(storedEvents, eventsToCheck, new Set(runEvents.map(event => event.event_id)), emptyWindowsToCheck, runReadHashesBySpan);
            if (!replacedEvents.length) return;
            try {
                await deleteVectorItems(collectionId, replacedEvents.map(event => event._hash), settings);
            } catch (err) {
                log.warn(`[EventBase] Could not remove ${replacedEvents.length} event(s) of earlier extractions from ${collectionId}, so their windows keep both versions:`, err);
                return;
            }
            announceEventsRemoved(collectionId, replacedEvents.map(event => event.event_id));
            for (const [replacedId, newId] of replacementIdsOf(replacedEvents, eventsToCheck)) replacementById.set(replacedId, newId);
            log.lifecycle(`[EventBase] Replaced ${replacedEvents.length} event(s) of earlier extractions in ${new Set(replacedEvents.map(windowSpanOf)).size} window(s)`);
        },

        /**
         * When the run ends, finished, stopped or failed: points the StoryArc links that went to
         * replaced events at the events that replaced them, and drops those to replaced events with
         * no replacement. Reads the collection again, since links change while a run goes on.
         *
         * @returns {Promise<string[]>} event_id of each event that held a link to a replaced event,
         *   whether or not its links were stored; none when the collection could not be read
         */
        async moveLinksOffReplacedEvents() {
            if (!replacementById.size) return [];
            let writes;
            try {
                writes = linksMovedToReplacements(await readStoredEvents(collectionId, settings), replacementById);
            } catch (err) {
                log.warn(`[EventBase] Could not read ${collectionId} to move links off replaced events, so walks skip those links:`, err);
                return [];
            }
            let movedCount = 0;
            for (const { event, links } of writes) {
                try {
                    await writeStoredFields(collectionId, event._hash, { story_links: links }, settings);
                    movedCount++;
                } catch (err) {
                    log.warn(`[EventBase] Could not move the links of the event at message ${event.source_window_start} off replaced events:`, err);
                }
            }
            if (writes.length) log.lifecycle(`[EventBase] Moved links off replaced events on ${movedCount} of ${writes.length} event(s)`);
            return writes.map(({ event }) => event.event_id);
        },
    };
}

// ---------------------------------------------------------------------------
// Auto-sync's start marker — see Doc/technical/auto-sync.md, "Where auto-sync starts"
// ---------------------------------------------------------------------------
//
// The window record below skips a window only once every message in it was
// read, in windows of any size (isWindowAlreadyExtracted), so a window of
// auto-sync's size that holds messages read before at another size would read
// them again. The marker is where auto-sync starts: its turn windows start
// there, at the user's message of the turn the marker falls in
// (autoSyncReadStart), and every step after it, and it reads none that starts
// before them. So whatever window size stamped the marker, auto-sync skips no
// message after it, and reads again at most the one before it. Stamped as
// auto-sync is turned on (stampAutoSyncMarker). A new Auto-sync window size
// moves it on to the first unread message (moveAutoSyncMarkerForward). An
// auto-sync run moves it back when the chat got shorter than it, or when the
// last message read before it was swiped or edited since
// (moveAutoSyncMarkerBack).

/**
 * A collection's auto-sync start marker.
 * @param {string} registryKey - The collection's registry key ("backend:id")
 * @returns {number|undefined}  Marker (message index), or undefined if not stamped.
 */
export function getAutoSyncMarker(registryKey) {
    return readEventBaseProgress(registryKey).autoSyncStartMarker;
}

/**
 * Clear a collection's auto-sync start marker. Called when auto-sync is
 * disabled, so re-enabling later re-computes a fresh marker.
 * @param {string} registryKey - The collection's registry key ("backend:id")
 */
export function clearAutoSyncMarker(registryKey) {
    writeEventBaseProgress(registryKey, { autoSyncStartMarker: undefined });
}

/**
 * Move a collection's auto-sync start marker back, as an auto-sync run begins, when messages auto-sync is to read lie
 * before it. A message read before is read again by it only with one that changed since, in the same window.
 *
 * The message right before the marker changed since it was read, as a latest reply read by hand and then swiped: the
 * marker moves to it, so auto-sync reads its turn again. The tip at the marker says that message was read, and not
 * skipped, as Keep up from here leaves one.
 *
 * The chat got shorter, as when messages are deleted or a summarizer replaces some with a summary, and ends at the
 * marker or before it. Past the end, the marker would keep auto-sync from reading anything until the chat grew past it
 * again, the new messages before it included.
 *   - Its newest message is read, and can still be swiped: the marker goes one of auto-sync's windows back from the
 *     chat's end when every message in that window is read, as auto-sync then skips it until one changes, and to the
 *     chat's end otherwise.
 *   - Its newest message is unread: a marker past the end goes to the chat's unread end, the messages after the last one
 *     read, among the last that auto-sync leaves unread while it keeps up (the turn it holds back and a window not yet
 *     full). So the turn held back before the chat got shorter is read with the new messages. A marker right at the end
 *     stays, as Keep up from here may have put it there.
 * @param {string} registryKey - The collection's registry key ("backend:id")
 * @param {object[]} messages - The messages auto-sync reads in the chat
 * @param {{windowSize: number, step: number, hashFn: (message: object) => number|string|string[]}} autoSyncWindow -
 *   Auto-sync's window size, how far apart its windows start, and each message's hashes (sourceMessageHashes), any of
 *   which a read window may hold
 * @returns {number|undefined} The marker after the move, or undefined if none is stamped
 */
export function moveAutoSyncMarkerBack(registryKey, messages, { windowSize, step, hashFn }) {
    const marker = getAutoSyncMarker(registryKey);
    if (typeof marker !== 'number') return marker;
    const messageCount = messages.length;
    const tip = getVectorizationTip(registryKey) ?? 0;
    const isChatShorter = marker > messageCount || (marker === messageCount && tip > messageCount);
    if (!isChatShorter && tip !== marker) return marker;

    const isHashRead = messageReadCheckOf(registryKey);
    const isRead = message => isMessageKnown(hashFn(message), isHashRead);
    let movedMarker = marker;
    if (!isChatShorter) {
        if (marker > 0 && !isRead(messages[marker - 1])) movedMarker = marker - 1;
    } else if (messageCount > 0 && isRead(messages[messageCount - 1])) {
        // A marker at the chat's end takes the newest message in by itself when that end is even, and one at 1 would
        // take in the chat's first message (autoSyncReadStart).
        const isNewestLeftOut = messageCount % 2 === 1;
        const windowStart = messageCount - windowSize;
        const isLatestWindowRead = windowStart >= FIRST_TURN_START && messages.slice(windowStart).every(isRead);
        movedMarker = isNewestLeftOut && isLatestWindowRead ? Math.max(windowStart, FIRST_TURN_START + 1) : messageCount;
    } else if (marker > messageCount) {
        const earliestUnreadEnd = Math.max(0, messageCount - (windowSize + step - 1));
        movedMarker = messageCount;
        while (movedMarker > earliestUnreadEnd && !isRead(messages[movedMarker - 1])) movedMarker--;
    }
    if (movedMarker === marker) return marker;
    writeEventBaseProgress(registryKey, { autoSyncStartMarker: movedMarker });
    log.verbose(`[EventBase] AutoSyncMarker moved back from ${marker} to ${movedMarker}: ${isChatShorter ? `the chat ends at its ${messageCount} messages` : 'the message before it changed since it was read'}`);
    return movedMarker;
}

/**
 * Move a collection's auto-sync start marker on to the first message auto-sync reads that no window read holds, when
 * the Auto-sync window gets a new size while auto-sync is on. Its windows of the new size then start after the messages
 * read at the old one, so none is read twice, and no unread one is left before the marker: the turn waiting to settle,
 * one whose window failed, or one written over deleted messages, whose events still show their old places. It never
 * goes back, so the messages Keep up from here skipped stay skipped. With every message from the marker on read, it
 * stays. With no marker, auto-sync reads from the greeting on, and the first unread message is the chat's.
 *
 * @param {string} registryKey - The collection's registry key ("backend:id"), of the chat's collection in use, as the
 *   marker is a message's place in the open chat
 * @param {object} settings - VectFox settings
 * @returns {Promise<void>}
 */
export async function moveAutoSyncMarkerForward(registryKey, settings) {
    // Not loaded, the windows the events show count as unread, and the marker stays.
    await loadEventWindows(registryKey, settings);
    const marker = getAutoSyncMarker(registryKey) ?? 0;
    const readStart = autoSyncReadStart(registryKey);
    const firstUnread = unreadMessagePositions(storyMessages().map(sourceMessageHashes), registryKey).find(place => place >= readStart);
    if (firstUnread === undefined || firstUnread <= marker) return;
    writeEventBaseProgress(registryKey, { autoSyncStartMarker: firstUnread });
    log.verbose(`[EventBase] AutoSyncMarker moved on from ${marker} to ${firstUnread}, the first unread message, for a new Auto-sync window size`);
}

/**
 * The first message auto-sync reads: its start marker, moved back one when the marker falls on a reply, so the turn is
 * read whole. After the greeting a turn starts at every odd message, counted from 0. The greeting, 0, while no marker
 * is stamped, and when auto-sync was turned on with only the greeting there, so the opening scene is always read.
 * @param {string} registryKey - The collection's registry key ("backend:id")
 * @returns {number}
 */
export function autoSyncReadStart(registryKey) {
    const marker = getAutoSyncMarker(registryKey);
    if (typeof marker !== 'number' || marker <= FIRST_TURN_START) return 0;
    return marker % 2 === 0 ? marker - 1 : marker;
}

/**
 * Where auto-sync's turn windows start counting: the place of the first turn it reads (autoSyncReadStart) among
 * windows of the step, so one window starts exactly there whatever window size stamped the marker.
 * @param {string} registryKey - The collection's registry key ("backend:id")
 * @param {number} step - How far apart auto-sync's windows start
 * @returns {number} The message the first turn window starts at, from 1 to step
 */
export function autoSyncTurnWindowsStart(registryKey, step) {
    const firstTurnRead = Math.max(FIRST_TURN_START, autoSyncReadStart(registryKey));
    return FIRST_TURN_START + (firstTurnRead - FIRST_TURN_START) % Math.max(1, step);
}

/**
 * Stamp a collection's auto-sync start marker, which gates the windows auto-sync
 * reads into it, as the auto-sync switch turns it on. The collection is the chat's
 * collection in use, on the current backend (collectionInUse): the marker is a message
 * index into the open chat.
 *
 * Where it goes:
 *   - After the last message an event's window holds, max(source_window_end) + 1, so
 *     auto-sync reads the messages from there on, at its own window size; or to `floor`,
 *     a message's place, when that is further. The switch gives the place its new
 *     messages start at (catchUpBeforeAutoSync), as a window read with no event in it
 *     counts for nothing here, and auto-sync would read the older messages skipped
 *     before such windows.
 *   - With no event, or none that can be listed: to the floor.
 *   - With `floor: 'chatLength'`: to the chat's length whatever the events, as Keep up
 *     from here skips every message unread so far.
 *
 * The chat's length counts its messages as a run does, those with text in story order (storyMessages), the positions
 * its windows and stored events use. Auto-sync's turn windows start at the turn the marker falls in (autoSyncReadStart).
 *
 * @param {string} registryKey - The collection's registry key ("backend:id")
 * @param {object} settings
 * @param {{ floor: 'chatLength'|number }} placement
 * @returns {Promise<number>}  The marker that was stamped.
 */
export async function stampAutoSyncMarker(registryKey, settings, { floor }) {
    if (!registryKey) return 0;
    const chatLength = storyMessages().length;

    // Explicit "from now on" — skip the coverage scan entirely.
    if (floor === 'chatLength') {
        writeEventBaseProgress(registryKey, { autoSyncStartMarker: chatLength });
        log.lifecycle(`[EventBase] AutoSyncMarker stamped (floor=chatLength): collection=${registryKey}, marker=${chatLength}`);
        return chatLength;
    }

    const { collectionId } = parseRegistryKey(registryKey);
    let maxEnd = -1;
    try {
        const { getBackend } = await import('../vector-backend/index.js');
        const backendInstance = await getBackend(settings);
        // Overfetch generously; per-chat EventBase collections are typically
        // O(hundreds to low thousands) of events. listChunks is paged anyway.
        const result = await backendInstance.listChunks(collectionId, settings, { limit: 10000 });
        const items = Array.isArray(result?.items) ? result.items : [];
        for (const it of items) {
            const end = it?.metadata?.source_window_end;
            if (typeof end === 'number' && end > maxEnd) maxEnd = end;
        }
    } catch (err) {
        log.warn(`[EventBase AutoSyncMarker] listChunks failed for ${collectionId} — the marker goes to its floor:`, err?.message || err);
    }

    const marker = Math.max(maxEnd + 1, floor);
    writeEventBaseProgress(registryKey, { autoSyncStartMarker: marker });
    log.lifecycle(`[EventBase] AutoSyncMarker stamped: collection=${registryKey}, marker=${marker} (maxEnd=${maxEnd}, floor=${floor}, chatLength=${chatLength})`);
    return marker;
}

/**
 * The window size a collection is read with (§2.7 of InternalProject/Vectfox/plans/executed/vectfox-multi-collection-per-chat.md):
 * the Vectorize dialog's size at the chat's first read, at New collection or at Start over, which Catch up reads with
 * too. No run changes it afterwards; auto-sync reads at the AutoSync page's own size.
 * @param {string} registryKey - The collection's registry key ("backend:id")
 * @returns {number|undefined}
 */
export function getCollectionWindowSize(registryKey) {
    return readEventBaseProgress(registryKey).windowSize;
}

/**
 * Set the window size a collection is read with: at the chat's first read, by New collection, by Start over, by a run
 * on a collection that keeps none, and on a fork, from the collection the branch's events came from.
 * @param {string} registryKey - The collection's registry key ("backend:id")
 * @param {number} windowSize
 */
export function setCollectionWindowSize(registryKey, windowSize) {
    if (!Number.isFinite(windowSize)) return;
    writeEventBaseProgress(registryKey, { windowSize });
}

// ---------------------------------------------------------------------------
// Re-extraction coordination helpers
// ---------------------------------------------------------------------------
// These two helpers are the single source of truth for:
//   1. "Should the workflow apply its Qdrant-side tip fallback?"  → shouldUseTipFallback()
//   2. "User asked for fresh extraction — prep the chat state"    → prepareForFreshExtraction()
//
// Code that touches these concerns must use these helpers, not inline the logic: a
// caller that clears the local cache while the Qdrant-side tip fallback still fires
// gets a silent "0 events, X skipped" run. If a check needs new behavior, extend the
// helper, don't fork it at a call site.

/**
 * Decide whether `runEventBaseIngestion` performs its Qdrant-side tip-derived
 * fast-forward, and so whether Sync chat and /vf-vectorize count the messages
 * before the tip as read, as the run they ask about does. Pure function — caller
 * passes the current state, gets a yes/no.
 *
 * The fallback fires ONLY when ALL of:
 *   - Caller did NOT explicitly opt out (skipTipFallback === false)
 *   - A collection exists to probe (hasCollection === true)
 *   - The window record holds no window of the collection, read or unfinished (hasWindowRecord === false)
 *
 * The tip is the furthest window stored, so falling back to it marks every window
 * before it extracted. That is right only when the record was lost, as an import
 * without its pointer leaves it. A record that holds windows proves the local cache
 * is alive, so a window it lacks is unread: a summary or an edit changed the first
 * window, or the window failed, and each window is checked against the record instead.
 *
 * The dialogs that request a fresh extraction opt out through skipTipFallback
 * (prepareForFreshExtraction).
 *
 * @param {{ skipTipFallback: boolean, hasCollection: boolean, hasWindowRecord: boolean }} state
 * @returns {boolean}
 */
export function shouldUseTipFallback({ skipTipFallback, hasCollection, hasWindowRecord }) {
    if (skipTipFallback) return false;
    if (!hasCollection) return false;
    if (hasWindowRecord) return false;
    return true;
}

/**
 * UI helper. Prepare a collection for an explicitly user-requested fresh re-extraction.
 *
 * Does TWO things, both required:
 *   1. Clears its extraction caches (the window records + tip)
 *   2. Returns options block to spread into runEventBaseOnOpenChat / runEventBaseIngestion
 *      so the workflow's Qdrant-side tip fallback ALSO skips this run
 *
 * Without step 2 the workflow re-derives the tip from existing Qdrant points and
 * silently fast-forwards past everything — the "0 events, X skipped" surprise.
 * Without step 1 the local fingerprints linger as dead-but-harmless entries.
 *
 * Call this whenever a run promises to read from the Start from message whatever
 * was read before: a chat's first read, Start over (after emptyEventBaseCollection),
 * New collection, and a chat file's Vectorize. If another trigger is ever added,
 * route it through this helper too.
 *
 * @param {string} registryKey - The registry key ("backend:id") of the collection the run reads into
 * @returns {Promise<{ skipTipFallback: true }>}
 */
export async function prepareForFreshExtraction(registryKey) {
    if (!registryKey) return { skipTipFallback: true };
    clearExtractionCaches(registryKey);
    log.verbose(`[EventBase] prepareForFreshExtraction: caches cleared for ${registryKey} (skipTipFallback will be propagated)`);
    return { skipTipFallback: true };
}

// ---------------------------------------------------------------------------
// Window records (which windows a collection has read, and which failed)
// ---------------------------------------------------------------------------

export { windowFingerprint, windowFingerprintsOf };

/**
 * Marks a window as extracted in a collection's pointer, and takes off its unfinished record that window and every
 * failed window whose messages have all been read now, in windows of any size.
 * Stored in the settings, so it survives page reloads without requiring a chat save.
 * @param {number[]} sourceHashes
 * @param {string} registryKey - The collection's registry key ("backend:id")
 */
export function markWindowExtracted(sourceHashes, registryKey) {
    if (!sourceHashes?.length || !registryKey) return;
    const fingerprint = windowFingerprint(sourceHashes);
    const windows = readEventBaseProgress(registryKey).extractedWindows ?? [];
    const extracted = extractedWindowSetOf(windows);
    const readHashes = readMessageHashSetOf(windows);
    if (!extracted.has(fingerprint)) {
        // A new array, which the record then holds: both Sets move to it with the window added.
        const nextWindows = [...windows, fingerprint];
        extracted.add(fingerprint);
        for (const hash of fingerprint.split(',')) readHashes.add(hash);
        _extractedWindowSets.set(nextWindows, extracted);
        _readMessageHashSets.set(nextWindows, readHashes);
        writeEventBaseProgress(registryKey, { extractedWindows: nextWindows });
    }
    const isMessageRead = messageReadCheckOf(registryKey, readHashes);
    _keepUnfinishedWindows(registryKey, recorded => recorded !== fingerprint && !isFingerprintRead(recorded, isMessageRead));
}

/**
 * Puts a window on a collection's unfinished record: its extraction failed, so it must be
 * sent again. The window record cannot say this by itself, because a failed window
 * is merely absent from it, while the windows after it are present, and the quick exit
 * and the tip look only at the furthest window reached.
 *
 * @param {number[]} sourceHashes
 * @param {string} registryKey - The collection's registry key ("backend:id")
 */
export function markWindowUnfinished(sourceHashes, registryKey) {
    if (!registryKey || !sourceHashes?.length) return;
    const unfinished = readEventBaseProgress(registryKey).unfinishedWindows ?? [];
    const fingerprint = windowFingerprint(sourceHashes);
    if (unfinished.includes(fingerprint)) return;
    writeEventBaseProgress(registryKey, { unfinishedWindows: [...unfinished, fingerprint] });
}

/**
 * Whether a window on the unfinished record is one a run at this window size reads: a turn window of the size, or the
 * greeting's, which every run reads. A fingerprint holds one hash per message.
 *
 * @param {string} fingerprint
 * @param {number} windowSize
 * @returns {boolean}
 */
function isWindowOfRun(fingerprint, windowSize) {
    const messageCount = fingerprint.split(',').length;
    return messageCount === windowSize || messageCount === GREETING_WINDOW_SIZE;
}

/**
 * The windows a run at this window size reads (isWindowOfRun) on a collection's unfinished record. A run at another
 * size does not see its turn windows, as its own are different.
 *
 * @param {string} registryKey - The collection's registry key ("backend:id")
 * @param {number} windowSize
 * @returns {Set<string>} window fingerprints
 */
export function getUnfinishedWindowFingerprints(registryKey, windowSize) {
    const unfinished = readEventBaseProgress(registryKey).unfinishedWindows;
    if (!Array.isArray(unfinished)) return new Set();
    return new Set(unfinished.filter(fingerprint => isWindowOfRun(fingerprint, windowSize)));
}

/**
 * Takes the windows a run at this size reads (isWindowOfRun) off the record when the chat has no such window: a message
 * in it was edited or deleted, or it was cut at other messages. Its messages are still unread, so the chat's own
 * windows that hold them go through the run like any window not yet extracted.
 *
 * @param {string} registryKey - The collection's registry key ("backend:id")
 * @param {number} windowSize
 * @param {Set<string>} chatFingerprints - every window fingerprint the chat has now
 */
export function forgetUnfinishedWindowsNotInChat(registryKey, windowSize, chatFingerprints) {
    _keepUnfinishedWindows(registryKey, fingerprint =>
        !isWindowOfRun(fingerprint, windowSize) || chatFingerprints.has(fingerprint));
}

/**
 * @param {string} registryKey - The collection's registry key ("backend:id")
 * @param {(fingerprint: string) => boolean} shouldKeep
 */
function _keepUnfinishedWindows(registryKey, shouldKeep) {
    const unfinished = readEventBaseProgress(registryKey).unfinishedWindows;
    if (!Array.isArray(unfinished)) return;
    const kept = unfinished.filter(shouldKeep);
    if (kept.length === unfinished.length) return;
    writeEventBaseProgress(registryKey, { unfinishedWindows: kept.length > 0 ? kept : undefined });
}

/**
 * Clears a collection's window record and its unfinished record, and forgets the windows its events showed, so its
 * next run reads every window again.
 * @param {string} registryKey - The collection's registry key ("backend:id")
 */
export function clearWindowCache(registryKey) {
    forgetEventWindows(registryKey);
    writeEventBaseProgress(registryKey, { extractedWindows: undefined, isTrimmed: undefined, unfinishedWindows: undefined });
}

/**
 * Drops BOTH "already-extracted" caches of a collection — its window records and its
 * vectorization tip. These are two representations of the same fact ("how far this
 * collection is already extracted"), so they must always be cleared together: clearing
 * one but not the other was the stale-tip bug where re-vectorizing a deleted collection
 * fast-forwarded past every window and extracted 0 events.
 *
 * Use this anywhere a collection's extraction state is invalidated wholesale:
 *   - the backend is found empty but a local cache lingers (eventbase-workflow.js)
 *   - the user hits Vectorize for a fresh start (content-vectorizer.js)
 *
 * Does NOT touch the auto-sync marker — that's a separate concept (where
 * auto-sync should resume), intentionally preserved across these resets.
 *
 * @param {string} registryKey - The collection's registry key ("backend:id")
 */
export function clearExtractionCaches(registryKey) {
    if (!registryKey) return;
    clearWindowCache(registryKey);
    clearVectorizationTip(registryKey);
}

/**
 * Start over's emptying (§2.6 of InternalProject/Vectfox/plans/executed/vectfox-multi-collection-per-chat.md): delete every event
 * a collection holds, and with them the StoryArc links stored on them; only once none is left, forget the windows it
 * read, the windows that failed and how far it read, show again every name StoryArc's Entity tab hides, as those were
 * hidden from the events deleted, and take the window size given. Where auto-sync started stays, as do the collection's
 * ID, name, locks, auto-sync switch and StoryArc merges, which still say which spellings are one entity, and the
 * collection itself, empty, so discovery keeps listing it. Deletes as many events as a listing gives at a time, until
 * none is listed. Once a collection that held events is empty, EventBase's listener hears that it was emptied
 * (announceEventsRemoved).
 *
 * @param {string} registryKey - The collection's registry key ("backend:id")
 * @param {object} settings - VectFox settings
 * @param {{windowSize: number}} reading - The window size the collection is read with from now on
 * @returns {Promise<number>} How many events were deleted
 * @throws {Error} When the backend refuses a delete, or a delete leaves events it was given; the pointer stays as it was
 */
export async function emptyEventBaseCollection(registryKey, settings, { windowSize }) {
    const { collectionId } = parseRegistryKey(registryKey);
    let deletedCount = 0;
    let listed = await getSavedHashes(collectionId, settings);
    while (listed.length) {
        await deleteVectorItems(collectionId, listed, settings);
        const deleted = new Set(listed);
        const next = await getSavedHashes(collectionId, settings);
        const keptCount = next.filter(hash => deleted.has(hash)).length;
        if (keptCount) throw new Error(`${keptCount} of the ${listed.length} events it was asked to delete are still stored`);
        deletedCount += listed.length;
        listed = next;
    }
    clearExtractionCaches(registryKey);
    saveHiddenEntityNames(registryKey, []);
    setCollectionWindowSize(registryKey, windowSize);
    log.lifecycle(`[EventBase] Start over emptied ${registryKey}: ${deletedCount} event(s) deleted, hidden entity names shown again, window size ${windowSize}`);
    if (deletedCount > 0) announceEventsRemoved(collectionId, null);
    return deletedCount;
}

/**
 * Forgets what is held in memory of a collection that was deleted or imported, on any backend, so
 * the next read takes its pointer from its record: deleting the collection deleted its record, and an
 * import wrote the file's pointer into it, or none. index.js hands it to collection-loader's
 * setDeletedOrImportedCollectionCleanup(), so deleteCollection() and importCollection() run it.
 *
 * @param {string} collectionId - the collection's bare ID
 */
export function clearCachesForDeletedOrImportedCollection(collectionId) {
    const isThatCollection = registryKey => parseRegistryKey(registryKey).collectionId === collectionId;
    // Leaving the tip in memory makes the next re-vectorize fast-forward past every window (the tip
    // says "already at message N") and extract 0 events.
    for (const registryKey of [..._vectorizationTipByRegistryKey.keys()]) {
        if (isThatCollection(registryKey)) _vectorizationTipByRegistryKey.delete(registryKey);
    }
    for (const registryKey of [..._tipsCheckedThisPageLoad]) {
        if (isThatCollection(registryKey)) _tipsCheckedThisPageLoad.delete(registryKey);
    }
    // Its event windows: an import's events, or none, show other windows now.
    for (const registryKey of new Set([..._eventWindowsByRegistryKey.keys(), ..._eventWindowLoads.keys()])) {
        if (isThatCollection(registryKey)) forgetEventWindows(registryKey);
    }
}

/**
 * Quick-exit check: returns true if the LAST complete window in the message list
 * (lastChatWindowOf) is already extracted. Avoids building O(n) window objects. True does
 * NOT mean every earlier window succeeded, since a run carries on past a window that
 * failed: check getUnfinishedWindowFingerprints for those.
 *
 * @param {object[]} messages  - Filtered message array (same as passed to runEventBaseIngestion)
 * @param {number}   windowSize
 * @param {number}   step       - windowSize - windowOverlap
 * @param {string}   registryKey - The collection's registry key ("backend:id")
 * @param {Function} hashFn     - (message) => that message's hashes (sourceMessageHashes), or its one hash
 * @param {number}   [turnWindowsStart] - The message the first turn window starts at: auto-sync's from its start
 *   marker (autoSyncTurnWindowsStart), the one after the greeting for every other run
 * @returns {boolean} False too for a chat with no message
 */
export function isLastWindowExtracted(messages, windowSize, step, registryKey, hashFn, turnWindowsStart = undefined) {
    const lastWindow = lastChatWindowOf({ messageCount: messages.length, windowSize, step, turnWindowsStart });
    if (!registryKey || !lastWindow) return false;
    return isWindowAlreadyExtracted(messages.slice(lastWindow.start, lastWindow.end + 1).map(hashFn), registryKey);
}

/**
 * Whether a collection has read a window (no DB query), from its window record and the windows its events show, once
 * loaded (loadEventWindows): the window's fingerprint is on either, or every message in the window is in a window
 * read already, of any size (§2.7 of
 * InternalProject/Vectfox/plans/executed/vectfox-multi-collection-per-chat.md). So a Catch up after auto-sync read at another
 * size reads only the unread messages, and a deleted message or a changed overlap, which move every later window,
 * read nothing again. A message is read under any of its hashes (sourceMessageHashes), so a window read before its
 * messages were hashed by their words alone stays read.
 *
 * @param {Array<number|string|string[]>} messageHashes - Each message's hashes (sourceMessageHashes), or its one hash
 * @param {string} registryKey - The collection's registry key ("backend:id")
 * @returns {boolean}
 */
export function isWindowAlreadyExtracted(messageHashes, registryKey) {
    if (!messageHashes?.length || !registryKey) return false;
    const windows = readEventBaseProgress(registryKey).extractedWindows ?? NO_WINDOWS;
    const extracted = extractedWindowSetOf(windows);
    const eventFingerprints = _eventWindowsByRegistryKey.get(registryKey)?.fingerprints;
    if (windowFingerprintsOf(messageHashes).some(fingerprint => extracted.has(fingerprint) || eventFingerprints?.has(fingerprint))) return true;
    const isMessageRead = messageReadCheckOf(registryKey, readMessageHashSetOf(windows));
    return messageHashes.every(hashes => isMessageKnown(hashes, isMessageRead));
}

/**
 * Which of these messages, by their hashes, a collection has read in no window of any size: none on its record, and
 * none its events show once loaded (loadEventWindows), under any of a message's hashes. A run reads each window that
 * holds one (isWindowAlreadyExtracted), so Sync chat and /vf-vectorize count by it what their run would read.
 *
 * @param {Array<number|string|string[]>} messageHashes - Each message's hashes (sourceMessageHashes), or its one hash
 * @param {string} registryKey - The collection's registry key ("backend:id")
 * @returns {number[]} The unread ones' places in the list given, from 0, in order
 */
export function unreadMessagePositions(messageHashes, registryKey) {
    const isMessageRead = messageReadCheckOf(registryKey);
    return messageHashes.flatMap((hashes, position) => (isMessageKnown(hashes, isMessageRead) ? [] : [position]));
}

/**
 * Whether a collection has read any window: one on its record, or one its events show once loaded.
 *
 * @param {string} registryKey - The collection's registry key ("backend:id")
 * @returns {boolean}
 */
export function hasReadWindows(registryKey) {
    return (readEventBaseProgress(registryKey).extractedWindows?.length ?? 0) > 0
        || (_eventWindowsByRegistryKey.get(registryKey)?.fingerprints.size ?? 0) > 0;
}

/**
 * Every window a collection has read, once each, by fingerprint: its record's, and those its events show once loaded.
 *
 * @param {string} registryKey - The collection's registry key ("backend:id")
 * @returns {string[]}
 */
export function windowsReadOf(registryKey) {
    return everyWindowRead(readEventBaseProgress(registryKey).extractedWindows ?? NO_WINDOWS,
        _eventWindowsByRegistryKey.get(registryKey)?.fingerprints ?? NO_WINDOWS);
}

/**
 * Load the windows a collection's events show (§3.1 of InternalProject/Vectfox/plans/executed/eventbase-window-record.md), once
 * a page load: every event listed, page by page, its window kept in memory, and the record trimmed of the windows the
 * events show (§3.4). Calls during a load share it. A load that cannot read keeps nothing, so the next call reads
 * again; one that began before the collection's windows were forgotten (clearWindowCache, a delete or an import)
 * keeps nothing either.
 *
 * @param {string} registryKey - The collection's registry key ("backend:id")
 * @param {object} settings - VectFox settings
 * @returns {Promise<{isRead: boolean, problem?: string, isWithoutPayload?: boolean}>} isRead false when the listing
 *   failed or stopped short, or, with isWithoutPayload, gave the events' hashes only, which show no window
 */
export async function loadEventWindows(registryKey, settings) {
    if (!registryKey) return { isRead: false, problem: 'no collection is given' };
    if (_eventWindowsByRegistryKey.has(registryKey)) return { isRead: true };
    let load = _eventWindowLoads.get(registryKey);
    if (!load) {
        load = _readEventWindows(registryKey, settings).finally(() => {
            if (_eventWindowLoads.get(registryKey) === load) _eventWindowLoads.delete(registryKey);
        });
        _eventWindowLoads.set(registryKey, load);
    }
    return load;
}

/** loadEventWindows' read: the listing, the windows its events show, and the trim. */
async function _readEventWindows(registryKey, settings) {
    const generation = _eventWindowGenerations.get(registryKey) ?? 0;
    const { collectionId } = parseRegistryKey(registryKey);
    let items;
    try {
        items = await listWholeCollection(collectionId, settings);
    } catch (error) {
        log.warn(`[EventBase] Could not read the events of ${registryKey}, which show the windows it read:`, error);
        return { isRead: false, problem: String(error?.message ?? error) };
    }
    if (!isListingWithPayload(items)) {
        log.verbose(`[EventBase] The events of ${registryKey} came back without their payload, so they show no window`);
        return { isRead: false, problem: 'its events came back without their payload', isWithoutPayload: true };
    }
    if ((_eventWindowGenerations.get(registryKey) ?? 0) !== generation) {
        return { isRead: false, problem: 'its windows were forgotten while its events were read' };
    }
    const eventWindows = eventWindowsOf(items.map(item => item?.metadata ?? {}));
    _eventWindowsByRegistryKey.set(registryKey, eventWindows);
    _trimWindowRecord(registryKey, eventWindows.fingerprints);
    return { isRead: true };
}

/**
 * The trim (§3.4): the record drops each window its events show by fingerprint, worked out against the record as it
 * is now, so a window added while the listing ran stays; once it dropped one, the record is marked trimmed.
 */
function _trimWindowRecord(registryKey, eventFingerprints) {
    const windows = readEventBaseProgress(registryKey).extractedWindows;
    if (!Array.isArray(windows) || windows.length === 0) return;
    const kept = windowsOnlyOnTheRecord(windows, eventFingerprints);
    if (kept.length === windows.length) return;
    writeEventBaseProgress(registryKey, { extractedWindows: kept.length > 0 ? kept : undefined, isTrimmed: true });
    log.verbose(`[EventBase] The record of ${registryKey} keeps ${kept.length} of its ${windows.length} windows: its events show the rest`);
}

/** Forget the windows a collection's events showed, and any load of them under way. */
function forgetEventWindows(registryKey) {
    _eventWindowsByRegistryKey.delete(registryKey);
    _eventWindowLoads.delete(registryKey);
    _eventWindowGenerations.set(registryKey, (_eventWindowGenerations.get(registryKey) ?? 0) + 1);
}

/**
 * Keep read the windows of events removed while their windows stay read (§3.5): the Database Browser's delete and
 * compaction's repeats. Each removed event's window goes on its collection's record, so the next Catch up does not
 * write its events again; a later trim drops any window another event still shows. A point that is no EventBase event
 * carries no window and adds none.
 *
 * @param {string} collectionId - The collection's bare ID
 * @param {object[]} events - The removed points' payloads
 * @param {object} settings - VectFox settings
 */
export function keepWindowsOfRemovedEvents(collectionId, events, settings) {
    const { fingerprints } = eventWindowsOf(events);
    if (fingerprints.size === 0) return;
    const registryKey = buildRegistryKey(collectionId, settings);
    for (const fingerprint of fingerprints) markWindowExtracted(fingerprint.split(','), registryKey);
    log.verbose(`[EventBase] ${fingerprints.size} window(s) of the events removed from ${registryKey} stay read, on its record`);
}

/**
 * Every EventBase collection registered for the given chat UUID, on every backend and of every account: each whose ID
 * holds it, as parseCollectionId reads it, so the chat's later collections are found beside its first. Never an
 * archive. Which of them the chat uses is collectionInUse's answer (eventbase-chat-collections.js), the one route every
 * reader and writer of a chat's events asks; this list is what that route, and the lock function unlocking the chat's
 * others, read.
 *
 * The registry, not `buildEventBaseCollectionId`, is the source of truth for which collection holds a chat's data: the
 * ID embeds a sanitized form of `name1`/`name2`, whose sanitization has changed over time.
 *
 * @param {string} uuid Chat UUID
 * @returns {{ registryKey: string, collectionId: string, backend: string|null }[]} In registry order, a legacy ID's backend null
 */
export function findEventBaseCollectionsForChat(uuid) {
    if (!uuid) return [];
    const matches = [];
    for (const registryKey of getCollectionRegistry()) {
        const { backend, collectionId } = parseRegistryKey(registryKey);
        if (!collectionId?.startsWith(COLLECTION_PREFIXES.VECTFOX_EVENTBASE)) continue;
        if (parseCollectionId(collectionId).chatUUID !== uuid) continue;
        matches.push({ registryKey, collectionId, backend });
    }
    return matches;
}

/**
 * Turn auto-sync off for a collection, the one in use whose run failed on a model the provider no longer knows, so it
 * stops failing on every message. The user turns it on again after fixing the model. Dispatches
 * `vectfox:collections-updated` so the AutoSync page's switch follows.
 *
 * @param {string} registryKey - The collection's registry key ("backend:id")
 */
export function pauseCollectionAutoSync(registryKey) {
    if (!registryKey) return;
    setCollectionAutoSync(registryKey, false);
    globalThis.document?.dispatchEvent(new CustomEvent('vectfox:collections-updated'));
}

// ---------------------------------------------------------------------------
// Phase 1.5 — one-time index backfill
// ---------------------------------------------------------------------------

/**
 * Ensure the 6 Phase-1.5 EventBase payload indexes exist on all registered
 * EventBase collections. Called once per page load from index.js; skipped after
 * the first successful run via the `eventbase_indexes_v1_backfilled` flag.
 *
 * Non-blocking — errors are caught and logged, toastr shown, never bubbles up.
 *
 * @param {object} settings - VectFox settings
 * @returns {Promise<void>}
 */
export async function ensureEventBaseIndexes(settings) {
    if (settings?.vector_backend !== 'qdrant') return;
    if (extension_settings?.vectfox?.eventbase_indexes_v1_backfilled) return;

    // Collect all EventBase + ArchiveEvent Qdrant collections from the registry, by the Qdrant collection that holds
    // their points: with "One shared collection" on, every one of them is vectfox_main, indexed once.
    const qdrantCollections = [];
    for (const registryKey of getCollectionRegistry()) {
        const parsed = parseRegistryKey(registryKey);
        if (parsed.backend !== 'qdrant') continue;
        const colId = parsed.collectionId;
        if (!colId) continue;
        if (
            colId.startsWith(COLLECTION_PREFIXES.VECTFOX_EVENTBASE) ||
            colId.startsWith(COLLECTION_PREFIXES.VECTFOX_ARCHIVE_EVENT)
        ) {
            const { collectionId: physical } = qdrantTarget(colId, settings);
            if (!qdrantCollections.includes(physical)) qdrantCollections.push(physical);
        }
    }

    if (qdrantCollections.length === 0) {
        // No EventBase collections yet — mark done so we don't re-check every load.
        if (extension_settings?.vectfox) {
            extension_settings.vectfox.eventbase_indexes_v1_backfilled = true;
            saveSettingsDebounced();
        }
        return;
    }

    // Show a non-blocking start toast only when there is actually work to do.
    if (typeof toastr !== 'undefined') {
        toastr.info(
            `VectFox: upgrading EventBase index (one-time, ~${Math.ceil(qdrantCollections.length * 5)}s)…`,
            'VectFox',
            { timeOut: 8000 },
        );
    }

    const errors = [];
    for (const collectionId of qdrantCollections) {
        try {
            const resp = await fetch('/api/plugins/similharity/chunks/ensure-eventbase-indexes', {
                method: 'POST',
                headers: getRequestHeaders(),
                body: JSON.stringify({ collectionId }),
            });
            if (!resp.ok) {
                const msg = await readErrorBody(resp, resp.statusText);
                errors.push(`${collectionId}: ${msg}`);
            }
        } catch (err) {
            errors.push(`${collectionId}: ${err?.message || err}`);
        }
    }

    if (errors.length === 0) {
        if (extension_settings?.vectfox) {
            extension_settings.vectfox.eventbase_indexes_v1_backfilled = true;
            saveSettingsDebounced();
        }
        if (typeof toastr !== 'undefined') {
            toastr.success(
                `VectFox: EventBase index upgrade complete (${qdrantCollections.length} collection(s)).`,
                'VectFox',
                { timeOut: 5000 },
            );
        }
    } else {
        log.warn('[VectFox] EventBase index backfill errors:', errors);
        if (typeof toastr !== 'undefined') {
            toastr.warning(
                `VectFox: EventBase index upgrade failed for ${errors.length} collection(s) — see console. Searches may run slower.`,
                'VectFox',
                { timeOut: 10000 },
            );
        }
    }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * The point ID an event is stored under, from its event_id: two-seed djb2 packed into
 * a 53-bit-safe integer. An event read again and an event edited in the Chunk Visualizer keep it, so either replaces
 * the stored event in place. Qdrant accepts uint64 point IDs, but JS only
 * round-trips uint53 without loss, so the value stays at or below
 * MAX_SAFE_INTEGER (2^53 - 1) and survives JSON.stringify / parseInt on every
 * hop.
 *
 * Qdrant treats a same-ID upsert as an overwrite, so a collision silently
 * destroys one event. At 53 bits the expected first collision comes near 134M
 * points (2^27), against ~93k for a 32-bit hash. Two checks surface any loss:
 * the per-batch uniqueness assertion in insertEvents() and the end-of-run count
 * check in runEventBaseIngestion (eventbase-workflow.js).
 *
 * @param {string} id
 * @returns {number}
 */
export function eventPointHash(id) {
    let h1 = 5381;
    let h2 = 0xABCDEF;
    for (let i = 0; i < id.length; i++) {
        const c = id.charCodeAt(i);
        h1 = ((h1 << 5) + h1) ^ c;
        h2 = ((h2 << 5) + h2) ^ c ^ (c << 16);
        h1 >>>= 0;
        h2 >>>= 0;
    }
    // Pack: high 21 bits of h2 + low 32 bits of h1 = 53 bits total.
    // (2^21 - 1) << 32 + (2^32 - 1) = 2^53 - 1 = Number.MAX_SAFE_INTEGER.
    return (h2 >>> 11) * 4294967296 + h1;
}
