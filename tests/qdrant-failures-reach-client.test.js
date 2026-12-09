// Tests that a Qdrant failure reaches VectFox instead of reading as an empty answer: every read throws what Qdrant said,
// in the one shape VectFox reads ("Qdrant <method> <endpoint> failed: ..."), with "no answer from Qdrant at <URL>" when
// Qdrant gave none; a collection not made yet still reads as empty; the search and listing routes answer 500 with
// Qdrant's words; and discovery still lists the other sources, prunes nothing of Qdrant's, and says why it could not
// scan Qdrant. Qdrant is stubbed at the backend's one request function, or at Node's fetch for that function's own
// tests, so no server is needed.
//
//   node --test tests/

import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import qdrantBackend from '../qdrant-backend.js';
import { init } from '../index.js';

const realFetch = globalThis.fetch;
const COLLECTION = 'vf_eventbase_qdrant_tester_damaged';
/** What Qdrant 1.18 answers when a stored payload's bytes cannot be decompressed. */
const DAMAGED_PAYLOAD = 'Service internal error: 1 of 1 read operations failed:\n Service internal error: task 113 panicked with message "called `Result::unwrap()` on an `Err` value: OffsetZero"';

/** The plugin's routes as init registers them, by "METHOD path". */
const routes = new Map();
await init(new Proxy({}, { get: (_, method) => (path, handler) => routes.set(`${String(method).toUpperCase()} ${path}`, handler) }));

/** Call a route as Express would, and give back the status and the JSON it answered. */
async function call(method, path, body = {}) {
    const answer = { status: 200, body: undefined };
    // A connection that stays open, so no route's browser-cancel signal fires.
    const res = {
        status(code) { answer.status = code; return res; },
        json(value) { answer.body = value; return res; },
        once() { return res; },
    };
    await routes.get(`${method} ${path}`)({ body, params: {}, query: {}, user: { directories: { vectors: 'unused' }, profile: { handle: 'tester' } } }, res);
    return answer;
}

/**
 * Answer the backend's requests as a Qdrant holding the named collections, where every request to one of them fails
 * the way `failure` says: a status and Qdrant's message, as _request throws it.
 */
function stubQdrant(collectionNames, failure = { status: 500, message: DAMAGED_PAYLOAD }) {
    qdrantBackend.baseUrl = 'http://qdrant.test:6333';
    qdrantBackend._request = async (method, endpoint) => {
        if (method === 'GET' && endpoint === '/collections') return { result: { collections: collectionNames.map(name => ({ name })) } };
        throw new Error(`Qdrant ${method} ${endpoint} failed: ${failure.status} ${failure.message}`);
    };
}

afterEach(() => {
    globalThis.fetch = realFetch;
    delete qdrantBackend._request;
});

