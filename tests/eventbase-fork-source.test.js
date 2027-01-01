/**
 * Which collection a chat with none of its own in use copies its events from (findEventBaseForkSource in
 * src/features/eventbase/eventbase-fork.js): of another chat's collections locked to it, and, for a branch, those in use
 * in its parent chat, the one with the most events that are this chat's; never one of its own, its later ones included,
 * never one of the other backend. A branch's history held by a collection not in use in the parent is not copied, and is
 * said (D18). A collection that cannot be read stops the copy rather than passing for one that does not match. And what
 * the copy's record takes from the source's (forkEventBaseFromSource).
 *
 * The real ID module reads each collection's chat UUID, and the real fork core matches the events; the collections
 * locked and in use, and the listings, are stubbed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ids = vi.hoisted(() => ({ chat: '5d7e9f1a-2b4c-4d6e-8f0a-1b3c5d7e9f2a', other: '3f2a9c1e-7b4d-4e8a-9c61-2d5f8e0b7a43' }));
const host = vi.hoisted(() => ({
    parentChatId: null, messages: [], inUse: {}, listing: [], lockedHere: [], lockedToParent: new Set(), events: {}, recordWindows: {}, windowsRead: {},
}));

vi.mock('../src/sillytavern/chat.js', () => ({
    getCurrentChatId: () => 'Harbor Night - copy',
    getContext: () => ({ chatMetadata: {}, chat: host.messages }),
    chat_metadata: { integrity: ids.chat },
}));
vi.mock('../src/features/collections/index.js', async () => ({
    storyArcListsIn: (await import('../src/features/collections/collection-import-core.js')).storyArcListsIn,
    collectionNameOf: registryKey => `the name of ${registryKey}`,
    deleteCollection: vi.fn(),
    getCollectionListing: () => host.listing,
    getCollectionMeta: vi.fn(),
    registerCollection: vi.fn(),
    // A lock as the Database Browser's Active here reads it: here, to the parent chat.
    isCollectionActiveHere: (key, { chatId }) => chatId === 'Harbor Night' && host.lockedToParent.has(key),
    removeCollectionLock: vi.fn(),
    setCollectionMeta: vi.fn(),
    fetchPortableChunks: vi.fn(),
    insertChunksWithVectors: vi.fn(),
}));
vi.mock('../src/features/embedding/index.js', () => ({ getModelFromSettings: vi.fn() }));
vi.mock('../src/features/eventbase/eventbase-store.js', () => ({
    markWindowExtracted: vi.fn(),
    setVectorizationTip: vi.fn(),
    getCollectionWindowSize: vi.fn(),
    setCollectionWindowSize: vi.fn(),
    readEventBaseProgress: registryKey => ({ extractedWindows: host.recordWindows[registryKey] }),
    readStoredEvents: vi.fn(async (collectionId) => {
        const events = host.events[collectionId] ?? [];
        if (events instanceof Error) throw events;
        return events;
    }),
    loadEventWindows: vi.fn(async () => ({ isRead: true })),
    windowsReadOf: registryKey => host.windowsRead[registryKey] ?? [],
}));
vi.mock('../src/features/eventbase/eventbase-chat-collections.js', async () => {
    const { parseCollectionId } = await import('../src/shared/collection-ids.js');
    return {
        NOT_IN_USE_REASON: { SEVERAL_IN_USE: 'several-in-use' },
        branchParentChatId: () => host.parentChatId,
        collectionInUse: () => host.inUse,
        isOtherChatsCollection: (collectionId, chatUUID) => parseCollectionId(collectionId).chatUUID !== chatUUID,
        nextChatCollection: vi.fn(),
        resolveEventBaseRunTarget: vi.fn(),
        sharedCollectionsLockedHere: () => ({ otherChats: host.lockedHere.map(registryKey => ({ registryKey, collectionId: registryKey.slice(registryKey.indexOf(':') + 1), isPaused: false })), archives: [] }),
        useChatCollection: vi.fn(),
    };
});
vi.mock('../src/shared/progress-tracker.js', () => ({
    progressTracker: Object.fromEntries(['show', 'updateCurrentItem', 'setCancelHandler', 'updateProgress', 'updateChunks', 'updateEmbeddingProgress', 'addError', 'clearCancelHandler', 'complete'].map(name => [name, vi.fn()])),
}));
vi.mock('../src/sillytavern/log.js', () => ({
    log: { lifecycle: vi.fn(), verbose: vi.fn(), trace: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const { findEventBaseForkSource, forkEventBaseFromSource } = await import('../src/features/eventbase/eventbase-fork.js');
const { fetchPortableChunks, getCollectionMeta, insertChunksWithVectors, setCollectionMeta } = await import('../src/features/collections/index.js');
const { nextChatCollection, resolveEventBaseRunTarget } = await import('../src/features/eventbase/eventbase-chat-collections.js');
const { readStoredEvents, loadEventWindows } = await import('../src/features/eventbase/eventbase-store.js');

const SETTINGS = { vector_backend: 'qdrant' };
const OWN = `vf_eventbase_qdrant_wren_keeper_${ids.chat}`;
const OTHER = `vf_eventbase_qdrant_wren_keeper_${ids.other}`;
const OTHER_LATER = `${OTHER}_mh3k2x1b`;
const keyOf = collectionId => `qdrant:${collectionId}`;
const listed = collectionId => ({ registryKey: keyOf(collectionId), collectionId, backend: 'qdrant', isOwn: true });
/** An event of the window from start to end, of messages whose own hash is 100 and their place. */
const eventOf = (start, end) => ({
    source_window_start: start, source_window_end: end, source_message_hashes: Array.from({ length: end - start + 1 }, (_, index) => 100 + start + index),
});
const NOTHING = { source: null, problem: null };

beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(host, {
        parentChatId: null,
        messages: Array.from({ length: 7 }, (_, place) => ({ name: 'Wren', is_user: place % 2 === 1, mes: `Message ${place}`, hash: 100 + place })),
        inUse: { collection: null, reason: 'no-collection', collections: [] },
        listing: [listed(OWN), listed(OTHER), listed(OTHER_LATER)],
        lockedHere: [], lockedToParent: new Set(), recordWindows: {}, windowsRead: {},
        events: { [OWN]: [eventOf(1, 2)], [OTHER]: [eventOf(0, 0), eventOf(1, 2), eventOf(3, 4)], [OTHER_LATER]: [eventOf(1, 2)] },
    });
});

describe("another chat's collection locked to this chat", () => {
    it('is the source while the chat has no collection of its own, with what a copy takes and leaves', async () => {
        host.lockedHere = [keyOf(OTHER)];
        host.events[OTHER].push({ ...eventOf(5, 6), source_message_hashes: [105, 999] });
        await expect(findEventBaseForkSource(SETTINGS)).resolves.toEqual({
            source: {
                chatId: 'Harbor Night - copy', collectionId: OTHER, registryKey: keyOf(OTHER), name: `the name of ${keyOf(OTHER)}`,
                isParentChats: false, isLockedHere: true, hasOwnCollections: false,
                eventCount: 4, matchedEventCount: 3, olderUnreadCount: 0, newerUnreadCount: 2,
            },
            problem: null,
        });
    });

    it('is the source beside collections of its own, none in use', async () => {
        host.lockedHere = [keyOf(OTHER)];
        host.inUse = { collection: null, reason: 'none-in-use', collections: [listed(OWN)] };
        await expect(findEventBaseForkSource(SETTINGS)).resolves.toMatchObject({ source: { collectionId: OTHER, hasOwnCollections: true } });
    });

    it('is not looked for with one of its own in use, or several of its own locked, one of which is to be chosen', async () => {
        host.lockedHere = [keyOf(OTHER)];
        for (const inUse of [{ collection: listed(OWN), reason: null, collections: [listed(OWN)] }, { collection: null, reason: 'several-in-use', collections: [listed(OWN)] }]) {
            host.inUse = inUse;
            await expect(findEventBaseForkSource(SETTINGS)).resolves.toEqual(NOTHING);
        }
        expect(readStoredEvents).not.toHaveBeenCalled();
    });

    it('is the one with the most events that match, of several', async () => {
        host.lockedHere = [keyOf(OTHER_LATER), keyOf(OTHER)];
        await expect(findEventBaseForkSource(SETTINGS)).resolves.toMatchObject({ source: { collectionId: OTHER, matchedEventCount: 3 } });
    });

    it('is none when it tells another story, though the greeting is the same, or when its listing gives hashes alone', async () => {
        host.lockedHere = [keyOf(OTHER)];
        host.events[OTHER] = [eventOf(0, 0), { ...eventOf(1, 2), source_message_hashes: [901, 902] }];
        await expect(findEventBaseForkSource(SETTINGS)).resolves.toEqual(NOTHING);
        host.events[OTHER] = [{ _hash: 1 }, { _hash: 2 }];
        await expect(findEventBaseForkSource(SETTINGS)).resolves.toEqual(NOTHING);
    });

    it('is none on the other backend', async () => {
        host.lockedHere = [`vectra:${OTHER}`];
        await expect(findEventBaseForkSource(SETTINGS)).resolves.toEqual(NOTHING);
        expect(readStoredEvents).not.toHaveBeenCalled();
    });

    it('that cannot be read stops the copy with why, unless another one matches', async () => {
        host.lockedHere = [keyOf(OTHER)];
        host.events[OTHER] = new Error('Qdrant did not answer');
        await expect(findEventBaseForkSource(SETTINGS)).rejects.toThrow(/could not be read, .* Qdrant did not answer/);
        host.lockedHere.push(keyOf(OTHER_LATER));
        await expect(findEventBaseForkSource(SETTINGS)).resolves.toMatchObject({ source: { collectionId: OTHER_LATER } });
    });
});

