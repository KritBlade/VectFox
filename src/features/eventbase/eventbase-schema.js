/**
 * ============================================================================
 * EVENTBASE SCHEMA
 * ============================================================================
 * Canonical schema constants, validator, and embed-text builder for EventBase.
 * All extraction, storage, and retrieval depend on this single module.
 *
 * The LLM extraction prompt itself lives in src/features/eventbase/prompts-i18n.js
 * (`getEventBaseExtractionPrompt(mode)`), which has per-language variants
 * driven by the CJK Tokenizer Mode setting. buildExtractionPrompt() below
 * just selects the right variant and substitutes {{text}} / {{maxCount}} /
 * {{storyLanguageNotice}}.
 * ============================================================================
 */
import { getEventBaseExtractionPrompt } from './prompts-i18n.js';
import { normalizeStringList } from '../../shared/string-list.js';

/**
 * Controlled vocabulary for event_type field.
 * LLM is instructed to map any event to one of these; 'other' is the fallback.
 * @type {readonly string[]}
 */
export const EVENT_TYPES = Object.freeze([
    'main_quest_update',
    'side_quest_update',
    'combat',
    'travel',
    'discovery',
    'dialogue_significant',
    'relationship_change',
    'character_introduction',
    'character_state_change',
    'item_acquired',
    'item_lost',
    'faction_change',
    'location_change',
    'revelation',
    'promise_or_oath',
    'betrayal',
    'death',
    'other',
]);

// Schema 1.2 adds the optional `scene_time` (verbatim in-story date/time); 1.3
// adds `real_world_date`, the message's send_date stamped at ingestion as the
// final date fallback (metadata, not an LLM field); 1.4 adds `sub_tags`, the
// marks on a name (SUB_TAG_MARKS), and drops `factions`: a named group is a
// concept, and a nation a location. Events stored under an older version lack
// the newer fields, and one stored before 1.4 can still hold `factions`, which
// nothing reads, and its `concepts` are themes, such as trust, not the story's
// own terms. StoryArc's Concepts leaves those out by comparing the version as a
// number (ENTITY_CATEGORIES), so a newer version must be a larger number: 2.0
// comes after 1.9, never 1.10. No stored event is re-extracted for a newer one.
export const EVENTBASE_SCHEMA_VERSION = 1.4;

/**
 * The marks an event's `sub_tags` can put on a name, each with the tag that holds the names it marks. The extraction
 * prompt asks for "title", on a person the story knows only by a title of rank (the Tide Queen), whom StoryArc's
 * people leave out (ENTITY_CATEGORIES). "faction" marks a location that is a faction.
 * @type {Readonly<Record<string, {tag: string}>>}
 */
export const SUB_TAG_MARKS = Object.freeze({
    title: Object.freeze({ tag: 'characters' }),
    faction: Object.freeze({ tag: 'locations' }),
});

/**
 * Stride used to pack (window_start, event_order) into a single sortable
 * integer `timeline_sort_key` = window_start * STRIDE + event_order.
 *
 * MUST be strictly greater than the max number of events any single window can
 * produce, so one window's event range never bleeds into the next window's
 * start. It is a per-window cap, NOT a total-events cap — 10000 events in one
 * window is far beyond any real extraction (a window is a handful of messages),
 * while total chat length is unbounded and irrelevant here.
 *
 * Shared by the extractor (packs the key) and the database-browser sort
 * (fallback key for older chunks that predate this field) — keep it here as the
 * one source of truth so the two sides can never drift.
 */
export const TIMELINE_SORT_KEY_WINDOW_STRIDE = 10000;

/**
 * Pack a window-start message id and an intra-window event order into the
 * single monotonic `timeline_sort_key` used to order events across the whole
 * chat timeline (browser sort today, Qdrant order_by in future). Non-numeric
 * inputs coalesce to 0 so the result is always a finite integer.
 * @param {number} windowStart - chat message id of the window's first message
 * @param {number} eventOrder - 0-based position of the event within its window
 * @returns {number}
 */
export function packTimelineSortKey(windowStart, eventOrder) {
    return (Number(windowStart) || 0) * TIMELINE_SORT_KEY_WINDOW_STRIDE + (Number(eventOrder) || 0);
}

/**
 * Non-fatal extraction error (per-window; the run logs it and sends the window again).
 */
