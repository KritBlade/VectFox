/**
 * Text VectFox logs and shows, free of credentials (src/shared/server-error-text.js): a server's answer to a failed
 * request with anything shaped like an API key removed, a masked key included, and ordinary error text left as it is;
 * and a URL the user stored with its user, password and query values removed.
 */

import { describe, expect, it } from 'vitest';
import { readErrorBody, redactKeyMaterial, redactUrl } from '../src/shared/server-error-text.js';

// A made-up key, masked the way OpenAI's 401 quotes the key it refused.
const MASKED_ECHO = '{"error":{"message":"Incorrect API key provided: sk-proj-********************************Ab1C. You can find your API key at https://platform.openai.com/account/api-keys."}}';

describe('redactKeyMaterial', () => {
    it('removes a masked key a provider quotes, leaving the rest of its words', () => {
        const text = redactKeyMaterial(MASKED_ECHO);
        expect(text).not.toMatch(/sk-proj|Ab1C|\*{3}/);
        expect(text).toContain('Incorrect API key provided: [key removed]');
    });

    it('removes whole keys of each vendor shape, and Bearer tokens', () => {
        const madeUp = 'sk-or-v1-' + 'a1b2c3d4'.repeat(8);
        for (const text of [madeUp, `key ${madeUp} refused`, 'Bearer abc.def-123456', 'sk-ant-api03-' + 'Z'.repeat(20), 'gsk_' + 'Q'.repeat(30), 'xai-' + 'K'.repeat(30), 'AIza' + 'p'.repeat(35), '*******abc', 'nvapi-' + 'w'.repeat(20)]) {
            const redacted = redactKeyMaterial(text);
            expect(redacted, text).toContain('[key removed]');
            expect(redacted).not.toContain(madeUp);
        }
    });

    it('leaves ordinary error text alone', () => {
        for (const text of [
            'No endpoints found for baai/bge-m3',
            'Qwen/Qwen3-Embedding-8B not found',
            'Wrong input: Vector dimension error: expected dim: 1024, got 384',
            'fetch failed (cause: connect ECONNREFUSED 127.0.0.1:6333) [ECONNREFUSED]',
            'Custom embedding: 401 Unauthorized (the server refused the API key)',
            'see https://example.test/v1/embeddings or mail ops@example.test',
        ]) {
            expect(redactKeyMaterial(text)).toBe(text);
        }
    });

    it('removes a header value Node quotes when it refuses it, a line break inside included', () => {
        expect(redactKeyMaterial('Headers.append: "Bearer made-up-first\nmade-up-rest" is an invalid header value.'))
            .toBe('Headers.append: "[key removed]" is an invalid header value.');
    });

    it('removes the user and password written into a URL, and keeps the host', () => {
        expect(redactKeyMaterial('Request cannot be constructed from a URL that includes credentials: https://ops:made-up-pass@vllm.example.test/v1'))
            .toBe('Request cannot be constructed from a URL that includes credentials: https://[key removed]@vllm.example.test/v1');
    });

    it('reads a long reply with no key in it in linear time', () => {
        const started = performance.now();
        redactKeyMaterial(`${'A'.repeat(50_000)} "${'b'.repeat(50_000)} ${'//c'.repeat(20_000)}`);
        expect(performance.now() - started).toBeLessThan(1000);
    });
});

describe('redactUrl', () => {
    it('removes the user and password and every query value, keeping the host, port and path', () => {
        expect(redactUrl('https://wren:made-up-pass@vllm.example.test:8000/v1?api_key=made-up-key&model=bge'))
            .toBe('https://[key removed]@vllm.example.test:8000/v1?api_key=[removed]&model=[removed]');
    });

    it('leaves a URL that holds no credentials as it is, and gives nothing for no URL', () => {
        for (const url of ['http://127.0.0.1:8000/v1', 'https://qdrant.example.test:6333', '10.0.0.5:6333']) expect(redactUrl(url)).toBe(url);
        expect(redactUrl(undefined)).toBe('');
    });
});

describe('readErrorBody', () => {
    it('reads a failed reply with any key removed', async () => {
        expect(await readErrorBody(new Response(MASKED_ECHO, { status: 401 }))).not.toMatch(/sk-proj|Ab1C/);
    });

    it('gives the fallback for a body that cannot be read', async () => {
        const response = new Response('used once', { status: 500 });
        await response.text();
        expect(await readErrorBody(response, 'No response body')).toBe('No response body');
        expect(await readErrorBody(response)).toBe('');
    });
});
