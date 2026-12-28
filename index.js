/**
 * Similharity Server Plugin
 *
 * Unified vector database backend for VectFox extension.
 * Supports multiple backends: Vectra (file-based), Qdrant
 *
 * All chunk operations go through unified /chunks/* endpoints.
 * Backend is specified via `backend` parameter in request body.
 *
 * ─────────────────────────────────────────────────────────────────────────
 * DEPLOYMENT SCOPE — INTENDED FOR LOCAL / LAN USE ONLY
 * ─────────────────────────────────────────────────────────────────────────
 * This plugin is designed for a single-user SillyTavern installation on
 * the user's own machine (or a private LAN). It is NOT designed for:
 *   - Public-internet exposure
 *   - Multi-tenant deployments (shared by untrusted users)
 *   - Hostile-input environments where the user does not control the
 *     embedding-server URLs configured in VectFox settings
 *
 * Several routes accept user-configured URLs (`apiUrl`, `qdrant_host`,
 * `ollama_url`, `vllm_url`) and `fetch()` them
 * server-side without host allowlisting or private-IP rejection. This is
 * INTENTIONAL — those URLs are user-configured for a reason (Ollama on
 * `127.0.0.1`, vLLM on `10.0.1.50`, etc.).
 *
 * Plugin-level SSRF defense would be security theater here. The real
 * trust boundary is the network: anyone on the same LAN who can reach
 * the qdrant port directly can send arbitrary commands whether or not
 * the plugin allowlists URLs. The bigger picture is that this whole
 * project — VectFox + Similharity — is designed for PERSONAL USE, not
 * multi-user. Even Qdrant's open-source build ships without per-user
 * auth by default; the multi-user story requires Role-Based Access
 * Control (RBAC), which is way overkill for someone just trying to
 * run a SillyTavern RAG on their own PC or closed LAN. Requiring it
 * would defeat the "runs out of the box" point of this project. Both
 * decisions (plugin URL openness + no required Qdrant RBAC) are
 * intentional and aligned with the personal/LAN scope. If you deploy
 * in an environment where the network boundary doesn't hold, you need
 * BOTH layers (RBAC + plugin allowlisting) — and you'll need to bolt
 * them on yourself.
 *
 * Documented 2026-05-24 in response to external code review (H-4) —
 * see VectFox/plans/review-fix.md §H-4 for the threat-model reasoning.
 * ─────────────────────────────────────────────────────────────────────────
 */

import path from 'node:path';
import fs from 'node:fs/promises';
import vectra from 'vectra';
import qdrantBackend, { TENANT_FIELD } from './qdrant-backend.js';
import { createCollectionWriteOrder, TENANT_FIELDS } from './collection-write-order.js';
import { createQdrantChanges, DEFAULT_CHANGES_PER_READ } from './qdrant-changes.js';
import { listLoreBooks } from './lorebase-books.js';
import { askDecisions } from './lorebase-decisions.js';
import { deleteLoreKeys, readLoreKeys, writeLoreKeys } from './lorebase-keys.js';
import { getOpenAiStyleEmbeddings, isOpenAiStyleEmbeddingSource } from './openai-style-embedding.js';
import { getVllmEmbeddings } from './vllm-embedding.js';
import { loadSillyTavernRequestHost, loadVllmRequestHost } from './sillytavern-request-host.js';
import { errorFreeOfServerReply, errorWithoutServerReply, redactKeyMaterial, serverFailureText } from './server-failure-text.js';
import { assertSendableHeaders, fetchOnSameHost } from './request-safety.js';
import { browserCancelSignal, logBrowserCancel, sendThroughSillyTavern } from './browser-cancel.js';
import { moveTopLevelTransformersIndexes, vectraIndexFolder, vectraModelFolder } from './vectra-folders.js';

const pluginName = 'similharity';
// The plugin's version is written only in package.json; /health, /version and the startup line report it.
const { version: pluginVersion } = JSON.parse(await fs.readFile(new URL('./package.json', import.meta.url), 'utf8'));

// ─── The Qdrant API key, read on the server ──────────────────────────────────
// VectFox keeps the Qdrant key in SillyTavern's secrets under 'api_key_qdrant',
// a slot of its own: it is not in ST's SECRET_KEYS, but writeSecret and
// readSecret take any name. ST tells the browser only about SECRET_KEYS slots,
// so VectFox asks GET /qdrant/key-status whether a key is saved, and sends
// `apiKey: null` to /backend/init/qdrant, which reads the key here.
//
// The import is caught because the path to ST's secrets module depends on the
// install layout. Without it, Qdrant gets only an apiKey the client sends.
let _stReadSecret = null;
try {
    const secretsMod = await import('../../src/endpoints/secrets.js');
    _stReadSecret = secretsMod.readSecret;
    console.log(`[${pluginName}] ST secrets bridge: readSecret imported, api_key_qdrant lookup enabled`);
} catch (err) {
    console.warn(`[${pluginName}] ST secrets bridge: import failed — server-side api_key_qdrant lookup disabled. Clients still pass apiKey directly. Reason:`, err?.message || err);
}

/**
 * Read the migrated Qdrant API key from ST's secret_state.
 * Returns '' if not set or if the ST secrets bridge couldn't be imported.
 */
function _readQdrantApiKey(req) {
    if (!_stReadSecret) return '';
    try {
        return _stReadSecret(req.user.directories, 'api_key_qdrant', null) || '';
    } catch (err) {
        // A secrets.json that does not parse throws a message quoting the text around the fault, which can be part of
        // a key, so only the error's kind is logged.
        console.warn(`[${pluginName}] readSecret(api_key_qdrant) failed (${err?.name ?? 'Error'}): SillyTavern's saved keys could not be read.`);
        return '';
    }
}

/**
 * What /qdrant/key-status gives as `masked` when a key is saved: a fixed mark, never any part of the key. VectFox
 * before 3.6.128 shows it after "Key saved:", so the field stays for those versions.
 */
const KEY_SAVED_MARK = '********';

/**
 * Flatten an error to a client-safe message that preserves the underlying cause.
 *
 * Node's fetch (undici) throws a terse `TypeError: fetch failed` and hides the real
 * reason on `error.cause` — ECONNREFUSED, ENOTFOUND, a `localhost`→`::1` IPv6 miss
 * against an IPv4-only server, TLS, etc. Bubbling only `error.message` up to the
 * client left users staring at "fetch failed" with nothing to act on. Append the
 * cause message + syscall code so the toast is self-diagnosing.
 */
function formatError(error) {
    if (!error) return 'Unknown error';
    let msg = error.message || String(error);
    const cause = error.cause;
    if (cause) {
        const causeMsg = cause.message || String(cause);
        if (causeMsg && !msg.includes(causeMsg)) msg += ` (cause: ${causeMsg})`;
        if (cause.code && !msg.includes(cause.code)) msg += ` [${cause.code}]`;
    }
    // The last guard before the client: nothing shaped like a key goes out, a masked one included.
    return redactKeyMaterial(msg);
}

/**
 * Build a readable debug preview of submitted search text.
 * Uses ~100 whitespace-delimited words when available; otherwise falls back
 * to a character slice so CJK-heavy text without spaces is still visible.
 *
 * @param {string} searchText
 * @param {number} [maxWords=100]
 * @param {number} [maxChars=500]
 * @returns {string}
 */
function getSearchTextDebugSnippet(searchText, maxWords = 200, maxChars = 1000) {
    const normalized = String(searchText || '').replace(/\s+/g, ' ').trim();
    if (!normalized) return '';

    const words = normalized.split(' ');
    if (words.length >= 20) {
        return words.slice(0, maxWords).join(' ');
    }

    return normalized.slice(0, maxChars);
}

/**
 * Initialize the plugin
 * @param {import('express').Router} router - Express router for plugin endpoints
 */
