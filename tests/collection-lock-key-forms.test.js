/**
 * A collection's locks under both key forms (src/features/collections/collection-metadata.js). Every lock is written
 * under the registry key ("backend:id"); an older version wrote them under the bare ID. isCollectionActiveHere, the one
 * "active here" check (the Database Browser's Active here pill and filter, the Collection Settings lock switch,
 * EventBase's collection in use), counts a lock under either form; the lock lists name each lock once; and a removal or
 * a clear takes a lock off both forms, without making a record for a bare ID that has none.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../../extensions.js', () => ({
    extension_settings: { vectfox: { collections: {} } },
}));

vi.mock('../../../../../script.js', () => ({
    saveSettingsDebounced: vi.fn(),
}));

import { extension_settings } from '../../../../extensions.js';
import {
    clearCollectionLock,
    getCollectionCharacterLocks,
    getCollectionLockCount,
    getCollectionLocks,
    isCollectionActiveHere,
    removeCollectionCharacterLock,
    removeCollectionLock,
    setCollectionLock,
} from '../src/features/collections/collection-metadata.js';

const EVENTS_ID = 'vf_eventbase_qdrant_wren_harbor_keeper_1f0c2d9e';
const EVENTS_KEY = `qdrant:${EVENTS_ID}`;
const BOOK_ID = 'vf_lorebook_harbor_atlas';
const BOOK_KEY = `qdrant:${BOOK_ID}`;
const HARBOR_NIGHT = 'Harbor Night - 2026-11-29@10h00m00s';
const ORRIN_MORNING = 'Orrin Morning - 2026-11-29@11h00m00s';
const KEEPER_ORRIN = '3';

const records = () => extension_settings.vectfox.collections;

beforeEach(() => {
    extension_settings.vectfox = { collections: {} };
});

describe('a collection\'s locks under both key forms', () => {
    it('counts a chat lock saved under the bare ID, so the collection is active here', () => {
        records()[EVENTS_ID] = { lockedToChatIds: [HARBOR_NIGHT] };

        expect(isCollectionActiveHere(EVENTS_KEY, { chatId: HARBOR_NIGHT })).toBe(true);
        expect(isCollectionActiveHere(EVENTS_KEY, { chatId: ORRIN_MORNING })).toBe(false);
    });

    it('lists the chats of both forms, each once', () => {
        setCollectionLock(EVENTS_KEY, HARBOR_NIGHT);
        records()[EVENTS_ID] = { lockedToChatIds: [HARBOR_NIGHT, ORRIN_MORNING] };

        expect(getCollectionLocks(EVENTS_KEY)).toEqual([HARBOR_NIGHT, ORRIN_MORNING]);
        expect(getCollectionLockCount(EVENTS_KEY)).toBe(2);
    });

    it('takes a chat lock off both forms, so the collection is no longer active here', () => {
        setCollectionLock(EVENTS_KEY, HARBOR_NIGHT);
        records()[EVENTS_ID] = { lockedToChatIds: [HARBOR_NIGHT, ORRIN_MORNING] };

        removeCollectionLock(EVENTS_KEY, HARBOR_NIGHT);

        expect(isCollectionActiveHere(EVENTS_KEY, { chatId: HARBOR_NIGHT })).toBe(false);
        expect(getCollectionLocks(EVENTS_KEY)).toEqual([ORRIN_MORNING]);
        expect(extension_settings.vectfox.chat_lock_index[HARBOR_NIGHT]).toBeUndefined();
    });

    it('makes no record for the bare ID when a lock is taken off a collection without one', () => {
        setCollectionLock(EVENTS_KEY, HARBOR_NIGHT);

        removeCollectionLock(EVENTS_KEY, HARBOR_NIGHT);

        expect(Object.keys(records())).toEqual([EVENTS_KEY]);
    });

    it('counts and takes off a character lock saved under the bare ID', () => {
        records()[BOOK_ID] = { lockedToCharacterIds: [KEEPER_ORRIN] };

        expect(isCollectionActiveHere(BOOK_KEY, { characterId: KEEPER_ORRIN })).toBe(true);
        expect(getCollectionCharacterLocks(BOOK_KEY)).toEqual([KEEPER_ORRIN]);

        removeCollectionCharacterLock(BOOK_KEY, KEEPER_ORRIN);

        expect(isCollectionActiveHere(BOOK_KEY, { characterId: KEEPER_ORRIN })).toBe(false);
        expect(records()[BOOK_ID].lockedToCharacterIds).toEqual([]);
    });

    it('clears the chat and character locks of both forms', () => {
        setCollectionLock(EVENTS_KEY, ORRIN_MORNING);
        records()[EVENTS_ID] = { lockedToChatIds: [HARBOR_NIGHT], lockedToCharacterIds: [KEEPER_ORRIN] };

        clearCollectionLock(EVENTS_KEY);

        expect(getCollectionLocks(EVENTS_KEY)).toEqual([]);
        expect(getCollectionCharacterLocks(EVENTS_KEY)).toEqual([]);
        expect(extension_settings.vectfox.chat_lock_index[ORRIN_MORNING]).toBeUndefined();
    });

    it('goes by the scope of the key given: a chat lock never makes a collection scoped to characters active', () => {
        records()[EVENTS_KEY] = { scope: 'character' };
        records()[EVENTS_ID] = { lockedToChatIds: [HARBOR_NIGHT] };

        expect(isCollectionActiveHere(EVENTS_KEY, { chatId: HARBOR_NIGHT, characterId: KEEPER_ORRIN })).toBe(false);
    });
});
