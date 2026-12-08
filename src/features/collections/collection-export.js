/**
 * ============================================================================
 * VECTFOX COLLECTION EXPORT/IMPORT
 * ============================================================================
 * Handles exporting collections to portable JSON files and importing them back.
 *
 * Exports include:
 * - Full chunk text and metadata
 * - Vector embeddings (for direct import without re-embedding)
 * - Embedding source/model info (so user knows what settings to use)
 *
 * On import, if user's settings match the export's source/model, vectors are
 * imported directly. Otherwise, user is warned to switch settings.
 *
 * @author Kritblade
 * ============================================================================
 */

import { getContext } from '../../sillytavern/chat.js';
import { getRequestHeaders } from '../../sillytavern/requests.js';
import { saveSettingsDebounced } from '../../sillytavern/settings.js';
import { getStringHash } from '../../sillytavern/identifiers.js';
import { copiedPointId, getSavedHashes, insertVectorItems, purgeVectorIndex, encodeSparseVector, qdrantTarget, textWithKeywordSuffix } from '../vector-backend/index.js';
import {
    getCollectionMeta,
    setCollectionMeta,
    clearCollectionLock,
    getCollectionCharacterLockCount,
    getCollectionLockCount,
    getEffectiveScope,
} from './collection-metadata.js';
import {
    clearStateOfDeletedOrImportedCollection,
    collectionNameOf,
    registerCollection,
} from './collection-loader.js';
import { storyArcListsOfFile, typedNameOfFile } from './collection-import-core.js';
import { retiredContentKindOf } from './retired-content-collections-core.js';
import { buildRegistryKey, normalizeBackendForId, remapCollectionIdToBackend, remapCollectionIdToHandle, sanitizeHandleId } from '../../shared/collection-ids.js';
import { getModelFromSettings, refuseSillyTavernEmbeddingRoute } from '../embedding/index.js';
import { progressTracker } from '../../shared/progress-tracker.js';
import { log } from '../../sillytavern/log.js';
import { formatBytes } from '../../shared/byte-size.js';
import { exportFileHeader } from '../../shared/export-file-header.js';
import { readErrorBody } from '../../shared/server-error-text.js';

// ============================================================================
// HELPERS
// ============================================================================

// Scope resolution: getEffectiveScope in src/features/collections/collection-metadata.js, the single
// source of truth — see Doc/technical/collection_helper.md (scope handling).

// ============================================================================
// CONSTANTS
// ============================================================================

/** File extension for VectFox exports */
export const EXPORT_FILE_EXTENSION = '.vectfox.json';

/**
 * What an export file holds: 'collection' for a collection export, of one collection or several (`type: 'multi'`),
 * or the `type` a row's own file names, as a StoryArc links file and LoreBase's keys and vectors files do. The
 * Database Browser's Import a collection takes a collection file, and a LoreBase file into the lorebook it names, and
 * names the row that takes a StoryArc links file.
 * @param {unknown} data - Parsed JSON
 * @returns {string}
 */
export function exportFileKind(data) {
    return typeof data?.type === 'string' && data.type !== 'multi' ? data.type : 'collection';
}

// Backend-name helpers (normalizeBackendForId, remapCollectionIdToBackend) come from
// src/shared/collection-ids.js, the single source of truth — see Doc/technical/collection_helper.md
// (single-source-of-truth rule).

// ============================================================================
// EXPORT FUNCTIONS
// ============================================================================

/**
 * Fetches chunks with vectors from the backend
 * @param {string} collectionId - Collection to fetch from
 * @param {object} settings - VectFox settings
 * @returns {Promise<Array>} Chunks with vectors
 */
async function fetchChunksWithVectors(collectionId, settings) {
    const backendName = settings.vector_backend || 'standard';
    const target = backendName === 'qdrant' ? qdrantTarget(collectionId, settings) : { collectionId, filters: {} };
    const response = await fetch('/api/plugins/similharity/chunks/list', {
        method: 'POST',
        headers: getRequestHeaders(),
        body: JSON.stringify({
            backend: backendName === 'standard' ? 'vectra' : backendName,
            collectionId: target.collectionId,
            filters: target.filters,
            source: settings.embedding_provider || 'transformers',
            model: getModelFromSettings(settings),
            limit: 50000, // High limit to get all chunks
            includeVectors: true, // Include the actual embedding vectors
            // Qdrant scroll batch — pure read, no indexing overhead, so push past the
            // default 100 to amortize round-trip latency. 500 keeps each scroll well
            // under Qdrant's 16-32 MB/request target even for 4096-dim + long text.
            scrollLimit: 500,
        }),
    });

    if (!response.ok) {
        throw new Error(`Failed to fetch chunks: ${response.status} ${response.statusText}`);
    }

    const data = await response.json();
    if (!data.success || !data.items) {
        throw new Error('Invalid response from chunks API');
    }

    return data.items;
}

