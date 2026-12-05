// Tests that a search route stops its own requests when the browser cancels its request (browser-cancel.js): the
// signal fires when the connection closes before the route has answered, and only then; the Qdrant backend's request
// function stops on it at once, with no retry, and leaves no listener behind; a request SillyTavern's own embedding
// functions send runs to its end and nothing after it starts; each route a search reads through hands the signal to
// its requests, answers nothing once it fired, and logs the cancel in place of an error. The routes are called as the
// plugin registers them, on a stand-in router, with Qdrant stubbed at the backend's one request function or at fetch;
// two of them also run on real sockets, against an upstream server that holds its request, which sees its connection
// close when the browser's does.
//
//   node --test tests/

import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { EventEmitter, getEventListeners } from 'node:events';
import qdrantBackend, { LOREBASE_KEYS_COLLECTION } from '../qdrant-backend.js';
import { BrowserCancelError, browserCancelSignal, logBrowserCancel, sendThroughSillyTavern } from '../browser-cancel.js';
import { init } from '../index.js';

const COLLECTION = 'vf_eventbase_qdrant_tester_harbor_cccccccc-3333-4333-8333-cccccccccccc';
const MADE_UP_KEY = 'made-up-ollama-key-4Rt9';
const USER = { directories: { vectors: 'unused' }, profile: { handle: 'tester' } };
const SPARSE = { indices: [1, 7], values: [0.5, 0.25] };
const realFetch = globalThis.fetch;
const realConsole = { warn: console.warn, error: console.error };

/** The plugin's routes as init registers them, by "METHOD path". */
const routes = new Map();
await init(new Proxy({}, { get: (_, method) => (path, handler) => routes.set(`${String(method).toUpperCase()} ${path}`, handler) }));

/** What the console warned and logged as errors, from the call on. */
function captureConsole() {
    const lines = { warn: [], error: [] };
    console.warn = (...parts) => lines.warn.push(parts.map(String).join(' '));
    console.error = (...parts) => lines.error.push(parts.map(String).join(' '));
    return lines;
}

/** A route's response as Express hands it over, and its connection: closeConnection() is the browser leaving. */
function fakeResponse() {
    const res = new EventEmitter();
    res.writableFinished = false;
    res.destroyed = false;
    res.answers = [];
    res.status = code => {
        res.statusCode = code;
        return res;
    };
    res.json = body => {
        res.answers.push({ status: res.statusCode ?? 200, body });
        res.writableFinished = true;
        return res;
    };
    res.closeConnection = () => {
        res.destroyed = true;
        res.emit('close');
    };
    return res;
}

/** Call a route as Express would; settles when the route has ended. */
function call(method, path, body, res) {
    const handler = routes.get(`${method} ${path}`);
    assert.ok(handler, `${method} ${path} is a route`);
    return handler({ body, params: {}, query: {}, user: USER }, res);
}

