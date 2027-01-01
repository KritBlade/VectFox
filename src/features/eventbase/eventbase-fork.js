/**
 * ============================================================================
 * EVENTBASE FORK
 * ============================================================================
 * Gives a chat its own EventBase collection by copying the events another chat's collection holds of the same messages:
 * a branch's or a checkpoint's from its parent chat, or those of another chat's collection the user locked to this
 * chat, which replies read and nothing here may write. The stored vectors are copied too, so there is no LLM
 * extraction and no re-embedding. Auto-sync then extracts only the messages after the last one copied.
 *
 * Offered from the auto-sync switch while the chat has no collection of its own in use (settings-panel.js). Which
 * events are this chat's, and the question's words, are eventbase-fork-core.js's.
 * ============================================================================
 */

import { getCurrentChatId } from '../../sillytavern/chat.js';
import { storyMessages } from '../../shared/chat-messages.js';
import { getChatUUID, buildRegistryKey, getRegistryBackend, parseRegistryKey } from '../../shared/collection-ids.js';
import {
    collectionNameOf,
    deleteCollection,
    getCollectionListing,
    getCollectionMeta,
    registerCollection,
    isCollectionActiveHere,
    removeCollectionLock,
    setCollectionMeta,
    storyArcListsIn,
    fetchPortableChunks,
    insertChunksWithVectors,
} from '../collections/index.js';
import { getModelFromSettings } from '../embedding/index.js';
import {
    NOT_IN_USE_REASON, branchParentChatId, collectionInUse, isOtherChatsCollection, nextChatCollection, resolveEventBaseRunTarget,
    sharedCollectionsLockedHere, useChatCollection,
} from './eventbase-chat-collections.js';
import {
    loadEventWindows, markWindowExtracted, readEventBaseProgress, readStoredEvents, setVectorizationTip, getCollectionWindowSize,
    setCollectionWindowSize, windowsReadOf,
} from './eventbase-store.js';
import { findEmbeddingMismatch, hasWindowsOfStory, matchCollectionToChat, toChunkOfChat } from './eventbase-fork-core.js';
import { progressTracker } from '../../shared/progress-tracker.js';
import { log } from '../../sillytavern/log.js';

/**
 * @typedef {object} EventBaseForkSource
 * @property {string} chatId - The chat the events are copied for
 * @property {string} collectionId - The collection they are copied from (bare ID)
 * @property {string} registryKey - Same collection, "backend:id" form
 * @property {string} name - Same collection, by its name
 * @property {boolean} isParentChats - It is in use in the chat this one was branched from
 * @property {boolean} isLockedHere - It is locked to this chat, which a copy undoes
 * @property {boolean} hasOwnCollections - This chat has collections of its own, none in use
 * @property {number} eventCount - Events it holds
 * @property {number} matchedEventCount - Those that are this chat's, which a copy takes
 * @property {number} olderUnreadCount - Messages of this chat before the last one copied that a copy leaves unread
 * @property {number} newerUnreadCount - Messages of this chat after it
 */

/** The windows a collection's record holds. */
const recordWindowsOf = registryKey => readEventBaseProgress(registryKey).extractedWindows ?? [];

/**
 * Find the collection of another chat whose events this chat can copy, while it has none of its own in use: of those
 * the user locked to this chat, and, for a branch or a checkpoint with no collection of its own (branchParentChatId),
 * the current persona's in use in its parent chat, the one with the most events that are this chat's too
 * (matchCollectionToChat). All on the current backend, each one's events listed once, without their vectors.
 *
 * With several of its own collections locked to it, the chat has one of those to choose, so nothing is looked for. A
 * branch's history held only by collections neither in use in its parent chat nor locked here is never copied, and
 * `problem` says so.
 *
 * @param {object} settings - extension_settings.vectfox
 * @returns {Promise<{source: EventBaseForkSource|null, problem: string|null}>} source null when nothing can be copied;
 *   problem: why, when another chat's collection holds a branch's messages but may not be copied from
 * @throws {Error} When nothing that could be read matches and a collection could not be read, so a chat whose events
 *   are there is never sent to read them all again
 */