/**
 * Fetches every chunk of a collection in the portable shape that export files
 * store and the import path inserts: `{ hash, text, index, vector, metadata }`.
 *
 * Qdrant returns `vector` as a plain array for unnamed-vector collections, but as
 * `{ '': [dense], text_sparse: {indices, values} }` for named-vector collections
 * (nativeSparse). The dense array is unwrapped so the import side
 * (`Array.isArray`) accepts it and inserts without re-embedding; the sparse
 * vector is recomputed from the text on insert. `vector` is null when the
 * backend returned none.
 *
 * @param {string} collectionId - Collection to fetch from
 * @param {object} settings - VectFox settings
 * @returns {Promise<Array<{ hash: number|string, text: string, index: number, vector: number[]|null, metadata: object }>>}
 */
export async function fetchPortableChunks(collectionId, settings) {
    const rawChunks = await fetchChunksWithVectors(collectionId, settings);
    return rawChunks.map(item => {
        const meta = item.metadata || item;
        let rawVector = item.vector || meta.vector || null;
        if (rawVector && typeof rawVector === 'object' && !Array.isArray(rawVector)) {
            rawVector = rawVector[''] ?? null;
        }
        return {
            hash: meta.hash || item.hash,
            text: meta.text || item.text || '',
            index: meta.index ?? item.index,
            vector: rawVector,
            metadata: {
                ...meta,
                keywords: meta.keywords || [],
            },
        };
    });
}

// How an export works out the windows read it writes for EventBase's pointer: index.js hands it EventBase's
// windowsReadForExport at startup, so this feature does not import eventbase.
let eventBaseWindowsForExport = null;

/**
 * Sets how an export works out the windows read it writes for EventBase's pointer.
 * @param {(recordWindows: string[], chunks: object[]) => string[]} windowsRead
 */
export function setEventBaseWindowsForExport(windowsRead) {
    eventBaseWindowsForExport = windowsRead;
}

/**
 * EventBase's pointer as a file carries it: every window read, the record's and those the exported events show, so
 * the file stands on its own on any backend, and no trim mark, as the imported record lists them all.
 *
 * @param {object} progress - The collection's eventbaseProgress
 * @param {object[]} chunks - The exported points
 * @returns {object}
 */
function exportedEventBaseProgress(progress, chunks) {
    if (!eventBaseWindowsForExport) throw new Error('no windows-read function set: index.js calls setEventBaseWindowsForExport() at startup');
    const parts = { ...progress };
    delete parts.isTrimmed;
    const extractedWindows = eventBaseWindowsForExport(parts.extractedWindows ?? [], chunks);
    if (extractedWindows.length > 0) parts.extractedWindows = extractedWindows;
    return parts;
}

/**
 * Exports a single collection to a portable JSON format (includes vectors)
 * @param {string} collectionId - The collection to export
 * @param {object} settings - VectFox settings
 * @param {object} collectionInfo - Optional collection info (backend, source, model)
 * @returns {Promise<object>} Export data object
 */
