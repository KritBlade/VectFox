/**
 * ============================================================================
 * QDRANT BACKEND (via Unified Plugin API)
 * ============================================================================
 * Uses the Similharity plugin's unified /chunks/* endpoints.
 * Backend: Qdrant (external vector database server)
 *
 * COLLECTION STRATEGY (configurable via settings.qdrant_multitenancy):
 *
 * MULTITENANCY MODE (qdrant_multitenancy = true):
 * - Uses a single shared collection: "vectfox_main"
 * - Each point carries its collection's ID in the indexed tenant field content_type
 * - Every request about a collection's points sends that tenant as a filter (qdrantTarget)
 * - More efficient for resource usage, suitable for smaller deployments
 *
 * SEPARATE COLLECTIONS MODE (qdrant_multitenancy = false, DEFAULT):
 * - Creates separate collections per content type/source
 * - Each chat vectorization gets its own collection
 * - Each character gets its own collection
 * - Better organization and isolation of data
 * - Recommended for production use
 *
 * Requires either a local Qdrant instance or Qdrant Cloud account.
 *
 * @author VectFox
 * ============================================================================
 */

import { getRequestHeaders } from '../../sillytavern/requests.js';
import { VectorBackend } from './backend-interface.js';
import {
    embeddingProfileRequestFields,
    getModelFromSettings,
    resolveProviderApiUrl,
    throwIfEmbeddingConfigError,
    warnIfEmbeddingSlow,
    fetchQueryEmbedding,
    fetchQueryEmbeddings,
} from '../embedding/index.js';
import { notifyInvalidModel } from '../../shared/model-config-notifier.js';
import { VECTOR_LIST_LIMIT } from '../../shared/constants.js';
import { log } from '../../sillytavern/log.js';
import { invalidateCollectionMetadata, settleTokenizerMismatch } from './tokenizer-lock.js';
import { buildRegistryKey } from '../../shared/collection-ids.js';
import { chunkPayload, textWithKeywordSuffix } from './stored-chunk.js';
import { readErrorBody } from '../../shared/server-error-text.js';
import { PLUGIN_UPDATE_INSTRUCTIONS, getPluginProbe, isSimilharityVersionBehind, similharityStanding } from '../../shared/similharity-plugin.js';
import { TENANTS_ANY_FILTER, TENANT_FIELD, qdrantTarget, stripRegistryPrefix } from './qdrant-target.js';

// What a successful insert calls with the collection's registry key, so the collection
// shows in the registry. The registry sits above the backends, so index.js sets it at startup.
let insertedCollectionRegistrar = null;

/**
 * Sets what QdrantBackend.insertVectorItems() calls after a successful insert.
 * @param {(registryKey: string) => void} registrar
 */
export function setInsertedCollectionRegistrar(registrar) {
    insertedCollectionRegistrar = registrar;
}

const BACKEND_TYPE = 'qdrant';

// The first Similharity that numbers every point it writes and serves its change route (POST /chunks/changes).
const CHANGE_NUMBERS_PLUGIN_VERSION = '3.4.19';

function _isDimensionMismatch(errorBody) {
    return typeof errorBody === 'string' && errorBody.includes('Vector dimension error');
}

/** What a vector size mismatch stopped, on each path that meets one. */
const VECTOR_SIZE_MISMATCH_OUTCOME = Object.freeze({ insert: 'nothing was stored', search: 'this search found nothing' });

/**
 * A vector size mismatch as Qdrant's error text gives it, such as "Vector dimension error: expected dim: 1024, got
 * 768": the Qdrant collection it happened in, the size its vectors have, and the size the embedding model makes, each
 * null when the text does not say.
 *
 * @param {string} errorBody
 * @param {string} collection - The Qdrant collection the request named
 * @returns {{collection: string, storedSize: number|null, modelSize: number|null}}
 */
function _vectorSizeMismatchOf(errorBody, collection) {
    const sizes = /expected dim[: ]+(\d+)[^0-9]+(\d+)/i.exec(errorBody);
    return { collection, storedSize: sizes ? Number(sizes[1]) : null, modelSize: sizes ? Number(sizes[2]) : null };
}

/**
 * The message for a Qdrant collection whose vector size differs from what the embedding model makes, naming it.
 *
 * @param {{collection: string, storedSize: number|null, modelSize: number|null}} mismatch - From _vectorSizeMismatchOf
 * @param {string} outcome - What the mismatch stopped, from VECTOR_SIZE_MISMATCH_OUTCOME
 * @returns {string}
 */
function _vectorSizeMismatchMessage({ collection, storedSize, modelSize }, outcome) {
    const mismatch = storedSize && modelSize
        ? `the Qdrant collection ${collection} holds vectors of size ${storedSize}, but the current embedding model makes size ${modelSize}`
        : `the Qdrant collection ${collection} holds vectors of another size than the current embedding model makes`;
    return `Embedding: ${mismatch}, so ${outcome}. Don't change the embedding model: a different vector size means re-vectorizing the whole collection. Switch back to the model you were using.`;
}

function _isTokenizerMismatch(errorBody) {
    return typeof errorBody === 'string' && errorBody.includes('Tokenizer mode mismatch');
}

/**
 * The message for an insert into a collection made with another CJK tokenizer than VectFox is set to, which
 * Similharity refuses, read from its error text, such as 'was built with "intl" but insert is using "jieba_tw"'.
 *
 * @param {string} errorBody
 * @returns {Promise<string>}
 */
