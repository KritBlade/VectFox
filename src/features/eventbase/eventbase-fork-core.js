/**
 * ============================================================================
 * EVENTBASE FORK — pure logic
 * ============================================================================
 * Which events of another chat's collection are this chat's too, so they can be copied into a collection of its own:
 * for a branch or a checkpoint, which starts as a copy of its parent's messages, and for a collection of another chat
 * the user locked to this chat, as an imported chat's.
 *
 * One rule for both (matchCollectionToChat), event by event: every event keeps its window's place in the chat it was
 * read from (`source_window_start`, `source_window_end`) and the hash of each message there (`source_message_hashes`).
 * It is this chat's when messages with those hashes stand here in the same order, one after the other, at whatever
 * place (placesOfEvents), and its copy takes that place's numbers (toChunkOfChat). So a message edited, deleted or
 * added in the middle leaves out its own window alone, and nothing of another story gets in. A chat's message is known
 * under any of its hashes (sourceMessageHashes), so events read before messages were hashed by their words alone match
 * too.
 *
 * Every chat with a character starts with the same greeting, so a match counts as the same story only once a window
 * holding a message of the user's matches.
 * ============================================================================
 */

import { isMessageKnown, sourceMessageHashes } from './eventbase-message-hash.js';
import { packTimelineSortKey } from './eventbase-schema.js';
import { eventWindowsOf, windowFingerprintsOf, windowsOnlyOnTheRecord } from './eventbase-window-record-core.js';

const hashesOfWindow = fingerprint => String(fingerprint).split(',');

/** Whether any of the hashes is one of a message the user wrote in the chat. */
function userMessageCheckOf(messages, messageHashes) {
    const userHashes = new Set(messageHashes.filter((_hashes, place) => messages[place].is_user).flat());
    return hashes => hashes.some(hash => userHashes.has(String(hash)));
}

/** Whether an event's payload names its window whole: its place, and one hash for each of its messages. */
function hasWholeWindow(event) {
    const { source_window_start: start, source_window_end: end, source_message_hashes: hashes } = event ?? {};
    return Number.isInteger(start) && Array.isArray(hashes) && hashes.length > 0 && hashes.length === end - start + 1;
}

/**
 * Where each event's window stands in this chat, by its first message's place here. An event whose messages do not
 * stand here together is not in it.
 *
 * A window of several messages that stand together at one place here, and that no other window of the collection
 * repeats, is there. Any other, as one of the greeting alone or one whose words the story repeats, is where the nearest
 * such window before it moved to, else the nearest after it, else at its own place, when its messages stand there. With
 * none of these its place is not certain, and it is left out.
 *
 * @param {object[]} events - Stored events, as their payloads
 * @param {string[][]} messageHashes - Each message's hashes (sourceMessageHashes), in story order
 * @returns {Map<object, number>}
 */
function placesOfEvents(events, messageHashes) {
    const placesByHash = new Map();
    messageHashes.forEach((hashes, place) => {
        for (const hash of hashes) {
            if (!placesByHash.has(hash)) placesByHash.set(hash, []);
            placesByHash.get(hash).push(place);
        }
    });
    const placesOfRun = hashes => (placesByHash.get(hashes[0]) ?? [])
        .filter(place => hashes.every((hash, index) => isMessageKnown(messageHashes[place + index] ?? [], known => known === hash)));

    const wholeEvents = events.filter(hasWholeWindow);
    const runOf = event => event.source_message_hashes.join(',');
    const windowsByRun = new Map();
    for (const event of wholeEvents) {
        const run = runOf(event);
        if (!windowsByRun.has(run)) {
            const hashes = event.source_message_hashes.map(String);
            windowsByRun.set(run, { places: placesOfRun(hashes), starts: new Set(), messageCount: hashes.length });
        }
        windowsByRun.get(run).starts.add(event.source_window_start);
    }
    const isCertain = ({ places, starts, messageCount }) => messageCount > 1 && places.length === 1 && starts.size === 1;
    const certainWindows = [...windowsByRun.values()].filter(isCertain)
        .map(({ places: [place], starts: [start] }) => ({ start, shift: place - start }))
        .sort((one, other) => one.start - other.start);

    const placeByEvent = new Map();
    for (const event of wholeEvents) {
        const window = windowsByRun.get(runOf(event));
        const start = event.source_window_start;
        const possiblePlaces = isCertain(window) ? window.places : [
            certainWindows.findLast(certain => certain.start <= start),
            certainWindows.find(certain => certain.start >= start),
            { shift: 0 },
        ].filter(Boolean).map(({ shift }) => start + shift);
        const place = possiblePlaces.find(possible => window.places.includes(possible));
        if (place !== undefined) placeByEvent.set(event, place);
    }
    return placeByEvent;
}

