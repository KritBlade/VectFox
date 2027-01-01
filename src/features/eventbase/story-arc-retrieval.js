/**
 * ============================================================================
 * STORY ARC RETRIEVAL
 * ============================================================================
 * Runs a StoryArc recipe against Qdrant. A recipe owns its order and size, so
 * its events skip the shared rerank and the top-K trim, whose recency bonus and
 * size work against a thread that spans the whole chat. A long block is then cut
 * to the lines that answer the question. Merged entity names apply here: a recipe
 * reads every event with its kept names, and nothing stored changes.
 *
 * Needs no plugin support beyond what VectFox already uses: a wide pool is a
 * larger query, and the links to walk come from listing the collection.
 *
 * A reply's recipe reads are steps of the turn's timed run (src/shared/timed-run.js),
 * whose end cancels their requests: the listing, and each search's embedding and
 * search, each read within the AgentMode page's Search timeout.
 * ============================================================================
 */

import { getBackend, getQueryVector, listChunks } from '../vector-backend/index.js';
import { dedupeEventsByIdentity, removeEventsVisibleInContext, searchFailureMessageOf, setupFailureMessageOf } from './eventbase-retrieval.js';
import { eventSearchSettings, searchEventCollection, vectorDatabaseOf } from './eventbase-search.js';
import { STORY_POOL_SIZE, STORY_ROUTE_RULE, cutBlockToSeats, hasRecipe, hasThreadPick, isBlockCutNeeded, selectStoryRecipeEvents, storyBlockLimits } from './story-arc-core.js';
import {
    buildEntityNameWriter, entityNamesInMessage, entitySearchText, eventsNamingSubject, everydayWordsOfPeople, hasEntityMerges, withKeptEntityNames,
} from './story-arc-entity-core.js';
import { readEntityNameRules } from './story-arc-entities.js';
import { inTimelineOrder, measureStoryLinkCoverage } from './story-arc-links-core.js';
import { ON_STEP_FAILURE, RunEndedError, STEP_KINDS, StepTimeLimitError } from '../../shared/timed-run.js';
import { resolveAgenticQueryTimeoutMs } from '../../shared/retrieval-budget.js';
import { log } from '../../sillytavern/log.js';
import { embeddingProviderLabel, searchPieces } from '../embedding/index.js';

/** Lists the whole collection: a limit below its size would return an arbitrary sample. */
const LIST_WHOLE_COLLECTION = { limit: 50000 };

/** The hits a story web search marks as the closest, which a chain recipe walks from. */
const STORY_WEB_CLOSEST_COUNT = 10;

/** A search that found nothing, which a failed search gives. */
const NO_HITS = Object.freeze({ hashes: [], metadata: [] });

/** What a recipe search's embedding step gives when it failed, so its piece is searched nowhere. */
const RECIPE_SEARCH_NOT_EMBEDDED = Symbol('recipe search piece not embedded');

/**
 * One collection's hybrid hits, closest first. A search text over the embedding provider's
 * piece size is searched in pieces (searchPieces): their hits are merged by place, each event
 * kept once at its best place, and cut to poolSize, the size one search returns.
 *
 * @param {string} collectionId
 * @param {string} queryText
 * @param {number} poolSize
 * @param {object} settings - The EventBase search's settings (eventSearchSettings)
 * @param {(piece: string) => Promise<{hashes: number[], metadata: object[]}>} searchPiece - Searches one piece, with
 *   no hits when that failed, so the other searches still count
 * @returns {Promise<object[]>}
 */
async function _queryPool(collectionId, queryText, poolSize, settings, searchPiece) {
    const pieceHits = await Promise.all(searchPieces(queryText, settings).map(async piece => {
        const { hashes, metadata } = await searchPiece(piece);
        return (hashes || []).map((hash, i) => ({ ...(metadata?.[i] || {}), _hash: Number(hash), _sortFrame: collectionId }));
    }));
    if (pieceHits.length === 1) return pieceHits[0];
    const seenHashes = new Set();
    return _mergeHitsByPlace(pieceHits)
        .filter(hit => !seenHashes.has(hit._hash) && seenHashes.add(hit._hash))
        .slice(0, poolSize);
}

/**
 * Every live collection's hybrid hits, closest first, one list per collection, each piece searched as steps of the
 * turn's run (_searchPieceInRun).
 *
 * @param {string[]} collectionIds
 * @param {string} queryText
 * @param {object} settings - The EventBase search's settings (eventSearchSettings)
 * @param {{run: import('../../shared/timed-run.js').TimedRun, failedSearches: unknown[], queryTimeoutMs: number}} reading
 * @returns {Promise<object[][]>}
 */