export async function init(router) {
    console.log(`[${pluginName}] Initializing v${pluginVersion}...`);

    // ========================================================================
    // BACKEND HANDLER - Routes requests to appropriate backend
    // ========================================================================

    /**
     * Backend handler factory
     * @param {object} directories - User directories containing vectors path
     */
    function getBackendHandler(backend) {
        switch (backend) {
            case 'vectra':
            case 'standard':
                return {
                    type: 'vectra',

                    list: async (collectionId, source, model, directories, options = {}) => {
                        const store = await getIndex(directories, collectionId, source, model);
                        const items = await store.listItems();

                        // Apply pagination (limit=0 means no limit)
                        const offset = options.offset || 0;
                        const limit = options.limit > 0 ? options.limit : items.length;
                        const paginatedItems = items.slice(offset, offset + limit);

                        return {
                            items: paginatedItems.map(item => ({
                                hash: item.metadata.hash,
                                text: item.metadata.text,
                                index: item.metadata.index,
                                vector: options.includeVectors ? item.vector : undefined,
                                metadata: item.metadata
                            })),
                            total: items.length,
                            offset,
                            limit,
                            hasMore: offset + limit < items.length
                        };
                    },

                    get: async (collectionId, hash, source, model, directories) => {
                        const store = await getIndex(directories, collectionId, source, model);
                        const items = await store.listItems();
                        const item = items.find(i => i.metadata.hash == hash);
                        if (!item) return null;
                        return {
                            hash: item.metadata.hash,
                            text: item.metadata.text,
                            index: item.metadata.index,
                            vector: item.vector,
                            metadata: item.metadata
                        };
                    },

                    insert: async (collectionId, items, source, model, directories, req) => {
                        // Registered on arrival, before any wait, so a delete, edit or purge arriving later overtakes it.
                        const writeKey = vectraWriteKey(directories, collectionId, source, model);
                        const registered = collectionWrites.startInsert(writeKey, items.map(item => ({ hash: item.hash })));
                        try {
                            // Makes the index before embedding, so the collection exists even when embedding fails.
                            await getIndex(directories, collectionId, source, model);

                            // Generate embeddings if not provided
                            let itemsWithVectors = [...items];
                            const itemsNeedingVectors = itemsWithVectors.filter(i => !i.vector);

                            if (itemsNeedingVectors.length > 0) {
                                const texts = itemsNeedingVectors.map(i => i.text);
                                const vectors = await getVectorsForSource(source, texts, model, directories, req);

                                let vIndex = 0;
                                itemsWithVectors = itemsWithVectors.map(item => {
                                    if (!item.vector) {
                                        return { ...item, vector: vectors[vIndex++] };
                                    }
                                    return item;
                                });
                            }

                            await collectionWrites.queueWrite(writeKey, async () => {
                                const itemsToWrite = itemsStillToWrite(itemsWithVectors, registered, collectionId);
                                if (itemsToWrite.length === 0) return;
                                // Opened here, as an index keeps the items it first read and writes them all back: one
                                // opened before the wait would undo every write made during it.
                                const store = await getIndex(directories, collectionId, source, model);
                                await store.beginUpdate();
                                for (const item of itemsToWrite) {
                                    await store.upsertItem({
                                        vector: item.vector,
                                        metadata: {
                                            hash: item.hash,
                                            text: item.text,
                                            index: item.index,
                                            ...item.metadata
                                        }
                                    });
                                }
                                await store.endUpdate();
                            });
                        } finally {
                            registered.finish();
                        }
                    },

                    updateText: async (collectionId, hash, newText, source, model, directories, req) => {
                        const writeKey = vectraWriteKey(directories, collectionId, source, model);
                        collectionWrites.overtake(writeKey, { hashes: [hash] });
                        const storeBeforeEmbedding = await getIndex(directories, collectionId, source, model);
                        if (!(await storeBeforeEmbedding.listItems()).some(i => i.metadata.hash == hash)) throw new Error('Chunk not found');

                        // Generate new embedding for the new text
                        const newVector = await getEmbeddingForSource(source, newText, model, directories, req);
                        const newHash = getStringHash(newText);

                        return await collectionWrites.queueWrite(writeKey, async () => {
                            // Opened again here, as the index opened before the wait still holds the items it read then.
                            const store = await getIndex(directories, collectionId, source, model);
                            const item = (await store.listItems()).find(i => i.metadata.hash == hash);
                            if (!item) throw new Error('Chunk not found');

                            // Delete old item
                            await store.deleteItem(item.id);

                            // Insert updated item
                            await store.beginUpdate();
                            await store.upsertItem({
                                vector: newVector,
                                metadata: {
                                    ...item.metadata,
                                    hash: newHash,
                                    text: newText
                                }
                            });
                            await store.endUpdate();

                            return { oldHash: hash, newHash, text: newText };
                        });
                    },

                    updateMetadata: async (collectionId, hash, metadata, source, model, directories) => {
                        const writeKey = vectraWriteKey(directories, collectionId, source, model);
                        collectionWrites.overtake(writeKey, { hashes: [hash] });
                        return await collectionWrites.queueWrite(writeKey, async () => {
                            const store = await getIndex(directories, collectionId, source, model);
                            const items = await store.listItems();
                            const item = items.find(i => i.metadata.hash == hash);
                            if (!item) throw new Error('Chunk not found');

                            // Delete and re-insert with same vector but updated metadata
                            await store.deleteItem(item.id);

                            await store.beginUpdate();
                            await store.upsertItem({
                                vector: item.vector,
                                metadata: {
                                    ...item.metadata,
                                    ...metadata,
                                    hash: item.metadata.hash, // Preserve hash
                                    text: item.metadata.text   // Preserve text
                                }
                            });
                            await store.endUpdate();

                            return { hash, metadata };
                        });
                    },

                    delete: async (collectionId, hashes, source, model, directories) => {
                        const writeKey = vectraWriteKey(directories, collectionId, source, model);
                        collectionWrites.overtake(writeKey, { hashes });
                        return await collectionWrites.queueWrite(writeKey, async () => {
                            const store = await getIndex(directories, collectionId, source, model);
                            const items = await store.listItems();

                            let deleted = 0;
                            for (const hash of hashes) {
                                const item = items.find(i => i.metadata.hash == hash);
                                if (item) {
                                    await store.deleteItem(item.id);
                                    deleted++;
                                }
                            }
                            return deleted;
                        });
                    },

                    query: async (collectionId, queryVector, topK, threshold, source, model, directories, options = {}) => {
                        const store = await getIndex(directories, collectionId, source, model);
                        const results = await store.queryItems(queryVector, topK);
                        return results
                            .filter(r => r.score >= threshold)
                            .map(r => ({
                                hash: r.item.metadata.hash,
                                score: r.score,
                                text: r.item.metadata.text,
                                vector: options.includeVectors ? r.item.vector : undefined,
                                metadata: r.item.metadata
                            }));
                    },

                    purge: async (collectionId, source, model, directories) => {
                        const writeKey = vectraWriteKey(directories, collectionId, source, model);
                        collectionWrites.overtake(writeKey);
                        await collectionWrites.queueWrite(writeKey, async () => {
                            const store = await getIndex(directories, collectionId, source, model);
                            if (await store.isIndexCreated()) {
                                await store.deleteIndex();
                            }
                        });
                    },

                    stats: async (collectionId, source, model, directories) => {
                        const store = await getIndex(directories, collectionId, source, model);
                        const items = await store.listItems();

                        let totalCharacters = 0;
                        let totalTokens = 0;
                        const sources = {};
                        const messageHashes = new Set();
                        let embeddingDimensions = 0;

                        for (const item of items) {
                            const text = item.metadata.text || '';
                            totalCharacters += text.length;
                            totalTokens += Math.ceil(text.length / 4); // Rough estimate

                            const src = item.metadata.source || 'unknown';
                            sources[src] = (sources[src] || 0) + 1;

                            if (item.metadata.originalMessageHash) {
                                messageHashes.add(item.metadata.originalMessageHash);
                            }

                            if (item.vector && item.vector.length > 0) {
                                embeddingDimensions = item.vector.length;
                            }
                        }

                        // Get file size
                        const indexPath = path.join(await vectraIndexFolderFor(directories, collectionId, source, model), 'index.json');

                        let storageSize = 0;
                        try {
                            const stat = await fs.stat(indexPath);
                            storageSize = stat.size;
                        } catch (e) {
                            // File may not exist yet, which is fine
                            console.debug(`[${pluginName}] Could not stat index file (may not exist): ${indexPath}`);
                        }

                        return {
                            chunkCount: items.length,
                            totalCharacters,
                            totalTokens,
                            storageSize,
                            embeddingDimensions,
                            avgChunkSize: items.length > 0 ? Math.round(totalCharacters / items.length) : 0,
                            messageCount: messageHashes.size,
                            sources,
                            backend: 'vectra',
                            model: model || '(default)'
                        };
                    }
                };

            case 'qdrant':
                return {
                    type: 'qdrant',

                    list: async (collectionId, source, model, directories, options = {}) => {
                        const items = await qdrantBackend.listItems(collectionId, options.filters || {}, options);
                        // Return same format as Vectra handler for consistency.
                        // Surface a normalized `index` so the database-browser's "Sort: Message Order"
                        // works. Newly inserted items have metadata.messageIndex; older data falls back
                        // to source_window_start (EventBase) or startIndex/messageId (legacy chunks).
                        const offset = options.offset || 0;
                        const limit = options.limit > 0 ? options.limit : items.length; // limit=0 means no limit
                        const paginatedItems = items.slice(offset, offset + limit).map(item => ({
                            ...item,
                            index: item.metadata?.messageIndex
                                ?? item.metadata?.source_window_end
                                ?? item.metadata?.source_window_start
                                ?? item.metadata?.startIndex
                                ?? item.metadata?.messageId
                                ?? null,
                        }));
                        return {
                            items: paginatedItems,
                            total: items.length,
                            offset,
                            limit,
                            hasMore: offset + limit < items.length
                        };
                    },

                    get: async (collectionId, hash, source, model, directories, filters = {}) => {
                        return await qdrantBackend.getItem(collectionId, hash, filters);
                    },

                    insert: async (collectionId, items, source, model, directories, req, filters = {}) => {
                        // Extract sparse-vector flag + tokenizer-mode lock from filters before
                        // they pollute tenantMetadata.
                        const { nativeSparse = false, cjkTokenizerMode = null, ...tenantFilters } = filters;

                        // Registered on arrival, before any wait, each point with the tenant fields insertVectors
                        // stores on it, so a delete, edit or purge arriving later overtakes what it would remove.
                        const writeKey = qdrantWriteKey(collectionId);
                        const registered = collectionWrites.startInsert(writeKey, items.map(item => ({
                            hash: item.hash,
                            tenant: {
                                [TENANT_FIELD]: item.metadata?.[TENANT_FIELD],
                                type: tenantFilters.type || 'chat',
                                sourceId: tenantFilters.sourceId || 'unknown',
                            },
                        })));
                        try {
                            // Generate embeddings if not provided
                            let itemsWithVectors = [...items];
                            const itemsNeedingVectors = itemsWithVectors.filter(i => !i.vector);

                            if (itemsNeedingVectors.length > 0) {
                                console.log(`[Qdrant] Generating embeddings for ${itemsNeedingVectors.length} items`);
                                const texts = itemsNeedingVectors.map(i => i.text);
                                const vectors = await getVectorsForSource(source, texts, model, directories, req);

                                let vIndex = 0;
                                itemsWithVectors = itemsWithVectors.map(item => {
                                    if (!item.vector) {
                                        const vector = vectors[vIndex++];
                                        if (!vector || !Array.isArray(vector) || vector.length === 0) {
                                            console.error(`[Qdrant] Failed to generate valid vector for item hash=${item.hash}, source=${source}, model=${model}`);
                                            throw new Error(`Failed to generate embedding for item. Source: ${source}, Model: ${model}`);
                                        }
                                        return { ...item, vector };
                                    }
                                    return item;
                                });
                            }

                            await collectionWrites.queueWrite(writeKey, async () => {
                                const itemsToWrite = itemsStillToWrite(itemsWithVectors, registered, collectionId);
                                if (itemsToWrite.length === 0) return;
                                // Numbered in this turn (qdrant-changes.js); source and model for embedding tracking
                                await qdrantChanges.insert(collectionId, itemsToWrite, {
                                    ...tenantFilters,
                                    embeddingSource: source,
                                    embeddingModel: model,
                                }, { nativeSparse, cjkTokenizerMode });
                            });
                        } finally {
                            registered.finish();
                        }
                    },

                    updateText: async (collectionId, hash, newText, source, model, directories, req, filters = {}) => {
                        const writeKey = qdrantWriteKey(collectionId);
                        collectionWrites.overtake(writeKey, { hashes: [hash], tenant: filters });
                        const newVector = await getEmbeddingForSource(source, newText, model, directories, req);
                        const newHash = getStringHash(newText);
                        await collectionWrites.queueWrite(writeKey, () => qdrantChanges.updateText(collectionId, hash, { text: newText, hash: newHash, vector: newVector }, filters));
                        return { oldHash: hash, newHash, text: newText };
                    },

                    updateMetadata: async (collectionId, hash, metadata, source, model, directories, filters = {}) => {
                        const writeKey = qdrantWriteKey(collectionId);
                        collectionWrites.overtake(writeKey, { hashes: [hash], tenant: filters });
                        await collectionWrites.queueWrite(writeKey, () => qdrantChanges.updateMetadata(collectionId, hash, metadata, filters));
                        return { hash, metadata };
                    },

                    delete: async (collectionId, hashes, source, model, directories, filters = {}) => {
                        const writeKey = qdrantWriteKey(collectionId);
                        collectionWrites.overtake(writeKey, { hashes, tenant: filters });
                        await collectionWrites.queueWrite(writeKey, () => qdrantChanges.remove(collectionId, hashes, filters));
                        return hashes.length;
                    },

                    query: async (collectionId, queryVector, topK, threshold, source, model, directories, options = {}) => {
                        const results = await qdrantBackend.queryVectors(collectionId, queryVector, topK, threshold, options.filters || {}, { signal: options.signal });
                        return results;
                    },

                    purge: async (collectionId, source, model, directories, filters = {}) => {
                        const writeKey = qdrantWriteKey(collectionId);
                        if (filters && Object.keys(filters).length > 0) {
                            // Multitenancy mode: delete specific points by filter (e.g. sourceId). Filters that name
                            // no tenant delete nothing (purgeCollection throws), so they overtake nothing.
                            if (TENANT_FIELDS.some(field => filters[field])) collectionWrites.overtake(writeKey, { tenant: filters });
                        } else {
                            // Separate-collection mode: delete the entire qdrant collection container
                            collectionWrites.overtake(writeKey);
                        }
                        // A tenant's points with filters, the whole collection without (qdrant-changes.js)
                        await collectionWrites.queueWrite(writeKey, () => qdrantChanges.purge(collectionId, filters));
                    },

                    stats: async (collectionId, source, model, directories, filters = {}) => {
                        return await qdrantBackend.getCollectionStats(collectionId, filters);
                    }
                };

            default:
                throw new Error(`Unknown backend: ${backend}`);
        }
    }

    // ========================================================================
    // UTILITY ENDPOINTS
    // ========================================================================

    /**
     * GET /api/plugins/similharity/health
     * Overall plugin health check
     */
    router.get('/health', (req, res) => {
        res.json({
            status: 'ok',
            plugin: pluginName,
            version: pluginVersion,
            backends: ['vectra', 'qdrant']
        });
    });

    /**
     * GET /api/plugins/similharity/version
     * Return plugin version for cross-repo version checking
     */
    router.get('/version', (req, res) => {
        res.json({ pluginVersion });
    });

    /**
     * GET /api/plugins/similharity/collections
     * Lists ALL collections across ALL backends
     */
    router.get('/collections', async (req, res) => {
        try {
            try {
                await moveTransformersCollectionsOnce(req.user.directories);
            } catch (error) {
                console.warn(`[${pluginName}] collections: Transformers collections were not moved into their model folders, so discovery lists them where they are:`, error);
            }
            const vectorsPath = req.user.directories.vectors;
            const { collections: allCollections, qdrantScanned, qdrantTenantsScanned, qdrantError } = await scanAllSourcesForCollections(vectorsPath);

            res.json({
                success: true,
                count: allCollections.length,
                collections: allCollections,
                qdrantScanned,
                qdrantTenantsScanned,
                ...(qdrantError ? { qdrantError } : {}),
            });
        } catch (error) {
            console.error(`[${pluginName}] collections error:`, error);
            res.status(500).json({ error: formatError(error) });
        }
    });

    /**
     * GET /api/plugins/similharity/sources
     * Lists available embedding sources
     */
    router.get('/sources', async (req, res) => {
        try {
            const vectorsPath = req.user.directories.vectors;
            const entries = await fs.readdir(vectorsPath, { withFileTypes: true });
            const sources = entries.filter(e => e.isDirectory()).map(e => e.name);

            res.json({ success: true, sources });
        } catch (error) {
            console.error(`[${pluginName}] sources error:`, error);
            res.status(500).json({ error: formatError(error) });
        }
    });

    /**
     * POST /api/plugins/similharity/get-embedding
     * Get embedding for single text
     */
    router.post('/get-embedding', async (req, res) => {
        const browserCancel = browserCancelSignal(res);
        try {
            const { text, source, model = '' } = req.body;

            if (!text || !source) {
                return res.status(400).json({ error: 'text and source are required' });
            }

            const embedding = await getEmbeddingForSource(source, text, model, req.user.directories, req, browserCancel);
            res.json({ success: true, embedding });

        } catch (error) {
            if (browserCancel.aborted) return logBrowserCancel('get-embedding', browserCancel);
            console.error(`[${pluginName}] get-embedding error:`, error);
            res.status(500).json({ error: formatError(error) });
        }
    });

    /**
     * POST /api/plugins/similharity/batch-embeddings
     * Get embeddings for multiple texts
     */
    router.post('/batch-embeddings', async (req, res) => {
        const browserCancel = browserCancelSignal(res);
        try {
            const { texts, source, model = '' } = req.body;

            if (!texts || !Array.isArray(texts) || !source) {
                return res.status(400).json({ error: 'texts array and source are required' });
            }

            const embeddings = await getVectorsForSource(source, texts, model, req.user.directories, req, browserCancel);
            res.json({ success: true, embeddings });

        } catch (error) {
            if (browserCancel.aborted) return logBrowserCancel('batch-embeddings', browserCancel);
            console.error(`[${pluginName}] batch-embeddings error:`, error);
            res.status(500).json({ error: formatError(error) });
        }
    });

    // ========================================================================
    // BACKEND MANAGEMENT ENDPOINTS
    // ========================================================================

    /**
     * GET /api/plugins/similharity/backend/health/:backend
     * Health check for specific backend
     */
    router.get('/backend/health/:backend', async (req, res) => {
        try {
            const { backend } = req.params;
            let healthy = false;
            let message = '';

            switch (backend) {
                case 'vectra':
                case 'standard':
                    healthy = true;
                    message = 'Vectra is always available (file-based)';
                    break;

                case 'qdrant':
                    healthy = await qdrantBackend.healthCheck();
                    message = healthy ? 'Qdrant connected' : 'Qdrant not available';
                    break;

                default:
                    return res.status(400).json({ error: `Unknown backend: ${backend}` });
            }

            res.json({ backend, healthy, message });

        } catch (error) {
            console.error(`[${pluginName}] backend/health error:`, error);
            res.status(500).json({ backend: req.params.backend, healthy: false, error: formatError(error) });
        }
    });

    /**
     * GET /api/plugins/similharity/qdrant/key-status
     *
     * Presence indicator for the Qdrant API key in ST's secret_state slot
     * `api_key_qdrant`. The slot name is custom (not in ST's SECRET_KEYS
     * enum), so client-side `secret_state.api_key_qdrant` is always
     * undefined, and VectFox's UI calls this endpoint to say whether a key is
     * saved. No part of the key leaves the server.
     *
     * Response: { set: boolean, masked: string }, where masked is KEY_SAVED_MARK
     * or ''
     */
    router.get('/qdrant/key-status', async (req, res) => {
        try {
            const apiKey = _readQdrantApiKey(req);
            if (!apiKey) {
                return res.json({ set: false, masked: '' });
            }
            return res.json({ set: true, masked: KEY_SAVED_MARK });
        } catch (error) {
            console.error(`[${pluginName}] /qdrant/key-status error:`, error);
            res.status(500).json({ error: formatError(error) });
        }
    });

    /**
     * POST /api/plugins/similharity/backend/init/:backend
     * Initialize specific backend
     */
    router.post('/backend/init/:backend', async (req, res) => {
        try {
            const { backend } = req.params;
            let config = req.body;

            switch (backend) {
                case 'vectra':
                case 'standard': {
                    const transformersMoves = await moveTransformersCollectionsOnce(req.user.directories);
                    res.json({ success: true, message: 'Vectra ready', movedTransformersCollections: transformersMoves.moved.length });
                    break;
                }

                case 'qdrant':
                    // VectFox sends apiKey: null for a Qdrant with a URL, and
                    // the key saved in api_key_qdrant is read here. An apiKey
                    // the client sends is used as it is.
                    if (config && config.apiKey == null && config.url) {
                        const serverKey = _readQdrantApiKey(req);
                        if (serverKey) {
                            config = { ...config, apiKey: serverKey };
                        }
                    }
                    await qdrantBackend.initialize(config);
                    res.json({ success: true, message: 'Qdrant initialized' });
                    break;

                default:
                    return res.status(400).json({ error: `Unknown backend: ${backend}` });
            }

        } catch (error) {
            console.error(`[${pluginName}] backend/init error:`, error);
            res.status(500).json({ error: formatError(error) });
        }
    });

/**
 * Get multiple embeddings for texts from specified source
 *
 * @param {AbortSignal|null} [signal] - A search route's, from browserCancelSignal: stops the plugin's own requests, and
 *   no request is sent after it fires; an insert's embedding takes none
 */
async function getVectorsForSource(source, texts, model, directories, req, signal = null) {
    // API-based sources fall into two groups:
    //
    // 1. OpenAI-compatible (openai/openrouter/togetherai/mistral/electronhub):
    //    the /embeddings endpoint accepts `input` as an array of strings and
    //    returns N vectors in ONE request. ST's getOpenAIBatchVector already
    //    wraps this. Use it — one batched request is dramatically faster than
    //    N parallel single-input requests because providers rate-limit per
    //    request (not per input), and the embedding model runs once on a
    //    padded batch internally (~free for moderate sizes). Empirical: 8
    //    embeddings via parallel single-input ≈ 22s wall; same 8 via one
    //    batched call ≈ 3-5s. Benefits both vectra and qdrant backends.
    //
    // 2. Other API providers (nomicai, cohere): no shared batch-endpoint
    //    wrapper available, so fall through to parallel single-input via
    //    Promise.all. Wall-time savings vs. fully serial, but no rate-limit
    //    consolidation.
    //
    // 3. Custom: the user's own OpenAI-style server, sent in the batches
    //    openai-style-embedding.js allows.
    //
    // 4. vLLM: often a remote server, such as NanoGPT or SiliconFlow, where
    //    one request per text can take longer than VectFox waits for an
    //    insert. Sent in the batches vllm-embedding.js allows, with the same
    //    key and route as one text.
    //
    // Local GPU sources (transformers, ollama, llamacpp, koboldcpp) serialize
    // on the model, so parallel JS calls just queue. Default branch below
    // keeps them sequential to avoid OOM.
    const openaiCompatible = new Set(['openai', 'openrouter', 'togetherai', 'mistral', 'electronhub']);
    if (openaiCompatible.has(source)) {
        const { getOpenAIBatchVector } = await import('../../src/vectors/openai-vectors.js');
        // ElectronHub requires a model name; mirror getEmbeddingFromSillyTavernSource's default
        const effectiveModel = (source === 'electronhub' && !model) ? 'text-embedding-ada-002' : model;
        // Conservative cap — OpenAI's /embeddings allows arrays up to 2048
        // entries, but staying at 100 keeps any single request small enough
        // that timeouts/retries don't waste much work.
        const BATCH_SIZE = 100;
        const results = [];
        for (let i = 0; i < texts.length; i += BATCH_SIZE) {
            const slice = texts.slice(i, i + BATCH_SIZE);
            try {
                results.push(...await sendThroughSillyTavern(signal, `${source} embedding`, () => getOpenAIBatchVector(slice, source, directories, effectiveModel)));
            } catch (error) {
                if (signal?.aborted) throw error;
                throw errorWithoutServerReply(error);
            }
        }
        return results;
    }

    if (source === 'custom') {
        return await embedOpenAiStyle(source, texts, model, directories, req, signal);
    }

    if (source === 'vllm') {
        return await embedVllm(texts, model, directories, req, signal);
    }

    const parallelSources = new Set(['nomicai', 'cohere']);
    if (parallelSources.has(source)) {
        return await Promise.all(texts.map(text => getEmbeddingForSource(source, text, model, directories, req, signal)));
    }

    // Default fallback: sequential processing for local/GPU sources
    const results = [];
    for (const text of texts) {
        results.push(await getEmbeddingForSource(source, text, model, directories, req, signal));
    }
    return results;
}

    // ========================================================================
    // UNIFIED CHUNK ENDPOINTS
    // ========================================================================

    /**
     * POST /api/plugins/similharity/chunks/list
     * List all chunks in a collection with pagination
     * Body: { backend, collectionId, source?, model?, offset?, limit?, includeVectors?, filters? }
     */
    router.post('/chunks/list', async (req, res) => {
        const browserCancel = browserCancelSignal(res);
        try {
            const {
                backend = 'vectra',
                collectionId,
                source = 'transformers',
                model = '',
                offset = 0,
                limit = 0,
                includeVectors = false,
                scrollLimit,
                filters = {}
            } = req.body;

            if (!collectionId) {
                return res.status(400).json({ error: 'collectionId is required' });
            }

            const handler = getBackendHandler(backend);
            const result = await handler.list(collectionId, source, model, req.user.directories, {
                offset,
                limit,
                includeVectors,
                scrollLimit,
                filters,
                signal: browserCancel,
            });

            res.json({
                success: true,
                backend: handler.type,
                collectionId,
                ...result
            });

        } catch (error) {
            if (browserCancel.aborted) return logBrowserCancel('chunks/list', browserCancel);
            console.error(`[${pluginName}] chunks/list error:`, error);
            res.status(500).json({ error: formatError(error) });
        }
    });

    /**
     * GET /api/plugins/similharity/chunks/:hash
     * Get single chunk by hash
     * Query: backend, collectionId, source?, model?
     */
    router.get('/chunks/:hash', async (req, res) => {
        try {
            const { hash } = req.params;
            const { backend = 'vectra', collectionId, source = 'transformers', model = '' } = req.query;
            // Parse filters from query string (JSON encoded)
            let filters = {};
            if (req.query.filters) {
                try {
                    filters = JSON.parse(req.query.filters);
                } catch (e) {
                    console.warn(`[${pluginName}] Invalid filters JSON:`, req.query.filters);
                }
            }

            if (!collectionId) {
                return res.status(400).json({ error: 'collectionId is required' });
            }

            const handler = getBackendHandler(backend);
            const chunk = await handler.get(collectionId, hash, source, model, req.user.directories, filters);

            if (!chunk) {
                return res.status(404).json({ error: 'Chunk not found' });
            }

            res.json({ success: true, chunk });

        } catch (error) {
            console.error(`[${pluginName}] chunks/:hash error:`, error);
            res.status(500).json({ error: formatError(error) });
        }
    });

    /**
     * POST /api/plugins/similharity/chunks/collection-metadata
     * Read the sentinel metadata point for a Qdrant collection. Returns null payload
     * when the collection or sentinel does not exist. Qdrant-only.
     *
     * Body: { backend: 'qdrant', collectionId }
     */
    router.post('/chunks/collection-metadata', async (req, res) => {
        try {
            const { backend = 'qdrant', collectionId } = req.body;
            if (backend !== 'qdrant') {
                return res.json({ payload: null, supported: false });
            }
            if (!collectionId) {
                return res.status(400).json({ error: 'collectionId is required' });
            }
            const payload = await qdrantBackend.getCollectionMetadata(collectionId);
            res.json({ payload, supported: true });
        } catch (error) {
            console.error(`[${pluginName}] chunks/collection-metadata error:`, error);
            res.status(500).json({ error: formatError(error) });
        }
    });

    /**
     * POST /api/plugins/similharity/chunks/insert
     * Insert new chunks
     * Body: { backend, collectionId, items: [{hash, text, index, metadata?, vector?}], source?, model?, filters?,
     *   nativeSparse?, cjkTokenizerMode? }
     */
    router.post('/chunks/insert', async (req, res) => {
        try {
            const {
                backend = 'vectra',
                collectionId,
                items,
                source = 'transformers',
                model = '',
                filters = {},
                nativeSparse = false,
                cjkTokenizerMode = null,
            } = req.body;

            if (!collectionId) {
                return res.status(400).json({ error: 'collectionId is required' });
            }
            if (!items || !Array.isArray(items)) {
                return res.status(400).json({ error: 'items array is required' });
            }

            const handler = getBackendHandler(backend);
            await handler.insert(collectionId, items, source, model, req.user.directories, req, { ...filters, nativeSparse, cjkTokenizerMode });

            res.json({
                success: true,
                backend: handler.type,
                collectionId,
                inserted: items.length
            });

        } catch (error) {
            console.error(`[${pluginName}] chunks/insert error:`, error);
            res.status(500).json({ error: formatError(error) });
        }
    });

    /**
     * PATCH /api/plugins/similharity/chunks/:hash/text
     * Update chunk text (triggers re-embedding)
     * Body: { backend, collectionId, text, source?, model? }
     */
    router.patch('/chunks/:hash/text', async (req, res) => {
        try {
            const { hash } = req.params;
            const {
                backend = 'vectra',
                collectionId,
                text,
                source = 'transformers',
                model = '',
                filters = {}
            } = req.body;

            if (!collectionId || !text) {
                return res.status(400).json({ error: 'collectionId and text are required' });
            }

            const handler = getBackendHandler(backend);
            const result = await handler.updateText(collectionId, hash, text, source, model, req.user.directories, req, filters);

            res.json({
                success: true,
                backend: handler.type,
                ...result
            });

        } catch (error) {
            console.error(`[${pluginName}] chunks/:hash/text error:`, error);
            res.status(500).json({ error: formatError(error) });
        }
    });

    /**
     * PATCH /api/plugins/similharity/chunks/:hash/metadata
     * Update chunk metadata (no re-embedding)
     * Body: { backend, collectionId, metadata, source?, model? }
     */
    router.patch('/chunks/:hash/metadata', async (req, res) => {
        try {
            const { hash } = req.params;
            const {
                backend = 'vectra',
                collectionId,
                metadata,
                source = 'transformers',
                model = '',
                filters = {}
            } = req.body;

            if (!collectionId || !metadata) {
                return res.status(400).json({ error: 'collectionId and metadata are required' });
            }

            const handler = getBackendHandler(backend);
            const result = await handler.updateMetadata(collectionId, hash, metadata, source, model, req.user.directories, filters);

            res.json({
                success: true,
                backend: handler.type,
                ...result
            });

        } catch (error) {
            console.error(`[${pluginName}] chunks/:hash/metadata error:`, error);
            res.status(500).json({ error: formatError(error) });
        }
    });

    /**
     * POST /api/plugins/similharity/chunks/delete
     * Delete chunks by hash
     * Body: { backend, collectionId, hashes, source?, model? }
     */
    router.post('/chunks/delete', async (req, res) => {
        try {
            const {
                backend = 'vectra',
                collectionId,
                hashes,
                source = 'transformers',
                model = '',
                filters = {}
            } = req.body;

            if (!collectionId) {
                return res.status(400).json({ error: 'collectionId is required' });
            }
            if (!hashes || !Array.isArray(hashes)) {
                return res.status(400).json({ error: 'hashes array is required' });
            }

            const handler = getBackendHandler(backend);
            const deleted = await handler.delete(collectionId, hashes, source, model, req.user.directories, filters);

            res.json({
                success: true,
                backend: handler.type,
                collectionId,
                deleted
            });

        } catch (error) {
            console.error(`[${pluginName}] chunks/delete error:`, error);
            res.status(500).json({ error: formatError(error) });
        }
    });

    /**
     * POST /api/plugins/similharity/chunks/query
     * Query chunks by semantic similarity
     * Body: { backend, collectionId, queryVector OR searchText, topK?, threshold?, source?, model?, includeVectors? }
     */
    router.post('/chunks/query', async (req, res) => {
        const browserCancel = browserCancelSignal(res);
        try {
            const {
                backend = 'vectra',
                collectionId,
                queryVector,
                searchText,
                topK = 10,
                threshold = 0.0,
                source = 'transformers',
                model = '',
                includeVectors = false,
                filters = {}
            } = req.body;

            if (!collectionId) {
                return res.status(400).json({ error: 'collectionId is required' });
            }
            if (!queryVector && !searchText) {
                return res.status(400).json({ error: 'queryVector or searchText is required' });
            }

            const debug = !!(req.body?.eventbaseDebug || req.body?.options?.eventbaseDebug || req.body?.hybridOptions?.eventbaseDebug);

            // Get query vector if not provided
            let vector = queryVector;
            let embedMs = null;
            if (!vector && searchText) {
                const tEmbed = Date.now();
                vector = await getEmbeddingForSourceTimed(source, searchText, model, req.user.directories, req, { debug, label: 'chunks/query', signal: browserCancel });
                embedMs = Date.now() - tEmbed;
            }

            const handler = getBackendHandler(backend);
            const tQuery = Date.now();
            const results = await handler.query(collectionId, vector, topK, threshold, source, model, req.user.directories, {
                includeVectors,
                filters,
                signal: browserCancel,
            });
            const queryMs = Date.now() - tQuery;
            if (debug) console.log(`[similharity query] chunks/query: ${backend} query took ${queryMs}ms, results=${results.length}`);

            res.json({
                success: true,
                backend: handler.type,
                collectionId,
                count: results.length,
                results,
                // Server-side stage timings so the extension can attribute slowness to the
                // embedding provider instead of the vector DB. embedMs is null when the
                // caller supplied its own queryVector (no embedding happened here).
                timings: { embedMs, queryMs },
            });

        } catch (error) {
            if (browserCancel.aborted) return logBrowserCancel('chunks/query', browserCancel);
            console.error(`[${pluginName}] chunks/query error:`, error);
            res.status(500).json({ error: formatError(error) });
        }
    });

    /**
     * POST /api/plugins/similharity/chunks/hybrid-query
     * Hybrid search combining vector similarity and keyword matching
     * Body: { backend, collectionId, searchText OR queryVector, keywords?, topK?, options?, filters?, source?, model? }
     * filters names one collection of collectionId ({content_type}), or several to search in one request
     * ({content_type_any: [...]}, as LoreBase searches its books).
     */
    router.post('/chunks/hybrid-query', async (req, res) => {
        const browserCancel = browserCancelSignal(res);
        try {
            const {
                backend = 'qdrant',
                collectionId,
                queryVector,
                searchText,
                topK = 10,
                options = {},
                filters = {},
                source = 'transformers',
                model = '',
                hybridOptions = {},
                sparseQueryVector = null,
            } = req.body;

            if (!collectionId) {
                return res.status(400).json({ error: 'collectionId is required' });
            }
            if (!queryVector && !searchText) {
                return res.status(400).json({ error: 'queryVector or searchText is required' });
            }
            if (backend !== 'qdrant') {
                return res.status(400).json({ error: `Backend ${backend} does not support native hybrid query` });
            }
            if (!sparseQueryVector) {
                return res.status(400).json({ error: 'sparseQueryVector is required (collection must be sparse-enabled)' });
            }

            const mergedOptions = { ...hybridOptions, ...options };
            const debug = !!mergedOptions.eventbaseDebug;

            // Generate embedding if searchText provided.
            let vector = queryVector;
            let embedMs = null;
            if (!vector && searchText) {
                const tEmbed = Date.now();
                vector = await getEmbeddingForSourceTimed(source, searchText, model, req.user.directories, req, { debug, label: 'chunks/hybrid-query', signal: browserCancel });
                embedMs = Date.now() - tEmbed;
            }

            const tQuery = Date.now();
            const results = await qdrantBackend.hybridQueryNative(
                collectionId,
                vector,
                sparseQueryVector,
                topK,
                {
                    fusion: 'rrf',
                    prefetchLimit: mergedOptions.prefetchLimit,
                    eventbaseDebug: debug,
                    debugQuery: debug ? searchText : undefined,
                    signal: browserCancel,
                },
                filters,
            );
            const queryMs = Date.now() - tQuery;
            if (debug) console.log(`[similharity query] chunks/hybrid-query: qdrant query took ${queryMs}ms, results=${results.length}`);

            return res.json({
                success: true,
                backend: 'qdrant',
                collectionId,
                count: results.length,
                results: results.map(r => ({
                    hash: r.hash,
                    text: r.text,
                    score: r.score,
                    metadata: r.metadata,
                    nativeSparse: true,
                    fusionMethod: r.fusionMethod,
                })),
                // See chunks/query — lets the extension blame the embedding provider, not Qdrant.
                timings: { embedMs, queryMs },
            });
        } catch (error) {
            if (browserCancel.aborted) return logBrowserCancel('chunks/hybrid-query', browserCancel);
            console.error(`[${pluginName}] chunks/hybrid-query error:`, error);
            res.status(500).json({ error: formatError(error) });
        }
    });

    /**
     * POST /api/plugins/similharity/chunks/hybrid-query-rerank
     *
     * Hybrid search + EventBase re-rank in one Qdrant /query call. Adds an outer
     * formula query over the existing dense + sparse + RRF prefetch that computes
     * the EventBase weighted score (cosine × $score + importance + persist + recency
     * decay) server-side, plus min-importance + dedup-depth range filters.
     *
     * Requires Qdrant 1.13+ (formula query). The qdrantBackend probes server version
     * at initialize(); if formula is not supported, the route returns 400 and the
     * VectFox-side flag falls back to the JS re-rank pipeline.
     *
     * Body: { backend, collectionId, searchText|queryVector, sparseQueryVector,
     *         rerankParams, topK?, options?, filters?, source?, model? }
     */
    router.post('/chunks/hybrid-query-rerank', async (req, res) => {
        const browserCancel = browserCancelSignal(res);
        try {
            const {
                backend = 'qdrant',
                collectionId,
                queryVector,
                searchText,
                topK = 16,
                options = {},
                filters = {},
                source = 'transformers',
                model = '',
                hybridOptions = {},
                sparseQueryVector = null,
                rerankParams = null,
            } = req.body;

            if (!collectionId) {
                return res.status(400).json({ error: 'collectionId is required' });
            }
            if (!queryVector && !searchText) {
                return res.status(400).json({ error: 'queryVector or searchText is required' });
            }
            if (backend !== 'qdrant') {
                return res.status(400).json({ error: `Backend ${backend} does not support native hybrid + rerank` });
            }
            if (!sparseQueryVector) {
                return res.status(400).json({ error: 'sparseQueryVector is required (collection must be sparse-enabled)' });
            }
            if (!rerankParams || typeof rerankParams !== 'object') {
                return res.status(400).json({ error: 'rerankParams object is required' });
            }
            if (!qdrantBackend.supportsFormulaQuery()) {
                return res.status(400).json({
                    error: `Qdrant ${qdrantBackend.serverVersion || '(unknown)'} does not support formula queries; requires 1.13+. Disable eventbase_native_rerank to fall back to client-side re-rank.`,
                });
            }

            const mergedOptions = { ...hybridOptions, ...options };
            const debug = !!mergedOptions.eventbaseDebug;

            // Generate dense embedding if searchText provided.
            let vector = queryVector;
            let embedMs = null;
            if (!vector && searchText) {
                const tEmbed = Date.now();
                vector = await getEmbeddingForSourceTimed(source, searchText, model, req.user.directories, req, { debug, label: 'chunks/hybrid-query-rerank', signal: browserCancel });
                embedMs = Date.now() - tEmbed;
            }

            const tQuery = Date.now();
            const results = await qdrantBackend.hybridQueryNativeWithRerank(
                collectionId,
                vector,
                sparseQueryVector,
                topK,
                rerankParams,
                {
                    prefetchLimit: mergedOptions.prefetchLimit,
                    eventbaseDebug: debug,
                    debugQuery: debug ? searchText : undefined,
                    signal: browserCancel,
                },
                filters,
            );
            const queryMs = Date.now() - tQuery;
            if (debug) console.log(`[similharity query] chunks/hybrid-query-rerank: qdrant query took ${queryMs}ms, results=${results.length}`);

            return res.json({
                success: true,
                backend: 'qdrant',
                collectionId,
                count: results.length,
                rerankApplied: true,
                results: results.map(r => ({
                    hash: r.hash,
                    text: r.text,
                    score: r.score,
                    formulaScore: r.formulaScore,
                    metadata: r.metadata,
                    nativeSparse: true,
                    rerankApplied: true,
                    fusionMethod: r.fusionMethod,
                })),
                // See chunks/query — lets the extension blame the embedding provider, not Qdrant.
                timings: { embedMs, queryMs },
            });
        } catch (error) {
            if (browserCancel.aborted) return logBrowserCancel('chunks/hybrid-query-rerank', browserCancel);
            console.error(`[${pluginName}] chunks/hybrid-query-rerank error:`, error);
            res.status(500).json({ error: formatError(error) });
        }
    });

    /**
     * POST /api/plugins/similharity/chunks/ensure-eventbase-indexes
     *
     * One-time backfill: create the 6 Phase-1.5 EventBase payload indexes
     * (characters, locations, factions, concepts, items, event_type) on an
     * existing collection that was created before Phase 1.5 shipped.
     *
     * Body: { collectionId } — required.
     * Response: { ensured: true, collectionId }
     * Idempotent — createPayloadIndexes() swallows 409 Already Exists errors.
     */
    router.post('/chunks/ensure-eventbase-indexes', async (req, res) => {
        try {
            const { collectionId } = req.body;
            if (!collectionId) {
                return res.status(400).json({ error: 'collectionId is required' });
            }
            await qdrantBackend.createPayloadIndexes(collectionId);
            return res.json({ ensured: true, collectionId });
        } catch (error) {
            console.error(`[${pluginName}] chunks/ensure-eventbase-indexes error:`, error);
            res.status(500).json({ error: formatError(error) });
        }
    });

    /**
     * POST /api/plugins/similharity/chunks/purge
     * Purge all chunks in a collection
     * Body: { backend, collectionId, source?, model? }
     */
    router.post('/chunks/purge', async (req, res) => {
        try {
            const {
                backend = 'vectra',
                collectionId,
                source = 'transformers',
                model = '',
                filters = {}
            } = req.body;

            if (!collectionId) {
                return res.status(400).json({ error: 'collectionId is required' });
            }

            const handler = getBackendHandler(backend);
            await handler.purge(collectionId, source, model, req.user.directories, filters);

            res.json({
                success: true,
                backend: handler.type,
                collectionId,
                message: `Collection ${collectionId} purged`
            });

        } catch (error) {
            console.error(`[${pluginName}] chunks/purge error:`, error);
            res.status(500).json({ error: formatError(error) });
        }
    });

    /**
     * POST /api/plugins/similharity/purge-all
     * Deletes the entire vectors folder
     */
    router.post('/purge-all', async (req, res) => {
        try {
            const vectorsPath = req.user.directories.vectors;
            collectionWrites.overtakeWhere(writeKey => isVectraWriteKeyIn(writeKey, vectorsPath));
            await fs.rm(vectorsPath, { recursive: true, force: true });
            await fs.mkdir(vectorsPath, { recursive: true });
            res.json({ success: true, message: 'All vectors purged' });
        } catch (error) {
            console.error(`[${pluginName}] purge-all error:`, error);
            res.status(500).json({ error: formatError(error) });
        }
    });

    /**
     * POST /api/plugins/similharity/chunks/stats
     * Get collection statistics
     * Body: { backend, collectionId, source?, model? }
     */
    router.post('/chunks/stats', async (req, res) => {
        try {
            const {
                backend = 'vectra',
                collectionId,
                source = 'transformers',
                model = '',
                filters = {}
            } = req.body;

            if (!collectionId) {
                return res.status(400).json({ error: 'collectionId is required' });
            }

            const handler = getBackendHandler(backend);
            const stats = await handler.stats(collectionId, source, model, req.user.directories, filters);

            res.json({
                success: true,
                backend: handler.type,
                collectionId,
                stats
            });

        } catch (error) {
            console.error(`[${pluginName}] chunks/stats error:`, error);
            res.status(500).json({ error: formatError(error) });
        }
    });

    /**
     * POST /api/plugins/similharity/chunks/changes
     * What changed in a Qdrant collection, or in the tenant its filters name, after a change number (qdrant-changes.js),
     * read in the collection's write turn, so it never sees half a write. Without `after`, a full read: every point,
     * those stored before numbers existed included, and the highest number the collection holds as `cursor`. With
     * `after`, a page of the changes after it in number order: the points written and the events removed since, and
     * `emptied` when the collection was emptied since, with only what came after; `hasMore` says to read again from
     * `cursor`.
     * Body: { backend: 'qdrant', collectionId, filters?, after?, limit? (1 to 1000, 100 when left out) }
     * Response: { success, supported: true, collectionId, points: [{hash, text, metadata}], removed: [{hash, event_id,
     * change_number}], emptied, cursor, hasMore }, or { success, supported: false, collectionId, reason } for another
     * backend or a Qdrant older than 1.8.
     */
    router.post('/chunks/changes', async (req, res) => {
        try {
            const { backend = 'vectra', collectionId, filters = {}, after = null, limit = DEFAULT_CHANGES_PER_READ } = req.body;
            if (!collectionId) {
                return res.status(400).json({ error: 'collectionId is required' });
            }
            if (backend !== 'qdrant') {
                return res.json({ success: true, supported: false, collectionId, reason: `Change numbers are kept on Qdrant only, and this collection is on ${backend}.` });
            }
            const changes = await collectionWrites.queueWrite(qdrantWriteKey(collectionId), () => qdrantChanges.readChanges(collectionId, filters ?? {}, { after, limit }));
            res.json({ success: true, collectionId, ...changes });
        } catch (error) {
            console.error(`[${pluginName}] chunks/changes error:`, error);
            res.status(error instanceof RangeError ? 400 : 500).json({ error: formatError(error) });
        }
    });

    /**
     * POST /api/plugins/similharity/lorebase/books
     * The requesting user's LoreBase books as Qdrant holds them (lorebase-books.js): how many entries of each book have
     * keys, and each of the account's book tenants in its own LoreBase collection and in vectfox_main, with its point
     * count, its book and the embedding source and model one of its points was stored with. GET /collections, which
     * VectFox's discovery reads, stays as it was: it lists the account's LoreBase collection whole, never its books.
     * Body: {}. Response: { keys: [{ book, entryCount }], vectors: [{ collection, tenant, book, pointCount,
     * embeddingSource, embeddingModel }] }.
     */
    router.post('/lorebase/books', async (req, res) => {
        try {
            res.json(await listLoreBooks(qdrantBackend, req.user.profile.handle));
        } catch (error) {
            console.error(`[${pluginName}] lorebase/books error:`, error);
            res.status(error instanceof RangeError ? 400 : 500).json({ error: formatError(error) });
        }
    });

    /**
     * POST /api/plugins/similharity/lorebase/keys/read
     * The keys LoreBase's model wrote for the entries of the named books, and the title and the description stored with
     * each, the requesting user's own (lorebase-keys.js).
     * Body: { books: string[] }. Response: { books: { [book]: { [uid]: string[] } }, titles: { [book]: { [uid]: string } },
     * descriptions: { [book]: { [uid]: string } } }, every named book present in each; an entry written with no title or
     * no description is missing from that one.
     */
    router.post('/lorebase/keys/read', async (req, res) => {
        const browserCancel = browserCancelSignal(res);
        try {
            const { books, titles, descriptions } = await readLoreKeys(qdrantBackend, req.user.profile.handle, req.body?.books, { signal: browserCancel });
            res.json({ books, titles, descriptions });
        } catch (error) {
            if (browserCancel.aborted) return logBrowserCancel('lorebase/keys/read', browserCancel);
            console.error(`[${pluginName}] lorebase/keys/read error:`, error);
            res.status(error instanceof RangeError ? 400 : 500).json({ error: formatError(error) });
        }
    });

    /**
     * POST /api/plugins/similharity/lorebase/keys/write
     * Write the keys of some of a book's entries for the requesting user, each with its title and its description when
     * given, replacing any they had.
     * Body: { book: string, entries: [{ uid, keys: string[], title?: string, description?: string }] }.
     * Response: { written: number }.
     */
    router.post('/lorebase/keys/write', async (req, res) => {
        try {
            const written = await writeLoreKeys(qdrantBackend, req.user.profile.handle, req.body?.book, req.body?.entries);
            res.json({ written });
        } catch (error) {
            console.error(`[${pluginName}] lorebase/keys/write error:`, error);
            res.status(error instanceof RangeError ? 400 : 500).json({ error: formatError(error) });
        }
    });

    /**
     * POST /api/plugins/similharity/lorebase/keys/delete
     * Delete the requesting user's keys: those of some entries of one book, those of the named books' entries, or, with
     * no books named, of every entry in every book (LoreBase's Delete all keys).
     * Body: { books?: string[], uids?: string[] }, 1 to 2,000 names when given; uids, 1 to 2,000 entry uids, with books
     * naming their one book. Response: { deleted: number }.
     */
    router.post('/lorebase/keys/delete', async (req, res) => {
        try {
            const deleted = await deleteLoreKeys(qdrantBackend, req.user.profile.handle, req.body?.books, req.body?.uids);
            res.json({ deleted });
        } catch (error) {
            console.error(`[${pluginName}] lorebase/keys/delete error:`, error);
            res.status(error instanceof RangeError ? 400 : 500).json({ error: formatError(error) });
        }
    });

    /**
     * POST /api/plugins/similharity/lorebase/decisions
     * LoreBase's Fast and cheap choice: one request to a decisions model, Jev or Gemini Decision, on the SillyTavern
     * profile chosen for it (lorebase-decisions.js). The key is read here by its ID and goes only where SillyTavern
     * sends that key.
     * Body: { source: 'openrouter'|'custom', apiUrl?, model, secret_id?, state, questions }.
     * Response: { yes: { [question]: number }, inputTokens, usd }. A failure answers 500, never 502 or 504: Cloudflare
     * puts a page of its own in place of those, so the browser would not get the reason.
     */
    router.post('/lorebase/decisions', async (req, res) => {
        const browserCancel = browserCancelSignal(res);
        try {
            _sillyTavernRequestHost ??= await loadSillyTavernRequestHost();
            const { source, apiUrl, model, secret_id: secretId, state, questions } = req.body ?? {};
            const answer = await askDecisions({ source, apiUrl, model, secretId, state, questions, directories: req.user.directories, signal: browserCancel }, _sillyTavernRequestHost);
            res.json(answer);
        } catch (error) {
            if (browserCancel.aborted) return logBrowserCancel('lorebase/decisions', browserCancel);
            console.error(`[${pluginName}] lorebase/decisions error:`, error);
            res.status(error instanceof RangeError ? 400 : 500).json({ error: formatError(errorWithoutServerReply(error)) });
        }
    });

    console.log(`[${pluginName}] Plugin initialized successfully`);
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/** config.yaml's Transformers embedding model, read with SillyTavern's own reader, as its vector routes read it. */
async function configuredTransformersModel() {
    const { getConfigValue } = await import('../../src/util.js');
    return String(getConfigValue('extensions.models.embedding', '') ?? '');
}

// One move of a user's top-level Transformers indexes per server start, by vectors directory.
const transformersMovesByVectorsPath = new Map();

/**
 * Move this user's top-level Transformers indexes into their model folders (vectra-folders.js), once per server
 * start. Every Transformers read and write waits for it. A move that fails is forgotten, so the next call tries again.
 *
 * @param {object} directories - The user's directories
 * @returns {Promise<{moved: string[], kept: string[], emptied: string[]}>}
 */
function moveTransformersCollectionsOnce(directories) {
    const vectorsPath = directories.vectors;
    if (!transformersMovesByVectorsPath.has(vectorsPath)) {
        const moving = (async () => moveTopLevelTransformersIndexes(vectorsPath, await configuredTransformersModel()))();
        // The caller that awaits `moving` reports its error; this only lets the next call try again.
        moving.catch(() => transformersMovesByVectorsPath.delete(vectorsPath));
        transformersMovesByVectorsPath.set(vectorsPath, moving);
    }
    return transformersMovesByVectorsPath.get(vectorsPath);
}

/**
 * The folder holding a Vectra collection's index.json: the one SillyTavern's own vector routes use, config.yaml's
 * model for Transformers when the request names none (vectra-folders.js).
 */
async function vectraIndexFolderFor(directories, collectionId, source, model) {
    let transformersModel = '';
    if (source === 'transformers') {
        await moveTransformersCollectionsOnce(directories);
        if (!model) transformersModel = await configuredTransformersModel();
    }
    return vectraIndexFolder(directories.vectors, collectionId, source, vectraModelFolder(source, model, transformersModel));
}

// The order of the writes to each collection on this server (collection-write-order.js), so an insert still embedding,
// such as a hedged attempt VectFox no longer waits for, cannot bring back what a later delete, edit or purge removed.
const collectionWrites = createCollectionWriteOrder();

// The change numbers and change log of the Qdrant collections (qdrant-changes.js), run in each collection's write turn.
const qdrantChanges = createQdrantChanges(qdrantBackend);

/**
 * A Vectra index's key in the write order: the user's vectors folder and the names the request gives the index. It
 * is known on arrival, before any wait, as the index's folder is not (vectraIndexFolderFor).
 */
function vectraWriteKey(directories, collectionId, source, model) {
    return JSON.stringify(['vectra', directories.vectors, source, collectionId, model ?? '']);
}

/** Whether a write-order key is a Vectra index in this vectors folder. */
function isVectraWriteKeyIn(writeKey, vectorsPath) {
    const [backend, keyVectorsPath] = JSON.parse(writeKey);
    return backend === 'vectra' && keyVectorsPath === vectorsPath;
}

/** A Qdrant collection's key in the write order: the Qdrant collection the name resolves to, shared by every user. */
function qdrantWriteKey(collectionId) {
    return JSON.stringify(['qdrant', qdrantBackend._parseCollectionName(collectionId)]);
}

/** The items an insert still writes: those no delete, edit or purge that arrived after it overtook. */
function itemsStillToWrite(items, registered, collectionId) {
    const itemsToWrite = items.filter((_, position) => !registered.isOvertaken(position));
    if (itemsToWrite.length < items.length) {
        console.log(`[${pluginName}] insert into ${collectionId}: ${items.length - itemsToWrite.length} of ${items.length} items not written, as a delete, edit or purge that arrived after the insert removed them`);
    }
    return itemsToWrite;
}

/** A collection's Vectra index, made empty when it does not exist yet. */
async function getIndex(directories, collectionId, source, model) {
    const store = new vectra.LocalIndex(await vectraIndexFolderFor(directories, collectionId, source, model));

    if (!await store.isIndexCreated()) {
        await store.createIndex();
    }

    return store;
}

/**
 * Times getEmbeddingForSource so the embedding step is attributable separately
 * from the Qdrant query. A query request does embed-then-query in sequence; when
 * the whole request fails, this lets the server log reveal whether the embedding
 * provider — not Qdrant — was the cause.
 *
 * Success timing is gated by `debug` (the "Debug Qdrant backend" checkbox →
 * eventbaseDebug); failures are always logged since they are the smoking gun and
 * are not noisy. When the request's connection closes first, as when the browser
 * cancels it or a gateway's timeout closes it, the signal stops the call, and the
 * route logs that in place of a failure (browser-cancel.js).
 *
 * @param {boolean} debug - gate for the success-timing line
 * @param {string} label - endpoint label included in the log line
 * @param {AbortSignal|null} signal - The route's, from browserCancelSignal (getEmbeddingForSource)
 */
async function getEmbeddingForSourceTimed(source, text, model, directories, req, { debug = false, label = 'query', signal = null } = {}) {
    const t0 = Date.now();
    try {
        const vector = await getEmbeddingForSource(source, text, model, directories, req, signal);
        if (debug) {
            const ms = Date.now() - t0;
            const dim = Array.isArray(vector) ? vector.length : '?';
            console.log(`[similharity embed] ${label}: source=${source}, model=${model || '(default)'}, chars=${(text || '').length} → dim=${dim} in ${ms}ms`);
        }
        return vector;
    } catch (err) {
        const ms = Date.now() - t0;
        if (!signal?.aborted) console.error(`[similharity embed] ${label}: source=${source}, model=${model || '(default)'} FAILED after ${ms}ms — embedding provider error (NOT Qdrant): ${err.message}`);
        throw err;
    }
}

// SillyTavern's request helpers, loaded once, for the embedding and decisions requests the plugin sends itself.
let _sillyTavernRequestHost = null;

/**
 * Embed texts on llama.cpp, KoboldCPP or Custom, with the server URL, model
 * and key ID the client sent, the requests stopped by the signal when given.
 */
async function embedOpenAiStyle(source, texts, model, directories, req, signal = null) {
    _sillyTavernRequestHost ??= await loadSillyTavernRequestHost();
    return await getOpenAiStyleEmbeddings(source, texts, {
        apiUrl: req.body?.apiUrl,
        model,
        secretId: req.body?.secret_id,
        directories,
        signal,
    }, _sillyTavernRequestHost);
}

// SillyTavern's vLLM embedding function and what a request with its own key needs, loaded once.
let _vllmRequestHost = null;

/**
 * Embed texts on vLLM, with the server URL and model the client sent, and the key it sent or the vLLM key saved in
 * SillyTavern, the requests stopped by the signal when given.
 */
async function embedVllm(texts, model, directories, req, signal = null) {
    const apiUrl = req.body?.apiUrl || 'http://127.0.0.1:8000';
    const apiKey = req.body?.apiKey || '';
    if (req.body?.hybridOptions?.eventbaseDebug || req.body?.options?.eventbaseDebug) console.log(`[similharity] DEBUG vllm embed: apiUrl="${apiUrl}", model="${model}", hasKey=${!!apiKey}, texts=${texts.length}`);
    _vllmRequestHost ??= await loadVllmRequestHost();
    return await getVllmEmbeddings(texts, { apiUrl, model, apiKey, directories, signal }, _vllmRequestHost);
}

/**
 * One text's embedding from the given source: for the single-text routes, and for the batch route's sources that
 * send one text per request.
 *
 * @param {AbortSignal|null} [signal] - A search route's, from browserCancelSignal: stops the plugin's own requests, and
 *   none is sent after it fires; an insert's embedding takes none
 */
async function getEmbeddingForSource(source, text, model, directories, req, signal = null) {
    if (isOpenAiStyleEmbeddingSource(source)) {
        const [embedding] = await embedOpenAiStyle(source, [text], model, directories, req, signal);
        return embedding;
    }
    if (source === 'vllm') {
        const [embedding] = await embedVllm([text], model, directories, req, signal);
        return embedding;
    }
    try {
        return await getEmbeddingFromSillyTavernSource(source, text, model, directories, req, signal);
    } catch (error) {
        if (signal?.aborted) throw error;
        throw errorWithoutServerReply(error);
    }
}

/**
 * One text's embedding from a source SillyTavern's own embedding functions serve, or from Ollama with a key the
 * request gives. The signal stops Ollama's request with a key; SillyTavern's functions take none, so a request one of
 * them has sent runs to its end (sendThroughSillyTavern).
 */
async function getEmbeddingFromSillyTavernSource(source, text, model, directories, req, signal = null) {
    const throughSillyTavern = send => sendThroughSillyTavern(signal, `${source} embedding`, send);
    switch (source) {
        case 'transformers': {
            const { getTransformersVector } = await import('../../src/vectors/embedding.js');
            return await throughSillyTavern(() => getTransformersVector(text));
        }
        case 'openai':
        case 'togetherai':
        case 'mistral':
        case 'electronhub':
        case 'openrouter': {
            const { getOpenAIVector } = await import('../../src/vectors/openai-vectors.js');
            // ElectronHub requires a model name, provide default if empty
            const effectiveModel = (source === 'electronhub' && !model) ? 'text-embedding-ada-002' : model;
            return await throughSillyTavern(() => getOpenAIVector(text, source, directories, effectiveModel));
        }
        case 'nomicai': {
            const { getNomicAIVector } = await import('../../src/vectors/nomicai-vectors.js');
            return await throughSillyTavern(() => getNomicAIVector(text, source, directories));
        }
        case 'cohere': {
            const { getCohereVector } = await import('../../src/vectors/cohere-vectors.js');
            return await throughSillyTavern(() => getCohereVector(text, true, directories, model));
        }
        case 'ollama': {
            const apiUrl = req.body?.apiUrl || 'http://127.0.0.1:11434';
            const apiKey = req.body?.apiKey || '';
            const keep = req.body?.keep || false;
            if (!apiKey) {
                const { getOllamaVector } = await import('../../src/vectors/ollama-vectors.js');
                return await throughSillyTavern(() => getOllamaVector(text, apiUrl, model, keep, directories));
            }
            const ollamaUrl = new URL('/api/embeddings', apiUrl.replace(/\/$/, ''));
            const ollamaHeaders = { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` };
            assertSendableHeaders(ollamaHeaders, 'Ollama');
            // The key header would follow a redirect to another host, so only a redirect on this host is followed.
            const ollamaResp = await fetchOnSameHost(fetch, ollamaUrl, {
                method: 'POST',
                headers: ollamaHeaders,
                body: JSON.stringify({ model, prompt: text, keep_alive: keep ? -1 : undefined }),
                signal,
            });
            if (!ollamaResp.ok) {
                const failure = serverFailureText({ status: ollamaResp.status, statusText: ollamaResp.statusText, reply: await ollamaResp.text() });
                throw errorFreeOfServerReply(`Ollama: Failed to get vector: ${failure}`);
            }
            const ollamaData = await ollamaResp.json();
            if (!Array.isArray(ollamaData?.embedding)) throw new Error('Ollama: API response missing embedding array');
            return ollamaData.embedding;
        }
        case 'palm':
        case 'vertexai': {
            const googleVectors = await import('../../src/vectors/google-vectors.js');
            if (source === 'palm') {
                return await throughSillyTavern(() => googleVectors.getMakerSuiteVector(text, model, req));
            } else {
                return await throughSillyTavern(() => googleVectors.getVertexVector(text, model, req));
            }
        }
        case 'extras': {
            const { getExtrasVector } = await import('../../src/vectors/extras-vectors.js');
            const extrasUrl = req.body?.extrasUrl || 'http://127.0.0.1:5100';
            const extrasKey = req.body?.extrasKey || '';
            return await throughSillyTavern(() => getExtrasVector(text, extrasUrl, extrasKey));
        }
        default:
            throw new Error(`Unknown vector source: ${source}`);
    }
}

/**
 * Simple string hash function
 */
function getStringHash(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        const char = str.charCodeAt(i);
        hash = ((hash << 5) - hash) + char;
        hash = hash & hash;
    }
    return Math.abs(hash);
}

/**
 * Scan all sources for collections. Qdrant is scanned once VectFox has started it (its base URL is set); when that scan
 * fails, the other sources are still listed, qdrantScanned stays false, so VectFox prunes no Qdrant collection, and
 * qdrantError says why.
 * @param {string} vectorsPath
 * @returns {Promise<{collections: object[], qdrantScanned: boolean, qdrantTenantsScanned: boolean, qdrantError?: string}>}
 */
async function scanAllSourcesForCollections(vectorsPath) {
    const allCollections = [];
    let qdrantScanned = false;
    // Whether the shared collection's tenants were all listed; VectFox prunes no shared-collection entry otherwise.
    let qdrantTenantsScanned = false;
    let qdrantError = null;

    // Scan vectra indexes
    const vectraIndexes = await findAllIndexes(vectorsPath);

    const vectraCollectionMap = new Map();
    for (const index of vectraIndexes) {
        const key = `${index.source}:${index.collectionId}`;

        if (!vectraCollectionMap.has(key)) {
            vectraCollectionMap.set(key, {
                id: index.collectionId,
                source: index.source,
                backend: 'vectra',
                indexes: [],
                totalChunks: 0
            });
        }

        const chunkCount = await getChunkCountFromIndex(index.indexPath);
        vectraCollectionMap.get(key).indexes.push({
            modelPath: index.modelPath,
            chunkCount: chunkCount
        });
        vectraCollectionMap.get(key).totalChunks += chunkCount;
    }

    for (const [key, collection] of vectraCollectionMap) {
        if (!collection.id) continue;

        const primaryIndex = collection.indexes.reduce((best, curr) =>
            curr.chunkCount > best.chunkCount ? curr : best
        , collection.indexes[0]);

        const models = collection.indexes.map(idx => ({
            name: idx.modelPath || '(default)',
            path: idx.modelPath,
            chunkCount: idx.chunkCount
        }));

        allCollections.push({
            id: collection.id,
            source: collection.source,
            backend: 'vectra',
            chunkCount: collection.totalChunks,
            modelCount: collection.indexes.length,
            model: primaryIndex?.modelPath || '',
            models: models
        });
    }

    // Scan Qdrant once VectFox has started it. Each tenant of the shared collection is listed as the collection VectFox
    // knows it as, so discovery never measures VectFox's collections against Qdrant's physical names.
    if (qdrantBackend.baseUrl) {
        try {
            const { collections, tenantsListed } = await qdrantBackend.describeCollections();
            for (const collection of collections) {
                console.log(`Discovered Qdrant collection: ${collection.id} ${collection.chunkCount} items${collection.sharedCollection ? ` in ${collection.sharedCollection}` : ''}`);
                allCollections.push({ ...collection, backend: 'qdrant', modelCount: 1 });
            }
            qdrantScanned = true;
            qdrantTenantsScanned = tenantsListed;
        } catch (error) {
            qdrantError = formatError(error);
            console.warn(`[${pluginName}] Qdrant: Failed to scan collections:`, qdrantError);
        }
    }

    return { collections: allCollections, qdrantScanned, qdrantTenantsScanned, ...(qdrantError ? { qdrantError } : {}) };
}

/**
 * Find all vectra index.json files
 */
async function findAllIndexes(dir, relativePath = '') {
    const results = [];

    try {
        const entries = await fs.readdir(dir, { withFileTypes: true });

        for (const entry of entries) {
            const fullPath = path.join(dir, entry.name);
            const newRelativePath = relativePath ? path.join(relativePath, entry.name) : entry.name;

            if (entry.isDirectory()) {
                const subResults = await findAllIndexes(fullPath, newRelativePath);
                results.push(...subResults);
            } else if (entry.name === 'index.json') {
                const pathParts = newRelativePath.split(path.sep);
                if (pathParts.length >= 3) {
                    results.push({
                        indexPath: fullPath,
                        collectionId: pathParts[1],
                        source: pathParts[0],
                        modelPath: pathParts.slice(2, -1).join(path.sep),
                        relativePath: newRelativePath
                    });
                }
            }
        }
    } catch (e) {
        // Directory may not exist or not be readable - log at debug level since this is recursive
        if (relativePath === '') {
            console.warn(`[${pluginName}] Vectra: Failed to scan vectors directory:`, e.message);
        }
    }

    return results;
}

/**
 * Get chunk count from vectra index
 */
async function getChunkCountFromIndex(indexPath) {
    try {
        const modelDir = path.dirname(indexPath);
        const store = new vectra.LocalIndex(modelDir);

        if (!await store.isIndexCreated()) {
            return 0;
        }

        const items = await store.listItems();
        return items.length;
    } catch (e) {
        console.warn(`[${pluginName}] Vectra: Failed to get chunk count from ${indexPath}:`, e.message);
        return 0;
    }
}

export async function exit() {
    console.log(`[${pluginName}] Plugin shutting down...`);
}

export const info = {
    id: pluginName,
    name: 'Similharity',
    description: 'Unified vector database backend for VectFox - supports Vectra and Qdrant',
    version: pluginVersion
};