/**
 * The windows, by their fingerprints, that are this chat's: messages standing one after the other here have it. A
 * fingerprint keeps no place.
 */
function windowsOfChat(windowFingerprints, messageHashes) {
    const sizes = new Set(windowFingerprints.map(fingerprint => hashesOfWindow(fingerprint).length));
    const chatFingerprints = new Set();
    for (const size of sizes) {
        for (let start = 0; start + size <= messageHashes.length; start++) {
            for (const fingerprint of windowFingerprintsOf(messageHashes.slice(start, start + size))) chatFingerprints.add(fingerprint);
        }
    }
    return windowFingerprints.filter(fingerprint => chatFingerprints.has(fingerprint));
}

/**
 * What of a collection is this chat's, event by event, and how far a copy of it would reach here.
 *
 * The windows a copy counts as read are those of the events that match and, of the windows the collection read with
 * nothing found, those that are this chat's. A window whose events do not match counts as unread, whatever the record
 * says of it: its events are not copied, so its messages must stay readable.
 *
 * @param {{events: object[], recordWindows: string[]}} collection - Its stored events, as their payloads, and its
 *   record's windows (extractedWindows)
 * @param {object[]} messages - This chat's messages, in story order (storyMessages)
 * @returns {{placeByEvent: Map<object, number>, movedEventCount: number, isSameStory: boolean, windows: string[],
 *   tip: number, olderUnreadCount: number, newerUnreadCount: number}} placeByEvent: the events that match, each with the
 *   place here of its window's first message; movedEventCount: those at another place than in the chat they were read
 *   from; isSameStory: an event that matches holds a message of the user's; windows: the fingerprints a copy counts as
 *   read; tip: one past the last message a matching event holds here; the messages a copy leaves unread before the tip
 *   and from it on
 */
export function matchCollectionToChat({ events, recordWindows }, messages) {
    const messageHashes = messages.map(sourceMessageHashes);
    const placeByEvent = placesOfEvents(events, messageHashes);
    const matchedEvents = [...placeByEvent.keys()];
    const holdsUserMessage = userMessageCheckOf(messages, messageHashes);
    const windowsWithoutEvent = windowsOnlyOnTheRecord(recordWindows, eventWindowsOf(events).fingerprints);
    const windows = [...eventWindowsOf(matchedEvents).fingerprints, ...windowsOfChat(windowsWithoutEvent, messageHashes)];
    const tip = matchedEvents.reduce((furthest, event) => Math.max(furthest, placeByEvent.get(event) + event.source_message_hashes.length), 0);
    const readHashes = new Set(windows.flatMap(hashesOfWindow));
    const unreadPlaces = messageHashes.flatMap((hashes, place) => (isMessageKnown(hashes, hash => readHashes.has(hash)) ? [] : [place]));
    const olderUnreadCount = unreadPlaces.filter(place => place < tip).length;
    return {
        placeByEvent,
        movedEventCount: matchedEvents.filter(event => placeByEvent.get(event) !== event.source_window_start).length,
        isSameStory: matchedEvents.some(event => holdsUserMessage(event.source_message_hashes)),
        windows,
        tip,
        olderUnreadCount,
        newerUnreadCount: unreadPlaces.length - olderUnreadCount,
    };
}

/**
 * Whether windows a collection read hold this chat's story, by their fingerprints alone: one of them is this chat's and
 * holds a message of the user's.
 *
 * @param {string[]} windowFingerprints
 * @param {object[]} messages - This chat's messages, in story order (storyMessages)
 * @returns {boolean}
 */