/** A request that never answers, rejecting with its signal's reason when the signal fires, as fetch does. */
function heldUntilCancelled(signal) {
    return new Promise((_, reject) => {
        if (signal?.aborted) {
            reject(signal.reason);
            return;
        }
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
}

/** Wait until the condition holds, failing after a second. */
async function until(condition, what) {
    const deadline = Date.now() + 1000;
    while (!condition()) {
        if (Date.now() > deadline) assert.fail(`waited a second for ${what}`);
        await new Promise(resolve => setTimeout(resolve, 5));
    }
}

/** Qdrant stubbed at the backend's request function: GET /collections lists the collection, and every other request
 * the test holds when `isHeld` picks it, answered with `answer` otherwise. */
function stubQdrant({ isHeld, answer = () => ({ result: {} }) }) {
    const requests = [];
    qdrantBackend.baseUrl = 'http://qdrant.test';
    qdrantBackend.serverVersion = '1.20.2';
    qdrantBackend._request = async (method, endpoint, body = null, { signal = null } = {}) => {
        requests.push({ method, endpoint, body, signal });
        if (method === 'GET' && endpoint === '/collections') {
            return { result: { collections: [{ name: COLLECTION }, { name: LOREBASE_KEYS_COLLECTION }] } };
        }
        if (isHeld(method, endpoint)) return heldUntilCancelled(signal);
        return answer(method, endpoint, body);
    };
    return requests;
}

/** Close the browser's connection once the route's held request is out, and check how the route ended. */
async function cancelWhileHeld(path, body, requests, isHeld, route) {
    const lines = captureConsole();
    const res = fakeResponse();
    const ended = call('POST', path, body, res);
    await until(() => requests.some(request => isHeld(request)), `${route}'s held request`);
    const held = requests.find(request => isHeld(request));
    assert.ok(held.signal, `${route} hands its held request a signal`);
    assert.equal(held.signal.aborted, false);
    res.closeConnection();
    await ended;
    assert.equal(held.signal.aborted, true);
    assert.ok(held.signal.reason instanceof BrowserCancelError);
    assert.deepEqual(res.answers, [], 'nothing is answered to a browser that left');
    assert.deepEqual(lines.error, []);
    assert.equal(lines.warn.length, 1);
    assert.match(lines.warn[0], new RegExp(`^\\[similharity\\] ${route}: the browser cancelled its request \\d+\\.\\d s after it arrived, so the route stopped without answering\\.$`));
    return held;
}

afterEach(() => {
    globalThis.fetch = realFetch;
    Object.assign(console, realConsole);
    delete qdrantBackend._request;
    delete qdrantBackend._loreKeysCollectionReady;
    qdrantBackend.serverVersion = null;
});

test('the signal fires when the connection closes before the route has answered, with when the browser cancelled', () => {
    const res = fakeResponse();
    const signal = browserCancelSignal(res);
    assert.equal(signal.aborted, false);
    res.closeConnection();
    assert.equal(signal.aborted, true);
    assert.ok(signal.reason instanceof BrowserCancelError);
    assert.equal(signal.reason.name, 'BrowserCancelError');
    assert.ok(signal.reason.afterMs >= 0);
});

test('the signal does not fire when the connection closes after the route has answered', () => {
    const res = fakeResponse();
    const signal = browserCancelSignal(res);
    res.json({ success: true });
    res.closeConnection();
    assert.equal(signal.aborted, false);
});

test('the signal has fired already when the connection closed before the route started', () => {
    const res = fakeResponse();
    res.destroyed = true;
    assert.equal(browserCancelSignal(res).aborted, true);
});

test('the log line names the route and when the browser cancelled', () => {
    const lines = captureConsole();
    const res = fakeResponse();
    const signal = browserCancelSignal(res);
    res.closeConnection();
    logBrowserCancel('chunks/list', signal);
    assert.deepEqual(lines.warn, ['[similharity] chunks/list: the browser cancelled its request 0.0 s after it arrived, so the route stopped without answering.']);
});

test("SillyTavern's embedding function is not called once the signal has fired", async () => {
    const res = fakeResponse();
    const signal = browserCancelSignal(res);
    res.closeConnection();
    let calls = 0;
    await assert.rejects(sendThroughSillyTavern(signal, 'openrouter embedding', async () => calls++), BrowserCancelError);
    assert.equal(calls, 0);
});

test("a request SillyTavern sent runs to its end, then gives way to the signal's reason, the log saying how it ended", async () => {
    const lines = captureConsole();
    const res = fakeResponse();
    const signal = browserCancelSignal(res);
    let answer;
    const sent = sendThroughSillyTavern(signal, 'openrouter embedding', () => new Promise(resolve => { answer = resolve; }));
    res.closeConnection();
    answer([0.1, 0.2]);
    await assert.rejects(sent, error => error === signal.reason);
    assert.equal(lines.warn.length, 1);
    assert.match(lines.warn[0], /^\[similharity\] SillyTavern's openrouter embedding request answered \d+\.\d s after the browser cancelled, as SillyTavern's embedding functions take no signal; nothing was sent after it\.$/);
});

test('a request SillyTavern sent that fails after the cancel is logged freed of the server reply', async () => {
    const lines = captureConsole();
    const res = fakeResponse();
    const signal = browserCancelSignal(res);
    let fail;
    const sent = sendThroughSillyTavern(signal, 'openai embedding', () => new Promise((_, reject) => { fail = reject; }));
    res.closeConnection();
    fail(new Error(`OpenAI: Failed to get vector for text: Unauthorized {"error":{"message":"Incorrect API key provided: ${MADE_UP_KEY}"}}`));
    await assert.rejects(sent, error => error === signal.reason);
    assert.equal(lines.warn.length, 1);
    assert.match(lines.warn[0], /^\[similharity\] SillyTavern's openai embedding request failed \(.*401 Unauthorized.*\) \d+\.\d s after the browser cancelled/);
    assert.equal(lines.warn[0].includes(MADE_UP_KEY), false);
});

test("with no signal, SillyTavern's answer and failure pass through as they are", async () => {
    assert.deepEqual(await sendThroughSillyTavern(null, 'cohere embedding', async () => [1, 2]), [1, 2]);
    const failure = new Error('made-up failure');
    await assert.rejects(sendThroughSillyTavern(null, 'cohere embedding', async () => { throw failure; }), error => error === failure);
});

test("Qdrant's request stops at once when its caller's signal fires, throwing the caller's reason, with no retry", async () => {
    const fetches = [];
    globalThis.fetch = async (url, init) => {
        fetches.push(init);
        return heldUntilCancelled(init.signal);
    };
    qdrantBackend.baseUrl = 'http://qdrant.test:6333';
    const caller = new AbortController();
    const reason = new BrowserCancelError(15000);
    const request = qdrantBackend._request('POST', `/collections/${COLLECTION}/points/query`, { limit: 3 }, { signal: caller.signal });
    await until(() => fetches.length === 1, 'the request');
    caller.abort(reason);
    await assert.rejects(request, error => error === reason);
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(fetches.length, 1);
    assert.equal(fetches[0].signal.reason, reason);
});

test("Qdrant's request stopped by its caller is no network error to retry, even when fetch throws a plain AbortError", async () => {
    const fetches = [];
    globalThis.fetch = async (url, init) => {
        fetches.push(init);
        return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('This operation was aborted', 'AbortError')), { once: true }));
    };
    qdrantBackend.baseUrl = 'http://qdrant.test:6333';
    const lines = captureConsole();
    const caller = new AbortController();
    const reason = new BrowserCancelError(15000);
    const request = qdrantBackend._request('GET', '/collections', null, { signal: caller.signal });
    await until(() => fetches.length === 1, 'the request');
    caller.abort(reason);
    await assert.rejects(request, error => error === reason);
    assert.equal(fetches.length, 1);
    assert.deepEqual(lines.warn, [], 'no "Network error, retrying" line');
});

