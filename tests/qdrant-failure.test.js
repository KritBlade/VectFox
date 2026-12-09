/**
 * A failure Qdrant itself reported, told to the user (src/features/vector-backend/qdrant-failure.js), and the failed
 * replies that reach it (readErrorBody's listener, src/shared/server-error-text.js).
 *
 * Similharity words every failed Qdrant request "Qdrant <method> <endpoint> failed: ...". Stored data Qdrant cannot
 * decompress gets a sticky toast saying to move Qdrant's storage into a Docker volume, once per collection; no answer
 * from Qdrant gets a sticky toast naming where Similharity looked, once per address; any other answer of 500 or more
 * gets a toast saying Qdrant failed. A refusal (4xx) and a failure that is not Qdrant's get none.
 *
 * The damaged replies are Similharity's routes' own, from a stored payload with zeroed bytes (checked 2026-12-09):
 * Qdrant 1.18.2 crashing on it, and Qdrant 1.20.3's error for it. Each test names a collection or address of its own,
 * as each is told once per session.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noticeQdrantFailure } from '../src/features/vector-backend/qdrant-failure.js';
import { readErrorBody, setFailedReplyListener } from '../src/shared/server-error-text.js';

/** A failed route's reply, as Similharity sends it. */
const routeReply = message => JSON.stringify({ error: message });
const CRASH_ON_DAMAGED_PAYLOAD = 'Service internal error: 1 of 1 read operations failed:\n Service internal error: task 113 panicked with message "called `Result::unwrap()` on an `Err` value: OffsetZero"';

let toastr;
beforeEach(() => {
    toastr = { error: vi.fn() };
    vi.stubGlobal('toastr', toastr);
});
afterEach(() => {
    vi.unstubAllGlobals();
    setFailedReplyListener(null);
});

describe('stored data Qdrant cannot read', () => {
    it('Qdrant 1.18 crashing on a damaged payload gets the sticky storage toast, naming the collection', () => {
        const failure = noticeQdrantFailure(routeReply(`Qdrant POST /collections/vf_eventbase_qdrant_a/points/scroll failed: 500 ${CRASH_ON_DAMAGED_PAYLOAD}`));

        expect(failure).toMatchObject({ kind: 'damaged-storage', collection: 'vf_eventbase_qdrant_a', detail: 'OffsetZero' });
        expect(toastr.error).toHaveBeenCalledTimes(1);
        const [message, title, options] = toastr.error.mock.calls[0];
        expect(title).toBe('VectFox — Qdrant\'s stored data is damaged');
        expect(message).toContain('the Qdrant collection "vf_eventbase_qdrant_a" (Qdrant said: OffsetZero)');
        expect(message).toContain('a Windows folder mounted into Docker or WSL');
        expect(message).toContain('Move Qdrant\'s data into a Docker volume');
        expect(options).toEqual({ timeOut: 0, extendedTimeOut: 0 });
    });

    it('the other lz4 failures and Qdrant 1.20\'s words for them count too', () => {
        const replies = {
            vf_b: 'Service internal error: task 7266 panicked with message "called `Result::unwrap()` on an `Err` value: OutputTooSmall { expected: 4, actual: 0 }"',
            vf_c: 'Service internal error: 1 of 1 read operations failed: Service internal error: Failed to decode value: Failed to decompress LZ4 value: 0 is not a valid match offset',
        };
        for (const [collection, words] of Object.entries(replies)) {
            expect(noticeQdrantFailure(routeReply(`Qdrant POST /collections/${collection}/points/query failed: 500 ${words}`)).kind, collection).toBe('damaged-storage');
        }
        expect(toastr.error.mock.calls.map(([message]) => /Qdrant said: ([^)]+\})?[^)]*\)/.exec(message)[0])).toEqual([
            'Qdrant said: OutputTooSmall { expected: 4, actual: 0 })',
            'Qdrant said: 0 is not a valid match offset)',
        ]);
    });

    it('is told once per collection, however many reads fail on it', () => {
        const reply = endpoint => routeReply(`Qdrant POST /collections/vf_d/${endpoint} failed: 500 ${CRASH_ON_DAMAGED_PAYLOAD}`);
        noticeQdrantFailure(reply('points/scroll'));
        noticeQdrantFailure(reply('points/query'));
        noticeQdrantFailure(routeReply(`Qdrant POST /collections/vf_e/points/query failed: 500 ${CRASH_ON_DAMAGED_PAYLOAD}`));
        expect(toastr.error).toHaveBeenCalledTimes(2);
    });
});

