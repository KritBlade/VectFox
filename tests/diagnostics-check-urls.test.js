/**
 * Diagnostics' checks print a URL the user stored without its user, password or query values
 * (src/features/diagnostics/infrastructure-checks.js, through redactUrl in src/shared/server-error-text.js), as the
 * report's own URL lines do: a provider can take its key in either, and a user pastes the report into an issue.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/sillytavern/requests.js', () => ({ getRequestHeaders: () => ({}) }));
vi.mock('../src/sillytavern/secrets.js', () => ({ secret_state: {} }));
vi.mock('../src/sillytavern/log.js', () => ({
    log: { warn: vi.fn(), error: vi.fn(), lifecycle: vi.fn(), verbose: vi.fn(), trace: vi.fn() },
}));
vi.mock('../src/features/embedding/index.js', () => ({
    embeddingProfileKind: vi.fn(() => null),
    embeddingSetupProblem: vi.fn(() => null),
    isValidProvider: vi.fn(() => true),
    getProviderConfig: vi.fn(() => ({ name: 'vLLM' })),
    getModelFromSettings: vi.fn(),
    getSecretKey: vi.fn(),
    requiresApiKey: vi.fn(() => false),
    requiresUrl: vi.fn(() => true),
    resolveEmbeddingProfile: vi.fn(() => null),
    resolveProviderApiUrl: vi.fn(),
}));

const { resolveProviderApiUrl } = await import('../src/features/embedding/index.js');
const { checkApiUrls, checkQdrantBackend } = await import('../src/features/diagnostics/infrastructure-checks.js');

const STORED_URL = 'https://wren:made-up-pass@harbor.example.test:8000/v1?api_key=made-up-key';
const SHOWN_URL = 'https://[key removed]@harbor.example.test:8000/v1?api_key=[removed]';

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', vi.fn(async (url) => {
        if (url === '/api/plugins/similharity/backend/health/qdrant') return { ok: true, status: 200, json: async () => ({ healthy: true }) };
        return { ok: true, status: 200, json: async () => ({}) };
    }));
});

describe('the API URL check', () => {
    it('passes, naming the embedding URL without its user, password or query values', () => {
        resolveProviderApiUrl.mockReturnValue(STORED_URL);
        expect(checkApiUrls({ embedding_provider: 'vllm' })).toEqual({ name: 'API URL', status: 'pass', message: SHOWN_URL });
    });

    it('names a URL that holds no credentials as it is', () => {
        resolveProviderApiUrl.mockReturnValue('http://127.0.0.1:8000/v1');
        expect(checkApiUrls({ embedding_provider: 'vllm' }).message).toBe('http://127.0.0.1:8000/v1');
    });
});

describe('the Qdrant check', () => {
    it('passes on Qdrant Cloud, naming its URL without its user, password or query values', async () => {
        const result = await checkQdrantBackend({ vector_backend: 'qdrant', qdrant_use_cloud: true, qdrant_url: STORED_URL });
        expect(result).toMatchObject({ name: 'Qdrant (Cloud)', status: 'pass', message: `Connected to ${SHOWN_URL}` });
    });

    it('passes on a local Qdrant, naming its host and port', async () => {
        const result = await checkQdrantBackend({ vector_backend: 'qdrant', qdrant_use_cloud: false, qdrant_host: '127.0.0.1', qdrant_port: 6333 });
        expect(result).toMatchObject({ name: 'Qdrant (Local)', status: 'pass', message: 'Connected to 127.0.0.1:6333' });
    });
});