export function hasWindowsOfStory(windowFingerprints, messages) {
    const messageHashes = messages.map(sourceMessageHashes);
    const holdsUserMessage = userMessageCheckOf(messages, messageHashes);
    return windowsOfChat(windowFingerprints, messageHashes).some(fingerprint => holdsUserMessage(hashesOfWindow(fingerprint)));
}

/**
 * The copy of an event stored in this chat's collection: the same point (hash, text, vector) with `chat_uuid` set to
 * this chat and, when its window stands at another place here, every message number it holds set to that place's, as
 * the extractor and insertEvents write them.
 *
 * @param {{ index?: number, metadata: object }} chunk - An event that matches this chat (matchCollectionToChat)
 * @param {{ chatUUID: string, place: number }} here - place: of its window's first message here (placeByEvent)
 * @returns {object}
 */
export function toChunkOfChat(chunk, { chatUUID, place }) {
    const metadata = { ...chunk.metadata, chat_uuid: chatUUID };
    if (place === metadata.source_window_start) return { ...chunk, metadata };
    const end = place + metadata.source_message_hashes.length - 1;
    return {
        ...chunk,
        index: end,
        metadata: {
            ...metadata,
            index: end,
            source_window_start: place,
            source_window_end: end,
            source_message_ids: metadata.source_message_hashes.map((_hash, index) => place + index),
            timeline_sort_key: packTimelineSortKey(place, metadata.window_event_order),
        },
    };
}

/**
 * First chunk embedded with a different provider or model than the current
 * settings, or null. Fields absent from a chunk's payload are not compared.
 *
 * @param {Array<{ metadata?: object }>} chunks
 * @param {{ source?: string, model?: string }} current
 * @returns {{ embeddingSource?: string, embeddingModel?: string } | null}
 */
export function findEmbeddingMismatch(chunks, { source, model }) {
    for (const chunk of chunks) {
        const { embeddingSource, embeddingModel } = chunk.metadata || {};
        const isSourceDifferent = Boolean(embeddingSource && source && embeddingSource !== source);
        const isModelDifferent = Boolean(embeddingModel && model && embeddingModel !== model);
        if (isSourceDifferent || isModelDifferent) return { embeddingSource, embeddingModel };
    }
    return null;
}

/**
 * The auto-sync switch's question before events are copied: which collection they come from, how many of them match this
 * chat, what a copy leaves unread, and what else the user can do.
 *
 * @param {import('./eventbase-fork.js').EventBaseForkSource} source
 * @returns {{lines: object[], choices: {text: string, value: 'copy'|'other'}[]}} choicePopup's lines and choices
 */
export function copyEventsQuestionOf({ name, isParentChats, isLockedHere, hasOwnCollections, eventCount, matchedEventCount, olderUnreadCount, newerUnreadCount }) {
    return {
        lines: [
            ...(isParentChats
                ? [{ icon: 'fa-code-branch', text: 'This chat is a branch or checkpoint.' }, { text: "The parent chat's collection:", name }]
                : [{ icon: 'fa-lock', text: 'Locked to this chat, but made from another one:', name }]),
            { text: 'Events in it that match this chat, message by message:', name: `${matchedEventCount} of ${eventCount}` },
            { text: "Copy events puts them into a collection of this chat's own, which auto-sync then adds to, with no model calls and no embedding. The original keeps all its events." },
            ...(newerUnreadCount > 0 ? [{ text: 'New messages after them, still to read:', name: String(newerUnreadCount) }] : []),
            ...(olderUnreadCount > 0 ? [
                { text: 'Older messages no copied event covers:', name: String(olderUnreadCount) },
                { text: 'Auto-sync skips those. Sync chat on the Action page reads them.' },
            ] : []),
            ...(isLockedHere ? [{ text: 'The original is unlocked from this chat, so a reply never reads an event twice.' }] : []),
            { text: hasOwnCollections
                ? 'Use another collection lets you choose one this chat already has.'
                : "Vectorize from scratch reads this chat's whole history again." },
        ],
        choices: [
            { text: 'Copy events', value: 'copy' },
            { text: hasOwnCollections ? 'Use another collection' : 'Vectorize from scratch', value: 'other' },
        ],
    };
}
