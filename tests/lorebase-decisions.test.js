// Tests LoreBase's decisions route (lorebase-decisions.js): an OpenRouter profile's key goes only to OpenRouter's API
// and a Custom profile's only to its own host, each read by the profile's key ID; the request carries the model, the
// state and the questions, in System One's format or, on Google's API host, in Google's Decisions API's; the reply's
// chances of yes, tokens and cost come back; a refusal names its status and a hint, never the server's reply; a block
// by Google's input filter names the filter's reason alone; a malformed request is refused before anything is sent; and
// a failure answers with a status a proxy passes on. SillyTavern's key lookup and fetch are stand-ins.
//
//   node --test tests/

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { init } from '../index.js';
import { askDecisions, decisionsEndpoint } from '../lorebase-decisions.js';

const QUESTIONS = { e1: { type: 'noul', instructions: 'Does the next reply need the lorebook entry "Harbor lighthouse" (about: lighthouse, keeper)?' } };
const STATE = "The chat so far. The last message is the user's; the next reply answers it.\n\nWren: Who keeps the lighthouse?";

function hostWith({ keys = {}, reply = { ok: true, status: 200, json: { answers: { e1: { noul: 0.34 } }, usage: { input_tokens: 120, cost: 0.000014 } } } } = {}) {
    const sent = [];
    const lookups = [];
    const host = {
        SECRET_KEYS: { OPENROUTER: 'api_key_openrouter', CUSTOM: 'api_key_custom' },
        readSecret: (directories, list, id) => {
            lookups.push({ list, id });
            return keys[`${list}/${id}`] ?? '';
        },
        fetch: async (url, init) => {
            sent.push({ url, init });
            return {
                ok: reply.ok, status: reply.status, statusText: reply.statusText ?? '', headers: { get: () => null },
                json: async () => reply.json, text: async () => reply.text ?? '',
            };
        },
    };
    return { host, sent, lookups };
}

test("an OpenRouter profile's key, read by its ID, goes to OpenRouter's API alone, whatever URL the request names", async () => {
    const { host, sent } = hostWith({ keys: { 'api_key_openrouter/or-jev': 'or-key-value' } });
    const answer = await askDecisions({
        source: 'openrouter', apiUrl: 'https://elsewhere.example/v1', model: 'typesafe/jev-1.14', secretId: 'or-jev', state: STATE, questions: QUESTIONS, directories: {},
    }, host);

    assert.equal(sent.length, 1);
    assert.equal(sent[0].url, 'https://openrouter.ai/api/v1/systemone');
    assert.equal(sent[0].init.headers.Authorization, 'Bearer or-key-value');
    assert.deepEqual(JSON.parse(sent[0].init.body), { model: 'typesafe/jev-1.14', state: STATE, questions: QUESTIONS });
    assert.deepEqual(answer, { yes: { e1: 0.34 }, inputTokens: 120, usd: 0.000014 });
});

test("a Custom profile's key goes to its own URL's decisions route, and a URL that is the route already is kept", async () => {
    const { host, sent } = hostWith({ keys: { 'api_key_custom/ts-jev': 'ts-key-value' } });
    const request = { source: 'custom', model: 'jev-1.14.0', secretId: 'ts-jev', state: STATE, questions: QUESTIONS, directories: {} };
    await askDecisions({ ...request, apiUrl: 'https://api.typesafe.ai/v1/' }, host);
    await askDecisions({ ...request, apiUrl: 'https://api.typesafe.ai/v1/systemone' }, host);

    assert.deepEqual(sent.map(request => request.url), ['https://api.typesafe.ai/v1/systemone', 'https://api.typesafe.ai/v1/systemone']);
    assert.equal(sent[0].init.headers.Authorization, 'Bearer ts-key-value');
});

test('a profile with no key ID sends no key, never the active one: every lookup names an ID (invariant 7)', async () => {
    for (const secretId of ['', null, undefined]) {
        const { host, sent, lookups } = hostWith({ keys: { 'api_key_custom/undefined': 'active-key', 'api_key_custom/null': 'active-key' } });
        await askDecisions({ source: 'custom', apiUrl: 'http://127.0.0.1:8090/v1', model: 'jev-1.14.0', secretId, state: STATE, questions: QUESTIONS, directories: {} }, host);
        assert.equal(sent[0].init.headers.Authorization, undefined);
        assert.deepEqual(lookups, [{ list: 'api_key_custom', id: 'similharity-no-key' }]);
    }
});

