// Tests Similharity's own collections (qdrant-own-collections.js): each made, with the payload indexes it lacks, by the
// first request on a Qdrant address, and checked again only on another address; a request that finds the collection
// deleted makes it again and is sent once more, and fails as Qdrant answers when it finds it gone a second time; a
// request failing for any other reason is not sent again. Qdrant is the small fake of fake-qdrant.js, or a stub at the
// backend's one request function.
//
//   node --test tests/

import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import qdrantBackend from '../qdrant-backend.js';
import { createOwnCollection } from '../qdrant-own-collections.js';
import { fakeQdrant } from './fake-qdrant.js';

const PROBE = 'probe_own_collection';
const PROBE_INDEXES = Object.freeze([['kind', 'keyword'], ['owner', { type: 'keyword', is_tenant: true }]]);
const isCollectionRead = request => request.method === 'GET' && request.endpoint === `/collections/${PROBE}`;
const isIndexMade = request => request.method === 'PUT' && request.endpoint === `/collections/${PROBE}/index?wait=true`;
const countPoints = probe => probe.request('POST', '/points/count', { exact: true });

afterEach(() => {
    delete qdrantBackend._request;
    qdrantBackend.serverVersion = null;
});

test('the first request on a Qdrant address makes the collection with its indexes; the next ones there check nothing', async () => {
    const qdrant = fakeQdrant();
    const probe = createOwnCollection(qdrantBackend, PROBE, PROBE_INDEXES);
    await probe.request('PUT', '/points?wait=true', { points: [{ id: 1, vector: {}, payload: { kind: 'removed', owner: 'tester' } }] });
    assert.equal((await countPoints(probe)).result.count, 1);
    assert.equal(qdrant.requests.filter(isCollectionRead).length, 1);
    assert.deepEqual(qdrant.requests.filter(isIndexMade).map(request => request.body), [
        { field_name: 'kind', field_schema: 'keyword' },
        { field_name: 'owner', field_schema: { type: 'keyword', is_tenant: true } },
    ]);

    qdrantBackend.baseUrl = 'http://another-qdrant.test';
    await countPoints(probe);
    assert.equal(qdrant.requests.filter(isCollectionRead).length, 2, 'another address is checked on its first request');
    assert.equal(qdrant.requests.filter(isIndexMade).length, 2, 'its indexes, already there, are not made again');
});

test('only the indexes the collection lacks are made', async () => {
    const qdrant = fakeQdrant();
    await qdrantBackend._request('PUT', `/collections/${PROBE}`, { vectors: {} });
    await qdrantBackend._request('PUT', `/collections/${PROBE}/index?wait=true`, { field_name: 'kind', field_schema: 'keyword' });
    const madeBefore = qdrant.requests.filter(isIndexMade).length;
    await countPoints(createOwnCollection(qdrantBackend, PROBE, PROBE_INDEXES));
    assert.deepEqual(qdrant.requests.filter(isIndexMade).slice(madeBefore).map(request => request.body.field_name), ['owner']);
});

test('a request that finds the collection deleted makes it again, empty, with its indexes, and is sent once more', async () => {
    const qdrant = fakeQdrant();
    const probe = createOwnCollection(qdrantBackend, PROBE, PROBE_INDEXES);
    await probe.request('PUT', '/points?wait=true', { points: [{ id: 1, vector: {}, payload: { kind: 'removed' } }] });
    await qdrantBackend._request('DELETE', `/collections/${PROBE}`);
    assert.equal((await countPoints(probe)).result.count, 0);
    assert.equal(qdrant.has(PROBE), true);
    assert.equal(qdrant.requests.filter(request => request.endpoint === `/collections/${PROBE}/points/count`).length, 2);
    assert.equal(qdrant.requests.filter(isIndexMade).length, 4, 'made with its 2 indexes, then made again with them');
});

test('a request that finds the collection gone again after making it fails with what Qdrant answered', async () => {
    const counts = [];
    qdrantBackend.baseUrl = 'http://qdrant.test';
    qdrantBackend._request = async (method, endpoint) => {
        if (endpoint.endsWith('/points/count')) {
            counts.push(endpoint);
            throw new Error(`Qdrant ${method} ${endpoint} failed: 404 Not found: Collection \`${PROBE}\` doesn't exist!`);
        }
        return { result: { payload_schema: { kind: { data_type: 'keyword' }, owner: { data_type: 'keyword', params: { is_tenant: true } } } } };
    };
    await assert.rejects(countPoints(createOwnCollection(qdrantBackend, PROBE, PROBE_INDEXES)), /failed: 404 Not found/);
    assert.equal(counts.length, 2);
});

test('a request failing for any other reason is not sent again, and leaves the collection as it is', async () => {
    const qdrant = fakeQdrant();
    const probe = createOwnCollection(qdrantBackend, PROBE, PROBE_INDEXES);
    await countPoints(probe);
    qdrant.failWhen((method, endpoint) => endpoint.endsWith('/points/count'));
    await assert.rejects(countPoints(probe), /made-up failure/);
    assert.equal(qdrant.requests.filter(request => request.endpoint === `/collections/${PROBE}/points/count`).length, 2);
    assert.equal(qdrant.requests.filter(request => request.method === 'PUT' && request.endpoint === `/collections/${PROBE}`).length, 1);
});
