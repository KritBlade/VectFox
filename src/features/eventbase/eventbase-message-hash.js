/**
 * Hash of one chat message as EventBase records it: in `source_message_hashes` on every stored event, and in the
 * window fingerprints of a collection's record (eventbase-store.js). Window fingerprints, the extractor's stored source
 * hashes, ghosting, the match of another chat's events to this chat (eventbase-fork-core.js) and a window read again
 * (eventbase-window-replacement-core.js) all compare these values, so every caller hashes through this module.
 *
 * A message's hash is of its name and its words: every HTML comment and every HTML tag, with its attributes, is set
 * aside and runs of white space count as one, so markup another extension rewrites in a message after EventBase read
 * it, as a picture or a background re-rolled, leaves it read; the words between tags, as a <maintext>'s story, still
 * count. Earlier versions of VectFox recorded the hash of a message's whole text, markup and all, so every check of
 * whether a message was read accepts that hash too (sourceMessageHashes).
 */

/** An HTML comment, as <!-- a note -->. */
const COMMENT = /<!--[\s\S]*?-->/g;
/**
 * An HTML tag, opening, closing or self-closing, with its attributes, a quoted value holding ">" included: "<" then a
 * letter, so "<3" or "a < b" are words.
 */
const TAG = /<\/?[A-Za-z][^>"']*(?:(?:"[^"]*"|'[^']*')[^>"']*)*>/g;

/**
 * A message's words: its text without its comments and tags, each run of white space as one space, trimmed.
 * @param {string} text
 * @returns {string}
 */
function wordsOf(text) {
    return String(text ?? '').replace(COMMENT, ' ').replace(TAG, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * The hash EventBase records for a message: the message's own `hash` when it has one, as a summary a message source
 * gives does, otherwise a djb2 hash of `name:words` (wordsOf).
 *
 * @param {{ hash?: number|string, name?: string, mes?: string }} message
 * @returns {number|string}
 */
export function hashSourceMessage(message) {
    if (message?.hash != null) return message.hash;
    return djb2(`${message?.name || ''}:${wordsOf(message?.mes)}`);
}

/**
 * Every hash a record may hold a message under, as strings: its hash (hashSourceMessage) and, for a message without its
 * own `hash`, the hash of its whole text, markup and all, that earlier versions of VectFox recorded, when it differs.
 * A message counts as read when a record holds either.
 *
 * @param {{ hash?: number|string, name?: string, mes?: string }} message
 * @returns {string[]}
 */
export function sourceMessageHashes(message) {
    const hash = String(hashSourceMessage(message));
    if (message?.hash != null) return [hash];
    const wholeTextHash = String(djb2(`${message?.name || ''}:${String(message?.mes ?? '').trim()}`));
    return wholeTextHash === hash ? [hash] : [hash, wholeTextHash];
}

/**
 * A message's hashes as strings: the list sourceMessageHashes gives, or the one hash a caller holds for it.
 * @param {number|string|Array<number|string>} messageHashes
 * @returns {string[]}
 */
export function asMessageHashes(messageHashes) {
    return Array.isArray(messageHashes) ? messageHashes.map(String) : [String(messageHashes)];
}

/**
 * Whether a message, by its hashes (asMessageHashes), is known: any of them is.
 * @param {number|string|Array<number|string>} messageHashes
 * @param {(hash: string) => boolean} isHashKnown
 * @returns {boolean}
 */
export function isMessageKnown(messageHashes, isHashKnown) {
    return asMessageHashes(messageHashes).some(isHashKnown);
}

function djb2(str) {
    let h = 5381;
    for (let i = 0; i < str.length; i++) {
        h = ((h << 5) + h) ^ str.charCodeAt(i);
        h >>>= 0;
    }
    return h;
}