export async function exportCollection(collectionId, settings, collectionInfo = {}) {
    progressTracker.show('Exporting Collection', 3, 'Steps');
    progressTracker.updateCurrentItem(collectionId);

    // Use collection-specific settings if provided (for multi-backend support).
    // Note: model is NOT set here as a flat key — it's looked up via
    // getModelFromSettings(exportSettings) wherever needed, since the real value
    // lives under the provider-specific field (embedding_openrouter_model, embedding_ollama_model, …).
    const exportSettings = {
        ...settings,
        vector_backend: collectionInfo.backend || settings.vector_backend,
        source: collectionInfo.source || settings.embedding_provider,
    };

    try {
        // Step 1: Get collection metadata
        progressTracker.updateProgress(1, 'Loading metadata...');
        // Metadata (display name, StoryArc's lists, …) lives under the
        // registry-key form; callers pass the bare ID.
        const collectionMeta = getCollectionMeta(buildRegistryKey(collectionId, exportSettings));

        // Step 2: Get all chunks WITH vectors
        progressTracker.updateProgress(2, 'Loading chunks and vectors...');
        const chunks = await fetchPortableChunks(collectionId, exportSettings);

        progressTracker.updateChunks(chunks.length);

        // Step 3: Build export object
        progressTracker.updateProgress(3, 'Building export...');

        // Get vector dimension from first chunk that has a vector
        const sampleVector = chunks.find(c => c.vector)?.vector;
        const vectorDimension = sampleVector ? sampleVector.length : null;
        const chunksWithVectors = chunks.filter(c => c.vector).length;

        const exportData = {
            ...exportFileHeader(),

            // Embedding info - CRITICAL for import compatibility
            // NOTE: source + model must match for vectors to be compatible
            // backend is just storage location - vectors work across backends
            embedding: {
                source: exportSettings.embedding_provider || 'transformers',
                model: getModelFromSettings(exportSettings),
                backend: exportSettings.vector_backend || 'standard', // For reference only
                dimension: vectorDimension,
                hasVectors: chunksWithVectors > 0,
            },

            // Collection info
            collection: {
                id: collectionId,
                name: collectionMeta.displayName || collectionId,
                description: collectionMeta.description || '',
                contentType: collectionMeta.contentType || detectContentType(collectionId),
                // collectionMeta.scope is auto-resolved by getCollectionMeta
                // — see Doc/technical/collection_helper.md (scope handling).
                scope: collectionMeta.scope,
                tags: collectionMeta.tags || [],
                color: collectionMeta.color,
                createdAt: collectionMeta.createdAt,
            },

            // Settings that affect behavior
            settings: {
                // StoryArc's merged entity names, and the names its Entity tab hides
                storyEntityMerges: collectionMeta.storyEntityMerges || {},
                storyEntityHiddenNames: collectionMeta.storyEntityHiddenNames || [],
                // EventBase's pointer, how far it has read the chat into this collection, so its import carries on from there
                ...(collectionMeta.eventbaseProgress ? { eventbaseProgress: exportedEventBaseProgress(collectionMeta.eventbaseProgress, chunks) } : {}),
                // Entity-Lore's record of the entries written from these events, and of the names it checked
                ...(collectionMeta.entityLore ? { entityLore: collectionMeta.entityLore } : {}),
            },

            // Chunks (text + metadata + vectors)
            chunks: chunks,

            // Stats
            stats: {
                chunkCount: chunks.length,
                chunksWithVectors,
                hasText: chunks.filter(c => c.text).length,
                hasKeywords: chunks.filter(c => c.metadata?.keywords?.length > 0).length,
            },
        };

        progressTracker.complete(true, `Exported ${chunks.length} chunks`);
        return exportData;

    } catch (error) {
        progressTracker.addError(error.message);
        progressTracker.complete(false, 'Export failed');
        throw error;
    }
}

/**
 * Downloads export data as a JSON file
 * @param {object} exportData - The export data object
 * @param {string} filename - Optional filename (without extension)
 */
export function downloadExport(exportData, filename = null) {
    const defaultName = exportData.type === 'multi'
        ? `vectfox-export-${exportData.stats.totalCollections}-collections`
        : `vectfox-${exportData.collection?.id || 'collection'}`;

    const rawName = filename || defaultName;
    // Strip emojis, colons, and other characters that are invalid or ugly in filenames.
    // Preserves letters (including CJK), digits, hyphens, dots, and underscores.
    const sanitized = String(rawName)
        .replace(/\p{Emoji_Presentation}|\p{Extended_Pictographic}/gu, '')
        // eslint-disable-next-line no-control-regex -- control characters are not allowed in file names
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
        .replace(/\s+/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_+|_+$/g, '')
        .substring(0, 120)
        || defaultName;

    const finalFilename = sanitized + EXPORT_FILE_EXTENSION;

    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = finalFilename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    log.lifecycle(`VectFox Export: Downloaded ${finalFilename}`);
}

// ============================================================================
// IMPORT FUNCTIONS
// ============================================================================

/**
 * Validates an import file structure and checks embedding compatibility
 * @param {object} data - Parsed JSON data
 * @param {object} currentSettings - Current VectFox settings (to check compatibility)
 * @returns {{ valid: boolean, errors: string[], warnings: string[], compatible: boolean, embeddingInfo: object }}
 */
export function validateImportData(data, currentSettings = {}) {
    const errors = [];
    const warnings = [];

    // Check version
    if (!data.version) {
        errors.push('Missing version field');
    } else if (!data.version.startsWith('1.')) {
        warnings.push(`Export version ${data.version} may not be fully compatible`);
    }

    // Check for collections
    const isMulti = data.type === 'multi';
    const collections = isMulti ? data.collections : [data];

    if (!collections || collections.length === 0) {
        errors.push('No collections found in export file');
    }

    // Check embedding compatibility
    let embeddingInfo = null;
    let compatible = true;

    for (const col of collections) {
        if (!col.collection?.id) {
            errors.push('Collection missing ID');
        } else if (retiredContentKindOf(col.collection.id, col.collection.contentType)) {
            errors.push(`${col.collection.id}: Vectorize Content no longer reads character cards, documents, web pages, wikis or YouTube, so VectFox does not import their collections.`);
        }
        if (!col.chunks || !Array.isArray(col.chunks)) {
            errors.push(`Collection ${col.collection?.id || 'unknown'} has no chunks array`);
        } else {
            const chunksWithoutText = col.chunks.filter(c => !c.text);
            if (chunksWithoutText.length > 0) {
                warnings.push(`${col.collection?.id}: ${chunksWithoutText.length} chunks have no text (will be skipped)`);
            }
        }

        // Check embedding info
        if (col.embedding) {
            embeddingInfo = col.embedding;
            const hasVectors = col.chunks?.some(c => c.vector);

            if (hasVectors && currentSettings.embedding_provider) {
                // Check if current settings match export
                const currentModel = getModelFromSettings(currentSettings);
                const sourceMatch = col.embedding.source === currentSettings.embedding_provider;
                const modelMatch = !col.embedding.model || !currentModel ||
                    col.embedding.model === currentModel;

                if (!sourceMatch || !modelMatch) {
                    compatible = false;
                    warnings.push(
                        `Embedding mismatch: Export used ${col.embedding.source}/${col.embedding.model || 'default'}, ` +
                        `but you're using ${currentSettings.embedding_provider}/${currentModel || 'default'}. ` +
                        `Switch your settings to match, or vectors will be re-embedded.`
                    );
                }
            }
        }
    }

    return {
        valid: errors.length === 0,
        errors,
        warnings,
        compatible,
        embeddingInfo,
        stats: {
            collectionCount: collections.length,
            totalChunks: collections.reduce((sum, c) => sum + (c.chunks?.length || 0), 0),
            chunksWithVectors: collections.reduce((sum, c) =>
                sum + (c.chunks?.filter(ch => ch.vector)?.length || 0), 0),
        },
    };
}