test('a request Qdrant never answers says so, and where Similharity looked for Qdrant', async () => {
    qdrantBackend.baseUrl = 'http://qdrant.test:6333';
    globalThis.fetch = async () => {
        throw new TypeError('fetch failed', { cause: Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:6333'), { code: 'ECONNREFUSED' }) });
    };
    await assert.rejects(qdrantBackend._request('GET', '/collections', null, { maxRetries: 0 }),
        { message: 'Qdrant GET /collections failed: no answer from Qdrant at http://qdrant.test:6333 (fetch failed: ECONNREFUSED)' });
});

test('a request Qdrant answers with an error carries its status and words', async () => {
    qdrantBackend.baseUrl = 'http://qdrant.test:6333';
    globalThis.fetch = async () => new Response(JSON.stringify({ status: { error: DAMAGED_PAYLOAD } }), { status: 500 });
    await assert.rejects(qdrantBackend._request('POST', `/collections/${COLLECTION}/points/scroll`, {}, { maxRetries: 0 }),
        { message: `Qdrant POST /collections/${COLLECTION}/points/scroll failed: 500 ${DAMAGED_PAYLOAD}` });
});

test('every read of a collection Qdrant fails on throws what Qdrant said', async () => {
    stubQdrant([COLLECTION]);
    const reads = {
        queryCollection: () => qdrantBackend.queryCollection(COLLECTION, [0.1, 0.2], 5),
        listItems: () => qdrantBackend.listItems(COLLECTION),
        getSavedHashes: () => qdrantBackend.getSavedHashes(COLLECTION),
        getCollectionStats: () => qdrantBackend.getCollectionStats(COLLECTION),
        getItem: () => qdrantBackend.getItem(COLLECTION, 701),
        chunkExists: () => qdrantBackend.chunkExists(COLLECTION, ['12']),
        getCollectionMetadata: () => qdrantBackend.getCollectionMetadata(COLLECTION),
        setCollectionMetadata: () => qdrantBackend.setCollectionMetadata(COLLECTION, { cjk_tokenizer_mode: 'intl' }, 2),
    };
    for (const [name, read] of Object.entries(reads)) {
        await assert.rejects(read(), /failed: 500 .*OffsetZero/s, name);
    }
});

test('the collection list throws when Qdrant cannot be read', async () => {
    qdrantBackend.baseUrl = 'http://qdrant.test:6333';
    qdrantBackend._request = async () => { throw new Error('Qdrant GET /collections failed: 503 Service Unavailable'); };
    await assert.rejects(qdrantBackend.getCollections(), /failed: 503/);
});

test('a collection not made yet still reads as empty', async () => {
    stubQdrant([], { status: 404, message: `Not found: Collection \`${COLLECTION}\` doesn't exist!` });
    assert.deepEqual(await qdrantBackend.queryCollection(COLLECTION, [0.1, 0.2], 5), []);
    assert.deepEqual(await qdrantBackend.listItems(COLLECTION), []);
    assert.deepEqual(await qdrantBackend.getSavedHashes(COLLECTION), []);
    assert.equal((await qdrantBackend.getCollectionStats(COLLECTION)).chunkCount, 0);
    assert.equal(await qdrantBackend.getItem(COLLECTION, 701), null);
    assert.equal(await qdrantBackend.chunkExists(COLLECTION, ['12']), false);
    assert.equal(await qdrantBackend.getCollectionMetadata(COLLECTION), null);
});

test('the search and listing routes answer 500 with what Qdrant said', async () => {
    stubQdrant([COLLECTION]);
    const search = await call('POST', '/chunks/query', { backend: 'qdrant', collectionId: COLLECTION, queryVector: [0.1, 0.2], topK: 5 });
    const listing = await call('POST', '/chunks/list', { backend: 'qdrant', collectionId: COLLECTION });
    for (const answer of [search, listing]) {
        assert.equal(answer.status, 500);
        assert.match(answer.body.error, /^Qdrant POST \/collections\/vf_eventbase_qdrant_tester_damaged\/points\/(search|scroll) failed: 500 .*OffsetZero/s);
    }
});

test('discovery that cannot scan Qdrant still answers, prunes nothing of it, and says why', async () => {
    qdrantBackend.baseUrl = 'http://qdrant.test:6333';
    qdrantBackend._request = async () => { throw new Error('Qdrant GET /collections failed: no answer from Qdrant at http://qdrant.test:6333 (fetch failed: ECONNREFUSED)'); };
    const answer = await call('GET', '/collections');
    assert.equal(answer.status, 200);
    assert.equal(answer.body.qdrantScanned, false);
    assert.match(answer.body.qdrantError, /^Qdrant GET \/collections failed: no answer from Qdrant at http:\/\/qdrant\.test:6333/);
});

test('discovery before VectFox starts Qdrant names no Qdrant error', async () => {
    qdrantBackend.baseUrl = null;
    const answer = await call('GET', '/collections');
    assert.equal(answer.status, 200);
    assert.equal(answer.body.qdrantScanned, false);
    assert.equal('qdrantError' in answer.body, false);
});