test("Qdrant's retry wait ends when the caller's signal fires, and no retry is sent", async () => {
    const fetches = [];
    globalThis.fetch = async (url, init) => {
        fetches.push(init);
        return new Response('{"status":{"error":"made-up overload"}}', { status: 503 });
    };
    qdrantBackend.baseUrl = 'http://qdrant.test:6333';
    captureConsole();
    const caller = new AbortController();
    const reason = new BrowserCancelError(15000);
    const startedAt = Date.now();
    const request = qdrantBackend._request('POST', `/collections/${COLLECTION}/points/scroll`, { limit: 3 }, { signal: caller.signal });
    await until(() => fetches.length === 1, 'the first attempt');
    caller.abort(reason);
    await assert.rejects(request, error => error === reason);
    assert.ok(Date.now() - startedAt < 900, 'the 1 s wait before a retry is cut short');
    assert.equal(fetches.length, 1);
});

test("Qdrant's request is not sent once its caller's signal has fired", async () => {
    let fetches = 0;
    globalThis.fetch = async () => {
        fetches += 1;
        return new Response('{}');
    };
    qdrantBackend.baseUrl = 'http://qdrant.test:6333';
    const caller = new AbortController();
    caller.abort(new BrowserCancelError(0));
    await assert.rejects(qdrantBackend._request('GET', '/collections', null, { signal: caller.signal }), BrowserCancelError);
    assert.equal(fetches, 0);
});

test("Qdrant's requests on one signal leave no listener on it, so a long listing adds none", async () => {
    globalThis.fetch = async () => new Response('{"result":{}}');
    qdrantBackend.baseUrl = 'http://qdrant.test:6333';
    const caller = new AbortController();
    for (let page = 0; page < 20; page += 1) {
        await qdrantBackend._request('POST', `/collections/${COLLECTION}/points/scroll`, { limit: 100 }, { signal: caller.signal });
    }
    assert.equal(getEventListeners(caller.signal, 'abort').length, 0);
});