describe("a copy's record", () => {
    const ENTITY_LISTS = {
        storyEntityMerges: { Rose: ['Rosie', 'the keeper'] },
        storyEntityCategories: { 'harbor guild': 'concepts' },
        storyEntityWordKinds: { rose: 'name', 'the keeper': 'everyday_word' },
        storyEntityWordKindsByUser: { rosie: 'name' },
        storyEntityHiddenNames: ['Sailor'],
    };
    const SOURCE = { chatId: 'Harbor Night - copy', collectionId: OTHER, registryKey: keyOf(OTHER), name: 'Harbor Night' };

    beforeEach(() => {
        getCollectionMeta.mockReturnValue({ ...ENTITY_LISTS, scope: 'chat', displayName: 'Harbor Night', enabled: false, entityLore: { entries: {} } });
        fetchPortableChunks.mockResolvedValue([{ hash: 1, text: 'The keeper lights the lamp.', vector: [0.1, 0.2], metadata: eventOf(1, 2) }]);
        resolveEventBaseRunTarget.mockReturnValue({ collectionId: OWN, registryKey: keyOf(OWN) });
        nextChatCollection.mockReturnValue({ collectionId: OWN, registryKey: keyOf(OWN), name: 'Harbor Night, 2' });
    });

    it("takes every list of the source's Entity tab, as lists of its own, and nothing else of its record", async () => {
        await forkEventBaseFromSource(SETTINGS, SOURCE);
        expect(getCollectionMeta).toHaveBeenCalledWith(keyOf(OTHER));
        expect(setCollectionMeta.mock.calls).toEqual([[keyOf(OWN), { scope: 'chat', ...ENTITY_LISTS }]]);
        setCollectionMeta.mock.calls[0][1].storyEntityMerges.Rose.push('Rosalind');
        expect(ENTITY_LISTS.storyEntityMerges.Rose).toEqual(['Rosie', 'the keeper']);
    });

    it('has the name of a later collection of the chat beside them', async () => {
        host.inUse = { collection: null, reason: 'none-in-use', collections: [listed(OWN)] };
        await forkEventBaseFromSource(SETTINGS, SOURCE);
        expect(setCollectionMeta).toHaveBeenCalledWith(keyOf(OWN), { scope: 'chat', ...ENTITY_LISTS, displayName: 'Harbor Night, 2' });
    });

    it('is not made when the events were not all written', async () => {
        insertChunksWithVectors.mockRejectedValueOnce(new Error('Qdrant did not answer'));
        await expect(forkEventBaseFromSource(SETTINGS, SOURCE)).rejects.toThrow('Qdrant did not answer');
        expect(setCollectionMeta).not.toHaveBeenCalled();
    });
});