function _queryPools(collectionIds, queryText, settings, reading) {
    return Promise.all(collectionIds.map(collectionId => _queryPool(collectionId, queryText, STORY_POOL_SIZE, settings,
        piece => _searchPieceInRun({ ...reading, collectionId, piece, poolSize: STORY_POOL_SIZE, settings }))));
}

/**
 * One piece of a recipe's search, as two steps of the turn's run: its embedding, then its search, the two within one
 * Search timeout through a deadline, which is the time the run's budget holds for a recipe read
 * (retrievalModeExtraBudgetMs). A step that fails, or passes the deadline, has its request cancelled and gives no hits,
 * its error going to `failedSearches`, so the other searches still count; one past the deadline is reported as past the
 * Search timeout. The run's end throws RunEndedError.
 *
 * @param {object} reading
 * @param {import('../../shared/timed-run.js').TimedRun} reading.run
 * @param {unknown[]} reading.failedSearches
 * @param {number} reading.queryTimeoutMs - The AgentMode page's Search timeout
 * @param {string} reading.collectionId
 * @param {string} reading.piece
 * @param {number} reading.poolSize
 * @param {object} reading.settings - The EventBase search's settings (eventSearchSettings)
 * @returns {Promise<{hashes: number[], metadata: object[]}>}
 */
function _searchPieceInRun({ run, failedSearches, queryTimeoutMs, collectionId, piece, poolSize, settings }) {
    const deadline = Date.now() + queryTimeoutMs;
    const countFailure = error => {
        const failure = error instanceof StepTimeLimitError
            ? new Error(`StoryArc's search timed out after ${queryTimeoutMs} ms. Raise Search timeout (Advanced view) on the AgentMode page if this repeats.`)
            : error;
        log.warn(`[VectFox-StoryArc] Query failed (${collectionId}):`, failure);
        failedSearches.push(failure);
        return ON_STEP_FAILURE.continueRun;
    };
    return run.step({
        kind: STEP_KINDS.embedding,
        label: 'embedding a search for StoryArc',
        detail: embeddingProviderLabel(settings),
        timeLimitMs: queryTimeoutMs,
        onFailure: countFailure,
        fallback: RECIPE_SEARCH_NOT_EMBEDDED,
    }, signal => getBackend(settings).then(backend => getQueryVector(backend, piece, settings, { signal })))
        .then(queryVector => (queryVector === RECIPE_SEARCH_NOT_EMBEDDED ? NO_HITS : run.step({
            kind: STEP_KINDS.databaseSearch,
            label: 'searching events for StoryArc',
            detail: vectorDatabaseOf(collectionId, settings),
            timeLimitMs: Math.max(1, deadline - Date.now()),
            onFailure: countFailure,
            fallback: NO_HITS,
        }, signal => searchEventCollection(collectionId, piece, poolSize, settings, { queryVector, signal }))));
}

/**
 * Every event stored in one collection, in the same shape as a query hit.
 *
 * @param {string} collectionId
 * @param {object} settings
 * @param {AbortSignal|null} [signal] - The request's signal
 * @returns {Promise<object[]>}
 * @throws {Error} When the collection could not be read
 */
async function _readStoryEvents(collectionId, settings, signal = null) {
    const result = await listChunks(collectionId, settings, { ...LIST_WHOLE_COLLECTION, signal });
    const items = Array.isArray(result?.items) ? result.items : [];
    return items
        .filter(item => item?.metadata?.eventbase === true)
        .map(item => ({ ...item.metadata, text: item.text ?? item.metadata.text, _hash: Number(item.hash), _sortFrame: collectionId }));
}

/**
 * Every event stored in one collection, in the same shape as a query hit, read outside a reply.
 *
 * @param {string} collectionId
 * @param {object} settings
 * @returns {Promise<object[]|null>} null when the collection could not be read, which is reported
 */
export async function listStoryEvents(collectionId, settings) {
    try {
        return await _readStoryEvents(collectionId, settings);
    } catch (err) {
        log.warn(`[VectFox-StoryArc] Could not list events (${collectionId}):`, err);
        return null;
    }
}

