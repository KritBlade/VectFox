/**
 * Similharity's own Qdrant collections, which hold no vectors: LoreBase's keys (lorebase-keys.js) and the change log
 * (qdrant-changes.js). Each is made, with the payload indexes it lacks, by the first request that needs it on a Qdrant
 * address, and the next requests there check nothing. A user may delete one in Qdrant while SillyTavern runs, or point
 * VectFox at a new Qdrant on the same address: a request that then finds the collection gone makes it again, empty,
 * and is sent once more.
 */

/** Whether a Qdrant request failed because its collection is not there. */
export function isMissingCollection(error) {
    return /\bfailed: 404\b/.test(error?.message ?? '');
}

/** Whether a Qdrant request failed because what it makes is there already. */
function isAlreadyMade(error) {
    return Boolean(error?.message?.includes('already exists') || error?.message?.includes('409'));
}

/**
 * One of Similharity's own collections on the backend's Qdrant.
 * @param {object} backend - The Qdrant backend (qdrant-backend.js)
 * @param {string} name - The collection's name
 * @param {ReadonlyArray<[string, string|object]>} indexes - Each payload index as [field, field_schema], in the order
 *   they are made
 * @returns {{ensure: () => Promise<void>, request: (method: string, operation: string, body?: object|null,
 *   options?: object) => Promise<any>}} ensure: makes the collection and the indexes it lacks, once per Qdrant address;
 *   request: sends a request on the collection, `operation` the endpoint after `/collections/<name>`, the options as
 *   the backend's request takes them
 */
export function createOwnCollection(backend, name, indexes) {
    /** The Qdrant addresses where this process has made or found the collection with its indexes. */
    const readyAddresses = new Set();

    async function ensure() {
        if (readyAddresses.has(backend.baseUrl)) return;
        let payloadSchema = null;
        try {
            const info = await backend._request('GET', `/collections/${name}`);
            payloadSchema = info?.result?.payload_schema ?? {};
        } catch (error) {
            if (!isMissingCollection(error)) throw error;
        }
        if (payloadSchema === null) {
            try {
                await backend._request('PUT', `/collections/${name}`, { vectors: {} });
            } catch (error) {
                // EXPECTED: another request made it between the read and this one.
                if (!isAlreadyMade(error)) throw error;
            }
            payloadSchema = {};
        }
        for (const [field, schema] of indexes) {
            if (backend._isIndexAsConfigured(payloadSchema[field], schema)) continue;
            try {
                await backend._request('PUT', `/collections/${name}/index?wait=true`, { field_name: field, field_schema: schema });
            } catch (error) {
                // EXPECTED: another request made the index meanwhile.
                if (!isAlreadyMade(error)) throw error;
            }
        }
        readyAddresses.add(backend.baseUrl);
    }

    async function request(method, operation, body = null, options = {}) {
        await ensure();
        const endpoint = `/collections/${name}${operation}`;
        try {
            return await backend._request(method, endpoint, body, options);
        } catch (error) {
            if (!isMissingCollection(error)) throw error;
            readyAddresses.delete(backend.baseUrl);
            console.warn(`[Qdrant] ${name} is gone from Qdrant, so it is made again, empty, and ${method} ${endpoint} is sent once more`);
            await ensure();
            return await backend._request(method, endpoint, body, options);
        }
    }

    return { ensure, request };
}