describe("a branch chat's fork source", () => {
    beforeEach(() => {
        host.parentChatId = 'Harbor Night';
        host.lockedToParent = new Set([keyOf(OTHER_LATER)]);
    });

    it("is the parent's collection in use there, not locked here, over one holding more that is not in use", async () => {
        await expect(findEventBaseForkSource(SETTINGS)).resolves.toMatchObject({
            source: { collectionId: OTHER_LATER, isParentChats: true, isLockedHere: false, matchedEventCount: 1 }, problem: null,
        });
        expect(loadEventWindows).not.toHaveBeenCalled();
    });

    it("is the parent's once when it is locked here too, and says that lock", async () => {
        host.lockedHere = [keyOf(OTHER_LATER)];
        await expect(findEventBaseForkSource(SETTINGS)).resolves.toMatchObject({ source: { collectionId: OTHER_LATER, isParentChats: true, isLockedHere: true } });
        expect(readStoredEvents).toHaveBeenCalledTimes(1);
    });

    it('goes on past a window that gave no event and one edited since', async () => {
        host.lockedToParent = new Set([keyOf(OTHER)]);
        // No event of messages 1 and 2, message 3 edited since, and the next turn unchanged.
        host.events[OTHER] = [eventOf(0, 0), { ...eventOf(3, 4), source_message_hashes: [999, 104] }, eventOf(5, 6)];
        host.recordWindows[keyOf(OTHER)] = ['101,102'];
        await expect(findEventBaseForkSource(SETTINGS)).resolves.toMatchObject({ source: { matchedEventCount: 2, olderUnreadCount: 2, newerUnreadCount: 0 } });
    });

    it('goes on past a message deleted here, whose own event stays behind', async () => {
        host.lockedToParent = new Set([keyOf(OTHER)]);
        host.events[OTHER].push(eventOf(5, 6));
        host.messages.splice(3, 1);
        await expect(findEventBaseForkSource(SETTINGS)).resolves.toMatchObject({ source: { eventCount: 4, matchedEventCount: 3, olderUnreadCount: 1, newerUnreadCount: 0 } });
    });

    it('is one locked here when none is in use in the parent chat', async () => {
        host.lockedToParent = new Set();
        host.lockedHere = [keyOf(OTHER)];
        await expect(findEventBaseForkSource(SETTINGS)).resolves.toMatchObject({ source: { collectionId: OTHER, isParentChats: false }, problem: null });
    });

    it("is none while the parent's are not in use there, and says so; a branch with collections of its own is told nothing", async () => {
        host.lockedToParent = new Set();
        host.windowsRead = { [keyOf(OTHER)]: ['100', '101,102'] };
        const found = await findEventBaseForkSource(SETTINGS);
        expect(found.source).toBeNull();
        expect(found.problem).toBe(`"the name of ${keyOf(OTHER)}" holds messages of this branch, but it isn't in use in the parent chat, so nothing is `
            + 'copied. Open the parent chat and choose it in Collection in use here, on the AutoSync page, or lock it to this chat in the '
            + 'Database Browser. Then turn auto-sync on here again.');
        host.inUse = { collection: null, reason: 'none-in-use', collections: [listed(OWN)] };
        await expect(findEventBaseForkSource(SETTINGS)).resolves.toEqual(NOTHING);
    });

    it('is none, with no problem said, for a branch whose history no collection holds beyond the greeting', async () => {
        host.lockedToParent = new Set();
        host.windowsRead = { [keyOf(OTHER)]: ['100', '901,902'] };
        await expect(findEventBaseForkSource(SETTINGS)).resolves.toEqual(NOTHING);
    });
});
