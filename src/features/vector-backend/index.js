// features/vector-backend — where vectors live: the Standard (Vectra) and Qdrant backends behind one registry,
// the vector API every feature stores and queries through, hybrid and sparse search, corpus statistics for BM25,
// and time-bounded retrieval.
//
// setInsertedCollectionRegistrar lets src/index.js register the collections Qdrant inserts into without this
// feature importing collections, and setPurgedCollectionListener lets it tell the public API of each collection
// purged without this feature importing it. qdrantTarget is where every request about one collection's Qdrant points goes, for
// the features that call Similharity themselves (an export's read, the Database Browser, the Chunk Visualizer, EventBase's
// payload indexes). An import or a fork writes its copy through getBackend's insert, the route every write takes.
// noticeQdrantFailure tells the user that Qdrant itself failed: src/index.js hands it every failed reply, and discovery
// the Qdrant failure Similharity reports inside its answer.
//
// Re-exports only. Code outside this folder imports the feature here, never its files (.dependency-cruiser.cjs).
export {
    getBackend,
    getBackendForCollection,
    getBackendMetrics,
    initializeBackend,
    isBackendAvailable,
    probeBackendHealth,
    resetBackendHealth,
} from './backend-registry.js';
export { clearCorpusStatsCache } from './corpus-stats.js';
export { reciprocalRankFusion, weightedCombination } from './hybrid-search.js';
export { setInsertedCollectionRegistrar } from './qdrant.js';
export { noticeQdrantFailure } from './qdrant-failure.js';
export { MULTITENANCY_COLLECTION, copiedPointId, qdrantTarget } from './qdrant-target.js';
export { describeEmbeddingFailure } from './embedding-failure.js';
export { textWithoutKeywordSuffix } from './stored-chunk.js';
export {
    deleteVectorItems,
    getChunk,
    getQueryVector,
    getQueryVectors,
    getSavedHashes,
    insertVectorItems,
    listChunks,
    purgeVectorIndex,
    queryCollection,
    queryMultipleCollections,
    readCollectionChanges,
    searchCollectionsTogether,
    setPurgedCollectionListener,
    updateChunkMetadata,
} from './vector-api.js';