/**
 * Inserts chunks directly with pre-computed vectors (bypasses embedding).
 * Takes the portable chunk shape returned by {@link fetchPortableChunks}.
 * @param {string} collectionId - Collection to insert into
 * @param {Array} chunks - Chunks with vectors
 * @param {object} settings - VectFox settings
 * @param {Function} [onBatchProgress] - Called after each batch: (insertedSoFar, total)
 * @param {AbortSignal} [abortSignal] - Cancel between batches
 */
export async function insertChunksWithVectors(collectionId, chunks, settings, onBatchProgress, abortSignal = null) {
    const backendName = settings.vector_backend || 'standard';
    if (backendName === 'standard') {
        refuseSillyTavernEmbeddingRoute(settings.embedding_provider, 'An import into the Standard backend goes through SillyTavern\'s own route, so import into Qdrant instead.');
    }
    const model = getModelFromSettings(settings);

    // Batch to avoid 413. Qdrant accepts up to 32 MB per request; live ingestion uses 100
    // (src/features/vector-backend/qdrant.js). Per-batch overhead (collection metadata GETs + wait=true index)
    // dominates total time, so larger batches roughly amortize that cost. 100 chunks ≈ 5 MB
    // for 4096-dim vectors — well under the limit.
    const BATCH_SIZE = 100;
    const target = backendName === 'qdrant' ? qdrantTarget(collectionId, settings) : { collectionId, filters: {} };
    const items = chunks.map(c => {
        // A copy keeps its source's hash: in the shared collection it is stored under an ID of this collection.
        const id = copiedPointId(collectionId, c.hash, settings);
        const item = {
            ...(id ? { id } : {}),
            hash: c.hash,
            text: c.text,
            index: c.index,
            vector: c.vector,
            // In vectfox_main each point names its collection; an exported point still names the one it came from.
            metadata: { ...(c.metadata || {}), ...target.filters },
        };
        // Qdrant's A3 hybrid path needs a sparse vector per point (text_sparse named slot), built as the live
        // insert builds it: from the text with its keywords appended, which replaces a suffix text read back
        // from a Qdrant collection already carries. The stored `text` is never changed here.
        if (backendName === 'qdrant') {
            item.sparseVector = encodeSparseVector(textWithKeywordSuffix(item.text || '', item.metadata.keywords));
        }
        return item;
    });

    let inserted = 0;
    for (let i = 0; i < items.length; i += BATCH_SIZE) {
        if (abortSignal?.aborted) {
            throw Object.assign(new Error('Import stopped by user'), { name: 'AbortError' });
        }
        const batch = items.slice(i, i + BATCH_SIZE);

        let response;
        if (backendName === 'standard') {
            // Standard backend always uses native ST API — plugin is Qdrant-only
            response = await fetch('/api/vector/insert', {
                method: 'POST',
                headers: getRequestHeaders(),
                body: JSON.stringify({
                    collectionId,
                    source: settings.embedding_provider || 'transformers',
                    model,
                    items: batch.map(item => ({
                        hash: item.hash,
                        text: item.text || '',
                        index: item.index ?? 0,
                    })),
                    embeddings: Object.fromEntries(batch.map(item => [item.text || '', item.vector])),
                }),
            });
        } else {
            response = await fetch('/api/plugins/similharity/chunks/insert', {
                method: 'POST',
                headers: getRequestHeaders(),
                body: JSON.stringify({
                    backend: backendName === 'standard' ? 'vectra' : backendName,
                    collectionId: target.collectionId,
                    source: settings.embedding_provider || 'transformers',
                    model,
                    items: batch,
                    // qdrant requires nativeSparse=true so the collection is created with text_sparse
                    // index (BM25 hybrid search). Without it, hybrid queries fail with "Not existing
                    // vector name error: text_sparse".
                    ...(backendName === 'qdrant' && {
                        nativeSparse: true,
                        cjkTokenizerMode: settings.cjk_tokenizer_mode || null,
                    }),
                }),
            });
        }

        if (!response.ok) {
            const error = await readErrorBody(response);
            throw new Error(`Failed to insert chunks: ${error}`);
        }

        inserted += batch.length;
        if (typeof onBatchProgress === 'function') {
            onBatchProgress(inserted, items.length);
        }
    }

    // This writer bypasses vector-api.js's insertVectorItems
    // (it hits /chunks/insert directly with pre-computed vectors), so the cache
    // invalidation in that path doesn't fire here. Clear corpus-IDF cache so the
    // next BM25 query rebuilds with the just-inserted chunks counted in df.
    // Best-effort + dynamic import — failure must not break the import flow.
    if (chunks.length > 0) {
        try {
            const mod = await import('../vector-backend/index.js');
            mod.clearCorpusStatsCache(collectionId);
        } catch (err) {
            log.warn(`VectFox Import: corpus-stats cache clear failed for ${collectionId} (BM25 stats stay stale until the next rebuild):`, err);
        }
    }
}

