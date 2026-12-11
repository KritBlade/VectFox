/**
 * What an import of a collection file writes over in the collection here with its ID, and what of it stays because
 * the file carries none (collection-import-core.js). The Database Browser's Import a collection shows both before it
 * asks, so no import replaces anything without saying so. A file from VectFox 3.6 and earlier carries no StoryArc
 * lists, and leaves the collection's own.
 */
import { describe, it, expect, vi } from 'vitest';
import {
    describeImportOverCollection,
    storyArcListsLine,
    storyArcListsOfFile,
    typedNameOfFile,
} from '../src/features/collections/collection-import-core.js';

// The host modules shared/collection-ids.js loads, which tells a collection ID from a typed name.
vi.mock('../src/sillytavern/chat.js', () => ({ getContext: vi.fn(() => ({})), getCurrentChatId: vi.fn(), chat_metadata: {} }));
vi.mock('../src/sillytavern/log.js', () => ({ log: { error: vi.fn(), warn: vi.fn(), lifecycle: vi.fn(), verbose: vi.fn(), trace: vi.fn() } }));

// The settings block VectFox 3.6 writes into every collection file: no StoryArc lists.
const RELEASED_FILE_SETTINGS = {
    alwaysActive: false,
    triggers: [],
    triggerMatchMode: 'any',
    triggerCaseSensitive: false,
    triggerScanDepth: 5,
    conditions: { enabled: false, logic: 'AND', rules: [] },
    temporalDecay: { enabled: false, mode: 'exponential', halfLife: 50, linearRate: 0.01, minRelevance: 0.3 },
};
const FILE_SETTINGS = { storyEntityMerges: { Rose: ['Rosie', 'Miss Rose'] }, storyEntityHiddenNames: ['Waitress'] };
const EMPTY_META = { enabled: true, autoSync: false, displayName: null, storyEntityMerges: {}, storyEntityHiddenNames: [] };
const NOTHING_HERE = { chunkCount: 0, hasStoryLinks: false, meta: EMPTY_META, chatLockCount: 0, characterLockCount: 0 };
const MERGES_HERE = { Tamsin: ['Tam'], Heron: ['the captain', 'Captain Heron'] };

describe('storyArcListsOfFile', () => {
    it('gives the lists a file carries, as they are', () => {
        expect(storyArcListsOfFile(FILE_SETTINGS)).toEqual(FILE_SETTINGS);
        expect(storyArcListsOfFile({ storyEntityMerges: {}, storyEntityHiddenNames: [] })).toEqual({ storyEntityMerges: {}, storyEntityHiddenNames: [] });
    });

    it('leaves out a list a file lacks, as a file VectFox 3.6 made lacks both', () => {
        expect(storyArcListsOfFile(RELEASED_FILE_SETTINGS)).toEqual({});
        expect(storyArcListsOfFile({ storyEntityMerges: { Rose: ['Rosie'] } })).toEqual({ storyEntityMerges: { Rose: ['Rosie'] } });
        expect(storyArcListsOfFile(undefined)).toEqual({});
    });

    it('reads a list the file holds as null as an empty one', () => {
        expect(storyArcListsOfFile({ storyEntityMerges: null, storyEntityHiddenNames: null })).toEqual({ storyEntityMerges: {}, storyEntityHiddenNames: [] });
    });
});

describe('typedNameOfFile', () => {
    it('gives the name someone typed', () => {
        expect(typedNameOfFile({ id: 'vf_eventbase_a', name: 'Tamsin at sea' }, 'vf_eventbase_a')).toBe('Tamsin at sea');
    });

    it('gives none when the file carries the ID as the name, or the ID it is imported under', () => {
        expect(typedNameOfFile({ id: 'vf_eventbase_a', name: 'vf_eventbase_a' }, 'vf_eventbase_a')).toBeUndefined();
        expect(typedNameOfFile({ id: 'vf_eventbase_a', name: 'vf_eventbase_b' }, 'vf_eventbase_b')).toBeUndefined();
        expect(typedNameOfFile(undefined, 'vf_eventbase_a')).toBeUndefined();
    });

    it('gives none when the name is another collection ID, as a file whose ID was changed by hand still carries the old one', () => {
        const parentId = 'vf_eventbase_standard_heron_tamsin_aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
        const branchId = 'vf_eventbase_standard_heron_tamsin_bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
        expect(typedNameOfFile({ id: branchId, name: parentId }, branchId)).toBeUndefined();
        expect(typedNameOfFile({ id: 'vf_lorebook_tamsin', name: 'vf_lorebook_heron' }, 'vf_lorebook_tamsin')).toBeUndefined();
        expect(typedNameOfFile({ id: branchId, name: 'Tamsin, the branch at the lighthouse' }, branchId)).toBe('Tamsin, the branch at the lighthouse');
    });
});