export async function findEventBaseForkSource(settings) {
    const nothing = { source: null, problem: null };
    const chatUUID = getChatUUID();
    const chatId = getCurrentChatId();
    if (!chatUUID || !chatId) return nothing;
    const inUse = collectionInUse(settings, { chatUUID, chatId });
    if (inUse.collection || inUse.reason === NOT_IN_USE_REASON.SEVERAL_IN_USE) return nothing;
    const hasOwnCollections = inUse.collections.length > 0;

    const messages = storyMessages();
    const backend = getRegistryBackend(settings?.vector_backend);
    const lockedHere = sharedCollectionsLockedHere({ chatUUID, chatId }).otherChats
        .filter(({ registryKey }) => [backend, null, undefined].includes(parseRegistryKey(registryKey).backend))
        .map(({ collectionId }) => ({ collectionId, registryKey: buildRegistryKey(collectionId, backend) }));
    const isLockedHere = registryKey => lockedHere.some(collection => collection.registryKey === registryKey);

    const parentChatId = hasOwnCollections ? null : branchParentChatId();
    const otherChats = parentChatId
        ? getCollectionListing(settings)
            .filter(entry => entry.isOwn && entry.backend === backend && isOtherChatsCollection(entry.collectionId, chatUUID))
            .map(({ collectionId, registryKey }) => ({ collectionId, registryKey }))
        : [];
    const isInUseInParentChat = ({ registryKey }) => isCollectionActiveHere(registryKey, { chatId: parentChatId });
    const parentChats = otherChats.filter(isInUseInParentChat);
    const candidates = [
        ...parentChats.map(collection => ({ ...collection, isParentChats: true })),
        ...lockedHere.filter(({ registryKey }) => !parentChats.some(collection => collection.registryKey === registryKey))
            .map(collection => ({ ...collection, isParentChats: false })),
    ];

    let best = null;
    let unread = null;
    for (const candidate of candidates) {
        const { collectionId, registryKey } = candidate;
        let events;
        try {
            events = await readStoredEvents(collectionId, settings);
        } catch (error) {
            log.warn(`[EventBase][fork] ${collectionId}: its events could not be read, so it is not compared with this chat:`, error);
            unread ??= { name: collectionNameOf(registryKey), error };
            continue;
        }
        const match = matchCollectionToChat({ events, recordWindows: recordWindowsOf(registryKey) }, messages);
        const matchedEventCount = match.placeByEvent.size;
        log.verbose(`[EventBase][fork] ${collectionId}: ${matchedEventCount} of ${events.length} event(s) match this chat's ${messages.length} messages, ${match.movedEventCount} at another place${match.isSameStory ? '' : ', none holding a message of the user\'s'}`);
        if (!match.isSameStory || matchedEventCount <= (best?.matchedEventCount ?? 0)) continue;
        best = {
            ...candidate,
            chatId,
            name: collectionNameOf(registryKey),
            isLockedHere: isLockedHere(registryKey),
            hasOwnCollections,
            eventCount: events.length,
            matchedEventCount,
            olderUnreadCount: match.olderUnreadCount,
            newerUnreadCount: match.newerUnreadCount,
        };
    }
    if (best) {
        log.lifecycle(`[EventBase][fork] source: ${best.collectionId}, ${best.matchedEventCount} of ${best.eventCount} event(s) match`);
        return { source: best, problem: null };
    }
    if (unread) {
        throw new Error(`The events of "${unread.name}" could not be read, so VectFox can't tell whether they match this chat: ${unread.error?.message ?? unread.error}`, { cause: unread.error });
    }

    log.lifecycle(`[EventBase][fork] no source for chat ${chatUUID} (${candidates.length} collection(s) on ${backend} compared)`);
    // Other collections may hold a branch's history while none is in use in its parent chat: not copied, but said.
    for (const { collectionId, registryKey } of otherChats) {
        if (candidates.some(candidate => candidate.registryKey === registryKey)) continue;
        const eventWindows = await loadEventWindows(registryKey, settings);
        if (!eventWindows.isRead) log.warn(`[EventBase][fork] ${collectionId}: its events could not be read (${eventWindows.problem}), so only its record's windows are compared`);
        if (!hasWindowsOfStory(windowsReadOf(registryKey), messages)) continue;
        return {
            source: null,
            problem: `"${collectionNameOf(registryKey)}" holds messages of this branch, but it isn't in use in the parent chat, so nothing is copied. `
                + 'Open the parent chat and choose it in Collection in use here, on the AutoSync page, or lock it to this chat in the '
                + 'Database Browser. Then turn auto-sync on here again.',
        };
    }
    return nothing;
}

/**
 * Copy the source's events that are this chat's too into a collection of this chat's own: its first, or its next while
 * it has some already. Then put that collection in use here, the source unlocked here, and set its pointer from what
 * was copied: the windows read, the tip after the last message an event holds, and the source collection's window size,
 * so auto-sync goes on from there. An event whose messages stand at another place here takes that place's numbers. What
 * the source's Entity tab was told of its names goes with the events. The source keeps its events and its other locks.
 *
 * Which events are copied is worked out again from the events as they are read with their vectors. Shows the progress
 * panel and can be stopped from it. On failure or stop during the copy, the partly written collection is deleted.
 *
 * @param {object} settings - extension_settings.vectfox
 * @param {EventBaseForkSource} source - From findEventBaseForkSource
 * @returns {Promise<{ collectionId: string, registryKey: string, eventCount: number, tip: number }>}
 * @throws {Error} When another chat is open, a collection is in use here by now, nothing can be copied, vectors are
 *   missing, the embedding model differs, the backend write fails, or the user stops it (AbortError).
 */
