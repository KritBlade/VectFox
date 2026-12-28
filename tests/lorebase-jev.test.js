/**
 * LoreBase's Fast and Cheap [Jev] connection (src/features/lorebase/lorebase-jev.js, plan D16 of InternalProject/Vectfox/
 * plans/executed/lorebook-semantic-overhaul-passage-index.md): Jev runs on the OpenRouter or Custom profile chosen for it; VectFox
 * sends Similharity's decisions route the profile's source, URL, model and key ID, never a key; each setup that cannot
 * run says what is wrong, then what that costs (connectionConsequence, a stand-in here: lorebase-connection.test.js
 * covers it); a refusal says what Similharity answered; each request is sent on a signal that carries VectFox's mark,
 * with the time limit its caller gives, joined with the caller's signal, or with that signal alone when a pick's step
 * carries the Pick timeout; each call is reported once it ends, as LoreBase's, with no key ID, one the caller's signal
 * ended as cancelled, or as timed out when its step's own limit passed; and Test connection asks one made-up question
 * in the time every Test connection gets. The real profile wrapper reads a stand-in for SillyTavern's context.
 *
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({ connectionConsequence: null }));

vi.mock('../src/sillytavern/log.js', () => ({ log: { warn: vi.fn(), error: vi.fn(), lifecycle: vi.fn(), verbose: vi.fn(), trace: vi.fn() } }));
vi.mock('../src/sillytavern/requests.js', () => ({ getRequestHeaders: () => ({ 'Content-Type': 'application/json', 'X-CSRF-Token': 'session' }) }));
vi.mock('../src/features/lorebase/lorebase-connection.js', () => ({ connectionConsequence: (...args) => host.connectionConsequence(...args) }));
// The real report of finished calls, and Test connection's time limit, which connection-test.test.js pins: all of the
// barrel this file reaches.
vi.mock('../src/features/llm-provider/index.js', async () => ({
    ...await vi.importActual('../src/features/llm-provider/llm-call-report.js'),
    CONNECTION_TEST_TIMEOUT_MS: 60000,
}));

const { askJev, resolveJevConnection, testJevConnection } = await import('../src/features/lorebase/lorebase-jev.js');
const { setLlmCallFinishedListener, setOwnRequestMarker } = await import('../src/features/llm-provider/llm-call-report.js');
const { markOwnRequest } = await import('../src/features/public-api/public-api-core.js');
const { INPUT_FILTER_REFUSAL } = await import('../src/features/lorebase/lorebase-jev-core.js');
const { StepTimeLimitError } = await import('../src/shared/timed-run.js');

// A time limit of the call's own, as Test connection gives one.
const OWN_LIMIT = { timeoutMs: 30000 };

const PROFILES = [
    { id: 'p-or', name: 'Jev on OpenRouter', api: 'openrouter', model: 'typesafe/jev-1.14', 'secret-id': 'or-jev' },
    { id: 'p-ts', name: 'Jev on Typesafe', api: 'custom', model: 'jev-1.14.0', 'api-url': 'https://api.typesafe.ai/v1', 'secret-id': 'ts-jev' },
    { id: 'p-claude', name: 'Claude', api: 'claude', model: 'claude-opus-5-5' },
    { id: 'p-no-model', name: 'No model', api: 'openrouter', model: '' },
    { id: 'p-no-url', name: 'No URL', api: 'custom', model: 'jev-1.14.0' },
];
const STATE = "The chat so far. The last message is the user's; the next reply answers it.\n\nWren: Who keeps the lamp?";
const QUESTIONS = { e1: { type: 'noul', instructions: 'Does the next reply need the lorebook entry "Lighthouse" (about: lamp)?' } };

const OUT_OF_REPLIES = 'Until then the entries selected for LoreBase stay out of replies.';
const WHERE_TO_FIX = 'Choose one in the Jev group of the LoreBase model card on the WorldInfo page.';

beforeEach(() => {
    host.connectionConsequence = vi.fn(() => OUT_OF_REPLIES);
    globalThis.SillyTavern = {
        getContext: () => ({
            extensionSettings: { connectionManager: { profiles: PROFILES } },
            CONNECT_API_MAP: {
                openrouter: { selected: 'openai', source: 'openrouter' },
                custom: { selected: 'openai', source: 'custom' },
                claude: { selected: 'openai', source: 'claude' },
            },
        }),
    };
    globalThis.fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ yes: { e1: 0.37 }, inputTokens: 40, usd: 0.000014 }) }));
    setLlmCallFinishedListener(null);
});

describe("Jev's connection", () => {
    it("sends an OpenRouter profile's source, model and key ID, never a URL or a key", async () => {
        const connection = resolveJevConnection({ lorebase_jev_connection_profile_id: 'p-or' });
        expect(connection).toEqual({
            ok: true, fields: { source: 'openrouter', model: 'typesafe/jev-1.14', secret_id: 'or-jev' }, profileName: 'Jev on OpenRouter',
            connection: { provider: 'connection_profile', connectionProfileId: 'p-or' },
        });

        const answer = await askJev(connection, STATE, QUESTIONS, OWN_LIMIT);
        expect(answer).toEqual({ yes: { e1: 0.37 }, inputTokens: 40, usd: 0.000014 });
        const [url, init] = fetch.mock.calls[0];
        expect(url).toBe('/api/plugins/similharity/lorebase/decisions');
        expect(JSON.parse(init.body)).toEqual({ source: 'openrouter', model: 'typesafe/jev-1.14', secret_id: 'or-jev', state: STATE, questions: QUESTIONS });
        expect(init.headers).not.toHaveProperty('Authorization');
    });

    it("sends a Custom profile's URL with its model and key ID", () => {
        expect(resolveJevConnection({ lorebase_jev_connection_profile_id: 'p-ts' })).toEqual({
            ok: true, fields: { source: 'custom', model: 'jev-1.14.0', apiUrl: 'https://api.typesafe.ai/v1', secret_id: 'ts-jev' },
            profileName: 'Jev on Typesafe', connection: { provider: 'connection_profile', connectionProfileId: 'p-ts' },
        });
    });

    it("is the profile as a model connection, by the trimmed ID the profile is found by, so its calls share that profile's queue", () => {
        expect(resolveJevConnection({ lorebase_jev_connection_profile_id: ' p-or ' }).connection).toEqual({ provider: 'connection_profile', connectionProfileId: 'p-or' });
    });

    it('says what keeps the chosen setup from running', () => {
        const problem = id => resolveJevConnection({ lorebase_jev_connection_profile_id: id }).problem;
        expect(problem('')).toContain('Fast and Cheap [Jev] has no profile for Jev');
        expect(problem('p-deleted')).toContain("Jev's profile is no longer in SillyTavern");
        expect(problem('p-claude')).toContain('is neither an OpenRouter nor a Custom profile');
        expect(problem('p-no-model')).toContain('names no model');
        expect(problem('p-no-url')).toContain('names no URL');
        expect(problem('')).toBe(`Fast and Cheap [Jev] has no profile for Jev. ${WHERE_TO_FIX} ${OUT_OF_REPLIES}`);
        expect(host.connectionConsequence).toHaveBeenCalledWith({ lorebase_jev_connection_profile_id: '' }, { isJev: true });
    });

    it('ends on what is wrong when it costs nothing now, as while LoreBase is off', () => {
        host.connectionConsequence = vi.fn(() => '');
        const problem = id => resolveJevConnection({ lorebase_jev_connection_profile_id: id }).problem;
        expect(problem('')).toBe(`Fast and Cheap [Jev] has no profile for Jev. ${WHERE_TO_FIX}`);
        expect(problem('p-no-url')).toBe(`Jev's Custom profile "No URL" names no URL.`);
    });

    it('says what Similharity answered when Jev cannot answer', async () => {
        globalThis.fetch = vi.fn(async () => ({ ok: false, status: 502, statusText: 'Bad Gateway', text: async () => '{"error":"Jev on OpenRouter: 401 Unauthorized (the server refused the API key)"}' }));
        await expect(askJev({ fields: { source: 'openrouter', model: 'typesafe/jev-1.14' }, profileName: 'Jev on OpenRouter' }, STATE, QUESTIONS, OWN_LIMIT))
            .rejects.toThrow('Jev could not answer through Similharity (HTTP 502): {"error":"Jev on OpenRouter: 401 Unauthorized (the server refused the API key)"}');
    });

    it("marks a request Google's input filter blocked with the filter's reason, and no other failure", async () => {
        const failureOf = async reply => {
            globalThis.fetch = vi.fn(async () => ({ ok: false, status: 502, statusText: 'Bad Gateway', text: async () => reply }));
            const gemini = { fields: { source: 'custom', model: 'models/gemini-decision-1', apiUrl: 'https://generativelanguage.googleapis.com/v1beta/openai' }, profileName: 'Gemini Decision' };
            return askJev(gemini, STATE, QUESTIONS, OWN_LIMIT).catch(error => error);
        };
        const blocked = await failureOf(`{"error":"Jev on Google: Google's input filter blocked the request (prohibited_content), so no question was answered."}`);
        expect(blocked).toMatchObject({ kind: INPUT_FILTER_REFUSAL, filterReason: 'prohibited_content' });
        expect(blocked.message).toBe(`Jev could not answer through Similharity (HTTP 502): {"error":"Jev on Google: Google's input filter blocked the request (prohibited_content), so no question was answered."}`);

        const refused = await failureOf('{"error":"Jev on Google: 403 Forbidden (the server refused the API key)"}');
        expect(refused.kind).toBeUndefined();
        expect(refused.filterReason).toBeUndefined();
    });

    it("names the page a proxy put in place of Similharity's answer, never its markup", async () => {
        const page = '<!DOCTYPE html>\n<html lang="en-US">\n<head>\n<title>tavern.example.test | 502: Bad gateway</title>\n</head>\n<body></body>\n</html>';
        globalThis.fetch = vi.fn(async () => ({ ok: false, status: 502, statusText: '', text: async () => page }));
        await expect(askJev({ fields: { source: 'openrouter', model: 'typesafe/jev-1.14' }, profileName: 'Jev on OpenRouter' }, STATE, QUESTIONS, OWN_LIMIT))
            .rejects.toThrow(/^Jev could not answer through Similharity \(HTTP 502\): web page "tavern\.example\.test \| 502: Bad gateway"$/);
    });
});

describe("the signal of Jev's requests", () => {
    afterEach(() => {
        setOwnRequestMarker(null);
        vi.restoreAllMocks();
    });

    it("carries the public API's mark for LoreBase and the time limit it is given, the init, body and headers as they were", async () => {
        setOwnRequestMarker(markOwnRequest);
        const timeLimit = vi.spyOn(AbortSignal, 'timeout');
        await askJev(resolveJevConnection({ lorebase_jev_connection_profile_id: 'p-or' }), STATE, QUESTIONS, OWN_LIMIT);
        const [, init] = fetch.mock.calls[0];
        expect(init.signal).toBe(timeLimit.mock.results[0].value);
        expect(timeLimit).toHaveBeenCalledWith(30000);
        expect(init.signal[Symbol.for('vectfox.internal-request')]).toEqual({ label: 'VectFox lorebase' });
        expect(Object.getOwnPropertySymbols(init)).toEqual([]);
        expect(Object.keys(init)).toEqual(['method', 'headers', 'body', 'signal']);
    });

    it("joins the caller's signal with the time limit, so a pick's run cancels the request when it ends", async () => {
        const controller = new AbortController();
        await askJev(resolveJevConnection({ lorebase_jev_connection_profile_id: 'p-or' }), STATE, QUESTIONS, { ...OWN_LIMIT, signal: controller.signal });
        const [, init] = fetch.mock.calls[0];
        expect(init.signal.aborted).toBe(false);
        const ended = new Error("LoreBase's pick has ended (time-limit)");
        controller.abort(ended);
        expect(init.signal.aborted).toBe(true);
        expect(init.signal.reason).toBe(ended);
    });

    it("takes the caller's signal alone when it has no time limit of its own, as a pick's step with the Pick timeout hands it", async () => {
        setOwnRequestMarker(markOwnRequest);
        const timeLimit = vi.spyOn(AbortSignal, 'timeout');
        const step = new AbortController();
        await askJev(resolveJevConnection({ lorebase_jev_connection_profile_id: 'p-or' }), STATE, QUESTIONS, { timeoutMs: null, signal: step.signal });
        const [, init] = fetch.mock.calls[0];
        expect(timeLimit).not.toHaveBeenCalled();
        // The request's own signal, so the mark is on it alone, ended by the step's.
        expect(init.signal).not.toBe(step.signal);
        expect(init.signal[Symbol.for('vectfox.internal-request')]).toEqual({ label: 'VectFox lorebase' });
        expect(Object.hasOwn(step.signal, Symbol.for('vectfox.internal-request'))).toBe(false);
        const pastLimit = new StepTimeLimitError("Jev's rating", 30000);
        step.abort(pastLimit);
        expect([init.signal.aborted, init.signal.reason]).toEqual([true, pastLimit]);
    });

    it('refuses a call with neither a time limit nor a signal, which nothing would end, and sends and reports nothing', async () => {
        const reports = [];
        setLlmCallFinishedListener(call => reports.push(call));
        await expect(askJev(resolveJevConnection({ lorebase_jev_connection_profile_id: 'p-or' }), STATE, QUESTIONS, { timeoutMs: null }))
            .rejects.toBeInstanceOf(TypeError);
        expect(fetch).not.toHaveBeenCalled();
        expect(reports).toEqual([]);
    });
});

describe("the report of Jev's calls", () => {
    const reports = [];
    const connection = () => resolveJevConnection({ lorebase_jev_connection_profile_id: 'p-or' });
    beforeEach(() => {
        reports.length = 0;
        setLlmCallFinishedListener(call => reports.push(call));
    });

    it("names LoreBase, the profile, Jev's model and the prompt tokens Jev counted, and no key ID", async () => {
        await askJev(connection(), STATE, QUESTIONS, OWN_LIMIT);
        expect(reports).toHaveLength(1);
        const [report] = reports;
        expect(report).toEqual({
            feature: 'lorebase', connection: 'profile', profileName: 'Jev on OpenRouter', provider: 'openrouter', model: 'typesafe/jev-1.14',
            durationMs: expect.any(Number), outcome: 'ok',
            usage: { prompt_tokens: 40, completion_tokens: null, total_tokens: null, cached_tokens: null },
        });
        expect(JSON.stringify(report)).not.toContain('or-jev');
    });

    it('says a refused call failed, with no tokens, and one that ran out of time timed out', async () => {
        globalThis.fetch = vi.fn(async () => ({ ok: false, status: 502, statusText: 'Bad Gateway', text: async () => 'refused' }));
        await expect(askJev(connection(), STATE, QUESTIONS, OWN_LIMIT)).rejects.toThrow('HTTP 502');
        globalThis.fetch = vi.fn(async () => { throw new DOMException('The operation timed out.', 'TimeoutError'); });
        await expect(askJev(connection(), STATE, QUESTIONS, OWN_LIMIT)).rejects.toThrow('timed out');
        expect(reports.map(({ outcome, usage }) => ({ outcome, usage }))).toEqual([
            { outcome: 'failed', usage: null },
            { outcome: 'timed-out', usage: null },
        ]);
    });

    it("says a call its caller's signal ended was cancelled", async () => {
        const controller = new AbortController();
        const ended = new Error("LoreBase's pick has ended (time-limit)");
        globalThis.fetch = vi.fn(async (_url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason))));
        const asking = askJev(connection(), STATE, QUESTIONS, { ...OWN_LIMIT, signal: controller.signal });
        controller.abort(ended);
        await expect(asking).rejects.toBe(ended);
        expect(reports.map(({ outcome }) => outcome)).toEqual(['cancelled']);
    });

    it("says a call its step's own limit ended timed out, as a pick's call past the Pick timeout is", async () => {
        const step = new AbortController();
        globalThis.fetch = vi.fn(async (_url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason))));
        const asking = askJev(connection(), STATE, QUESTIONS, { timeoutMs: null, signal: step.signal });
        const pastLimit = new StepTimeLimitError("Jev's rating", 30000);
        step.abort(pastLimit);
        await expect(asking).rejects.toBe(pastLimit);
        expect(reports.map(({ outcome }) => outcome)).toEqual(['timed-out']);
    });

    it('reports no tokens when Jev counted none', async () => {
        globalThis.fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ yes: { e1: 0.2 }, inputTokens: null, usd: null }) }));
        await askJev(connection(), STATE, QUESTIONS, OWN_LIMIT);
        expect(reports[0].usage).toBeNull();
    });
});

describe("Jev's Test connection", () => {
    it('asks one made-up question on the chosen profile, in the time every Test connection gets, and says how Jev rated it', async () => {
        const timeLimit = vi.spyOn(AbortSignal, 'timeout');
        const result = await testJevConnection({ lorebase_jev_connection_profile_id: 'p-or' });
        expect(result).toEqual({ content: 'Jev rated a made-up entry at 0.37, for $0.000014.', cutReason: null });
        const body = JSON.parse(fetch.mock.calls[0][1].body);
        expect(body.state).toContain('harbor lighthouse');
        expect(Object.keys(body.questions)).toEqual(['e1']);
        expect(timeLimit).toHaveBeenCalledWith(60000);
        timeLimit.mockRestore();
    });

    it('fails with the setup problem before any request', async () => {
        await expect(testJevConnection({ lorebase_jev_connection_profile_id: 'p-claude' })).rejects.toThrow('neither an OpenRouter nor a Custom profile');
        expect(fetch).not.toHaveBeenCalled();
    });
});