describe('storyArcListsLine', () => {
    it('counts each name merged into another, and the hidden names', () => {
        expect(storyArcListsLine(FILE_SETTINGS)).toEqual({ text: "StoryArc's Entity tab:", name: '2 names merged into another, 1 name hidden' });
    });

    it('says nothing of a file that carries no lists, or lists with no name', () => {
        expect(storyArcListsLine(RELEASED_FILE_SETTINGS)).toBeNull();
        expect(storyArcListsLine({ storyEntityMerges: {}, storyEntityHiddenNames: [] })).toBeNull();
    });
});

describe('describeImportOverCollection', () => {
    it('replaces and keeps nothing when no collection here has the ID', () => {
        expect(describeImportOverCollection(NOTHING_HERE, { settings: FILE_SETTINGS })).toEqual({ replaced: [], kept: [] });
        expect(describeImportOverCollection(NOTHING_HERE, { settings: RELEASED_FILE_SETTINGS })).toEqual({ replaced: [], kept: [] });
    });

    it('names everything of the collection here that the import writes over', () => {
        const here = {
            chunkCount: 1100,
            hasStoryLinks: true,
            meta: {
                ...EMPTY_META,
                enabled: false,
                autoSync: true,
                displayName: 'Tamsin, first voyage',
                storyEntityMerges: MERGES_HERE,
                storyEntityHiddenNames: ['Guard', 'Sailor'],
                entityLore: { bookName: 'VectFox NPCs - Tamsin', entries: {} },
            },
            chatLockCount: 2,
            characterLockCount: 1,
        };
        const file = { settings: { ...FILE_SETTINGS, entityLore: { bookName: 'VectFox NPCs - Tamsin', entries: {} } }, typedName: 'Tamsin at sea' };

        expect(describeImportOverCollection(here, file)).toEqual({
            replaced: [
                { text: 'Deleted:', name: '1100 chunks, with the StoryArc links of their events' },
                { text: "Names merged into another on StoryArc's Entity tab:", name: "3, with the file's 2" },
                { text: "Names hidden on StoryArc's Entity tab:", name: "2, with the file's 1" },
                { text: "Entity-Lore's record of the entries it wrote:", name: "with the file's" },
                { text: 'Name:', name: 'Tamsin, first voyage, with Tamsin at sea' },
                { text: 'Locked to:', name: '2 chats and 1 character, unlocked' },
                { text: 'Auto-sync:', name: 'on, turned off' },
                { text: 'Paused:', name: 'yes, resumed' },
            ],
            kept: [],
        });
    });

    it("keeps the StoryArc lists here when the file carries none, as a file VectFox 3.6 made, and says so", () => {
        const here = { ...NOTHING_HERE, chunkCount: 40, meta: { ...EMPTY_META, storyEntityMerges: MERGES_HERE, storyEntityHiddenNames: ['Guard'] } };

        expect(describeImportOverCollection(here, { settings: RELEASED_FILE_SETTINGS })).toEqual({
            replaced: [{ text: 'Deleted:', name: '40 chunks' }],
            kept: [{ text: 'Kept, as the file carries none:', name: '3 names merged into another, 1 name hidden' }],
        });
    });

    it('replaces the list a file carries and keeps the one it lacks', () => {
        const here = { ...NOTHING_HERE, meta: { ...EMPTY_META, storyEntityMerges: MERGES_HERE, storyEntityHiddenNames: ['Guard'] } };

        expect(describeImportOverCollection(here, { settings: { storyEntityMerges: {} } })).toEqual({
            replaced: [{ text: "Names merged into another on StoryArc's Entity tab:", name: "3, with the file's 0" }],
            kept: [{ text: 'Kept, as the file carries none:', name: '1 name hidden' }],
        });
    });

    it("keeps Entity-Lore's record here when the file carries none", () => {
        const here = { ...NOTHING_HERE, meta: { ...EMPTY_META, entityLore: { bookName: 'VectFox NPCs - Tamsin', entries: {} } } };

        expect(describeImportOverCollection(here, { settings: FILE_SETTINGS }).kept).toEqual([
            { text: 'Kept, as the file carries none:', name: "Entity-Lore's record of the entries it wrote" },
        ]);
    });

    it('says the chunks here could not be counted when the backend refused', () => {
        expect(describeImportOverCollection({ ...NOTHING_HERE, chunkCount: null }, { settings: FILE_SETTINGS }).replaced).toEqual([
            { text: 'Deleted:', name: 'any chunks it holds, which the backend could not count (see the console)' },
        ]);
    });

    it('names no name change when the file carries the same name, and the automatic name when it carries none', () => {
        const here = { ...NOTHING_HERE, meta: { ...EMPTY_META, displayName: 'Tamsin at sea' } };

        expect(describeImportOverCollection(here, { settings: FILE_SETTINGS, typedName: 'Tamsin at sea' }).replaced).toEqual([]);
        expect(describeImportOverCollection(here, { settings: FILE_SETTINGS }).replaced).toEqual([
            { text: 'Name:', name: 'Tamsin at sea, with the automatic name' },
        ]);
    });
});