/**
 * The collection an import writes to: the file's ID, or the one given, with both of its identity segments moved to
 * this setup:
 *   backend — e.g. vf_eventbase_qdrant_wanderer_... → vf_eventbase_standard_wanderer_...
 *   handle  — e.g. vf_eventbase_standard_wanderer_... → vf_eventbase_standard_heron_...
 * Without the handle move the collection keeps the exporter's persona, and the Database Browser's persona filter
 * hides it from the importing user (creatorHandle never matches); importCollection stamps creatorHandle too.
 * Its metadata goes under the registry-key form ("backend:id"), the key setCollectionLock, cleanupOrphanedMeta and
 * the loader's ensureCollectionMeta use: at the bare ID it would land in a bucket the orphan cleanup removes at once.
 *
 * @param {object} exportData - Single collection export data
 * @param {object} settings - VectFox settings
 * @param {string} [givenId] - An ID to import under instead of the file's
 * @returns {{sourceId: string, collectionId: string, registryKey: string}}
 * @throws {Error} When neither the file nor the caller gives an ID
 */
function importTargetOf(exportData, settings, givenId) {
    const sourceId = givenId || exportData.collection?.id;
    if (!sourceId) throw new Error('No collection ID specified');
    const backendMoved = remapCollectionIdToBackend(sourceId, normalizeBackendForId(settings.vector_backend));
    const collectionId = remapCollectionIdToHandle(backendMoved, sanitizeHandleId(getContext()?.name1));
    return { sourceId, collectionId, registryKey: buildRegistryKey(collectionId, settings) };
}

/**
 * The collection here that importing a file writes over, read before the Database Browser asks: its chunk count from
 * the backend, its record, its name and its locks, with what of the file decides what it keeps
 * (describeImportOverCollection, collection-import-core.js). A count the backend refuses is null, and logged.
 *
 * @param {object} exportData - Single collection export data
 * @param {object} settings - VectFox settings
 * @returns {Promise<{collectionId: string, registryKey: string, here: {name: string, chunkCount: number|null,
 *     meta: object, chatLockCount: number, characterLockCount: number}, file: {settings?: object, typedName?: string}}>}
 * @throws {Error} When the file gives no ID
 */
export async function readImportTarget(exportData, settings) {
    const { sourceId, collectionId, registryKey } = importTargetOf(exportData, settings);
    let chunkCount = null;
    try {
        chunkCount = (await getSavedHashes(collectionId, settings)).length;
    } catch (error) {
        log.warn(`VectFox Import: could not count the chunks of ${collectionId}, which an import replaces:`, error);
    }
    return {
        collectionId,
        registryKey,
        here: {
            name: collectionNameOf(registryKey),
            chunkCount,
            meta: getCollectionMeta(registryKey),
            chatLockCount: getCollectionLockCount(registryKey),
            characterLockCount: getCollectionCharacterLockCount(registryKey),
        },
        file: { settings: exportData.settings, typedName: typedNameOfFile(exportData.collection, sourceId) },
    };
}

/**
 * Imports a collection from export data
 * Uses pre-computed vectors if available and settings match, otherwise re-embeds
 * The collection's EventBase pointer goes first; a whole import writes the file's, so the collection carries on
 * from it, and a file with none leaves none, so its next read reports what the collection holds now.
 * StoryArc's lists the file carries replace the collection's; one it lacks leaves the collection's as it is, as a
 * file from VectFox 3.6 or earlier carries none (storyArcListsOfFile).
 *
 * @param {object} exportData - Single collection export data (or one item from multi-export)
 * @param {object} settings - VectFox settings
 * @param {object} options - Import options
 * @param {string} options.collectionId - Override collection ID (for rename/duplicate)
 * @param {boolean} options.overwrite - If true, purge existing collection first
 * @param {boolean} options.forceReembed - If true, re-embed even if vectors exist
 * @returns {Promise<{ success: boolean, collectionId: string, chunkCount: number, usedVectors: boolean, errors: string[] }>}
 */