export class EventBaseExtractionError extends Error {
    /**
     * @param {string} message
     * @param {number} [windowIndex]
     * @param {string|null} [rejectionCauses] - For a request the provider rejected, what commonly causes that
     *        (LlmCallError's rejectionCauses), named by the end-of-run notice if the window still fails
     */
    constructor(message, windowIndex = -1, rejectionCauses = null) {
        super(message);
        this.name = 'EventBaseExtractionError';
        this.windowIndex = windowIndex;
        this.rejectionCauses = rejectionCauses;
    }
}

/**
 * Fatal configuration/auth error (aborts entire ingestion run).
 */
export class EventBaseFatalError extends Error {
    /**
     * @param {string} message
     * @param {string} [code]
     */
    constructor(message, code = 'fatal') {
        super(message);
        this.name = 'EventBaseFatalError';
        this.code = code;
    }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Cap a string at `max` Unicode code points, not UTF-16 code units, so the cut
 * never splits a surrogate pair (an emoji such as 🗓️, a rare CJK-extension
 * ideograph) into a lone half-character. No ellipsis and no word-boundary trim.
 * Bounds the stored scene_time here and the reasoning eventbase-extractor.js
 * feeds the LLM.
 * @param {string} str
 * @param {number} max - most code points kept
 * @returns {string} `str` itself when it fits, else its first `max` code points;
 *   '' for a non-string or a `max` of 0 or less
 */
export function truncateCodePoints(str, max) {
    if (typeof str !== 'string' || max <= 0) return '';
    const codePoints = Array.from(str);
    return codePoints.length <= max ? str : codePoints.slice(0, max).join('');
}

/**
 * Normalize optional DateTime field (ISO 8601 string) from LLM output.
 * Accepts DateTime/dateTime/datetime/date_time keys; invalid values become null.
 * @param {unknown} raw
 * @param {string[]} errors
 * @returns {string|null}
 */
function ensureDateTime(raw, errors) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const v = (/** @type {any} */ (raw)).DateTime
        ?? (/** @type {any} */ (raw)).dateTime
        ?? (/** @type {any} */ (raw)).datetime
        ?? (/** @type {any} */ (raw)).date_time
        ?? null;

    if (v == null || v === '') return null;
    const s = String(v).trim();
    const ms = Date.parse(s);
    if (!Number.isNaN(ms)) return new Date(ms).toISOString();

    errors.push(`DateTime "${s}" is not valid ISO-8601 — dropped`);
    return null;
}

/**
 * An event's `sub_tags` as stored: each marked name as its tag writes it, with its marks in lower case, each once. A
 * mark SUB_TAG_MARKS does not know, a name that mark's tag does not hold in any case, and marks not given as a list are
 * dropped, each with a note in errors, as is a `sub_tags` that is not an object.
 * @param {unknown} raw - The LLM's `sub_tags`
 * @param {Record<string, string[]>} tags - The event's validated name tags, by field
 * @param {string[]} errors
 * @returns {Record<string, string[]>}
 */
function normalizeSubTags(raw, tags, errors) {
    if (raw == null) return {};
    if (typeof raw !== 'object' || Array.isArray(raw)) {
        errors.push('sub_tags is not an object — dropped');
        return {};
    }
    const marksByName = new Map();
    for (const [name, marks] of Object.entries(raw)) {
        if (!Array.isArray(marks)) {
            errors.push(`sub_tags "${name}": its marks are not a list — dropped`);
            continue;
        }
        for (const mark of normalizeStringList(marks).map(each => each.toLowerCase())) {
            if (!Object.hasOwn(SUB_TAG_MARKS, mark)) {
                errors.push(`sub_tags "${name}": mark "${mark}" is not known — dropped`);
                continue;
            }
            const { tag } = SUB_TAG_MARKS[mark];
            const taggedName = tags[tag].find(each => each.toLowerCase() === name.trim().toLowerCase());
            if (!taggedName) {
                errors.push(`sub_tags "${name}": not in ${tag}, so "${mark}" is dropped`);
                continue;
            }
            marksByName.set(taggedName, [...new Set([...(marksByName.get(taggedName) ?? []), mark])]);
        }
    }
    return Object.fromEntries(marksByName);
}

// ---------------------------------------------------------------------------
// Validator
// ---------------------------------------------------------------------------

