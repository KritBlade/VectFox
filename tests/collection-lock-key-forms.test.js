/**
 * A collection's locks are the record of the key given (src/features/collections/collection-metadata.js). Every lock is
 * written under the registry key ("backend:id"), and a lock an older version saved under the bare ID does not count for
 * it: the Database Browser deletes that record anyway, as one of no registered key. isCollectionActiveHere, the one
 * "active here" check (the Database Browser's Active here pill and filter, the Collection Settings lock switch,
 * EventBase's collection in use), and the lock lists read the key given, and a removal or a clear changes that record
 * alone.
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
    setCollectionCharacterLock,
    setCollectionLock,
} from '../src/features/collections/collection-metadata.js';

const EVENTS_ID = 'vf_eventbase_qdrant_wren_harbor_keeper_1f0c2d9e';
const EVENTS_KEY = `qdrant:${EVENTS_ID}`;
const HARBOR_NIGHT = 'Harbor Night - 2026-11-29@10h00m00s';
const ORRIN_MORNING = 'Orrin Morning - 2026-11-29@11h00m00s';
const KEEPER_ORRIN = '3';

const records = () => extension_settings.vectfox.collections;

beforeEach(() => {
    extension_settings.vectfox = { collections: {} };
});

describe('a collection\'s locks, by the key given', () => {
    it('counts a chat lock saved under the registry key, so the collection is active here', () => {
        setCollectionLock(EVENTS_KEY, HARBOR_NIGHT);

        expect(isCollectionActiveHere(EVENTS_KEY, { chatId: HARBOR_NIGHT })).toBe(true);
        expect(isCollectionActiveHere(EVENTS_KEY, { chatId: ORRIN_MORNING })).toBe(false);
    });

    it('does not count a lock an older version saved under the bare ID', () => {
        records()[EVENTS_ID] = { lockedToChatIds: [HARBOR_NIGHT] };

        expect(isCollectionActiveHere(EVENTS_KEY, { chatId: HARBOR_NIGHT })).toBe(false);
        expect(getCollectionLocks(EVENTS_KEY)).toEqual([]);
    });

    it('reads a collection registered under its bare ID from that record', () => {
        records()[EVENTS_ID] = { lockedToChatIds: [HARBOR_NIGHT] };

        expect(isCollectionActiveHere(EVENTS_ID, { chatId: HARBOR_NIGHT })).toBe(true);
    });

    it('takes a chat lock off the key given, and out of the chat lock index', () => {
        setCollectionLock(EVENTS_KEY, HARBOR_NIGHT);
        setCollectionLock(EVENTS_KEY, ORRIN_MORNING);

        removeCollectionLock(EVENTS_KEY, HARBOR_NIGHT);

        expect(getCollectionLocks(EVENTS_KEY)).toEqual([ORRIN_MORNING]);
        expect(getCollectionLockCount(EVENTS_KEY)).toBe(1);
        expect(extension_settings.vectfox.chat_lock_index[HARBOR_NIGHT]).toBeUndefined();
    });

    it('leaves the bare ID\'s record alone when a lock comes off the registry key', () => {
        records()[EVENTS_ID] = { lockedToChatIds: [HARBOR_NIGHT] };
        setCollectionLock(EVENTS_KEY, HARBOR_NIGHT);

        removeCollectionLock(EVENTS_KEY, HARBOR_NIGHT);

        expect(records()[EVENTS_ID]).toEqual({ lockedToChatIds: [HARBOR_NIGHT] });
    });

    it('counts and takes off a character lock under the key given', () => {
        records()[EVENTS_KEY] = { scope: 'character' };
        setCollectionCharacterLock(EVENTS_KEY, KEEPER_ORRIN);

        expect(isCollectionActiveHere(EVENTS_KEY, { characterId: KEEPER_ORRIN })).toBe(true);
        expect(getCollectionCharacterLocks(EVENTS_KEY)).toEqual([KEEPER_ORRIN]);

        removeCollectionCharacterLock(EVENTS_KEY, KEEPER_ORRIN);

        expect(isCollectionActiveHere(EVENTS_KEY, { characterId: KEEPER_ORRIN })).toBe(false);
    });

    it('clears the chat locks of the key given, and the chat lock index', () => {
        setCollectionLock(EVENTS_KEY, ORRIN_MORNING);

        clearCollectionLock(EVENTS_KEY);

        expect(getCollectionLocks(EVENTS_KEY)).toEqual([]);
        expect(extension_settings.vectfox.chat_lock_index[ORRIN_MORNING]).toBeUndefined();
    });

    it('goes by the scope of the key given: a chat lock never makes a collection scoped to characters active', () => {
        records()[EVENTS_KEY] = { scope: 'character', lockedToChatIds: [HARBOR_NIGHT] };

        expect(isCollectionActiveHere(EVENTS_KEY, { chatId: HARBOR_NIGHT, characterId: KEEPER_ORRIN })).toBe(false);
    });
});