/**
 * A recipe's listing of one collection, as a step of the turn's run with the Search timeout as its own limit. One that
 * fails, or passes its limit, gives null, which keeps the pre-search; the run's end throws RunEndedError.
 *
 * @param {import('../../shared/timed-run.js').TimedRun} run
 * @param {string} collectionId
 * @param {object} settings - The EventBase search's settings (eventSearchSettings)
 * @param {number} queryTimeoutMs - The AgentMode page's Search timeout
 * @returns {Promise<object[]|null>}
 */
function _listStoryEventsInRun(run, collectionId, settings, queryTimeoutMs) {
    return run.step({
        kind: STEP_KINDS.databaseListing,
        label: 'listing the chat\'s events for StoryArc',
        detail: vectorDatabaseOf(collectionId, settings),
        timeLimitMs: queryTimeoutMs,
        onFailure: error => {
            log.warn(`[VectFox-StoryArc] Could not list events (${collectionId}):`, error);
            return ON_STEP_FAILURE.continueRun;
        },
        fallback: null,
    }, signal => _readStoryEvents(collectionId, settings, signal));
}

/**
 * Notes how a recipe read started beside the router ended, for a turn that never reads it.
 * @param {unknown} error
 */
function _noteUnreadReadFailure(error) {
    // EXPECTED: a recipe read rejects only when its run's end cancelled or skipped its step, which the run itself
    // reports, and a turn that keeps the pre-search never awaits it.
    if (error instanceof RunEndedError) return;
    log.warn('[VectFox-StoryArc] A recipe read failed:', error);
}

/**
 * Hits from several searches, closest first: each search's first hits, then their
 * second, and so on. A hit's place is its search's fusion order, which says more
 * than its `score`, a cosine that leaves out the keyword match.
 */
function _mergeHitsByPlace(hitLists) {
    return hitLists
        .flatMap(hits => hits.map((hit, place) => ({ hit, place })))
        .sort((a, b) => a.place - b.place)
        .map(({ hit }) => hit);
}

/**
 * Cut a long block, after the filters every retrieval applies, so a filtered event
 * takes no seat: by an LLM's choice, or by the fixed rule when `shouldCutByRule` is set.
 * `cutRuleName` is empty when the block needed no cut, or nothing may cut it.
 */
async function _cutLongBlock({ shape, keptNames, subjectHashes, events, poolEvents, storedEvents, chooseBlockEvents, shouldCutByRule, lineCount }) {
    if ((!chooseBlockEvents && !shouldCutByRule) || !isBlockCutNeeded(shape, events.length, lineCount)) return { events, cutRuleName: '' };
    const chosenEvents = shouldCutByRule ? null : await chooseBlockEvents(events, keptNames, lineCount);
    const cutRuleName = shouldCutByRule ? STORY_ROUTE_RULE.BLOCK_CUT_BY_RULE : chosenEvents ? STORY_ROUTE_RULE.BLOCK_CUT : STORY_ROUTE_RULE.BLOCK_CUT_FAILED;
    return { events: cutBlockToSeats({ shape, subject: keptNames.subject, subjectHashes, events, poolEvents, chosenEvents, lineCount, storedEvents }), cutRuleName };
}

/**
 * Start what any recipe reads, before the router has chosen one: the listing, and the
 * pool query unless entity merges make its search text wait for the router's subject.
 * Started beside the router, a question about the past does not wait for them after it
 * answers. A turn the router keeps on the pre-search reads them and uses nothing. A recipe
 * reads the chat's collection in use alone, its events and the links stored on them, never
 * another collection locked here (D18 of vectfox-multi-collection-per-chat.md).
 *
 * Each read is a step of the turn's run, within the Search timeout. A read the turn never awaits, as it keeps the
 * pre-search, may still be cancelled by the run's end, which is expected and reported by the run.
 *
 * @param {object} params - The retrieval params (see retrieveEvents)
 * @param {string|null} params.storyArcCollectionKey - The chat's collection in use; null when none is, and no recipe runs
 * @param {import('../../shared/timed-run.js').TimedRun} params.run - The turn's run
 * @returns {{queryText: string, ebSettings: object, nameRules: import('./story-arc-entity-core.js').EntityNameRules, listing: Promise<(object[]|null)[]>, pools: Promise<object[][]>|null, reading: {run: import('../../shared/timed-run.js').TimedRun, failedSearches: unknown[], queryTimeoutMs: number}, failedSearches: unknown[]}|null} null when no recipe could run
 */