/**
 * Validates and coerces a raw LLM-produced event object.
 * @param {unknown} raw
 * @returns {{ ok: boolean, errors: string[], event?: import('./eventbase-schema.js').EventRecord }}
 */
export function validateEvent(raw) {
    const errors = [];

    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        const debugInfo = typeof raw === 'string' ? `string "${raw.slice(0, 50)}"` : typeof raw;
        return { ok: false, errors: [`Event is not an object (got ${debugInfo})`] };
    }

    // event_type — coerce unknown to 'other'
    let event_type = String((/** @type {any} */ (raw)).event_type ?? '').trim();
    if (!EVENT_TYPES.includes(event_type)) {
        errors.push(`event_type "${event_type}" not in vocabulary — coerced to "other"`);
        event_type = 'other';
    }

    // importance — number 1-10 integer
    let importance = Number((/** @type {any} */ (raw)).importance);
    if (!Number.isFinite(importance)) {
        errors.push(`importance "${(/** @type {any} */ (raw)).importance}" is not a number — defaulted to 5`);
        importance = 5;
    } else {
        const clamped = Math.round(Math.max(1, Math.min(10, importance)));
        if (clamped !== Math.round(importance)) {
            errors.push(`importance clamped from ${importance} to ${clamped}`);
        }
        importance = clamped;
    }

    // summary — required non-empty string
    const summary = typeof (/** @type {any} */ (raw)).summary === 'string' ? (/** @type {any} */ (raw)).summary.trim() : '';
    if (!summary) {
        return { ok: false, errors: ['summary is empty or missing'] };
    }

    const characters = normalizeStringList((/** @type {any} */ (raw)).characters);
    const locations = normalizeStringList((/** @type {any} */ (raw)).locations);
    const items = normalizeStringList((/** @type {any} */ (raw)).items);
    const concepts = normalizeStringList((/** @type {any} */ (raw)).concepts);
    const rawKeywords = normalizeStringList((/** @type {any} */ (raw)).keywords);

    // Concepts join the keywords (case-insensitive dedup): no other line of the embed
    // text holds them, so this is how the keyword index finds an event by the race,
    // magic or war it names. Characters/locations/items are NOT merged — they appear
    // in the embed text already and would dominate keyword recall with generic name matches.
    const seen = new Set(rawKeywords.map(k => k.toLowerCase()));
    const mergedKeywords = [...rawKeywords];
    for (const c of concepts) {
        const key = c.toLowerCase();
        if (!seen.has(key)) {
            seen.add(key);
            mergedKeywords.push(c);
        }
    }

    const event = {
        event_type,
        importance,
        summary,
        DateTime: ensureDateTime(raw, errors),
        // Verbatim in-story date/time, preserved exactly as written (any calendar/
        // format/language). Companion to the ISO DateTime above — NOT parsed. Single
        // line + capped to 100 code points so parseEmbedText round-trips it cleanly.
        scene_time: typeof (/** @type {any} */ (raw)).scene_time === 'string'
            ? truncateCodePoints((/** @type {any} */ (raw)).scene_time.replace(/\s+/g, ' ').trim(), 100)
            : '',
        cause: typeof (/** @type {any} */ (raw)).cause === 'string' ? (/** @type {any} */ (raw)).cause.trim() : '',
        result: typeof (/** @type {any} */ (raw)).result === 'string' ? (/** @type {any} */ (raw)).result.trim() : '',
        characters,
        locations,
        items,
        concepts,
        sub_tags: normalizeSubTags((/** @type {any} */ (raw)).sub_tags, { characters, locations, items, concepts }, errors),
        keywords: mergedKeywords,
        open_threads: normalizeStringList((/** @type {any} */ (raw)).open_threads),
        should_persist: (/** @type {any} */ (raw)).should_persist === true,
    };

    return { ok: true, errors, event };
}

// ---------------------------------------------------------------------------
// Embed-text builder
// ---------------------------------------------------------------------------

/**
 * Builds the deterministic text string used for embedding an event.
 * Empty fields are skipped so they don't dilute the semantic signal.
 * @param {object} event
 * @returns {string}
 */