test('chunks/hybrid-query stops its Qdrant search when the browser cancels', async () => {
    const isHeld = (method, endpoint) => endpoint.endsWith('/points/query');
    const requests = stubQdrant({ isHeld });
    await cancelWhileHeld('/chunks/hybrid-query', { backend: 'qdrant', collectionId: COLLECTION, queryVector: [0.1, 0.2], sparseQueryVector: SPARSE, topK: 3 },
        requests, request => isHeld(request.method, request.endpoint), 'chunks/hybrid-query');
});

test('chunks/hybrid-query-rerank stops its Qdrant search when the browser cancels', async () => {
    const isHeld = (method, endpoint) => endpoint.endsWith('/points/query');
    const requests = stubQdrant({ isHeld });
    await cancelWhileHeld('/chunks/hybrid-query-rerank', {
        backend: 'qdrant', collectionId: COLLECTION, queryVector: [0.1, 0.2], sparseQueryVector: SPARSE, topK: 3, rerankParams: { chatLength: 40 },
    }, requests, request => isHeld(request.method, request.endpoint), 'chunks/hybrid-query-rerank');
});

test('chunks/query stops its Qdrant search when the browser cancels, never answering an empty result', async () => {
    const isHeld = (method, endpoint) => endpoint.endsWith('/points/search');
    const requests = stubQdrant({ isHeld });
    const held = await cancelWhileHeld('/chunks/query', { backend: 'qdrant', collectionId: COLLECTION, queryVector: [0.1, 0.2], topK: 3 },
        requests, request => isHeld(request.method, request.endpoint), 'chunks/query');
    assert.equal(requests.find(request => request.endpoint === '/collections').signal, held.signal, 'the collection check goes on the same signal');
});

test('chunks/query stops while it embeds the search text, and its Qdrant search is never sent', async () => {
    const requests = stubQdrant({ isHeld: () => true });
    const fetches = [];
    globalThis.fetch = async (url, init) => {
        fetches.push({ url: String(url), signal: init.signal });
        return heldUntilCancelled(init.signal);
    };
    await cancelWhileHeld('/chunks/query', {
        backend: 'qdrant', collectionId: COLLECTION, searchText: 'a harbor at dusk', source: 'ollama', model: 'bge-m3', apiUrl: 'http://ollama.test:11434', apiKey: MADE_UP_KEY,
    }, fetches, () => true, 'chunks/query');
    assert.deepEqual(requests, []);
});

test('chunks/list stops its Qdrant listing when the browser cancels, reading no page after it', async () => {
    let pages = 0;
    const isHeld = (method, endpoint) => endpoint.endsWith('/points/scroll') && pages >= 1;
    const requests = stubQdrant({
        isHeld,
        answer: () => {
            pages += 1;
            return { result: { points: [{ payload: { hash: pages, text: 'a harbor' } }], next_page_offset: `page-${pages + 1}` } };
        },
    });
    await cancelWhileHeld('/chunks/list', { backend: 'qdrant', collectionId: COLLECTION },
        requests, request => request.endpoint.endsWith('/points/scroll') && request.body?.offset === 'page-2', 'chunks/list');
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(requests.filter(request => request.endpoint.endsWith('/points/scroll')).length, 2);
});

test("lorebase/keys/read stops its Qdrant read when the browser cancels, the collection's setup taking no signal", async () => {
    const isHeld = (method, endpoint) => endpoint.endsWith('/points/scroll');
    const requests = stubQdrant({ isHeld });
    await cancelWhileHeld('/lorebase/keys/read', { books: ['Harbor book'] }, requests, request => isHeld(request.method, request.endpoint), 'lorebase/keys/read');
    const setup = requests.filter(request => request.method === 'PUT');
    assert.equal(setup.length, 2);
    assert.ok(setup.every(request => request.signal === null));
});

test('get-embedding stops its embedding request when the browser cancels', async () => {
    const fetches = [];
    globalThis.fetch = async (url, init) => {
        fetches.push({ url: String(url), signal: init.signal });
        return heldUntilCancelled(init.signal);
    };
    await cancelWhileHeld('/get-embedding', { text: 'a harbor at dusk', source: 'ollama', model: 'bge-m3', apiUrl: 'http://ollama.test:11434', apiKey: MADE_UP_KEY },
        fetches, () => true, 'get-embedding');
    assert.deepEqual(fetches.map(request => request.url), ['http://ollama.test:11434/api/embeddings']);
});

