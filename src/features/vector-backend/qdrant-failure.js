/**
 * A failure Qdrant itself reported, read from a failed Similharity reply and told to the user.
 *
 * Similharity words every failed Qdrant request "Qdrant <method> <endpoint> failed: <status> <Qdrant's words>", or
 * "Qdrant <method> <endpoint> failed: no answer from Qdrant at <URL> ..." when Qdrant gave none. Three of these mean
 * Qdrant itself is not working, and each has a toast of its own, once per collection or address:
 * - Its stored data is damaged: Qdrant cannot decompress a value it stored. lz4 names it OffsetZero, OutputTooSmall
 *   and the like, and Qdrant 1.20 and later say "Failed to decompress LZ4 value". Qdrant's storage in a Windows folder
 *   mounted into Docker or WSL, on a network share, or a power loss leaves such values zeroed. VectFox cannot repair
 *   it: the user moves Qdrant's storage and vectorizes the collection again.
 * - It gives no answer: it is not running, or not where VectFox's Qdrant settings point.
 * - It fails inside: any other answer of 500 or more.
 * Any other answer is Qdrant refusing the request, so the caller handles it.
 */

const QDRANT_REQUEST_FAILURE = /Qdrant (?:GET|POST|PUT|PATCH|DELETE) (\S+) failed: (?:no answer from Qdrant at (\S+) ?([^\n]*)|(\d{3}) ([\s\S]*))/;
const DAMAGED_STORED_VALUE = /Failed to decompress LZ4 value: ([^\n"]+)|`Err` value: (OffsetZero|OffsetOutOfBounds|OutputTooSmall(?: \{[^}]*\})?|LiteralOutOfBounds|ExpectedAnotherByte)/;
const COLLECTION_IN_ENDPOINT = /^\/collections\/([^/?\s]+)/;

const toldFailures = new Set();

/**
 * The text a failed reply says: Similharity's `error`, or the reply as it is.
 * @param {string} reply
 * @returns {string}
 */
function failureTextOf(reply) {
    const text = String(reply ?? '');
    if (!text.startsWith('{')) return text;
    try {
        const parsed = JSON.parse(text);
        const error = parsed?.error?.message ?? parsed?.error;
        return typeof error === 'string' ? error : text;
    } catch {
        // EXPECTED: a reply cut off or not JSON is read as it is.
        return text;
    }
}

/**
 * Which failure of Qdrant itself a failed reply reports.
 * @param {string} reply - A failed reply's body, as readErrorBody reads it
 * @returns {{kind: 'damaged-storage'|'no-answer'|'qdrant-error', collection: string|null, address?: string,
 *   status?: number, detail: string}|null} Null when the reply is not Qdrant failing
 */
function qdrantFailureOf(reply) {
    const text = failureTextOf(reply);
    const failure = QDRANT_REQUEST_FAILURE.exec(text);
    if (!failure) return null;
    const [, endpoint, address, why, status, words] = failure;
    const collection = COLLECTION_IN_ENDPOINT.exec(endpoint)?.[1] ?? null;
    if (address) return { kind: 'no-answer', collection, address, detail: why.trim() };
    const damage = DAMAGED_STORED_VALUE.exec(words);
    if (damage) return { kind: 'damaged-storage', collection, status: Number(status), detail: (damage[1] ?? damage[2]).trim() };
    if (Number(status) >= 500) return { kind: 'qdrant-error', collection, status: Number(status), detail: words.replace(/\s+/g, ' ').trim() };
    return null;
}

/**
 * Tell the user, once per collection or address, that Qdrant itself failed, when a failed reply says so
 * (qdrantFailureOf). Every failed reply VectFox reads comes here (readErrorBody's listener, set in src/index.js), and
 * so does a Qdrant failure Similharity reports inside a reply that went through, as discovery's `qdrantError`.
 *
 * @param {string} reply - A failed reply's body, or Similharity's words for a failure
 * @returns {object|null} The failure told, or null when the reply is not Qdrant failing
 */
export function noticeQdrantFailure(reply) {
    const failure = qdrantFailureOf(reply);
    if (!failure) return null;
    const where = failure.collection ? `the Qdrant collection "${failure.collection}"` : 'Qdrant';
    const key = failure.kind === 'no-answer'
        ? `${failure.kind}|${failure.address}`
        : `${failure.kind}|${failure.collection}|${failure.kind === 'qdrant-error' ? `${failure.status}|${failure.detail}` : ''}`;
    if (toldFailures.has(key)) return failure;
    toldFailures.add(key);

    const sticky = { timeOut: 0, extendedTimeOut: 0 };
    // toastr is SillyTavern's page global, absent where no page is loaded.
    if (failure.kind === 'damaged-storage') {
        globalThis.toastr?.error(
            `Qdrant cannot read part of what it stored for ${where} (Qdrant said: ${failure.detail}), so searching or `
            + 'listing it fails. The damage is on Qdrant\'s disk, and VectFox cannot repair it. It happens when Qdrant '
            + 'keeps its data in a Windows folder mounted into Docker or WSL, on a network share, or after a power '
            + 'loss. Move Qdrant\'s data into a Docker volume, as "Qdrant on your own computer" in VectFox\'s guide '
            + 'shows, then vectorize this collection again.',
            'VectFox — Qdrant\'s stored data is damaged',
            sticky,
        );
    } else if (failure.kind === 'no-answer') {
        globalThis.toastr?.error(
            `Similharity got no answer from Qdrant at ${failure.address}${failure.detail ? ` ${failure.detail}` : ''}. `
            + 'Check that Qdrant is running, and that VectFox\'s Qdrant settings on the Core page point at it.',
            'VectFox — can\'t reach Qdrant',
            sticky,
        );
    } else {
        globalThis.toastr?.error(
            `Qdrant answered ${failure.status} for ${where}: an error inside Qdrant, not in VectFox, so Qdrant's own `
            + `log says more. Qdrant said: ${failure.detail.slice(0, 300)}`,
            'VectFox — Qdrant failed',
            { timeOut: 15000, extendedTimeOut: 5000 },
        );
    }
    return failure;
}
