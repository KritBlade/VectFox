/**
 * A collection exported and imported through the Database Browser keeps each point's hash, its StoryArc links, the
 * lists of StoryArc's Entity tab, and Entity-Lore's record of the entries written from its events. A file from an older
 * VectFox carries fewer of those lists, and from 3.6 none, and leaves the others of the collection it replaces.
 *
 * Runs the real exportCollection, importCollection, the Qdrant backend's insert an import writes through, and the
 * link graph. Only the host and the plugin's chunk endpoints are faked; the fake stores points the way the plugin
 * does, where a point's hash comes from the item and its other metadata travels as sent.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const COLLECTION_ID = 'vf_eventbase_qdrant_heron_tamsin_aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';

vi.mock('../../../../extensions.js', () => ({
    extension_settings: { vectfox: {} },
    getContext: vi.fn(() => ({ name1: 'Heron', name2: 'Tamsin', chat: [] })),
}));
vi.mock('../../../../../script.js', () => ({
    characters: [],
    saveSettingsDebounced: vi.fn(),
    getRequestHeaders: vi.fn(() => ({})),
    getCurrentChatId: vi.fn(() => 'chat.jsonl'),
}));
vi.mock('../../../../utils.js', () => ({
    getStringHash: vi.fn(text => [...text].reduce((hash, character) => (hash * 31 + character.charCodeAt(0)) % 1000000007, 7)),
}));
vi.mock('../../../../openai.js', () => ({}));
vi.mock('../../../../secrets.js', () => ({ SECRET_KEYS: {} }));
vi.mock('../../../../textgen-settings.js', () => ({}));
vi.mock('../src/sillytavern/log.js', () => ({
    log: { lifecycle: vi.fn(), verbose: vi.fn(), trace: vi.fn(), warn: vi.fn(), error: vi.fn(), enabled: () => false },
}));
vi.mock('../src/shared/progress-tracker.js', () => ({
    progressTracker: {
        show: vi.fn(),
        updateCurrentItem: vi.fn(),
        updateChunks: vi.fn(),
        updateProgress: vi.fn(),
        updateEmbeddingProgress: vi.fn(),
        setCancelHandler: vi.fn(),
        clearCancelHandler: vi.fn(),
        complete: vi.fn(),
        addError: vi.fn(),
    },
}));
vi.mock('../src/features/vector-backend/index.js', async () => ({
    insertVectorItems: vi.fn(),
    purgeVectorIndex: vi.fn(),
    textWithKeywordSuffix: vi.fn(text => text),
    encodeSparseVector: vi.fn(() => ({ indices: [], values: [] })),
    getSavedHashes: vi.fn(),
    getBackend: vi.fn(),
    setInsertedCollectionRegistrar: vi.fn(),
    qdrantTarget: (await import('../src/features/vector-backend/qdrant-target.js')).qdrantTarget,
    copiedPointId: (await import('../src/features/vector-backend/qdrant-target.js')).copiedPointId,
}));

import { extension_settings } from '../../../../extensions.js';
import { getStringHash } from '../../../../utils.js';
import { log } from '../src/sillytavern/log.js';
import { getBackend, getSavedHashes, purgeVectorIndex } from '../src/features/vector-backend/index.js';
import { QdrantBackend } from '../src/features/vector-backend/qdrant.js';
import { exportCollection, importCollection, readImportTarget } from '../src/features/collections/collection-export.js';
import { getCollectionMeta, setCollectionMeta } from '../src/features/collections/collection-metadata.js';
import { buildRegistryKey } from '../src/shared/collection-ids.js';
import { buildStoryLinkGraph, measureStoryLinkCoverage } from '../src/features/eventbase/story-arc-links-core.js';

const SETTINGS = { vector_backend: 'qdrant', embedding_provider: 'openrouter' };
const FIRST_HASH = 9007199254740001;
const SECOND_HASH = 9007199254740002;
const THIRD_HASH = 9007199254740003;
const ENTITY_LISTS = {
    storyEntityMerges: { Rose: ['Rosie'] },
    storyEntityCategories: { 'harbor guild': 'concepts' },
    storyEntityWordKinds: { rose: 'name', captain: 'everyday_word' },
    storyEntityWordKindsByUser: { captain: 'name' },
    storyEntityHiddenNames: ['Waitress'],
};

let storedItems = [];

function storedEvent(hash, text, position, storyLinks) {
    return {
        hash,
        text,
        vector: [0.1, 0.2, 0.3],
        metadata: { eventbase: true, hash, text, event_id: `event-${position}`, source_window_start: position, source_window_end: position + 1, story_links: storyLinks },
    };
}

function fakePluginFetch(url, request) {
    const body = JSON.parse(request.body);
    if (url.endsWith('/chunks/list')) {
        return Promise.resolve({ ok: true, json: async () => ({ success: true, items: storedItems }) });
    }
    if (url.endsWith('/chunks/insert')) {
        const inserted = body.items.map(item => ({
            hash: item.hash,
            text: item.text,
            vector: item.vector,
            metadata: { ...item.metadata, text: item.text, hash: item.hash },
        }));
        storedItems = [...storedItems, ...inserted];
        return Promise.resolve({ ok: true, json: async () => ({ success: true, inserted: inserted.length }), text: async () => '' });
    }
    throw new Error(`Unexpected request: ${url}`);
}

function eventsAsRetrievalReadsThem() {
    return storedItems
        .filter(item => item.metadata?.eventbase === true)
        .map(item => ({ ...item.metadata, text: item.text, _hash: Number(item.hash) }));
}

describe('a Database Browser export and import of a linked collection', () => {
    let exportFile;

    beforeEach(async () => {
        vi.clearAllMocks();
        extension_settings.vectfox = { collections: {}, vectfox_collection_registry: [] };
        vi.stubGlobal('fetch', fakePluginFetch);
        getBackend.mockResolvedValue(new QdrantBackend());
        purgeVectorIndex.mockImplementation(async () => {
            storedItems = [];
            return true;
        });
        storedItems = [
            storedEvent(FIRST_HASH, 'the gate opens', 10, []),
            storedEvent(SECOND_HASH, 'the guard falls', 20, [{ event_id: 'event-10', type: 'continues', thread: 'the gate' }]),
            storedEvent(THIRD_HASH, 'the city answers', 30, [{ event_id: 'event-20', type: 'caused_by', thread: 'the gate' }]),
        ];
        exportFile = await exportCollection(COLLECTION_ID, SETTINGS, { backend: 'qdrant', source: 'openrouter', model: '' });
    });

    it('writes the links into the export file', () => {
        expect(exportFile.chunks.map(chunk => chunk.metadata.story_links.length)).toEqual([0, 1, 1]);
    });

    it('keeps the hash each point was exported with, the ID EventBase finds an event by', async () => {
        await importCollection(exportFile, SETTINGS, { overwrite: true });

        expect(eventsAsRetrievalReadsThem().map(event => event._hash)).toEqual([FIRST_HASH, SECOND_HASH, THIRD_HASH]);
    });

    it("gives a point its text's hash when the file carries none", async () => {
        const fileWithoutHashes = { ...exportFile, chunks: exportFile.chunks.map(({ hash: _hash, ...chunk }) => chunk) };

        await importCollection(fileWithoutHashes, SETTINGS, { overwrite: true });

        expect(eventsAsRetrievalReadsThem().map(event => event._hash)).toEqual(['the gate opens', 'the guard falls', 'the city answers'].map(getStringHash));
    });

    it('keeps every link walkable after the import', async () => {
        const before = buildStoryLinkGraph(eventsAsRetrievalReadsThem());

        await importCollection(exportFile, SETTINGS, { overwrite: true });

        const after = buildStoryLinkGraph(eventsAsRetrievalReadsThem());
        expect(before.parents.size).toBe(2);
        expect(after.parents.size).toBe(2);
        expect(measureStoryLinkCoverage(eventsAsRetrievalReadsThem())).toMatchObject({ linkedCount: 2, hasUsableLinks: true });
    });

    it('keeps every list of the Entity tab, and the record has no other', async () => {
        const registryKey = buildRegistryKey(COLLECTION_ID, SETTINGS);
        expect(Object.keys(getCollectionMeta(registryKey)).filter(field => field.startsWith('storyEntity')).sort()).toEqual(Object.keys(ENTITY_LISTS).sort());
        setCollectionMeta(registryKey, ENTITY_LISTS);
        const fileWithNames = await exportCollection(COLLECTION_ID, SETTINGS, { backend: 'qdrant', source: 'openrouter', model: '' });
        extension_settings.vectfox.collections = {};

        await importCollection(fileWithNames, SETTINGS, { overwrite: true });

        expect(getCollectionMeta(registryKey)).toMatchObject(ENTITY_LISTS);
    });

    it("keeps Entity-Lore's record of the entries written from its events, and imports a collection without one with none", async () => {
        const registryKey = buildRegistryKey(COLLECTION_ID, SETTINGS);
        const entityLore = { bookName: 'VectFox NPCs - Tamsin', entries: { Rose: { state: 'written', uid: '0', writtenAtEvents: 12, contentHash: '42' }, Waitress: { state: 'not_named' } } };
        setCollectionMeta(registryKey, { entityLore });
        const fileWithRecord = await exportCollection(COLLECTION_ID, SETTINGS, { backend: 'qdrant', source: 'openrouter', model: '' });
        expect(fileWithRecord.settings.entityLore).toEqual(entityLore);
        extension_settings.vectfox.collections = {};

        await importCollection(fileWithRecord, SETTINGS, { overwrite: true });
        expect(getCollectionMeta(registryKey).entityLore).toEqual(entityLore);

        extension_settings.vectfox.collections = {};
        await importCollection(exportFile, SETTINGS, { overwrite: true });
        expect(getCollectionMeta(registryKey).entityLore).toBeUndefined();
    });

    it('imports a file from before hidden names with none hidden', async () => {
        const registryKey = buildRegistryKey(COLLECTION_ID, SETTINGS);
        delete exportFile.settings.storyEntityHiddenNames;

        await importCollection(exportFile, SETTINGS, { overwrite: true });

        expect(getCollectionMeta(registryKey).storyEntityHiddenNames).toEqual([]);
    });

    it('keeps the lists of the collection a file from VectFox 3.6 replaces, as the file carries none', async () => {
        const registryKey = buildRegistryKey(COLLECTION_ID, SETTINGS);
        setCollectionMeta(registryKey, ENTITY_LISTS);
        const releasedFile = { ...exportFile, settings: { alwaysActive: false, triggers: [], triggerMatchMode: 'any', context: '', xmlTag: '' } };

        await importCollection(releasedFile, SETTINGS, { overwrite: true });

        expect(getCollectionMeta(registryKey)).toMatchObject(ENTITY_LISTS);
    });

    it('keeps the categories and the sorted names of the collection a file with merges and hidden names alone replaces', async () => {
        const registryKey = buildRegistryKey(COLLECTION_ID, SETTINGS);
        setCollectionMeta(registryKey, ENTITY_LISTS);
        const earlierFile = { ...exportFile, settings: { storyEntityMerges: { Heron: ['Captain Heron'] }, storyEntityHiddenNames: [] } };

        await importCollection(earlierFile, SETTINGS, { overwrite: true });

        expect(getCollectionMeta(registryKey)).toMatchObject({ ...ENTITY_LISTS, storyEntityMerges: { Heron: ['Captain Heron'] }, storyEntityHiddenNames: [] });
    });

    it("writes a file's StoryArc lists over the collection's as they are, empty ones too", async () => {
        const registryKey = buildRegistryKey(COLLECTION_ID, SETTINGS);
        const emptyLists = { storyEntityMerges: {}, storyEntityCategories: {}, storyEntityWordKinds: {}, storyEntityWordKindsByUser: {}, storyEntityHiddenNames: [] };
        expect(exportFile.settings).toMatchObject(emptyLists);
        setCollectionMeta(registryKey, ENTITY_LISTS);

        await importCollection(exportFile, SETTINGS, { overwrite: true });

        for (const [field, emptyList] of Object.entries(emptyLists)) expect(getCollectionMeta(registryKey)[field], field).toEqual(emptyList);
    });
});

describe('what an import writes over, read before the Database Browser asks', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        extension_settings.vectfox = { collections: {}, vectfox_collection_registry: [] };
    });

    const fileFromAnotherAccount = () => ({
        collection: { id: 'vf_eventbase_qdrant_wanderer_tamsin_aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', name: 'Tamsin at sea' },
        embedding: { source: 'openrouter', backend: 'qdrant' },
        settings: { storyEntityMerges: {}, storyEntityHiddenNames: [] },
        chunks: [{ text: 'the gate opens', index: 0, metadata: {} }],
    });

    it('reads the collection under the ID the import writes to, with its record and chunk count', async () => {
        const registryKey = buildRegistryKey(COLLECTION_ID, SETTINGS);
        setCollectionMeta(registryKey, { storyEntityMerges: { Rose: ['Rosie'] } });
        getSavedHashes.mockResolvedValue([FIRST_HASH, SECOND_HASH]);

        const target = await readImportTarget(fileFromAnotherAccount(), SETTINGS);

        expect(target).toMatchObject({ collectionId: COLLECTION_ID, registryKey, file: { typedName: 'Tamsin at sea' } });
        expect(target.here).toMatchObject({ chunkCount: 2, meta: { storyEntityMerges: { Rose: ['Rosie'] } }, chatLockCount: 0, characterLockCount: 0 });
        expect(getSavedHashes).toHaveBeenCalledWith(COLLECTION_ID, SETTINGS);
    });

    it('gives no count, and logs why, when the backend refuses to list the chunks', async () => {
        getSavedHashes.mockRejectedValue(new Error('503 Service Unavailable'));

        const target = await readImportTarget(fileFromAnotherAccount(), SETTINGS);

        expect(target.here.chunkCount).toBeNull();
        expect(log.warn).toHaveBeenCalledWith(expect.stringContaining(COLLECTION_ID), expect.any(Error));
    });
});