export async function importCollection(exportData, settings, options = {}) {
    const sourceCollection = exportData.collection || {};
    const { sourceId, collectionId, registryKey } = importTargetOf(exportData, settings, options.collectionId);
    const targetHandle = sanitizeHandleId(getContext()?.name1);
    if (collectionId !== sourceId) {
        const srcLabel = normalizeBackendForId(exportData.embedding?.backend || '?');
        log.verbose(`VectFox Import: remapped collection ID (backend ${srcLabel} → ${normalizeBackendForId(settings.vector_backend)}, handle → ${targetHandle}): "${sourceId}" → "${collectionId}"`);
    }

    const chunks = exportData.chunks || [];
    const validChunks = chunks.filter(c => c.text && c.text.trim());

    if (validChunks.length === 0) {
        throw new Error('No valid chunks to import (all chunks missing text)');
    }

    // ─── H-3 mitigation ───────────────────────────────────────────────────
    // Reject imports that carry payloads which would cause passive harm
    // post-import: NaN/Infinity vectors produce NaN similarity scores and
    // silently break retrieval.
    //
    // Vector validation: any non-finite component (NaN, ±Infinity) would
    // pollute similarity calculations downstream. Reject the whole import
    // if any vector contains one — better than silently storing broken
    // vectors and watching retrieval scores come back as NaN. No magnitude
    // bound — providers vary, normalization is provider-specific.
    //
    // Also enforce vector-dimension consistency across all chunks: Qdrant
    // rejects dim-mismatch at insert time (reactive), but Standard/Vectra
    // accepts whatever it's given, so a mixed-dim import would silently
    // corrupt every subsequent cosine query with no clear error pointing
    // at the cause. Catch it here once, with an actionable message.
    let importDim = null;
    for (let i = 0; i < validChunks.length; i++) {
        const v = validChunks[i].vector;
        if (!v || !Array.isArray(v)) continue; // skip — will be re-embedded
        for (let j = 0; j < v.length; j++) {
            if (!Number.isFinite(v[j])) {
                throw new Error(`Chunk ${i} vector has non-finite component at index ${j} (value: ${v[j]}). Refusing to import.`);
            }
        }
        if (importDim === null) {
            importDim = v.length;
        } else if (v.length !== importDim) {
            throw new Error(
                `Vector dimension mismatch: chunk 0 has dim=${importDim}, ` +
                `chunk ${i} has dim=${v.length}. All vectors in an import must share one dimension. ` +
                `Refusing to import.`
            );
        }
    }
    // ─── end H-3 mitigations ──────────────────────────────────────────────

    // Check if we can use pre-computed vectors
    const embeddingInfo = exportData.embedding || {};
    const chunksWithVectors = validChunks.filter(c => c.vector && Array.isArray(c.vector));
    const canUseVectors = !options.forceReembed &&
        chunksWithVectors.length === validChunks.length &&
        embeddingInfo.source === settings.embedding_provider &&
        (!embeddingInfo.model || !getModelFromSettings(settings) || embeddingInfo.model === getModelFromSettings(settings));

    const totalSteps = 4;
    progressTracker.show('Importing Collection', totalSteps, 'Steps');
    progressTracker.updateCurrentItem(collectionId);
    progressTracker.updateChunks(validChunks.length);

    const abortController = new AbortController();
    progressTracker.setCancelHandler(() => abortController.abort('user-stop'));

    const errors = [];

    try {
        // Step 1: Handle existing collection
        progressTracker.updateProgress(1, 'Preparing collection...');

        // The record a replaced collection left keeps its fields through setCollectionMeta's merge, but its
        // EventBase pointer describes events this import replaces: it goes now, and only a whole import writes the
        // file's.
        if (getCollectionMeta(registryKey).eventbaseProgress) setCollectionMeta(registryKey, { eventbaseProgress: undefined });

        if (options.overwrite) {
            try {
                await purgeVectorIndex(collectionId, settings);
                log.verbose(`VectFox Import: Purged existing collection ${collectionId}`);
            } catch (e) {
                // Collection might not exist, that's fine - log at verbose
                log.verbose(`VectFox Import: Could not purge ${collectionId} (may not exist):`, e.message);
            }
        }

        if (abortController.signal.aborted) {
            throw Object.assign(new Error('Import stopped by user'), { name: 'AbortError' });
        }

        // Step 2: Prepare chunks
        progressTracker.updateProgress(2, 'Preparing chunks...');

        const preparedChunks = validChunks.map((chunk, index) => ({
            text: chunk.text,
            index: chunk.index ?? index,
            hash: getStringHash(chunk.text),
            vector: canUseVectors ? chunk.vector : undefined,
            metadata: chunk.metadata || {},
        }));

        // Step 3: Insert chunks
        if (canUseVectors) {
            // Direct insert with pre-computed vectors (fast!)
            progressTracker.updateEmbeddingProgress(0, preparedChunks.length);
            progressTracker.updateProgress(3, `Inserting ${preparedChunks.length} chunks (using existing vectors)...`);
            try {
                await insertChunksWithVectors(collectionId, preparedChunks, settings, (done, total) => {
                    progressTracker.updateEmbeddingProgress(done, total);
                }, abortController.signal);
                log.lifecycle(`VectFox Import: Inserted ${preparedChunks.length} chunks with pre-computed vectors`);
            } catch (error) {
                if (error?.name === 'AbortError') throw error;
                throw new Error(`Failed to insert chunks: ${error.message}`);
            }
        } else {
            // Need to embed (slow)
            progressTracker.updateProgress(3, `Embedding ${preparedChunks.length} chunks...`);
            try {
                // Each keeps the hash it was exported with: in the shared collection it is stored under an ID of this
                // collection, as insertChunksWithVectors stores a copy.
                const chunksWithIds = preparedChunks.map(chunk => {
                    const id = copiedPointId(collectionId, chunk.hash, settings);
                    return id ? { ...chunk, id } : chunk;
                });
                await insertVectorItems(collectionId, chunksWithIds, settings, null, abortController.signal);
                log.lifecycle(`VectFox Import: Embedded and inserted ${preparedChunks.length} chunks`);
            } catch (error) {
                if (error?.name === 'AbortError') throw error;
                throw new Error(`Failed to embed chunks: ${error.message}`);
            }
        }

        // Step 4: Save metadata
        progressTracker.updateProgress(4, 'Saving metadata...');

        // Import is treated as a conversion → activation state must start fresh.
        // Clear the chat locks of a prior collection with the same ID first, so the
        // chat_lock_index reverse map stays consistent; its character locks and autoSync
        // are zeroed via importedMeta below.
        clearCollectionLock(registryKey);

        // Collection-level metadata
        const importedMeta = {
            enabled: true,
            // Only a name the user typed is kept; without one the loader shows the automatic name.
            displayName: typedNameOfFile(sourceCollection, sourceId),
            description: sourceCollection.description || '',
            // Import side: sourceCollection comes from the export file payload
            // (not getCollectionMeta), so its scope is untrusted. Use the
            // canonical resolver explicitly. See Doc/technical/collection_helper.md.
            scope: getEffectiveScope(collectionId, sourceCollection),
            tags: sourceCollection.tags || [],
            color: sourceCollection.color,
            contentType: sourceCollection.contentType,
            createdAt: new Date().toISOString(),
            importedFrom: exportData.exportDate,
            importedAt: new Date().toISOString(),
            // Re-home under the importing persona: the ID handle was rewritten above,
            // but stamp creatorHandle explicitly too so ownership is authoritative and
            // doesn't depend on registerCollection's name-parse heuristic.
            creatorHandle: targetHandle,
            // Convert = unchecked: no character lock, auto-sync off.
            lockedToCharacterIds: [],
            autoSync: false,
        };

        // Merge with exported settings
        if (exportData.settings) {
            // StoryArc's lists as the file carries them; a list it lacks leaves the collection's (storyArcListsOfFile).
            Object.assign(importedMeta, storyArcListsOfFile(exportData.settings));
            // Entity-Lore's record goes with the events it was counted from; a book the importing account lacks starts it over.
            if (exportData.settings.entityLore) importedMeta.entityLore = exportData.settings.entityLore;
            // Every chunk is in, so the collection carries on from the file's pointer. A file made before
            // EventBase's pointer was exported has none: the collection's first run then carries on from the
            // furthest window stored.
            const eventbaseProgress = eventBaseProgressOfFile(exportData.settings.eventbaseProgress);
            if (eventbaseProgress) importedMeta.eventbaseProgress = eventbaseProgress;
        }

        setCollectionMeta(registryKey, importedMeta);

        // Register collection with backend prefix so parseRegistryKey resolves the right backend
        registerCollection(registryKey);
        saveSettingsDebounced();

        const statusMsg = canUseVectors
            ? `Imported ${preparedChunks.length} chunks (used existing vectors)`
            : `Imported ${preparedChunks.length} chunks (re-embedded)`;
        progressTracker.complete(true, statusMsg);

        return {
            success: true,
            collectionId,
            chunkCount: preparedChunks.length,
            usedVectors: canUseVectors,
            errors,
        };

    } catch (error) {
        const isStopped = error?.name === 'AbortError' || String(error?.message || '').toLowerCase().includes('stopped by user');
        if (isStopped) {
            // Best-effort cleanup: the collection was purged in step 1 but a partial
            // batch may have been written. Purge again so the user doesn't end up with
            // a half-imported collection.
            try {
                await purgeVectorIndex(collectionId, settings);
            } catch (cleanupErr) {
                log.warn(`VectFox Import: purging "${collectionId}" after the stop failed, so it may hold part of the import:`, cleanupErr);
            }
            progressTracker.complete(false, 'Import stopped');
        } else {
            progressTracker.addError(error.message);
            progressTracker.complete(false, 'Import failed');
        }
        throw error;
    } finally {
        // Whatever the outcome, what is held in memory of the collection no longer matches it: its record
        // holds the file's pointer after a whole import, and none after a failed or stopped one.
        clearStateOfDeletedOrImportedCollection(collectionId);
        progressTracker.clearCancelHandler();
    }
}

