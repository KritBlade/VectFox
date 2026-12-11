/**
 * @vitest-environment jsdom
 *
 * The Database Browser's Import a collection, pressed as a user would, with a collection file: before it imports, its
 * confirm names what the file holds, StoryArc's lists included, then everything the import replaces in the collection
 * here with the file's ID, and what of that collection it keeps because the file carries none, as a file from
 * VectFox 3.6 carries no StoryArc lists. With nothing here to replace, it says the import replaces nothing. Cancel
 * imports nothing. Done or stopped, it scans the collections again, as opening the browser does, so the row of the
 * collection it replaced counts the chunks that collection holds now, not those the scan on opening read.
 *
 * The real browser and the words of collection-import-core.js run; the collections' reads and import, the file picker,
 * the dialogs and the host modules are stubbed, and its dialog is the page.
 */
/* global document -- this file runs under the jsdom environment */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import $ from 'jquery';

const host = vi.hoisted(() => ({ answer: true, close: null, fileData: null, target: null }));

vi.mock('../src/features/collections/index.js', async () => {
    const words = await import('../src/features/collections/collection-import-core.js');
    return {
        loadAllCollections: vi.fn(async () => []),
        getCollectionListing: () => [],
        cleanupOrphanedMeta: () => ({ removed: 0 }),
        sanitizeHandleId: name => String(name ?? '').toLowerCase(),
        downloadExport: vi.fn(),
        readImportFile: vi.fn(async () => host.fileData),
        exportFileKind: data => (typeof data?.type === 'string' && data.type !== 'multi' ? data.type : 'collection'),
        MAX_IMPORT_FILE_BYTES: 400 * 1024 * 1024,
        getExportInfo: data => ({
            collections: [{ name: data.collection.name }],
            totalChunks: data.chunks.length,
            totalChunksWithVectors: data.chunks.length,
            embedding: null,
        }),
        validateImportData: () => ({ valid: true, errors: [], warnings: [], compatible: true }),
        readImportTarget: vi.fn(async () => host.target),
        describeImportOverCollection: words.describeImportOverCollection,
        storyArcListsLine: words.storyArcListsLine,
        importCollection: vi.fn(async () => ({ success: true, chunkCount: 2, usedVectors: true })),
    };
});
vi.mock('../src/features/lorebase/index.js', () => ({
    KEYS: 'keys',
    VECTORS: 'vectors',
    LOREBASE_KEYS_FILE_TYPE: 'vectfox-lorebase-keys',
    LOREBASE_LOREBOOK_FILE_TYPE: 'vectfox-lorebase-lorebook',
    LOREBASE_VECTORS_FILE_TYPE: 'vectfox-lorebase-vectors',
    loreBaseStorageRows: async () => [],
}));
vi.mock('../src/features/eventbase/index.js', () => ({ STORY_LINKS_FILE_TYPE: 'vectfox-story-links' }));
vi.mock('../src/features/vector-backend/index.js', () => ({}));
vi.mock('../src/features/embedding/index.js', () => ({ searchPieces: text => [text], getModelFromSettings: () => 'baai/bge-m3' }));
vi.mock('../src/shared/similharity-plugin.js', () => ({ checkPluginAvailable: async () => true }));
vi.mock('../src/shared/pick-files.js', () => ({ pickFiles: vi.fn(async () => [{ name: 'tamsin.vectfox.json', size: 100, type: 'application/json' }]) }));
vi.mock('../src/sillytavern/popup.js', () => ({
    confirmPopup: vi.fn(async () => host.answer),
    // The dialog door: the browser is on the page while it is open, until the test closes it.
    openPanelPopup: vi.fn((root) => {
        document.body.append(root);
        return new Promise((resolve) => { host.close = resolve; });
    }),
}));
vi.mock('../src/sillytavern/chat.js', () => ({ getCurrentChatId: () => 'chat-1', getContext: () => ({ name1: 'Heron' }), chat_metadata: {} }));
vi.mock('../src/sillytavern/requests.js', () => ({ getRequestHeaders: () => ({}) }));
vi.mock('../src/sillytavern/log.js', () => ({ log: { error: vi.fn(), warn: vi.fn(), lifecycle: vi.fn(), verbose: vi.fn() } }));
vi.mock('../src/features/database-browser/chunk-visualizer.js', () => ({ openChunkVisualizer: vi.fn() }));
vi.mock('../src/features/database-browser/size-inspector.js', () => ({ bindSizeInspector: vi.fn() }));
vi.mock('../src/features/database-browser/collection-dialogs.js', () => ({ editCollectionSettings: vi.fn(), renameCollection: vi.fn(), switchCollectionModel: vi.fn() }));