export function buildEmbedText(event) {
    const parts = [`[${event.event_type}] ${event.summary}`];
    if (event.DateTime) parts.push(`TIME: ${event.DateTime}`);
    if (event.scene_time) parts.push(`SCENE_TIME: ${event.scene_time}`);
    if (event.cause) parts.push(`CAUSE: ${event.cause}`);
    if (event.result) parts.push(`RESULT: ${event.result}`);
    if (event.characters?.length) parts.push(`CHARS: ${event.characters.join(', ')}`);
    if (event.locations?.length) parts.push(`LOCS: ${event.locations.join(', ')}`);
    if (event.items?.length) parts.push(`ITEMS: ${event.items.join(', ')}`);
    if (event.keywords?.length) parts.push(`KEYS: ${event.keywords.join(', ')}`);
    if (event.open_threads?.length) parts.push(`THREADS: ${event.open_threads.join(', ')}`);
    return parts.join('\n');
}

const _ARRAY_KEYS = new Set(['CHARS', 'LOCS', 'ITEMS', 'KEYS', 'THREADS']);
const _KEY_MAP = { TIME: 'DateTime', SCENE_TIME: 'scene_time', CAUSE: 'cause', RESULT: 'result', CHARS: 'characters', LOCS: 'locations', ITEMS: 'items', KEYS: 'keywords', THREADS: 'open_threads' };

/**
 * Reverses buildEmbedText — parses a stored embed text string back into
 * EventBase content fields. Used by the native ST backend path where Vectra
 * only stores {hash, text, index} and structured metadata is unavailable.
 *
 * Recovers: event_type, summary, DateTime, scene_time, cause, result,
 *           characters, locations, items, keywords, open_threads.
 * Does NOT recover: importance, message_order, event_id, should_persist
 *                   (those were never written into the embed text).
 * @param {string} text
 * @returns {object}
 */
export function parseEmbedText(text) {
    if (!text) return {};
    const lines = text.split('\n');
    const result = {};

    const firstLine = lines[0] || '';
    const typeMatch = firstLine.match(/^\[([^\]]+)\]\s*(.*)/s);
    if (typeMatch) {
        result.event_type = typeMatch[1].trim();
        result.summary = typeMatch[2].trim();
    }

    for (let i = 1; i < lines.length; i++) {
        const colonIdx = lines[i].indexOf(':');
        if (colonIdx < 0) continue;
        const key = lines[i].slice(0, colonIdx).trim();
        const val = lines[i].slice(colonIdx + 1).trim();
        const field = _KEY_MAP[key];
        if (!field) continue;
        result[field] = _ARRAY_KEYS.has(key) ? val.split(', ').filter(Boolean) : val;
    }

    return result;
}

// ---------------------------------------------------------------------------
// Extraction prompt builder
// ---------------------------------------------------------------------------


/**
 * Builds the LLM extraction prompt for a given excerpt.
 *
 * Template selection (first non-empty wins):
 *   1. `customPrompt` — user-edited override from settings.eventbase_custom_prompt
 *   2. `getEventBaseExtractionPrompt(mode)` — built-in default localized to the
 *      user's CJK Tokenizer Mode; intl, others and an unset or unrecognized mode
 *      get the one that writes in the excerpt's own language
 *
 * Then `{{maxCount}}`, `{{storyLanguageNotice}}` and `{{text}}` are substituted before returning; a custom prompt
 * without `{{storyLanguageNotice}}` gets no notice after its excerpt.
 *
 * @param {string} text  - The chat excerpt (already joined messages)
 * @param {number} maxCount - Max events to return (eventbase_max_events_per_window)
 * @param {string} [customPrompt] - Optional custom prompt template from settings
 * @param {string} [mode] - CJK Tokenizer Mode (intl / jieba / jieba_tw /
 *                          tiny_segmenter / korean / others). Ignored when
 *                          customPrompt is provided.
 * @param {string} [storyLanguageNotice] - STORY_LANGUAGE_NOTICE.afterExcerpt when the window gets it, else empty
 * @returns {string}
 */
export function buildExtractionPrompt(text, maxCount, customPrompt = '', mode = 'intl', storyLanguageNotice = '') {
    const template = (customPrompt && customPrompt.trim())
        ? customPrompt
        : getEventBaseExtractionPrompt(mode);
    return template
        .replace(/\{\{maxCount\}\}/g, String(maxCount))
        .replace(/\{\{storyLanguageNotice\}\}/g, storyLanguageNotice ? `${storyLanguageNotice} ` : '')
        .replace(/\{\{text\}\}/g, text);
}