// ============================================================================
// HELPERS
// ============================================================================

const isWindowFingerprintList = value => Array.isArray(value) && value.every(fingerprint => typeof fingerprint === 'string');
const isMessageCount = value => Number.isInteger(value) && value >= 0;

/**
 * The parts of an EventBase pointer a file carries that have their shape (the parts of `eventbaseProgress` in
 * eventbase-store.js): message counts for the tip, the auto-sync marker and the window size, and lists of window
 * fingerprints for the windows read and those that failed. Anything else in the file is left out.
 *
 * @param {unknown} value - `settings.eventbaseProgress` of an export file
 * @returns {object|undefined} The pointer to write, or undefined when the file has none
 */
function eventBaseProgressOfFile(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    const progress = {};
    if (isMessageCount(value.vectorizationTip)) progress.vectorizationTip = value.vectorizationTip;
    if (isWindowFingerprintList(value.extractedWindows)) progress.extractedWindows = [...value.extractedWindows];
    if (isWindowFingerprintList(value.unfinishedWindows) && value.unfinishedWindows.length) progress.unfinishedWindows = [...value.unfinishedWindows];
    if (isMessageCount(value.autoSyncStartMarker)) progress.autoSyncStartMarker = value.autoSyncStartMarker;
    if (Number.isInteger(value.windowSize) && value.windowSize > 0) progress.windowSize = value.windowSize;
    return Object.keys(progress).length ? progress : undefined;
}