async function _tokenizerMismatchMessage(errorBody) {
    const { languageModeLabel } = await import('../keyword-search/index.js');
    const modes = /built with \\?"([^"\\]+)\\?" but insert is using \\?"([^"\\]+)\\?"/.exec(errorBody);
    if (!modes) {
        return 'Keyword search: this collection was made with another CJK tokenizer than VectFox is set to, so nothing was stored. '
            + 'Set the CJK tokenizer back to the one it was made with, or delete this collection and vectorize it again.';
    }
    const madeWith = languageModeLabel(modes[1]);
    return `Keyword search: this collection was made with the CJK tokenizer "${madeWith}", and VectFox is set to "${languageModeLabel(modes[2])}", `
        + `so nothing was stored. Set the CJK tokenizer back to "${madeWith}", or delete this collection and vectorize it again.`;
}

/**
 * Tells the user a search met a vector size mismatch, in the sticky toast a wrong configuration raises.
 * @param {string} errorBody
 * @param {string} collection - The Qdrant collection the search named
 */
function _warnDimensionMismatch(errorBody, collection) {
    const message = _vectorSizeMismatchMessage(_vectorSizeMismatchOf(errorBody, collection), VECTOR_SIZE_MISMATCH_OUTCOME.search);
    log.error('[VectFox] Vector size mismatch:', message);
    notifyInvalidModel(message);
}

// A query request sent WITHOUT a queryVector embeds the search text server-side
// before touching Qdrant. Qdrant on LAN answers in <50ms, so a slow/504 response
// then almost always means the embedding provider is the bottleneck — not Qdrant.
// This note is appended to the failure logs of such requests so the embedding
// step is never misattributed to Qdrant.
function _embedTimeoutHint(settings) {
    const source = settings?.embedding_provider || 'transformers';
    return `NOTE: this request embeds server-side via '${source}' before querying Qdrant. Qdrant on LAN answers in <50ms, so a timeout/504 here points to the embedding provider ('${source}'), NOT Qdrant.`;
}

/**
 * Sends a read to one of Similharity's chunk routes with its signal. A request that throws, unless its signal cancelled
 * it, gets a console warning naming the read and how long it ran.
 * @param {string} route - The route under /api/plugins/similharity/chunks/
 * @param {object} body
 * @param {object} read
 * @param {string} read.name - The read, as the warning names it: 'queryCollection'
 * @param {number} read.startedAt - performance.now() when the read started
 * @param {AbortSignal|null} read.signal - Cancels the request
 * @param {string} [read.hint] - What the warning adds after the error
 * @returns {Promise<Response>}
 */
async function _postChunkRead(route, body, { name, startedAt, signal, hint = '' }) {
    try {
        return await fetch(`/api/plugins/similharity/chunks/${route}`, {
            method: 'POST',
            headers: getRequestHeaders(),
            body: JSON.stringify(body),
            signal,
        });
    } catch (error) {
        const failMs = (performance.now() - startedAt).toFixed(1);
        if (!signal?.aborted) log.warn(`[Qdrant timing] ${name} FAILED after ${failMs}ms (exception): ${error.message}${hint}`);
        throw error;
    }
}


/**
 * The embedding fields a plugin request carries besides the source and model: a URL-based provider's server URL,
 * Ollama's Keep model in memory, and on a llama.cpp, KoboldCPP or Custom profile its key's ID.
 *
 * @param {object} settings - VectFox settings
 * @returns {Promise<object>}
 * @throws {Error} With `code: 'invalid_model_config'`, when embedding runs on a profile that cannot be used
 */
async function getPluginProviderParams(settings) {
    const params = {};

    switch (settings.embedding_provider) {
        case 'ollama':
            params.apiUrl = resolveProviderApiUrl(settings, 'ollama');
            params.keep = !!settings.ollama_keep;
            // No apiKey: SillyTavern has no Ollama key, and the setAdditionalHeadersByType
            // call in its ollama-vectors.js adds no header for Ollama.
            break;
        case 'vllm':
            params.apiUrl = resolveProviderApiUrl(settings, 'vllm')
                ?.replace(/\/$/, '')
                .replace(/\/v1\/embeddings$/, '')
                .replace(/\/embeddings$/, '');
            // No apiKey passed: ST's vLLM embedding handler reads
            // SECRET_KEYS.VLLM server-side via setAdditionalHeadersByType.
            // Same rationale as src/features/vector-backend/standard.js — see comment there.
            break;
        default:
            break;
    }

    return { ...params, ...(await embeddingProfileRequestFields(settings)) };
}

export class QdrantBackend extends VectorBackend {
    async initialize(settings) {
        // Get Qdrant config from settings
        // Only send relevant config based on cloud vs local mode
        let config;

        if (settings.qdrant_use_cloud) {
            // Cloud mode: use URL. The Similharity plugin resolves the API key
            // server-side from ST's secret slot 'api_key_qdrant': with apiKey
            // null, its /backend/init/qdrant handler reads the key via readSecret()
            // before passing config to qdrantBackend.initialize.
            config = {
                url: settings.qdrant_url || null,
                apiKey: null,
                // Explicitly clear local settings to prevent conflicts
                host: null,
                port: null,
            };
            log.verbose('VectFox: Initializing Qdrant Cloud:', config.url);
        } else {
            // Local mode: use host and port
            config = {
                host: settings.qdrant_host || '127.0.0.1',
                port: settings.qdrant_port || 6333,
                // Explicitly clear cloud settings to prevent conflicts
                url: null,
                apiKey: null,
            };
            log.verbose('VectFox: Initializing local Qdrant:', `${config.host}:${config.port}`);
        }

        log.trace('VectFox: Sending Qdrant config to Similharity plugin:', JSON.stringify(config));

        const response = await fetch('/api/plugins/similharity/backend/init/qdrant', {
            method: 'POST',
            headers: getRequestHeaders(),
            body: JSON.stringify(config),
        });

        if (!response.ok) {
            const errorBody = await readErrorBody(response, 'No response body');
            throw new Error(`[Qdrant] Failed to initialize Qdrant: ${response.status} ${response.statusText} - ${errorBody}`);
        }

        const responseData = await response.json().catch(() => ({}));
        log.trace('VectFox: Qdrant initialization response:', responseData);
        log.verbose('VectFox: Using Qdrant backend (production-grade vector search)');
    }

    async healthCheck() {
        try {
            const response = await fetch('/api/plugins/similharity/backend/health/qdrant', {
                headers: getRequestHeaders(),
            });

            if (!response.ok) return false;

            const data = await response.json();
            return data.healthy === true;
        } catch (error) {
            log.error('[Qdrant] Health check failed:', error);
            return false;
        }
    }

    /**
     * Strip registry key prefix (backend:source:collectionId) to get just the collection ID
     * @param {string} collectionId - May be plain ID or prefixed registry key
     * @returns {string} - Just the collection ID part
     */
    _stripRegistryPrefix(collectionId) {
        return stripRegistryPrefix(collectionId);
    }

    /**
     * Parse collection ID to extract type and sourceId for multitenancy
     * Handles registry key format: backend:source:collectionId
     * Extracts just the collectionId part and parses it
     *
     * Supported formats:
     *   vf_{type}_{sourceId} (VectFox)
     */
    _parseCollectionId(collectionId) {
        // First strip any registry prefix
        collectionId = this._stripRegistryPrefix(collectionId);
        if (!collectionId || typeof collectionId !== 'string') {
            return { type: 'unknown', sourceId: 'unknown' };
        }

        // Parse the actual collection ID
        const parts = collectionId.split('_');

        // VectFox format: vf_{type}_{sourceId}
        if (parts.length >= 3 && parts[0] === 'vf') {
            return {
                type: parts[1],
                sourceId: parts.slice(2).join('_')
            };
        }

        // Fallback: assume it's a chat with raw ID
        log.warn('VectFox: Unknown collection ID format:', collectionId);
        return {
            type: 'chat',
            sourceId: collectionId
        };
    }

    async getSavedHashes(collectionId, settings) {
        const target = qdrantTarget(collectionId, settings);

        const body = {
            backend: BACKEND_TYPE,
            collectionId: target.collectionId,
            filters: target.filters,
            source: settings.embedding_provider || 'transformers',
            model: getModelFromSettings(settings),
            limit: VECTOR_LIST_LIMIT,
        };

        const response = await fetch('/api/plugins/similharity/chunks/list', {
            method: 'POST',
            headers: getRequestHeaders(),
            body: JSON.stringify(body),
        });

        if (!response.ok) {
            const errorBody = await readErrorBody(response, 'No response body');
            throw new Error(`[Qdrant] Failed to get saved hashes for ${collectionId}: ${response.status} ${response.statusText} - ${errorBody}`);
        }

        const data = await response.json();
        return data.items ? data.items.map(item => item.hash) : [];
    }

    async insertVectorItems(collectionId, items, settings, abortSignal = null) {
        if (items.length === 0) return;

        const strippedCollectionId = this._stripRegistryPrefix(collectionId);
        const actualCollectionId = qdrantTarget(collectionId, settings).collectionId;

        // Compute sparse vectors per item. The browser owns tokenization (CJK pipeline lives
        // here), so we encode each item's text into Qdrant's {indices, values} format and
        // ship it as opaque payload to the plugin. Single path for Qdrant.
        const { encodeSparseVector } = await import('./sparse-vector-encoder.js');

        // Batch items to avoid exceeding Qdrant's 32MB payload limit
        // Qdrant's default limit is 33554432 bytes (32MB)
        const BATCH_SIZE = 100; // Conservative batch size to stay well under limit
        const batches = [];
        for (let i = 0; i < items.length; i += BATCH_SIZE) {
            batches.push(items.slice(i, i + BATCH_SIZE));
        }

        log.verbose(`VectFox Qdrant: Inserting ${items.length} vectors in ${batches.length} batch(es) of up to ${BATCH_SIZE} items`);

        // Process each batch
        for (let batchIndex = 0; batchIndex < batches.length; batchIndex++) {
            const batch = batches[batchIndex];
            const batchNum = batchIndex + 1;

            const response = await fetch('/api/plugins/similharity/chunks/insert', {
                method: 'POST',
                headers: getRequestHeaders(),
                signal: abortSignal
                    ? AbortSignal.any([abortSignal, AbortSignal.timeout(120000)])
                    : AbortSignal.timeout(120000),
                body: JSON.stringify({
                    backend: BACKEND_TYPE,
                    collectionId: actualCollectionId,
                    items: batch.map(item => {
                        const metadata = chunkPayload(item);
                        // The stored text carries the keywords, so the sparse (BM25) vector built from it,
                        // and a vector the plugin embeds from it, match them.
                        const textWithKeywords = textWithKeywordSuffix(item.text || '', metadata.keywords);

                        // The tenant field, so each point of vectfox_main says which collection it belongs to
                        if (settings.qdrant_multitenancy) {
                            metadata[TENANT_FIELD] = strippedCollectionId;
                        }

                        return {
                            // The point ID, when the caller chose one (LoreBase's, a UUID per book and part); Similharity
                            // stores the point under its hash otherwise.
                            id: item.id,
                            hash: item.hash,
                            text: textWithKeywords,
                            index: item.index,
                            vector: item.vector,
                            metadata,
                            sparseVector: encodeSparseVector(textWithKeywords),
                        };
                    }),
                    source: settings.embedding_provider || 'transformers',
                    model: getModelFromSettings(settings),
                    nativeSparse: true,
                    cjkTokenizerMode: settings.cjk_tokenizer_mode,
                    ...(await getPluginProviderParams(settings)),
                }),
            });

            if (!response.ok) {
                const errorBody = await readErrorBody(response, 'No response body');

                // Configuration errors, so auto-sync pauses and the sticky toast shows them. A size mismatch also
                // carries where it happened and both sizes, which LoreBase reads to offer its own way out.
                if (_isDimensionMismatch(errorBody)) {
                    const vectorSizeMismatch = _vectorSizeMismatchOf(errorBody, actualCollectionId);
                    const err = new Error(_vectorSizeMismatchMessage(vectorSizeMismatch, VECTOR_SIZE_MISMATCH_OUTCOME.insert));
                    err.code = 'invalid_model_config';
                    err.vectorSizeMismatch = vectorSizeMismatch;
                    throw err;
                }
                if (_isTokenizerMismatch(errorBody)) {
                    const err = new Error(await _tokenizerMismatchMessage(errorBody));
                    err.code = 'invalid_model_config';
                    throw err;
                }

                throwIfEmbeddingConfigError(settings, { status: response.status, responseText: errorBody });
                throw new Error(`[Qdrant] Failed to insert ${items.length} vectors into ${actualCollectionId}: ${response.status} ${response.statusText} - ${errorBody}`);
            }

            log.verbose(`VectFox Qdrant: Batch ${batchNum}/${batches.length} completed (${batch.length} vectors)`);
        }
        try {
            if (!insertedCollectionRegistrar) throw new Error('no registrar set: index.js calls setInsertedCollectionRegistrar() at startup');
            // The canonical registry-key form ("backend:id") — see Doc/technical/collection_helper.md
            // (storage-key convention). A bare collectionId would leave a duplicate registry
            // entry that the DB Browser shows as a phantom "VECTRA"-badged 0-chunk orphan,
            // because no prefix defaults to the standard backend in the badge logic.
            insertedCollectionRegistrar(buildRegistryKey(collectionId, settings));
        } catch (e) {
            log.warn('VectFox: Failed to register collection after Qdrant insert:', e);
        }

        const mode = settings.qdrant_multitenancy ? 'multitenancy' : 'separate';
        log.verbose(`VectFox Qdrant: Inserted ${items.length} vectors into ${actualCollectionId} (${mode} mode, content_type: ${strippedCollectionId})`);
    }

    async deleteVectorItems(collectionId, hashes, settings) {
        const target = qdrantTarget(collectionId, settings);

        const body = {
            backend: BACKEND_TYPE,
            collectionId: target.collectionId,
            filters: target.filters,
            hashes: hashes,
            source: settings.embedding_provider || 'transformers',
            model: getModelFromSettings(settings),
        };

        const response = await fetch('/api/plugins/similharity/chunks/delete', {
            method: 'POST',
            headers: getRequestHeaders(),
            body: JSON.stringify(body),
        });

        if (!response.ok) {
            const errorBody = await readErrorBody(response, 'No response body');
            throw new Error(`[Qdrant] Failed to delete vectors from ${collectionId}: ${response.status} ${response.statusText} - ${errorBody}`);
        }
    }

    /**
     * @param {string} collectionId
     * @param {string} searchText
     * @param {number} topK
     * @param {object} settings - VectFox settings
     * @param {number[]|null} [queryVector] - The query's embedding; without it the plugin embeds searchText itself
     * @param {{signal?: AbortSignal|null}} [request] - signal: cancels the request
     * @returns {Promise<{hashes: number[], metadata: object[]}>}
     */
    async queryCollection(collectionId, searchText, topK, settings, queryVector = null, { signal = null } = {}) {
        const target = qdrantTarget(collectionId, settings);

        const body = {
            backend: BACKEND_TYPE,
            collectionId: target.collectionId,
            filters: target.filters,
            searchText: searchText,
            topK: topK,
            threshold: 0.0,
            source: settings.embedding_provider || 'transformers',
            model: getModelFromSettings(settings),
            eventbaseDebug: !!settings.eventbase_debug_qdrant_backend,
            ...(await getPluginProviderParams(settings)),
        };

    //Use queryVector if provided, otherwise searchText
        if (queryVector) {
            body.queryVector = queryVector;
        } else if (searchText?.trim()) {
            body.searchText = searchText;
        } else {
            log.warn('[Qdrant] No queryVector or searchText provided');
            return { hashes: [], metadata: [] };
        }

        // The plugin embeds server-side only when no queryVector was sent; only
        // then can a slow or failed request be the embedding provider's fault.
        const embedHint = queryVector ? '' : ` ${_embedTimeoutHint(settings)}`;
        const tNetStart = performance.now();
        const response = await _postChunkRead('query', body, { name: 'queryCollection', startedAt: tNetStart, signal, hint: `.${embedHint}` });

        if (!response.ok) {
            const errorBody = await readErrorBody(response, 'No response body');
            const failMs = (performance.now() - tNetStart).toFixed(1);
            log.warn(`[Qdrant timing] queryCollection FAILED after ${failMs}ms (HTTP ${response.status}).${embedHint} Server said: ${errorBody.slice(0, 300)}`);
            throwIfEmbeddingConfigError(settings, { status: response.status, responseText: errorBody });
            throw new Error(`[Qdrant] Failed to query collection ${collectionId}: ${response.status} ${response.statusText} - ${errorBody}`);
        }

        const data = await response.json();
        if (log.enabled('verbose')) {
            const totalMs = (performance.now() - tNetStart).toFixed(1);
            const embedNote = queryVector ? 'query vector supplied' : `incl. server-side embed via '${settings.embedding_provider || 'transformers'}'`;
            log.verbose(`[Qdrant timing] queryCollection total=${totalMs}ms (${embedNote}), embed=${data.timings?.embedMs ?? 'n/a'}ms, qdrant=${data.timings?.queryMs ?? 'n/a'}ms, results=${data.results?.length || 0}`);
        }
        warnIfEmbeddingSlow(data.timings?.embedMs, settings, 'query');

        // Format results to match expected output
        const hashes = data.results.map(r => r.hash);
        const metadata = data.results.map(r => ({
            hash: r.hash,
            text: r.text,
            score: r.score,
            ...r.metadata,
        }));

        return { hashes, metadata };
    }

    /**
     * Multi-collection query.
     *
     * `queryVector = null` matches StandardBackend.queryMultipleCollections's
     * signature. queryMultipleCollections() in src/features/vector-backend/vector-api.js
     * passes queryVector as the 6th positional arg when the upstream path generated an
     * embedding; each collection is then queried by that vector instead of re-embedding
     * searchText.
     */
    async queryMultipleCollections(collectionIds, searchText, topK, threshold, settings, queryVector = null) {
        const results = {};

        for (const collectionId of collectionIds) {
            try {
                const target = qdrantTarget(collectionId, settings);

                const body = {
                    backend: BACKEND_TYPE,
                    collectionId: target.collectionId,
                    filters: target.filters,
                    searchText: searchText,
                    topK: topK,
                    threshold: threshold,
                    source: settings.embedding_provider || 'transformers',
                    model: getModelFromSettings(settings),
                    ...(await getPluginProviderParams(settings)),
                };


                // Use queryVector if provided, otherwise searchText
                if (queryVector) {
                    body.queryVector = queryVector;
                } else if (searchText?.trim()) {
                    body.searchText = searchText;
                } else {
                    log.warn(`[Qdrant] No queryVector or searchText for ${collectionId}`);
                    results[collectionId] = { hashes: [], metadata: [] };
                    continue;
                }

                const response = await fetch('/api/plugins/similharity/chunks/query', {
                    method: 'POST',
                    headers: getRequestHeaders(),
                    body: JSON.stringify(body),
                });

                if (response.ok) {
                    const data = await response.json();
                    const resultArray = data.results || data.chunks || [];

                    results[collectionId] = {
                        hashes: resultArray.map(r => r.hash),
                        metadata: resultArray.map(r => ({
                            hash: r.hash,
                            text: r.text,
                            score: r.score,
                            ...r.metadata,
                        })),
                    };
                } else {
                    const errorBody = await readErrorBody(response, 'No response body');
                    const errorMsg = `${response.status} ${response.statusText} - ${errorBody}`;
                    log.error(`VectFox: Query failed for ${collectionId}: ${errorMsg}`);
                    results[collectionId] = { hashes: [], metadata: [], error: errorMsg };
                }
            } catch (error) {
                log.error(`Failed to query collection ${collectionId}:`, error);
                results[collectionId] = { hashes: [], metadata: [], error: error.message };
            }
        }

        return results;
    }

    async purgeVectorIndex(collectionId, settings) {
        const target = qdrantTarget(collectionId, settings);
        const actualCollectionId = target.collectionId;

        // In vectfox_main a purge deletes one collection's points by its tenant filter. A plugin older than the floor
        // ignores that filter and answers that it purged nothing, so this stops rather than report a deletion that
        // did not happen.
        if (settings?.qdrant_multitenancy && !similharityStanding().isCurrent) {
            const { version, requiredVersion } = similharityStanding();
            throw new Error(`Deleting a collection from the shared Qdrant collection needs Similharity ${requiredVersion} or later`
                + `${version ? `, and ${version} is installed` : ''}, so nothing was deleted. ${PLUGIN_UPDATE_INSTRUCTIONS}`);
        }

        // With a shared collection, the tenant filter deletes this collection's points only; with none, the plugin
        // deletes the collection's own Qdrant collection.
        const body = {
            backend: BACKEND_TYPE,
            collectionId: actualCollectionId,
            source: settings.embedding_provider || 'transformers',
            model: getModelFromSettings(settings),
            ...(settings?.qdrant_multitenancy ? { filters: target.filters } : {}),
        };

        const response = await fetch('/api/plugins/similharity/chunks/purge', {
            method: 'POST',
            headers: getRequestHeaders(),
            body: JSON.stringify(body),
        });

        if (!response.ok) {
            const errorBody = await readErrorBody(response, 'No response body');
            throw new Error(`[Qdrant] Failed to purge collection ${collectionId}: ${response.status} ${response.statusText} - ${errorBody}`);
        }

        // The purged collection's sentinel is gone or about to be rewritten by the next
        // vectorization, so the session cache must re-read it.
        invalidateCollectionMetadata(actualCollectionId);
        log.verbose(`VectFox Qdrant: Purged ${actualCollectionId}`);
    }

    async purgeFileVectorIndex(collectionId, settings) {
        return this.purgeVectorIndex(collectionId, settings);
    }

    async purgeAllVectorIndexes(_settings) {
        // Note: With separate collections per content type, we need to purge each collection individually
        log.warn('VectFox: purgeAllVectorIndexes now requires calling purgeVectorIndex for each collection');
        throw new Error('purgeAllVectorIndexes requires collection IDs - call purgeVectorIndex for each collection instead');
    }

    // ========================================================================
    // EXTENDED API METHODS (for UI components)
    // ========================================================================

    /**
     * Get a single chunk by hash
     */
    async getChunk(collectionId, hash, settings) {
        const target = qdrantTarget(collectionId, settings);
        const response = await fetch(`/api/plugins/similharity/chunks/${encodeURIComponent(hash)}?` + new URLSearchParams({
            backend: BACKEND_TYPE,
            collectionId: target.collectionId,
            filters: JSON.stringify(target.filters),
            source: settings.embedding_provider || 'transformers',
            model: getModelFromSettings(settings),
        }), {
            headers: getRequestHeaders(),
        });

        if (!response.ok) {
            if (response.status === 404) return null;
            const errorBody = await readErrorBody(response, 'No response body');
            throw new Error(`[Qdrant] Failed to get chunk ${hash} from ${collectionId}: ${response.status} ${response.statusText} - ${errorBody}`);
        }

        const data = await response.json();
        return data.chunk;
    }

    /**
     * List chunks with pagination
     * @param {string} collectionId
     * @param {object} settings - VectFox settings
     * @param {{offset?: number, limit?: number, includeVectors?: boolean, signal?: AbortSignal|null}} [options] -
     *   signal: cancels the request
     */
    async listChunks(collectionId, settings, options = {}) {
        const target = qdrantTarget(collectionId, settings);
        const response = await fetch('/api/plugins/similharity/chunks/list', {
            method: 'POST',
            headers: getRequestHeaders(),
            body: JSON.stringify({
                backend: BACKEND_TYPE,
                collectionId: target.collectionId,
                filters: target.filters,
                source: settings.embedding_provider || 'transformers',
                model: getModelFromSettings(settings),
                offset: options.offset || 0,
                limit: options.limit || 100,
                includeVectors: options.includeVectors || false,
            }),
            signal: options.signal ?? null,
        });

        if (!response.ok) {
            const errorBody = await readErrorBody(response, 'No response body');
            throw new Error(`[Qdrant] Failed to list chunks in ${collectionId}: ${response.status} ${response.statusText} - ${errorBody}`);
        }

        return await response.json();
    }

    /**
     * What changed in a collection after a change number, from Similharity's change route: the points written and the
     * events removed since, a page at a time in number order, or with no number every point and the highest number the
     * collection holds. A plugin older than the route answers that change numbers are not supported, without a request
     * when the plugin probe has read its version, and so does Similharity itself on a Qdrant older than 1.8.
     * @param {string} collectionId
     * @param {object} settings
     * @param {{after?: number|null, limit?: number}} [page] - after: the last number read, null for a full read
     * @returns {Promise<object>} Similharity's answer: `{ supported: true, points, removed, emptied, cursor, hasMore }`
     *   or `{ supported: false, reason }`
     * @throws {Error} When the route answers with an error
     */
    async readChanges(collectionId, settings, { after = null, limit } = {}) {
        const pluginVersion = getPluginProbe().version;
        if (pluginVersion && isSimilharityVersionBehind(pluginVersion, CHANGE_NUMBERS_PLUGIN_VERSION)) {
            return { supported: false, reason: `Change numbers need Similharity ${CHANGE_NUMBERS_PLUGIN_VERSION} or later, and ${pluginVersion} is installed.` };
        }
        const target = qdrantTarget(collectionId, settings);
        const response = await fetch('/api/plugins/similharity/chunks/changes', {
            method: 'POST',
            headers: getRequestHeaders(),
            body: JSON.stringify({
                backend: BACKEND_TYPE,
                collectionId: target.collectionId,
                filters: target.filters,
                after,
                ...(limit === undefined ? {} : { limit }),
            }),
        });
        if (response.status === 404) {
            return { supported: false, reason: `Similharity has no change route: change numbers need Similharity ${CHANGE_NUMBERS_PLUGIN_VERSION} or later.` };
        }
        if (!response.ok) {
            const errorBody = await readErrorBody(response, 'No response body');
            throw new Error(`[Qdrant] Failed to read the changes of ${collectionId}: ${response.status} ${response.statusText} - ${errorBody}`);
        }
        return await response.json();
    }

    /**
     * Update chunk metadata (no re-embedding)
     */
    async updateChunkMetadata(collectionId, hash, metadata, settings) {
        const target = qdrantTarget(collectionId, settings);
        const response = await fetch(`/api/plugins/similharity/chunks/${encodeURIComponent(hash)}/metadata`, {
            method: 'PATCH',
            headers: getRequestHeaders(),
            body: JSON.stringify({
                backend: BACKEND_TYPE,
                collectionId: target.collectionId,
                filters: target.filters,
                metadata: metadata,
                source: settings.embedding_provider || 'transformers',
                model: getModelFromSettings(settings),
            }),
        });

        if (!response.ok) {
            const errorBody = await readErrorBody(response, 'No response body');
            throw new Error(`[Qdrant] Failed to update chunk metadata in ${collectionId} (hash: ${hash}): ${response.status} ${response.statusText} - ${errorBody}`);
        }

        return await response.json();
    }

    /**
     * Get collection statistics
     */
    async getStats(collectionId, settings) {
        const target = qdrantTarget(collectionId, settings);
        const response = await fetch('/api/plugins/similharity/chunks/stats', {
            method: 'POST',
            headers: getRequestHeaders(),
            body: JSON.stringify({
                backend: BACKEND_TYPE,
                collectionId: target.collectionId,
                filters: target.filters,
                source: settings.embedding_provider || 'transformers',
                model: getModelFromSettings(settings),
            }),
        });

        if (!response.ok) {
            const errorBody = await readErrorBody(response, 'No response body');
            throw new Error(`[Qdrant] Failed to get stats for ${collectionId}: ${response.status} ${response.statusText} - ${errorBody}`);
        }

        const data = await response.json();
        return data.stats;
    }

    // ========================================================================
    // HYBRID SEARCH METHODS
    // ========================================================================

    /**
     * Check if this backend supports the Similharity server-side hybrid path.
     *
     * It does: hybridQuery sends Qdrant its own dense and sparse (BM25) search, fused by RRF
     * on the Qdrant server (A3 in Doc/technical/hybrid-backend-comparison.md).
     *
     * @returns {boolean}
     */
    supportsHybridSearch() {
        return true;
    }

    /**
     * Embed a query text once so every request of the query can reuse the vector
     * (see src/features/vector-backend/vector-api.js getQueryVector).
     * @param {string} searchText
     * @param {object} settings - VectFox settings
     * @param {{signal?: AbortSignal|null}} [request] - signal: cancels the request
     * @returns {Promise<number[]>}
     */
    async embedQuery(searchText, settings, { signal = null } = {}) {
        return fetchQueryEmbedding(searchText, settings, await getPluginProviderParams(settings), { signal });
    }

    /**
     * Embed several query texts in one request (fetchQueryEmbeddings).
     * @param {string[]} searchTexts
     * @param {object} settings - VectFox settings
     * @param {{signal?: AbortSignal|null}} [request] - signal: cancels the request
     * @returns {Promise<number[][]>} One vector for each text, in their order
     */
    async embedQueries(searchTexts, settings, { signal = null } = {}) {
        return fetchQueryEmbeddings(searchTexts, settings, await getPluginProviderParams(settings), { signal });
    }

    /**
     * One fused search over several collections of one shared collection, in one request: Qdrant's dense and sparse
     * legs, each fetching four times what the search returns, fused by RRF, every point of any collection listed
     * (Similharity's content_type_any, 3.4.13 on). Its scores are the RRF scores, whose order is the search's; no cosine
     * lookup follows, as no threshold reads them. The shared collection is the one the settings name (qdrantTarget).
     * Throws on every failure, a vector size mismatch included, after its warning: no other path could search.
     * @param {string[]} collectionIds - The collections, each a tenant of the shared collection
     * @param {string} searchText
     * @param {number} topK - How many points it returns
     * @param {object} settings - VectFox settings, with "One shared collection" on, as a request's copy sets it
     * @param {number[]} queryVector - The text's embedding
     * @param {{signal?: AbortSignal|null}} [request] - signal: cancels the request
     * @returns {Promise<Array<{hash: number, score: number, metadata: object}>>} Best first
     * @throws {Error} When the search cannot run, or the user stops it over the collection's CJK tokenizer
     */
    async hybridQueryCollections(collectionIds, searchText, topK, settings, queryVector, { signal = null } = {}) {
        const actualCollectionId = qdrantTarget(collectionIds[0], settings).collectionId;
        if (!(await settleTokenizerMismatch(settings, actualCollectionId))) {
            throw new Error(`The search of ${actualCollectionId} stopped: it was made with another CJK tokenizer than VectFox is set to.`);
        }
        const { encodeSparseQuery } = await import('./sparse-vector-encoder.js');
        const response = await fetch('/api/plugins/similharity/chunks/hybrid-query', {
            method: 'POST',
            headers: getRequestHeaders(),
            body: JSON.stringify({
                backend: BACKEND_TYPE,
                collectionId: actualCollectionId,
                queryVector,
                topK,
                threshold: 0.0,
                source: settings.embedding_provider || 'transformers',
                model: getModelFromSettings(settings),
                hybrid: true,
                hybridOptions: { fusionMethod: 'rrf', prefetchLimit: topK * 4 },
                sparseQueryVector: encodeSparseQuery(searchText),
                filters: { [TENANTS_ANY_FILTER]: collectionIds },
            }),
            signal,
        });
        if (!response.ok) {
            const errorBody = await readErrorBody(response, '(no body)');
            if (_isDimensionMismatch(errorBody)) _warnDimensionMismatch(errorBody, actualCollectionId);
            throw new Error(`[Qdrant] Hybrid query of ${collectionIds.length} collections in ${actualCollectionId} failed: ${response.status} ${response.statusText} - ${errorBody.slice(0, 500)}`);
        }
        const data = await response.json();
        return (data.results ?? []).map(result => ({ hash: result.hash, score: result.score, metadata: result.metadata ?? {} }));
    }

    /**
     * Perform hybrid search using Qdrant's sparse + dense vector capabilities.
     *
     * Score contract: each result's `score` is the COSINE similarity (0-1) from a
     * parallel dense-only lookup, NOT the RRF fused score — RRF is rank-derived
     * (top hit ≈ 1/(rrfK+1) ≈ 0.016) and carries no similarity magnitude, which
     * would defeat every downstream threshold (score_threshold) tuned for 0-1
     * similarities. Result ORDER is still the RRF
     * fusion order; the raw fused score is kept as `fusionScore`.
     *
     * Throws on failure — it does NOT degrade to vector-only itself. Fallback for
     * the hybrid path is owned solely by src/features/vector-backend/hybrid-search.js::hybridSearch.
     * The one exception is a vector-dimension mismatch, which returns an empty
     * result because no other path could succeed either.
     *
     * @param {string} collectionId - Collection to query
     * @param {string} searchText - Query text
     * @param {number} topK - Number of results to return
     * @param {object} settings - VectFox settings
     * @param {object} hybridOptions - Hybrid search options
     * @param {number[]|null} [queryVector] - The query's embedding, when the caller
     *   already has it; otherwise this method embeds searchText itself
     * @param {{signal?: AbortSignal|null}} [request] - signal: cancels every request of the query
     * @returns {Promise<{hashes: number[], metadata: object[]}>}
     */
    async hybridQuery(collectionId, searchText, topK, settings, hybridOptions = {}, queryVector = null, { signal = null } = {}) {
        const {
            vectorWeight = 0.5,
            textWeight = 0.5,
            fusionMethod = 'rrf',
            rrfK = 60
        } = hybridOptions;

        const target = qdrantTarget(collectionId, settings);
        const actualCollectionId = target.collectionId;

        // Native sparse vectors + Qdrant-server-side RRF. Single path for Qdrant.
        // (See InternalProject/Vectfox/plans/executed/qdrant-native-sparse-hybrid-rrf.md — winner of the A/B/C, others removed.)
        //
        // Tokenizer-mode lock: indexed sparse vectors carry the CJK tokenizer mode that was
        // active at upsert. A mode change between upsert and query silently breaks BM25
        // matching, so settleTokenizerMismatch reads the collection's sentinel and asks the
        // user to revert when they differ, one question for every search meeting it.
        let sparseQueryVector;
        try {
            if (!(await settleTokenizerMismatch(settings, actualCollectionId))) return { hashes: [], metadata: [] };
            const { encodeSparseQuery } = await import('./sparse-vector-encoder.js');
            sparseQueryVector = encodeSparseQuery(searchText);
        } catch (error) {
            // Throw rather than falling back here. Fallback for the whole hybrid
            // path is owned by src/features/vector-backend/hybrid-search.js — see the "single fallback
            // owner" note on the catch at the end of this method.
            log.warn('[Qdrant] sparse query setup failed:', error?.message);
            throw new Error(`[Qdrant] Sparse query setup failed for ${collectionId}: ${error?.message || error}`, { cause: error });
        }

        // One vector serves both requests below. Retrieval callers pass the vector
        // src/features/vector-backend/vector-api.js getQueryVector embedded once for the whole query;
        // embed here only for a caller that has none. Letting each request re-embed
        // server-side was the dominant cost of a retrieval (measured 2.9s-16s via
        // OpenRouter vs 18-23ms for the Qdrant query itself).
        const vector = queryVector ?? await this.embedQuery(searchText, settings, { signal });

        const prefetchLimit = topK * 4;

        // Cosine gate: RRF fused scores are rank-derived (top hit ≈ 1/(rrfK+1) =
        // 0.0164 at k=60) — they carry NO similarity magnitude, so thresholding
        // them is meaningless. Every consumer of this method (the chunk
        // pipeline's score_threshold) gates on a
        // 0-1 similarity, which is what Vectra returns and what these collections
        // measure natively (created with distance: 'Cosine'). So: a parallel
        // dense-only lookup fetches the real cosine per hash, and the returned
        // `score` is COSINE — RRF keeps deciding ordering and candidate
        // membership via the hybrid query itself. A sparse-leg hit that ranks
        // outside the dense lookup window has no cosine → scores 0 → gated: a
        // keyword match with no semantic similarity does not clear a similarity
        // threshold (deliberate).
        const cosineLookupPromise = this.queryCollection(collectionId, searchText, prefetchLimit, settings, vector, { signal })
            .catch(error => ({ __cosineLookupError: error }));

        const body = {
            backend: BACKEND_TYPE,
            collectionId: actualCollectionId,
            // queryVector makes the plugin skip its server-side embed; searchText
            // is still sent so a plugin old enough to ignore queryVector simply
            // embeds it itself and keeps working.
            queryVector: vector,
            searchText: searchText,
            topK: topK,
            threshold: 0.0,
            source: settings.embedding_provider || 'transformers',
            model: getModelFromSettings(settings),
            hybrid: true,
            hybridOptions: {
                vectorWeight,
                textWeight,
                fusionMethod,
                rrfK,
                eventbaseDebug: !!settings.eventbase_debug_qdrant_backend,
                prefetchLimit,
            },
            sparseQueryVector,
            ...(await getPluginProviderParams(settings)),
        };

        // The tenant filter travels in the plugin's filters field, which its _buildHybridFilter reads.
        body.filters = target.filters;

        log.verbose(`[EventBase] Hybrid request: collection=${body.collectionId}, topK=${topK}, sparse=${sparseQueryVector.indices.length} tokens`);
        if (log.enabled('trace')) {
            const preview = String(searchText || '').replace(/\s+/g, ' ').slice(0, 280);
            try {
                const { tokenize } = await import('../keyword-search/index.js');
                const terms = [...new Set(tokenize(searchText, { dedupe: false }))];
                log.trace(`[EventBase] Hybrid request: terms=[${terms.join(', ')}], preview="${preview}"`);
            } catch (error) {
                log.warn('[EventBase] Hybrid request: its terms could not be listed for the trace log:', error);
                log.trace(`[EventBase] Hybrid request: preview="${preview}"`);
            }
        }

        const tNetStart = performance.now();

        // Single fallback owner: this method does not degrade to vector-only. hybridSearch in
        // src/features/vector-backend/hybrid-search.js catches whatever this throws and runs the
        // client-side fusion path: ONE vector query with BM25 re-ranking on top. A second fallback
        // here would cost an extra request per failing query and hand the caller an empty result
        // it could not tell from "no match".
        const response = await _postChunkRead('hybrid-query', body, { name: 'hybridQuery', startedAt: tNetStart, signal });

        if (response.ok) {
            const data = await response.json();
            const totalMs = (performance.now() - tNetStart).toFixed(1);
            log.verbose(`[Qdrant timing] total=${totalMs}ms, serverEmbed=${data.timings?.embedMs ?? 'n/a'}ms, qdrant=${data.timings?.queryMs ?? 'n/a'}ms, results=${data.results?.length || 0}`);
            // serverEmbed is normally null (we sent queryVector); non-null means an
            // old plugin ignored it and embedded anyway — still worth surfacing.
            warnIfEmbeddingSlow(data.timings?.embedMs, settings, 'hybrid-query');

            // Cosine gate join (see the comment at cosineLookupPromise). A lookup
            // failure throws — the single fallback owner in hybrid-search.js
            // degrades to client-side fusion, whose scores are already 0-1.
            const cosineLookup = await cosineLookupPromise;
            if (cosineLookup.__cosineLookupError) throw cosineLookup.__cosineLookupError;
            const cosineScoreByHash = new Map(cosineLookup.metadata.map(m => [m.hash, m.score]));

            return {
                hashes: data.results.map(r => r.hash),
                metadata: data.results.map(r => ({
                    hash: r.hash,
                    text: r.text,
                    // score is COSINE similarity (0-1) so every downstream
                    // threshold means "how similar", same as Vectra. Array order
                    // stays the RRF fusion order; the raw fused score is kept as
                    // fusionScore for debugging.
                    score: cosineScoreByHash.get(r.hash) ?? 0,
                    fusionScore: r.score,
                    vectorScore: r.vectorScore,
                    textScore: r.textScore,
                    fusionMethod: r.fusionMethod || 'rrf',
                    hybridSearch: true,
                    nativeSparse: true,
                    ...r.metadata,
                }))
            };
        }

        const errorBody = await readErrorBody(response, '(no body)');
        const failMs = (performance.now() - tNetStart).toFixed(1);
        if (_isDimensionMismatch(errorBody)) {
            // Deliberate dead end, NOT a fallback: a vector size mismatch fails
            // identically on every path, so retrying vector-only would just burn
            // another round-trip. _warnDimensionMismatch tells the user.
            _warnDimensionMismatch(errorBody, actualCollectionId);
            return { hashes: [], metadata: [] };
        }
        log.warn(`[Qdrant timing] hybridQuery FAILED after ${failMs}ms (HTTP ${response.status}). Server said: ${errorBody.slice(0, 500)}`);
        throw new Error(`[Qdrant] Hybrid query failed for ${collectionId}: ${response.status} ${response.statusText} - ${errorBody.slice(0, 500)}`);
    }

    /**
     * Hybrid query + server-side EventBase re-rank in one call.
     *
     * Posts to `/api/plugins/similharity/chunks/hybrid-query-rerank`, which wraps
     * the dense + sparse + RRF hybrid in an outer Qdrant `formula` query that
     * computes the EventBase weighted score (cosine × $score + importance + persist
     * + recency decay) server-side, plus min-importance + dedup-depth filters.
     *
     * Returns the same envelope shape as `hybridQuery()` but `score` is the
     * post-formula re-ranked score. Anchor boost, pairwise dedup, and cross-
     * collection merge still run client-side in eventbase-retrieval.js.
     *
     * Falls back to `hybridQuery()` on any error (plugin returns 400 when Qdrant
     * version is < 1.13). Caller can also pre-check by issuing a hybrid query and
     * observing the response, but the route's own version check is authoritative.
     *
     * @param {string} collectionId
     * @param {string} searchText
     * @param {number} topK - Outer formula limit (typically finalTopK × 2 for dedup overfetch)
     * @param {object} settings - VectFox settings
     * @param {object} rerankParams - { weights, chatLength, halfLife, minImportance, visibleThreshold, applyContextDedupFilter, rrfScoreScale? }
     * @param {object} hybridOptions - { prefetchLimit }
     * @param {number[]|null} [queryVector] - The query's embedding, reused by this
     *   call and by both fallbacks; without it the plugin embeds searchText itself
     * @param {{signal?: AbortSignal|null}} [request] - signal: cancels every request of the query; once it fires, no
     *   fallback runs
     * @returns {Promise<{hashes:number[], metadata:object[]}>}
     */
    async hybridQueryWithRerank(collectionId, searchText, topK, settings, rerankParams, hybridOptions = {}, queryVector = null, { signal = null } = {}) {
        const target = qdrantTarget(collectionId, settings);
        const actualCollectionId = target.collectionId;

        // Same sparse-query encoding path as hybridQuery() — including the
        // tokenizer-mode lock. If sparse setup fails, fall back to vector-only
        // (matches the legacy behavior).
        let sparseQueryVector;
        try {
            if (!(await settleTokenizerMismatch(settings, actualCollectionId))) return { hashes: [], metadata: [] };
            const { encodeSparseQuery } = await import('./sparse-vector-encoder.js');
            sparseQueryVector = encodeSparseQuery(searchText);
        } catch (error) {
            log.warn('[Qdrant] sparse query setup failed (rerank path):', error?.message);
            return this.queryCollection(collectionId, searchText, topK, settings, queryVector, { signal });
        }

        const body = {
            backend: BACKEND_TYPE,
            collectionId: actualCollectionId,
            // Same contract as hybridQuery: queryVector skips the plugin's
            // server-side embed, searchText keeps an older plugin working.
            queryVector,
            searchText,
            topK,
            threshold: 0.0,
            source: settings.embedding_provider || 'transformers',
            model: getModelFromSettings(settings),
            hybrid: true,
            hybridOptions: {
                eventbaseDebug: !!settings.eventbase_debug_qdrant_backend,
                prefetchLimit: hybridOptions.prefetchLimit || topK * 4,
            },
            sparseQueryVector,
            rerankParams,
            ...(await getPluginProviderParams(settings)),
        };

        body.filters = target.filters;

        log.verbose(`[EventBase] Hybrid+rerank request: collection=${body.collectionId}, topK=${topK}, sparse=${sparseQueryVector.indices.length} tokens`);
        if (log.enabled('trace')) {
            const preview = String(searchText || '').replace(/\s+/g, ' ').slice(0, 280);
            log.trace(`[EventBase] Hybrid+rerank request: preview="${preview}"`);
        }

        // Only a vector-less request embeds server-side (see queryCollection).
        const embedHint = queryVector ? '' : ` ${_embedTimeoutHint(settings)}`;
        const tNetStart = performance.now();

        try {
            const response = await fetch('/api/plugins/similharity/chunks/hybrid-query-rerank', {
                method: 'POST',
                headers: getRequestHeaders(),
                body: JSON.stringify(body),
                signal,
            });

            if (response.ok) {
                const data = await response.json();
                const totalMs = (performance.now() - tNetStart).toFixed(1);
                log.verbose(`[Qdrant timing] hybrid+rerank total=${totalMs}ms, embed=${data.timings?.embedMs ?? 'n/a'}ms, qdrant=${data.timings?.queryMs ?? 'n/a'}ms, results=${data.results?.length || 0}`);
                warnIfEmbeddingSlow(data.timings?.embedMs, settings, 'hybrid-query-rerank');

                return {
                    hashes: data.results.map(r => r.hash),
                    metadata: data.results.map(r => ({
                        hash: r.hash,
                        text: r.text,
                        score: r.score,                  // = formula score
                        formulaScore: r.formulaScore,
                        fusionMethod: r.fusionMethod || 'rrf',
                        hybridSearch: true,
                        nativeSparse: true,
                        rerankApplied: true,
                        ...r.metadata,
                    }))
                };
            }

            const errorBody = await readErrorBody(response, '(no body)');
            const failMs = (performance.now() - tNetStart).toFixed(1);
            if (_isDimensionMismatch(errorBody)) {
                _warnDimensionMismatch(errorBody, actualCollectionId);
                return { hashes: [], metadata: [] };
            }
            log.warn(`[Qdrant timing] hybrid+rerank FAILED after ${failMs}ms (HTTP ${response.status}), falling back to hybridQuery.${embedHint} Server said: ${errorBody.slice(0, 500)}`);
        } catch (error) {
            // A query its signal cancelled is over: no fallback request.
            if (signal?.aborted) throw error;
            const failMs = (performance.now() - tNetStart).toFixed(1);
            log.warn(`[Qdrant timing] hybrid+rerank FAILED after ${failMs}ms (exception): ${error.message}.${embedHint}`);
        }

        // Fallback: regular hybridQuery (no server-side rerank). The caller
        // (eventbase-retrieval) will then need to apply JS re-rank itself; the
        // result lacks `rerankApplied: true` so the caller can detect and branch.
        return this.hybridQuery(collectionId, searchText, topK, settings, hybridOptions, queryVector, { signal });
    }
}
