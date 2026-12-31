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
 * It is this chat's when each of those messages is, by its hash, the one at the same place here. So a message edited
 * in the middle leaves out its own window alone, and nothing of another story gets in. A chat's message is known under
 * any of its hashes (sourceMessageHashes), so events read before messages were hashed by their words alone match too.
 *
 * Every chat with a character starts with the same greeting, so a match counts as the same story only once a window
 * holding a message of the user's matches.
 * ============================================================================
 */

import { isMessageKnown, sourceMessageHashes } from './eventbase-message-hash.js';
import { eventWindowsOf, windowFingerprintsOf, windowsOnlyOnTheRecord } from './eventbase-window-record-core.js';

const hashesOfWindow = fingerprint => String(fingerprint).split(',');

/** Whether any of the hashes is one of a message the user wrote in the chat. */
function userMessageCheckOf(messages, messageHashes) {
    const userHashes = new Set(messageHashes.filter((_hashes, place) => messages[place].is_user).flat());
    return hashes => hashes.some(hash => userHashes.has(String(hash)));
}

/** Whether an event is this chat's: each message of its window is the one at the same place here. */
function isEventOfChat(event, messageHashes) {
    const { source_window_start: start, source_window_end: end, source_message_hashes: hashes } = event ?? {};
    if (!Number.isInteger(start) || !Array.isArray(hashes) || !hashes.length || hashes.length !== end - start + 1) return false;
    return hashes.every((hash, index) => isMessageKnown(messageHashes[start + index] ?? [], known => known === String(hash)));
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
 * nothing found, those that are this chat's. A window whose events do not match counts as unread, also when its
 * messages stand elsewhere in this chat, as after one was deleted before them: its events are not copied, so its
 * messages must stay readable.
 *
 * @param {{events: object[], recordWindows: string[]}} collection - Its stored events, as their payloads, and its
 *   record's windows (extractedWindows)
 * @param {object[]} messages - This chat's messages, in story order (storyMessages)
 * @returns {{matchedEvents: object[], isSameStory: boolean, windows: string[], tip: number, olderUnreadCount: number,
 *   newerUnreadCount: number}} isSameStory: an event that matches holds a message of the user's; windows: the
 *   fingerprints a copy counts as read; tip: one past the last message a matching event holds; the messages a copy
 *   leaves unread before the tip and from it on
 */
export function matchCollectionToChat({ events, recordWindows }, messages) {
    const messageHashes = messages.map(sourceMessageHashes);
    const matchedEvents = events.filter(event => isEventOfChat(event, messageHashes));
    const holdsUserMessage = userMessageCheckOf(messages, messageHashes);
    const windowsWithoutEvent = windowsOnlyOnTheRecord(recordWindows, eventWindowsOf(events).fingerprints);
    const windows = [...eventWindowsOf(matchedEvents).fingerprints, ...windowsOfChat(windowsWithoutEvent, messageHashes)];
    const tip = matchedEvents.reduce((furthest, event) => Math.max(furthest, event.source_window_end + 1), 0);
    const readHashes = new Set(windows.flatMap(hashesOfWindow));
    const unreadPlaces = messageHashes.flatMap((hashes, place) => (isMessageKnown(hashes, hash => readHashes.has(hash)) ? [] : [place]));
    const olderUnreadCount = unreadPlaces.filter(place => place < tip).length;
    return {
        matchedEvents,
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
 * this chat.
 *
 * @param {{ metadata?: object }} chunk
 * @param {string} chatUUID
 * @returns {object}
 */
export function toChunkOfChat(chunk, chatUUID) {
    return { ...chunk, metadata: { ...chunk.metadata, chat_uuid: chatUUID } };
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