test('batch-embeddings stops its embedding request when the browser cancels, sending none after it', async () => {
    const fetches = [];
    globalThis.fetch = async (url, init) => {
        fetches.push({ url: String(url), signal: init.signal });
        return heldUntilCancelled(init.signal);
    };
    await cancelWhileHeld('/batch-embeddings', { texts: ['a harbor at dusk', 'lanterns on the pier'], source: 'ollama', model: 'bge-m3', apiUrl: 'http://ollama.test:11434', apiKey: MADE_UP_KEY },
        fetches, () => true, 'batch-embeddings');
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(fetches.length, 1);
});

test('a route that answers before the browser leaves logs nothing of a cancel', async () => {
    const lines = captureConsole();
    stubQdrant({ isHeld: () => false, answer: () => ({ result: { points: [] } }) });
    const res = fakeResponse();
    await call('POST', '/chunks/hybrid-query', { backend: 'qdrant', collectionId: COLLECTION, queryVector: [0.1, 0.2], sparseQueryVector: SPARSE, topK: 3 }, res);
    res.closeConnection();
    assert.equal(res.answers.length, 1);
    assert.equal(res.answers[0].status, 200);
    assert.deepEqual(lines.warn, []);
});

/** A server that holds every request, recording when one arrives and when its connection closes. */
async function holdingServer() {
    const events = [];
    const server = http.createServer(req => {
        events.push({ event: 'request', path: req.url });
        req.socket.once('close', () => events.push({ event: 'closed', path: req.url }));
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    return { events, url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } };
}

/** SillyTavern's server, running one route of the plugin with the request body read as Express reads it. */
async function routeServer(path) {
    let routeEnded;
    const ended = new Promise(resolve => { routeEnded = resolve; });
    const server = http.createServer(async (req, res) => {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        req.body = JSON.parse(Buffer.concat(chunks).toString());
        req.user = USER;
        res.status = code => {
            res.statusCode = code;
            return res;
        };
        res.json = value => {
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify(value));
            return res;
        };
        await routes.get(`POST ${path}`)(req, res);
        routeEnded();
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    return { port: server.address().port, ended, close: () => { server.closeAllConnections(); server.close(); } };
}

/** Send the route its request as the browser does, close it once the upstream server holds the route's, and wait for
 * the upstream connection to close and the route to end. */
async function browserLeavesWhileUpstreamHolds(path, body, upstream) {
    const lines = captureConsole();
    const route = await routeServer(path);
    try {
        const request = http.request({ host: '127.0.0.1', port: route.port, method: 'POST', path: '/', headers: { 'content-type': 'application/json' } });
        request.on('error', () => {});
        request.end(JSON.stringify(body));
        await until(() => upstream.events.some(event => event.event === 'request'), 'the upstream request');
        request.destroy();
        await until(() => upstream.events.some(event => event.event === 'closed'), "the upstream connection's close");
        await route.ended;
        assert.deepEqual(lines.error, []);
        assert.equal(lines.warn.length, 1);
        assert.match(lines.warn[0], new RegExp(`^\\[similharity\\] ${path.slice(1)}: the browser cancelled its request`));
        return upstream.events;
    } finally {
        route.close();
    }
}

test('on real sockets, the browser closing get-embedding closes its request to the embedding server', { timeout: 5000 }, async () => {
    const upstream = await holdingServer();
    try {
        const events = await browserLeavesWhileUpstreamHolds('/get-embedding',
            { text: 'a harbor at dusk', source: 'ollama', model: 'bge-m3', apiUrl: upstream.url, apiKey: MADE_UP_KEY }, upstream);
        assert.deepEqual(events, [{ event: 'request', path: '/api/embeddings' }, { event: 'closed', path: '/api/embeddings' }]);
    } finally {
        upstream.close();
    }
});

test("on real sockets, the browser closing chunks/hybrid-query closes its request to Qdrant", { timeout: 5000 }, async () => {
    const upstream = await holdingServer();
    qdrantBackend.baseUrl = upstream.url;
    try {
        const events = await browserLeavesWhileUpstreamHolds('/chunks/hybrid-query',
            { backend: 'qdrant', collectionId: COLLECTION, queryVector: [0.1, 0.2], sparseQueryVector: SPARSE, topK: 3 }, upstream);
        const path = `/collections/${COLLECTION}/points/query`;
        assert.deepEqual(events, [{ event: 'request', path }, { event: 'closed', path }]);
    } finally {
        upstream.close();
    }
});