const { initializeDatabaseBrowser, openDatabaseBrowser } = await import('../src/features/database-browser/database-browser.js');
const { confirmPopup } = await import('../src/sillytavern/popup.js');
const { importCollection, loadAllCollections, readImportTarget } = await import('../src/features/collections/index.js');

const SETTINGS = { vector_backend: 'qdrant', embedding_provider: 'openrouter', superadmin: true, story_arc_mode_enabled: true };
const COLLECTION_ID = 'vf_eventbase_qdrant_heron_tamsin_aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const EMPTY_META = { enabled: true, autoSync: false, displayName: null, storyEntityMerges: {}, storyEntityHiddenNames: [] };
const MERGES_HERE = { Tamsin: ['Tam'], Heron: ['the captain', 'Captain Heron'] };
// The settings block VectFox 3.6 writes into every collection file: no StoryArc lists.
const RELEASED_FILE_SETTINGS = { alwaysActive: false, triggers: [], triggerMatchMode: 'any', context: '', xmlTag: '' };
initializeDatabaseBrowser(SETTINGS);

const sentencesOf = lines => lines.flatMap(line => [line.text, line.name, ...(line.parts ?? []).map(part => part.name)]).filter(Boolean);
const collectionFile = settings => ({
    version: '1.0.0',
    collection: { id: COLLECTION_ID, name: 'Tamsin at sea' },
    settings,
    chunks: [{ text: 'the gate opens' }, { text: 'the guard falls' }],
});
const targetHere = (here, file) => ({
    collectionId: COLLECTION_ID,
    registryKey: `qdrant:${COLLECTION_ID}`,
    here: { name: 'Tamsin, first voyage', chunkCount: 0, meta: EMPTY_META, chatLockCount: 0, characterLockCount: 0, ...here },
    file: { settings: file.settings, typedName: 'Tamsin at sea' },
});

async function pressImport() {
    void openDatabaseBrowser();
    await vi.waitFor(() => expect(document.querySelector('[data-browser-action="import"]')).not.toBeNull());
    document.querySelector('[data-browser-action="import"]').click();
    await vi.waitFor(() => expect(confirmPopup).toHaveBeenCalled());
    return sentencesOf(confirmPopup.mock.calls[0][0]);
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('$', $);
    vi.stubGlobal('toastr', { info: vi.fn(), success: vi.fn(), warning: vi.fn(), error: vi.fn() });
    host.answer = true;
});

afterEach(async () => {
    host.close?.();
    await new Promise(resolve => setTimeout(resolve, 0));
    document.body.innerHTML = '';
});