test("a refusal names its status and a hint, never the server's reply", async () => {
    const { host } = hostWith({ reply: { ok: false, status: 401, statusText: 'Unauthorized', text: '{"error":"invalid key sk-or-v1-0123456789abcdef"}' } });
    await assert.rejects(
        askDecisions({ source: 'openrouter', model: 'typesafe/jev-1.14', secretId: 'or-jev', state: STATE, questions: QUESTIONS, directories: {} }, host),
        error => error.message === 'Jev on OpenRouter: 401 Unauthorized (the server refused the API key)' && !error.message.includes('sk-or'),
    );
});

test('a reply with no chance of yes for a question asked is an error', async () => {
    const { host } = hostWith({ reply: { ok: true, status: 200, json: { answers: {} } } });
    await assert.rejects(
        askDecisions({ source: 'openrouter', model: 'typesafe/jev-1.14', state: STATE, questions: QUESTIONS, directories: {} }, host),
        /held no chance of yes for question "e1"/,
    );
});

test('a malformed request is refused before anything is sent', async () => {
    const { host, sent } = hostWith();
    const good = { source: 'openrouter', model: 'typesafe/jev-1.14', state: STATE, questions: QUESTIONS, directories: {} };
    await assert.rejects(askDecisions({ ...good, source: 'claude' }, host), RangeError);
    await assert.rejects(askDecisions({ ...good, source: 'custom', apiUrl: '' }, host), RangeError);
    await assert.rejects(askDecisions({ ...good, source: 'custom', apiUrl: 'file:///etc' }, host), RangeError);
    await assert.rejects(askDecisions({ ...good, model: '' }, host), RangeError);
    await assert.rejects(askDecisions({ ...good, state: '' }, host), RangeError);
    await assert.rejects(askDecisions({ ...good, questions: {} }, host), RangeError);
    await assert.rejects(askDecisions({ ...good, questions: { e1: { type: 'choice', instructions: 'Which?' } } }, host), RangeError);
    assert.equal(sent.length, 0);
});

test("the caller's signal stops Jev's request before its time limit, with the caller's reason", async () => {
    const { host, sent } = hostWith();
    const caller = new AbortController();
    const reason = new Error('made-up cancel');
    host.fetch = async (url, init) => {
        sent.push({ url, init });
        const held = new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true }));
        // The browser leaves while Jev's request is out.
        caller.abort(reason);
        return held;
    };
    const request = { source: 'openrouter', model: 'typesafe/jev-1.14', state: STATE, questions: QUESTIONS, directories: {}, signal: caller.signal };
    await assert.rejects(askDecisions(request, host), error => error === reason);
    assert.equal(sent.length, 1);
    // The request goes on its time limit joined with the caller's signal, never on the caller's alone.
    assert.notEqual(sent[0].init.signal, caller.signal);
    assert.equal(sent[0].init.signal.reason, reason);
});

test("with no caller's signal, Jev's request goes on its time limit", async () => {
    const { host, sent } = hostWith();
    await askDecisions({ source: 'openrouter', model: 'typesafe/jev-1.14', state: STATE, questions: QUESTIONS, directories: {} }, host);
    assert.ok(sent[0].init.signal instanceof AbortSignal);
    assert.equal(sent[0].init.signal.aborted, false);
});

test('an OpenRouter profile always asks at OpenRouter, a Custom one at its URL, and one on Google\'s API host at its Decisions API', () => {
    assert.equal(decisionsEndpoint('openrouter', '').url, 'https://openrouter.ai/api/v1/systemone');
    assert.equal(decisionsEndpoint('custom', 'https://api.typesafe.ai/v1').url, 'https://api.typesafe.ai/v1/systemone');
    for (const apiUrl of ['https://generativelanguage.googleapis.com/v1beta/openai/', 'https://generativelanguage.googleapis.com', 'http://generativelanguage.googleapis.com/v1beta/decisions']) {
        assert.equal(decisionsEndpoint('custom', apiUrl).url, 'https://generativelanguage.googleapis.com/v1beta/decisions');
    }
    assert.equal(decisionsEndpoint('custom', 'https://proxy.example/generativelanguage.googleapis.com').url, 'https://proxy.example/generativelanguage.googleapis.com/systemone');
});

