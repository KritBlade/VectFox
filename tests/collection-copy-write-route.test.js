/**
 * An import's or a fork's copy (insertChunksWithVectors) writes through the backend's own insert, the route every
 * write to that backend takes, so it is stored as a live write is stored and fails only where every write fails.
 *
 * The case it was built for: on the Standard backend with vLLM, an import of a chat's events was sent to SillyTavern's
 * own route with no vLLM URL, which answered "Invalid URL: undefined/v1/embeddings". Through the Standard backend's
 * insert, with Similharity the copy goes there with its vectors and payload, so vLLM is never asked; when the backend
 * started without Similharity, it goes to SillyTavern's route with vLLM's URL, as every Standard write does.
 *
 * Runs the real import insert, the real backend registry and the real Standard backend. SillyTavern's modules and
 * fetch are stubbed.
 */

import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/sillytavern/requests.js', () => ({ getRequestHeaders: () => ({ 'Content-Type': 'application/json' }) }));
vi.mock('../src/sillytavern/log.js', () => ({ log: new Proxy({}, { get: () => () => {} }) }));
vi.mock('../src/sillytavern/installed-extensions.js', () => ({ extensionNames: [] }));
vi.mock('../src/sillytavern/settings.js', () => ({ extension_settings: { vectfox: {} }, saveSettingsDebounced: vi.fn(), saveSettings: vi.fn() }));
vi.mock('../src/sillytavern/chat.js', () => ({ getContext: () => ({}), getCurrentChatId: () => 'chat-1', chat_metadata: {} }));
vi.mock('../src/sillytavern/secrets.js', () => ({ SECRET_KEYS: {}, secret_state: {} }));
vi.mock('../src/sillytavern/connection-settings.js', () => ({
    textgen_types: { OLLAMA: 'ollama', VLLM: 'vllm', LLAMACPP: 'llamacpp', KOBOLDCPP: 'koboldcpp' },
    textgenerationwebui_settings: { server_urls: {} },
    oai_settings: {},
}));
// SillyTavern modules the collection import's graph reaches; nothing these tests run uses them.
vi.mock('../../../../utils.js', () => ({}));
vi.mock('../../../../popup.js', () => ({}));
vi.mock('../../../../world-info.js', () => ({}));

const { insertChunksWithVectors } = await import('../src/features/collections/collection-export.js');
const { getBackend } = await import('../src/features/vector-backend/index.js');
const { resetPluginAvailableCache } = await import('../src/shared/similharity-plugin.js');

const MANIFEST = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
const ok = body => ({ ok: true, status: 200, statusText: 'OK', json: async () => body, text: async () => JSON.stringify(body) });

const VLLM_ON_STANDARD = {
    vector_backend: 'standard',
    embedding_provider: 'vllm',
    embedding_vllm_model: 'lantern-embed',
    embedding_vllm_url_override: true,
    embedding_vllm_url: 'http://lantern-vllm:8000',
};
const BRANCH_COLLECTION = 'vf_eventbase_standard_heron_tamsin_bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
const eventCopy = position => ({
    hash: 52000 + position,
    index: position,
    text: `Keeper Orrin trims the lamp, night ${position}.`,
    vector: [0.1, 0.2, position],
    metadata: { eventbase: true, source_message_hashes: [`${position}1`, `${position}2`], source_window_end: position + 1, importance: 6 },
});

const writes = () => fetch.mock.calls
    .filter(([url]) => String(url).endsWith('/insert'))
    .map(([url, init]) => ({ url, body: JSON.parse(init.body) }));

beforeEach(() => {
    resetPluginAvailableCache();
    vi.stubGlobal('fetch', vi.fn(async (url) => {
        if (String(url).includes('manifest.json')) return ok(MANIFEST);
        if (url === '/api/plugins/similharity/health') return ok({ status: 'ok', version: MANIFEST.similharity_minimum_version });
        return ok({ success: true });
    }));
});

describe('a copy written into the Standard backend on vLLM', () => {
    it('goes through Similharity with its vectors and payload, so vLLM is never asked', async () => {
        await insertChunksWithVectors(BRANCH_COLLECTION, [eventCopy(1)], VLLM_ON_STANDARD);

        expect(writes().map(write => write.url)).toEqual(['/api/plugins/similharity/chunks/insert']);
        const [{ body }] = writes();
        expect(body).toMatchObject({ backend: 'vectra', collectionId: BRANCH_COLLECTION, source: 'vllm', model: 'lantern-embed', apiUrl: 'http://lantern-vllm:8000' });
        expect(body.items[0]).toMatchObject({
            hash: 52001,
            vector: [0.1, 0.2, 1],
            metadata: { eventbase: true, source_message_hashes: ['11', '12'], source_window_end: 2, importance: 6 },
        });
    });

    it("sends vLLM's URL with it, as every Standard write does, when the backend started without Similharity", async () => {
        const backend = await getBackend(VLLM_ON_STANDARD);
        backend.pluginAvailable = false;
        try {
            await insertChunksWithVectors(BRANCH_COLLECTION, [eventCopy(1)], VLLM_ON_STANDARD);
        } finally {
            backend.pluginAvailable = true;
        }

        expect(writes().map(write => write.url)).toEqual(['/api/vector/insert']);
        expect(writes()[0].body).toMatchObject({
            collectionId: BRANCH_COLLECTION,
            source: 'vllm',
            apiUrl: 'http://lantern-vllm:8000',
            embeddings: { 'Keeper Orrin trims the lamp, night 1.': [0.1, 0.2, 1] },
        });
    });

    it('writes 100 a request, and counts each written batch on the progress panel', async () => {
        const progress = [];

        await insertChunksWithVectors(BRANCH_COLLECTION, Array.from({ length: 250 }, (_, position) => eventCopy(position)), VLLM_ON_STANDARD,
            (written, total) => progress.push([written, total]));

        expect(writes().map(write => write.body.items.length)).toEqual([100, 100, 50]);
        expect(progress).toEqual([[100, 250], [200, 250], [250, 250]]);
    });
});