describe('Import a collection with a collection file', () => {
    it('names what it replaces in the collection here with the file\'s ID, and Cancel imports nothing', async () => {
        host.answer = false;
        host.fileData = collectionFile({ storyEntityMerges: { Rose: ['Rosie'] }, storyEntityHiddenNames: [] });
        host.target = targetHere({ chunkCount: 1100, meta: { ...EMPTY_META, storyEntityMerges: MERGES_HERE, autoSync: true }, chatLockCount: 2 }, host.fileData);

        const sentences = await pressImport();

        expect(readImportTarget).toHaveBeenCalledWith(host.fileData, SETTINGS);
        expect(sentences).toEqual([
            'Import this collection?',
            'Name:', 'Tamsin at sea',
            'Chunks:', '2, 2 with vectors',
            "StoryArc's Entity tab:", '1 name merged into another',
            'Import replaces, in the collection here with this ID:', 'Tamsin, first voyage',
            'Deleted:', '1100 chunks, with the StoryArc links of their events',
            "Names merged into another on StoryArc's Entity tab:", "3, with the file's 1",
            'Locked to:', '2 chats, unlocked',
            'Auto-sync:', 'on, turned off',
            'Import replaces them. Cancel leaves everything as it is.',
        ]);
        expect(importCollection).not.toHaveBeenCalled();
    });

    it('says it replaces nothing when no collection here has the ID, and imports once confirmed', async () => {
        host.fileData = collectionFile({ storyEntityMerges: {}, storyEntityHiddenNames: [] });
        host.target = targetHere({}, host.fileData);

        const sentences = await pressImport();

        expect(sentences).not.toContain('Import replaces, in the collection here with this ID:');
        expect(sentences.at(-1)).toBe('Import adds it and replaces nothing here. Cancel leaves everything as it is.');
        await vi.waitFor(() => expect(importCollection).toHaveBeenCalledWith(host.fileData, SETTINGS, { overwrite: true }));
    });

    it('names the ID it imports under when the file carries no typed name, never the old ID a file whose ID was changed by hand still carries', async () => {
        const branchId = 'vf_eventbase_qdrant_heron_tamsin_bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
        host.answer = false;
        host.fileData = { ...collectionFile({ storyEntityMerges: {}, storyEntityHiddenNames: [] }), collection: { id: branchId, name: COLLECTION_ID } };
        host.target = { ...targetHere({}, host.fileData), collectionId: branchId, registryKey: `qdrant:${branchId}`, file: { settings: host.fileData.settings, typedName: undefined } };

        const sentences = await pressImport();

        expect(sentences.slice(0, 3)).toEqual(['Import this collection?', 'Name:', branchId]);
        expect(sentences).not.toContain(COLLECTION_ID);
        expect(importCollection).not.toHaveBeenCalled();
    });

    it('keeps the StoryArc lists of the collection a file from VectFox 3.6 replaces, and says so', async () => {
        host.answer = false;
        host.fileData = collectionFile(RELEASED_FILE_SETTINGS);
        host.target = targetHere({ chunkCount: 40, meta: { ...EMPTY_META, storyEntityMerges: MERGES_HERE, storyEntityHiddenNames: ['Guard'] } }, host.fileData);

        const sentences = await pressImport();

        expect(sentences).not.toContain("StoryArc's Entity tab:");
        expect(sentences.slice(-5)).toEqual([
            'Deleted:', '40 chunks, with the StoryArc links of their events',
            'Kept, as the file carries none:', '3 names merged into another, 1 name hidden',
            'Import replaces them. Cancel leaves everything as it is.',
        ]);
    });

    // The first scan is the one opening makes; the second is the import's, which reads the chunk counts it left.
    it('scans the collections again once it has imported', async () => {
        host.fileData = collectionFile({ storyEntityMerges: {}, storyEntityHiddenNames: [] });
        host.target = targetHere({ chunkCount: 1822 }, host.fileData);

        await pressImport();

        await vi.waitFor(() => expect(loadAllCollections).toHaveBeenCalledTimes(2));
        expect(loadAllCollections).toHaveBeenNthCalledWith(1, SETTINGS, true);
        expect(loadAllCollections).toHaveBeenLastCalledWith(SETTINGS, true);
    });

    it('scans the collections again when the import is stopped, as it may have written part of the file', async () => {
        importCollection.mockRejectedValueOnce(Object.assign(new Error('Import stopped by user'), { name: 'AbortError' }));
        host.fileData = collectionFile({ storyEntityMerges: {}, storyEntityHiddenNames: [] });
        host.target = targetHere({ chunkCount: 1822 }, host.fileData);

        await pressImport();

        await vi.waitFor(() => expect(loadAllCollections).toHaveBeenCalledTimes(2));
        expect(globalThis.toastr.info).toHaveBeenCalledWith('Import stopped', 'VectFox');
        expect(loadAllCollections).toHaveBeenLastCalledWith(SETTINGS, true);
    });
});