/**
 * Detects content type from collection ID pattern
 * @param {string} collectionId
 * @returns {string}
 */
function detectContentType(collectionId) {
    if (collectionId.includes('_chat_') || collectionId.includes('_eventbase_')) {
        return 'chat';
    }
    return 'unknown';
}

/** Upload size cap — generous enough for typical chat-history exports
 * (the largest collections we've seen in production are well under 100 MB
 * with vectors included). Caps the FileReader.readAsText() memory cost +
 * the subsequent JSON.parse() main-thread block. */
export const MAX_IMPORT_FILE_BYTES = 400 * 1024 * 1024; // 400 MB

/**
 * Reads and parses an import file
 * @param {File} file - File object from input
 * @returns {Promise<object>} Parsed JSON data
 */
export async function readImportFile(file) {
    if (file?.size > MAX_IMPORT_FILE_BYTES) {
        throw new Error(
            `Import file too large: ${formatBytes(file.size)} exceeds the ${formatBytes(MAX_IMPORT_FILE_BYTES)} limit. ` +
            `Split the export into smaller batches.`
        );
    }
    return new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = (e) => {
            try {
                const data = JSON.parse(e.target.result);
                resolve(data);
            } catch (error) {
                reject(new Error('Invalid JSON file', { cause: error }));
            }
        };

        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsText(file);
    });
}

/**
 * Gets info about an export file without full import
 * @param {object} data - Parsed export data
 * @returns {object} Summary info
 */
export function getExportInfo(data) {
    const isMulti = data.type === 'multi';
    const collections = isMulti ? data.collections : [data];

    // Get embedding info from first collection
    const firstCollection = collections[0] || {};
    const embeddingInfo = firstCollection.embedding || data.embedding || null;

    return {
        version: data.version,
        exportDate: data.exportDate,
        generator: data.generator,
        isMulti,
        collectionCount: collections.length,
        // Embedding info for compatibility check
        embedding: embeddingInfo,
        collections: collections.map(c => ({
            id: c.collection?.id,
            name: c.collection?.name || c.collection?.id,
            contentType: c.collection?.contentType,
            scope: c.collection?.scope,
            chunkCount: c.chunks?.length || 0,
            chunksWithVectors: c.chunks?.filter(ch => ch.vector)?.length || 0,
            hasSettings: !!c.settings,
            embedding: c.embedding,
        })),
        totalChunks: collections.reduce((sum, c) => sum + (c.chunks?.length || 0), 0),
        totalChunksWithVectors: collections.reduce((sum, c) =>
            sum + (c.chunks?.filter(ch => ch.vector)?.length || 0), 0),
    };
}