describe('Qdrant giving no answer', () => {
    it('gets the sticky toast naming where Similharity looked, and why, once per address', () => {
        const reply = routeReply('Qdrant GET /collections failed: no answer from Qdrant at http://192.0.2.7:6333 (fetch failed: ECONNREFUSED)');
        expect(noticeQdrantFailure(reply)).toMatchObject({ kind: 'no-answer', address: 'http://192.0.2.7:6333', detail: '(fetch failed: ECONNREFUSED)' });
        noticeQdrantFailure(routeReply('Qdrant POST /collections/vf_f/points/search failed: no answer from Qdrant at http://192.0.2.7:6333 within 60 s'));

        expect(toastr.error).toHaveBeenCalledTimes(1);
        const [message, title, options] = toastr.error.mock.calls[0];
        expect(title).toBe('VectFox — can\'t reach Qdrant');
        expect(message).toBe('Similharity got no answer from Qdrant at http://192.0.2.7:6333 (fetch failed: ECONNREFUSED). '
            + 'Check that Qdrant is running, and that VectFox\'s Qdrant settings on the Core page point at it.');
        expect(options).toEqual({ timeOut: 0, extendedTimeOut: 0 });
    });
});

describe('any other failure inside Qdrant', () => {
    it('an answer of 500 or more gets the toast saying Qdrant failed, with its words', () => {
        const failure = noticeQdrantFailure(routeReply('Qdrant POST /collections/vf_g/points/search failed: 503 Service Unavailable'));

        expect(failure).toMatchObject({ kind: 'qdrant-error', status: 503 });
        const [message, title, options] = toastr.error.mock.calls[0];
        expect(title).toBe('VectFox — Qdrant failed');
        expect(message).toBe('Qdrant answered 503 for the Qdrant collection "vf_g": an error inside Qdrant, not in VectFox, '
            + 'so Qdrant\'s own log says more. Qdrant said: Service Unavailable');
        expect(options).toEqual({ timeOut: 15000, extendedTimeOut: 5000 });
    });
});

describe('replies that are not Qdrant failing', () => {
    it('get no toast: a refusal, a missing collection, and failures that are not Qdrant\'s', () => {
        for (const reply of [
            routeReply('Qdrant POST /collections/vf_h/points/query failed: 400 Wrong input: Not existing vector name error: text_sparse'),
            routeReply('Qdrant POST /collections/vf_h/points/search failed: 404 Not found: Collection `vf_h` doesn\'t exist!'),
            routeReply('fetch failed (cause: connect ECONNREFUSED 127.0.0.1:8080) [ECONNREFUSED]'),
            '{"error":{"message":"Incorrect API key provided: [key removed]"}}',
            'Internal Server Error',
            '',
        ]) {
            expect(noticeQdrantFailure(reply), reply).toBeNull();
        }
        expect(toastr.error).not.toHaveBeenCalled();
    });
});

describe('readErrorBody', () => {
    it('hands every failed reply it reads to the listener, as it returns it', async () => {
        const listener = vi.fn();
        setFailedReplyListener(listener);
        const body = routeReply(`Qdrant POST /collections/vf_i/points/scroll failed: 500 ${CRASH_ON_DAMAGED_PAYLOAD}`);

        expect(await readErrorBody(new Response(body, { status: 500 }))).toBe(body);
        expect(listener).toHaveBeenCalledWith(body);
    });

    it('with the Qdrant notice listening, a damaged collection read anywhere is told', async () => {
        setFailedReplyListener(noticeQdrantFailure);
        await readErrorBody(new Response(routeReply(`Qdrant POST /collections/vf_j/points/scroll failed: 500 ${CRASH_ON_DAMAGED_PAYLOAD}`), { status: 500 }));
        expect(toastr.error).toHaveBeenCalledWith(expect.stringContaining('"vf_j"'), 'VectFox — Qdrant\'s stored data is damaged', expect.anything());
    });
});