const GOOGLE_REQUEST = {
    source: 'custom', apiUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/', model: 'models/gemini-decision-1',
    secretId: 'gemini-paid', state: STATE, questions: QUESTIONS, directories: {},
};
const GOOGLE_REPLY = {
    answers: { e1: { type: 'noul', noul: 0.94, confidence: 0.94 } },
    usage: { total_input_tokens: 324, input_tokens_by_modality: [{ modality: 'text', tokens: 324 }], total_output_tokens: 0, total_tokens: 324 },
};

test("a Custom profile on Google's API host asks Google's Decisions API, its key in x-goog-api-key, the state as input and the model's bare ID", async () => {
    const { host, sent } = hostWith({ keys: { 'api_key_custom/gemini-paid': 'google-key-value' }, reply: { ok: true, status: 200, json: GOOGLE_REPLY } });
    const answer = await askDecisions(GOOGLE_REQUEST, host);

    assert.equal(sent.length, 1);
    assert.equal(sent[0].url, 'https://generativelanguage.googleapis.com/v1beta/decisions');
    assert.equal(sent[0].init.headers['x-goog-api-key'], 'google-key-value');
    assert.equal(sent[0].init.headers.Authorization, undefined);
    assert.deepEqual(JSON.parse(sent[0].init.body), { model: 'gemini-decision-1', input: STATE, questions: QUESTIONS });
    // Google's reply states no cost.
    assert.deepEqual(answer, { yes: { e1: 0.94 }, inputTokens: 324, usd: null });
});

test("a block by Google's input filter names its reason and never the reply's message, in a 400 or in a reply with no answers", async () => {
    const message = 'Request blocked due to safety violations. Key AIzaSyA0123456789abcdefghijklmnop was used.';
    const replies = [
        { ok: false, status: 400, statusText: 'Bad Request', text: JSON.stringify({ error: { code: 'safety', message } }) },
        { ok: true, status: 200, json: { answers: {}, prompt_feedback: { block_reason: 'prohibited_content', block_reason_message: message } } },
    ];
    for (const [reply, reason] of [[replies[0], 'safety'], [replies[1], 'prohibited_content']]) {
        const { host } = hostWith({ reply });
        await assert.rejects(
            askDecisions(GOOGLE_REQUEST, host),
            error => error.message === `Jev on Google: Google's input filter blocked the request (${reason}), so no question was answered.`,
        );
    }
});

test("Google's other refusals name their status and hints, never the reply", async () => {
    const reply = {
        ok: false, status: 404, statusText: 'Not Found',
        text: JSON.stringify({ error: { code: 404, message: 'models/gemini-decision-9 is not found for API version v1beta', status: 'NOT_FOUND' } }),
    };
    const { host } = hostWith({ reply });
    await assert.rejects(
        askDecisions(GOOGLE_REQUEST, host),
        error => error.message === 'Jev on Google: 404 Not Found (the server says the model was not found or is not valid)',
    );
});

test('a failure of the route answers 500 with its reason, a status Cloudflare passes on with its text', async () => {
    const routes = new Map();
    await init(new Proxy({}, { get: (_, method) => (path, handler) => routes.set(`${String(method)} ${path}`, handler) }));
    const answer = { status: 200, body: undefined };
    const res = {
        status(code) { answer.status = code; return res; },
        json(value) { answer.body = value; return res; },
        once() { return res; },
    };
    // The route fails loading SillyTavern's own modules, which are not beside the plugin here.
    await routes.get('post /lorebase/decisions')({ body: { source: 'openrouter', model: 'typesafe/jev-1.14', state: STATE, questions: QUESTIONS }, user: { directories: {} } }, res);
    assert.equal(answer.status, 500);
    assert.match(answer.body.error, /Cannot find module/);
});

test('no route answers 502 or 504, which Cloudflare replaces with a page of its own', () => {
    const answers = readFileSync(new URL('../index.js', import.meta.url), 'utf8').match(/\.status\([^)]*\)/g);
    assert.ok(answers.length > 20, 'the statuses the routes answer with are found');
    assert.deepEqual(answers.filter(answer => /\b50[24]\b/.test(answer)), []);
});
