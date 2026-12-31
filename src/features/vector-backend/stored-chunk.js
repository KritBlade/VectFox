/**
 * What a backend stores for a chunk: its payload, and on Qdrant its text with its keywords appended as
 * " [KEYWORDS: harbor key]", so the sparse (BM25) vector built from that text, and a vector the plugin embeds from it,
 * carry the keywords. The live insert, the import with vectors and the Chunk Visualizer share these, so the suffix has
 * one format and a chunk stored again keeps its fields.
 */

const KEYWORD_SUFFIX_START = ' [KEYWORDS: ';
const KEYWORD_SUFFIX_END = ']';

/**
 * Each keyword's text, whether it is stored as a word (EventBase) or as an object with a `text` field (older chunks).
 *
 * @param {unknown} keywords
 * @returns {string[]}
 */
export function keywordTexts(keywords) {
    return (Array.isArray(keywords) ? keywords : [])
        .map(keyword => (typeof keyword === 'string' ? keyword : keyword?.text))
        .filter(text => typeof text === 'string' && text.trim() !== '');
}

/**
 * A chunk's text without the keyword suffix Qdrant storage appended to it: from the last place one starts to the end of
 * the text, as a keyword can hold brackets of its own ("[Harbor Seal]").
 *
 * @param {string} text
 * @returns {string}
 */
export function textWithoutKeywordSuffix(text) {
    const stored = String(text ?? '');
    const suffixStart = stored.lastIndexOf(KEYWORD_SUFFIX_START);
    return suffixStart >= 0 && stored.endsWith(KEYWORD_SUFFIX_END) ? stored.slice(0, suffixStart) : stored;
}

/**
 * A chunk's text with its keywords appended, replacing a suffix the text already carries, or the bare text when it has
 * no keywords.
 *
 * @param {string} text
 * @param {unknown} keywords
 * @returns {string}
 */
export function textWithKeywordSuffix(text, keywords) {
    const bare = textWithoutKeywordSuffix(text);
    const words = keywordTexts(keywords);
    return words.length > 0 ? bare + KEYWORD_SUFFIX_START + words.join(' ') + KEYWORD_SUFFIX_END : bare;
}

/**
 * The payload a backend stores with a chunk: its metadata, with the fields VectFox keeps on every chunk (keywords and
 * importance) taken from the item, or from its metadata when the item does not carry them, as when the Chunk Visualizer
 * stores a chunk again or an import brings one in.
 *
 * @param {{keywords?: unknown[], importance?: number, metadata?: object}} item
 * @returns {object}
 */
export function chunkPayload(item) {
    const metadata = item.metadata || {};
    return {
        ...metadata,
        keywords: item.keywords ?? metadata.keywords ?? [],
        importance: item.importance ?? metadata.importance,
    };
}