export async function forkEventBaseFromSource(settings, source) {
    const chatUUID = getChatUUID();
    const chatId = getCurrentChatId();
    if (!chatUUID || chatId !== source.chatId) throw new Error('Another chat is open now, so nothing was copied');
    const inUse = collectionInUse(settings, { chatUUID, chatId });
    if (inUse.collection) throw new Error(`"${inUse.collection.name}" is in use in this chat by now, so nothing was copied`);
    const target = inUse.collections.length ? nextChatCollection(settings) : resolveEventBaseRunTarget(settings, chatUUID);
    // The chat as it is now: another one may be opened while the copy runs.
    const messages = storyMessages();

    const abortController = new AbortController();
    const throwIfStopped = () => {
        if (abortController.signal.aborted) {
            throw Object.assign(new Error('Copy stopped by user'), { name: 'AbortError' });
        }
    };
    progressTracker.show('Copying events', 3, 'Steps', { unitLabel: 'Events' });
    progressTracker.updateCurrentItem(source.name);
    progressTracker.setCancelHandler(() => abortController.abort('user-stop'));

    let isCopyInProgress = false;
    try {
        progressTracker.updateProgress(1, 'Reading the events...');
        const sourceChunks = await fetchPortableChunks(source.collectionId, settings);
        const { placeByEvent, movedEventCount, windows, tip } = matchCollectionToChat({
            events: sourceChunks.map(chunk => chunk.metadata),
            recordWindows: recordWindowsOf(source.registryKey),
        }, messages);
        const copiedChunks = sourceChunks.filter(chunk => placeByEvent.has(chunk.metadata))
            .map(chunk => toChunkOfChat(chunk, { chatUUID, place: placeByEvent.get(chunk.metadata) }));
        if (copiedChunks.length === 0) {
            throw new Error(`"${source.name}" has no events that match this chat any more`);
        }
        const missingVectorCount = copiedChunks.filter(c => !Array.isArray(c.vector) || c.vector.length === 0).length;
        if (missingVectorCount > 0) {
            throw new Error(`${missingVectorCount} of ${copiedChunks.length} events came back without vectors — cannot copy them without re-embedding`);
        }
        const embeddingMismatch = findEmbeddingMismatch(copiedChunks, {
            source: settings.embedding_provider,
            model: getModelFromSettings(settings),
        });
        if (embeddingMismatch) {
            throw new Error(`The events were embedded with ${embeddingMismatch.embeddingSource || '?'} / ${embeddingMismatch.embeddingModel || '?'}, but the current embedding is ${settings.embedding_provider} / ${getModelFromSettings(settings)}. Switch the embedding back, or vectorize this chat from scratch.`);
        }
        throwIfStopped();

        progressTracker.updateChunks(copiedChunks.length);
        progressTracker.updateProgress(2, `Copying ${copiedChunks.length} events...`);
        isCopyInProgress = true;
        await insertChunksWithVectors(target.collectionId, copiedChunks, settings, (done, total) => {
            progressTracker.updateEmbeddingProgress(done, total);
        }, abortController.signal);
        isCopyInProgress = false;

        progressTracker.updateProgress(3, 'Activating for this chat...');
        registerCollection(target.registryKey);
        setCollectionMeta(target.registryKey, {
            scope: 'chat', ...storyArcListsIn(getCollectionMeta(source.registryKey)), ...(target.name ? { displayName: target.name } : {}),
        });
        // In use here, the chat's other own collections unlocked; the source, a collection of another chat, is unlocked
        // below, as a reply would read each copied event twice.
        useChatCollection(target.registryKey, { chatId });
        for (const shared of sharedCollectionsLockedHere({ chatUUID, chatId }).otherChats) {
            if (shared.collectionId !== source.collectionId) continue;
            removeCollectionLock(shared.registryKey, chatId);
        }

        for (const fingerprint of windows) markWindowExtracted(fingerprint.split(','), target.registryKey);
        setVectorizationTip(target.registryKey, tip);
        const sourceWindowSize = getCollectionWindowSize(source.registryKey);
        if (typeof sourceWindowSize === 'number') setCollectionWindowSize(target.registryKey, sourceWindowSize);

        log.lifecycle(`[EventBase][fork] copied ${copiedChunks.length} of ${sourceChunks.length} event(s) from ${source.collectionId} into ${target.collectionId}, ${movedEventCount} renumbered to this chat's messages; tip=${tip} of ${messages.length} messages`);
        progressTracker.complete(true, `Copied ${copiedChunks.length} events into this chat's own collection`);
        return { collectionId: target.collectionId, registryKey: target.registryKey, eventCount: copiedChunks.length, tip };
    } catch (error) {
        // Deleted whole, its registry entry too, which the first batch written may have made: an empty collection left
        // there would count as one of the chat's own.
        if (isCopyInProgress) {
            try {
                const deleted = await deleteCollection(target.collectionId, settings, target.registryKey);
                if (!deleted.success) log.warn(`[EventBase][fork] the partly copied ${target.collectionId} was not fully deleted: ${deleted.errors.join('; ')}`);
            } catch (deleteError) {
                log.warn(`[EventBase][fork] deleting the partly copied ${target.collectionId} failed:`, deleteError);
            }
        }
        const isStopped = error?.name === 'AbortError';
        if (!isStopped) progressTracker.addError(error.message);
        progressTracker.complete(false, isStopped ? 'Copy stopped' : 'Copy failed');
        throw error;
    } finally {
        progressTracker.clearCancelHandler();
    }
}