export function startStoryRecipeReads(params) {
    const { keywordQuery, searchText, settings, storyArcCollectionKey, skipLiveQuery, run } = params;
    const queryText = keywordQuery || searchText;
    if (skipLiveQuery || !storyArcCollectionKey || !queryText) return null;
    const storyCollectionIds = [storyArcCollectionKey];
    const ebSettings = eventSearchSettings(settings);
    const nameRules = readEntityNameRules(storyCollectionIds);
    const failedSearches = [];
    const reading = { run, failedSearches, queryTimeoutMs: resolveAgenticQueryTimeoutMs(settings) };
    const listing = Promise.all(storyCollectionIds.map(collectionId => _listStoryEventsInRun(run, collectionId, ebSettings, reading.queryTimeoutMs)));
    const pools = hasEntityMerges(nameRules.merges) ? null : _queryPools(storyCollectionIds, queryText, ebSettings, reading);
    listing.catch(_noteUnreadReadFailure);
    pools?.catch(_noteUnreadReadFailure);
    return { queryText, ebSettings, nameRules, listing, pools, reading, failedSearches };
}

/**
 * @typedef {object} KeptNames - What a recipe's LLM calls are asked with
 * @property {string} question - The player's message, with kept names
 * @property {string} subject - The router's subject, with its kept name
 * @property {{word: string, keptName: string}[]} everydayWords - The everyday words merged into people, which the events keep
 */

/**
 * Fetch a recipe's events, in time order. Returns no events when the turn should
 * keep the pre-search, and `ruleName` says which Route rule decided that.
 *
 * @param {{shape: string, subject: string}} route
 * @param {object} params - The retrieval params (see retrieveEvents)
 * @param {import('../../shared/timed-run.js').TimedRun} params.run - The turn's run, whose steps the reads and the
 *   LLM calls are; its end throws RunEndedError
 * @param {ReturnType<typeof startStoryRecipeReads>} [params.startedReads] - Reads started beside the router; started here when absent
 * @param {(storedEvents: object[], keptNames: KeptNames) => Promise<string[]|null>} [params.pickThreads] - Asks an LLM which threads could hold the answer; null when that failed
 * @param {(events: object[], keptNames: KeptNames, lineCount: number) => Promise<object[]|null>} [params.chooseBlockEvents] - Asks an LLM which of a long block's events answer the question; null when that failed. Without it or shouldCutByRule, no block is cut
 * @param {boolean} [params.shouldCutByRule] - Cut a long block by the fixed rule, with no LLM, as an ordinary turn does
 * @returns {Promise<{events: object[], blockShape: string, ruleName: string, cutRuleName: string, pickedThreadCount: number, entityNames: {name: string, keptName: string}[], everydayWords: {word: string, keptName: string}[], failedSearchCount: number, searchFailureMessage: string, setupFailureMessage: string}>} blockShape says which block the events suit, entityNames which other names the question used, everydayWords those merged into people, failedSearchCount how many of the recipe's searches failed, so its events may be missing some, and setupFailureMessage the first that failed on its setup
 */
export async function retrieveStoryRecipeEvents(route, params) {
    const { chatLength, settings, storyArcCollectionKey, skipContextDedup, startedReads, pickThreads = async () => [], chooseBlockEvents, shouldCutByRule = false } = params;
    const reads = hasRecipe(route.shape) ? (startedReads ?? startStoryRecipeReads(params)) : null;
    if (!reads) {
        return { events: [], blockShape: route.shape, ruleName: STORY_ROUTE_RULE.RECIPE_FOUND_NOTHING, cutRuleName: '', pickedThreadCount: 0, entityNames: [], everydayWords: [] };
    }

    const { queryText, ebSettings, nameRules, listing } = reads;
    const isMerging = hasEntityMerges(nameRules.merges);
    // Which other names a search can use depends on how rare they are, so with merges the search waits for the listing.
    const listedEvents = isMerging ? (await listing).flatMap(events => events ?? []) : [];
    const poolText = isMerging ? entitySearchText({ queryText, subject: route.subject, nameRules, storedEvents: listedEvents }) : queryText;
    log.trace(`[VectFox-StoryArc] search text: "${queryText}"`);
    if (poolText !== queryText) log.trace(`[VectFox-StoryArc] search text with other names: "${poolText}"`);
    const [pools, stored] = await Promise.all([reads.pools ?? _queryPools([storyArcCollectionKey], poolText, ebSettings, reads.reading), listing]);
    if (stored.includes(null)) {
        return { events: [], blockShape: route.shape, ruleName: STORY_ROUTE_RULE.LISTING_FAILED, cutRuleName: '', pickedThreadCount: 0, entityNames: [], everydayWords: [] };
    }
    const writer = buildEntityNameWriter(nameRules, listedEvents);
    const readable = events => (isMerging ? withKeptEntityNames(events, writer) : events);
    const poolEvents = readable(_mergeHitsByPlace(pools));
    const storedEvents = readable(stored.flat());
    const keptNames = {
        // The player's message is mostly speech, so its quoted names are written too, to match the events' tags and threads.
        question: writer.writeText(queryText, { shouldWriteQuotedNames: true }),
        subject: writer.writeSubject(route.subject),
        everydayWords: everydayWordsOfPeople(listedEvents, nameRules),
    };
    const subjectHashes = new Set([...eventsNamingSubject(listedEvents, nameRules, keptNames.subject)].map(event => event._hash));
    const pickedThreads = hasThreadPick(route.shape) && measureStoryLinkCoverage(storedEvents).hasUsableLinks ? await pickThreads(storedEvents, keptNames) : [];
    const blockScale = settings.story_arc_block_scale;
    const selection = selectStoryRecipeEvents({ shape: route.shape, subject: keptNames.subject, subjectHashes, storedEvents, poolEvents, pickedThreads: pickedThreads ?? [], blockScale });

    const minImportance = settings.eventbase_retrieval_min_importance || 1;
    const important = dedupeEventsByIdentity(selection.events).filter(event => event.importance == null || event.importance >= minImportance);
    const block = inTimelineOrder(removeEventsVisibleInContext(important, { chatLength, settings, skipContextDedup }));
    const lineCount = storyBlockLimits(storedEvents.length, blockScale).lineCount;
    const { events, cutRuleName } = await _cutLongBlock({ shape: route.shape, keptNames, subjectHashes, events: block, poolEvents, storedEvents, chooseBlockEvents, shouldCutByRule, lineCount });
    // A current-state question has no recipe without links, which is a different reason from finding nothing.
    const isWaitingForLinks = route.shape === 'current' && selection.ruleName === STORY_ROUTE_RULE.LINKS_NOT_GENERATED;
    const ruleName = pickedThreads === null ? STORY_ROUTE_RULE.THREAD_PICK_FAILED : selection.ruleName;
    return {
        events,
        blockShape: selection.blockShape,
        ruleName: events.length || isWaitingForLinks ? ruleName : STORY_ROUTE_RULE.RECIPE_FOUND_NOTHING,
        cutRuleName,
        pickedThreadCount: pickedThreads?.length ?? 0,
        entityNames: entityNamesInMessage(queryText, nameRules),
        everydayWords: keptNames.everydayWords,
        failedSearchCount: reads.failedSearches.length,
        searchFailureMessage: searchFailureMessageOf(reads.failedSearches),
        setupFailureMessage: setupFailureMessageOf(reads.failedSearches),
    };
}

/**
 * What a question reaches along the links, for the story web, with no LLM: the search's
 * closest events and the chain recipe's walk from them.
 *
 * @param {object} params
 * @param {string} params.question
 * @param {string} params.collectionKey
 * @param {object[]} params.storedEvents - The collection's events, as stored
 * @param {import('./story-arc-entity-core.js').EntityNameRules} params.nameRules
 * @param {object} params.settings
 * @returns {Promise<{closestHashes: number[], reachedHashes: number[]}>}
 */
export async function findStoryWebEvents({ question, collectionKey, storedEvents, nameRules, settings }) {
    const ebSettings = eventSearchSettings(settings);
    const searchText = entitySearchText({ queryText: question, subject: '', nameRules, storedEvents });
    const writer = buildEntityNameWriter(nameRules, storedEvents);
    // The story web draws what it finds, so a failed search is logged and finds nothing.
    const searchPiece = piece => searchEventCollection(collectionKey, piece, STORY_POOL_SIZE, ebSettings).catch(error => {
        log.warn(`[VectFox-StoryArc] Query failed (${collectionKey}):`, error);
        return NO_HITS;
    });
    const poolEvents = withKeptEntityNames(await _queryPool(collectionKey, searchText, STORY_POOL_SIZE, ebSettings, searchPiece), writer);
    const { events } = selectStoryRecipeEvents({ shape: 'chain', subject: '', storedEvents: withKeptEntityNames(storedEvents, writer), poolEvents, pickedThreads: [], blockScale: settings.story_arc_block_scale });
    return {
        closestHashes: poolEvents.slice(0, STORY_WEB_CLOSEST_COUNT).map(event => event._hash),
        reachedHashes: events.map(event => event._hash),
    };
}
