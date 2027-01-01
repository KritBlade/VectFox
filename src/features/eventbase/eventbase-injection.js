/**
 * ============================================================================
 * EVENTBASE INJECTION
 * ============================================================================
 * Formats retrieved EventRecord objects into a prompt block for injection.
 * No hard character budget is enforced — Top-K and retrieval filters control
 * payload size.
 * ============================================================================
 */

import { everydayWordNotes } from './story-arc-entity-core.js';

// ---------------------------------------------------------------------------
// JSON format
// ---------------------------------------------------------------------------

/**
 * Extract the summary line from an event's stored embed text.
 * The text is built by buildEmbedText() and starts with "[event_type] summary"
 * on its first line. Strips the bracketed event_type prefix.
 * @param {string} text
 * @returns {string}
 */
function _summaryFromText(text) {
    if (!text) return '';
    const firstLine = String(text).split('\n')[0];
    const match = firstLine.match(/^\[[^\]]+\]\s*(.*)$/);
    return match ? match[1] : firstLine;
}

/**
 * Strip internal scoring/ingestion fields that should not be injected.
 * Returns only the canonical EventRecord fields.
 * @param {object} event
 * @returns {object}
 */
function _cleanEventForInjection(event) {
    return {
        event_type: event.event_type,
        // Relative retrieval-relevance rank within this injected batch (1 = closest
        // match to the current moment). Stamped from score order before the
        // chronological re-sort. A rank, NOT the raw score — the raw _finalScore is
        // uncalibrated and its scale shifts across backends, so it would mislead.
        context_relevance_rank: event._contextRelevanceRank != null
            ? `${event._contextRelevanceRank} of ${event._contextRelevanceTotal}`
            : null,
        importance: event.importance,
        message_order: event.source_window_end ?? null,
        summary: _summaryFromText(event.text),
        DateTime: event.DateTime || null,
        scene_time: event.scene_time || '',
        cause: event.cause || '',
        result: event.result || '',
        characters: event.characters || [],
        locations: event.locations || [],
        items: event.items || [],
        concepts: event.concepts || [],
        keywords: event.keywords || [],
        open_threads: event.open_threads || [],
        should_persist: event.should_persist === true,
    };
}

/**
 * Format events as a JSON array string (canonical format).
 * @param {object[]} events
 * @returns {string}
 */
function _formatAsJson(events) {
    return JSON.stringify(events.map(_cleanEventForInjection), null, 2);
}

// ---------------------------------------------------------------------------
// Dense text format
// ---------------------------------------------------------------------------

/**
 * @param {unknown} value
 * @returns {string}
 */
function _stringifyList(value) {
    if (!Array.isArray(value) || value.length === 0) return '-';
    return value.map(v => String(v)).join(', ');
}

/**
 * Format events as compact dense text blocks.
 * @param {object[]} events
 * @returns {string}
 */
function _formatAsDenseText(events) {
    return events.map((rawEvent, idx) => {
        const event = _cleanEventForInjection(rawEvent);
        return [
            `# Event ${idx + 1}`,
            `context_relevance_rank: ${event.context_relevance_rank || '-'}`,
            `event_type: ${event.event_type || '-'}`,
            `importance: ${event.importance ?? '-'}`,
            `message_order: ${event.message_order ?? '-'}`,
            `summary: ${event.summary || '-'}`,
            `DateTime: ${event.DateTime || '-'}`,
            `scene_time: ${event.scene_time || '-'}`,
            `cause: ${event.cause || '-'}`,
            `result: ${event.result || '-'}`,
            `characters: ${_stringifyList(event.characters)}`,
            `locations: ${_stringifyList(event.locations)}`,
            `items: ${_stringifyList(event.items)}`,
            `concepts: ${_stringifyList(event.concepts)}`,
            `keywords: ${_stringifyList(event.keywords)}`,
            `open_threads: ${_stringifyList(event.open_threads)}`,
            `should_persist: ${event.should_persist ? 'true' : 'false'}`,
        ].join('\n');
    }).join('\n\n');
}

/**
 * An event's position in the conversation, as its story line shows it.
 * @param {object} event
 * @returns {number|undefined}
 */
export function storyLinePosition(event) {
    return event.source_window_start ?? event.source_window_end;
}

/**
 * One event as a single line under a given label: cause, summary and result.
 * @param {object} event
 * @param {string} label - What follows the #
 * @returns {string}
 */
export function formatLabelledStoryLine(event, label) {
    const parts = [event.cause, _summaryFromText(event.text), event.result].filter(Boolean);
    return `- #${label}: ${parts.join(' ')}`;
}

/**
 * One event as a single line: its position in the conversation, then cause, summary and
 * result, then when and where it happened, as far as the event records them.
 * @param {object} event
 * @returns {string}
 */
export function formatStoryLine(event) {
    return `${formatLabelledStoryLine(event, storyLinePosition(event) ?? '?')}${_whenAndWhere(event)}`;
}

/**
 * When and where an event happened, as its stored fields say: the story's DateTime and
 * scene_time, then its locations. Empty when it records none of them.
 * @param {object} event
 * @returns {string}
 */
function _whenAndWhere(event) {
    const when = [...new Set([event.DateTime, event.scene_time].filter(Boolean))].join(', ');
    const where = (Array.isArray(event.locations) ? event.locations : []).filter(Boolean).join(', ');
    const parts = [when && `when: ${when}`, where && `where: ${where}`].filter(Boolean);
    return parts.length ? ` (${parts.join('; ')})` : '';
}

/**
 * Format events as summary + DateTime only — minimal prompt footprint.
 * @param {object[]} events
 * @returns {string}
 */
function _formatAsSummaryOnly(events) {
    return events.map((rawEvent, idx) => {
        const event = _cleanEventForInjection(rawEvent);
        return [
            `# Event ${idx + 1}`,
            `context_relevance_rank: ${event.context_relevance_rank || '-'}`,
            `message_order: ${event.message_order ?? '-'}`,
            `summary: ${event.summary || '-'}`,
            `DateTime: ${event.DateTime || '-'}`,
            `scene_time: ${event.scene_time || '-'}`,
        ].join('\n');
    }).join('\n\n');
}

// ---------------------------------------------------------------------------
// Presentation order
// ---------------------------------------------------------------------------

/**
 * One-line instruction prepended to every injected block so the model knows the
 * events are in chronological order and which field encodes it. A silent
 * re-order only half-helps; naming the ordering makes it usable.
 */
const INJECTION_HEADER =
    'Past events, ordered oldest → newest by message_order (position in the conversation). '
    + "Use each event's DateTime/scene_time to place it on the story timeline. "
    + 'context_relevance_rank shows how closely each event matches the current moment '
    + '(1 = closest match) — this is retrieval relevance, NOT story importance '
    + '(see the separate importance field for how significant the event is).';

/**
 * Re-order retrieved events for presentation: chronological, oldest → newest.
 * Relevance (retrieval score) decides WHICH events are included upstream; this
 * only decides DISPLAY order — no events are added or dropped.
 *
 * Sort key is `source_window_end` (message_order): ingestion-stamped,
 * deterministic, monotonic within a conversation. NOT the LLM-extracted
 * `DateTime`, which is nullable and can mis-parse — a bad parse would teleport
 * an event across the timeline. DateTime/scene_time still print per event as
 * labels the model can read.
 *
 * Cross-frame safety: `source_window_end` is a message index within ONE
 * conversation, so it is meaningless across collections (archive chats,
 * cross-chat locks). Events are grouped by their source frame (`_sortFrame`,
 * stamped at query time) and only sorted within a frame. Frames are then ordered
 * by their most-recent `real_world_date` (wall-clock send time, comparable
 * across conversations) so the actively-played chat lands last and older
 * archives first. Frames with no real-world anchor sort first.
 *
 * Array#sort is stable, so ties (same window, or a frame with no anchor) retain
 * the incoming relevance order as a sensible tie-break.
 *
 * @param {object[]} events
 * @returns {object[]} new array, same members, presentation order
 */
function _orderEventsForPresentation(events) {
    const byWindow = (a, b) => {
        const av = typeof a.source_window_end === 'number' ? a.source_window_end : Infinity;
        const bv = typeof b.source_window_end === 'number' ? b.source_window_end : Infinity;
        return av - bv;
    };

    // Fast path: a single (or absent) frame — no cross-conversation risk.
    const frames = new Set(events.map(e => e._sortFrame ?? '__default__'));
    if (frames.size <= 1) {
        return [...events].sort(byWindow);
    }

    const groups = new Map();
    for (const e of events) {
        const key = e._sortFrame ?? '__default__';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(e);
    }

    // A frame's timeline position = the newest real-world send time it contains.
    // No anchor anywhere in the frame → -Infinity → sorts first (unknown/oldest).
    const frameAnchor = (list) => {
        let max = -Infinity;
        for (const e of list) {
            const t = e.real_world_date ? Date.parse(e.real_world_date) : NaN;
            if (!Number.isNaN(t) && t > max) max = t;
        }
        return max;
    };

    return [...groups.values()]
        .map(list => ({ list: [...list].sort(byWindow), anchor: frameAnchor(list) }))
        .sort((a, b) => a.anchor - b.anchor)
        .flatMap(g => g.list);
}

// ---------------------------------------------------------------------------
// StoryArc block
// ---------------------------------------------------------------------------

const STORY_LINE_NOTE = 'Each line starts with its position in the conversation: a smaller # happened earlier. Do not quote these numbers.';

const STORY_ARC_HEADER_BY_SHAPE = {
    scene: `Earlier events tied to this moment, oldest → newest. ${STORY_LINE_NOTE}`,
    first_time: `The earliest recorded events about this, oldest → newest, with the events closest to what is being asked. ${STORY_LINE_NOTE}`,
    last_time: `The latest recorded events about this, oldest → newest, with the events closest to what is being asked. ${STORY_LINE_NOTE}`,
    chain: `The events of this thread, oldest → newest. ${STORY_LINE_NOTE}`,
    why: `The events leading up to this, oldest → newest, each with its cause. ${STORY_LINE_NOTE}`,
    bigger_plot: `Events connected to this matter, oldest → newest. ${STORY_LINE_NOTE}`,
    current: `The latest events of this thread, newest → oldest. ${STORY_LINE_NOTE}`,
};

/**
 * Whether a memory block is StoryArc's, by the note every StoryArc header ends with. Block size sets how many lines
 * such a block has, on an ordinary turn too, where Events per reply sets the length of any other memory block.
 *
 * @param {string} text - The memory block, as placed in the prompt
 * @returns {boolean}
 */
export function isStoryArcBlock(text) {
    return text.includes(STORY_LINE_NOTE);
}

/**
 * Format a StoryArc recipe's events as one short line each, under a header that
 * says what the block is. A line takes about half the tokens of a full event.
 * Events are expected in time order; each conversation frame stays together, as in
 * the normal block. A current-state block reads newest first.
 *
 * @param {object[]} events - In time order
 * @param {string} shape - The question shape the router chose
 * @param {{name: string, keptName: string}[]} [entityNames] - Other names the player used, which the lines write as the kept name, but where they quote them
 * @param {{word: string, keptName: string}[]} [everydayWords] - From everydayWordsOfPeople: the lines keep these, so the block says who they mean by each one they hold
 * @returns {{text: string, includedCount: number, requestedCount: number}}
 */
export function formatStoryArcForInjection(events, shape, entityNames = [], everydayWords = []) {
    if (!events?.length) {
        return { text: '', includedCount: 0, requestedCount: 0 };
    }
    const ordered = _orderEventsForPresentation(events);
    const lines = (shape === 'current' ? ordered.reverse() : ordered).map(formatStoryLine);
    return {
        text: [
            STORY_ARC_HEADER_BY_SHAPE[shape] ?? STORY_ARC_HEADER_BY_SHAPE.chain,
            ...entityNames.map(({ name, keptName }) => `${name} is written ${keptName} here, except inside quotation marks.`),
            ...everydayWordNotes(lines.join('\n'), everydayWords),
            ...lines,
        ].join('\n'),
        includedCount: lines.length,
        requestedCount: events.length,
    };
}

// ---------------------------------------------------------------------------
// Main formatter
// ---------------------------------------------------------------------------

/**
 * Format retrieved events into a prompt injection string.
 * No hard cap is applied here; Top-K and retrieval filters control payload size.
 * Events are re-ordered chronologically for presentation before formatting.
 *
 * @param {object[]} events   - Re-ranked EventRecord objects (highest score first)
 * @param {object}   settings - VectFox settings
 * @returns {string}          - Formatted string ready for injection (empty string if nothing fits)
 */
export function formatEventsForInjectionDetailed(events, _settings) {
    if (!events?.length) {
        return { text: '', includedCount: 0, requestedCount: 0 };
    }

    // Events arrive in score-descending (relevance) order. Capture that as an
    // explicit rank BEFORE the chronological re-sort scrambles position, so the
    // model can still tell which recalled memory best matches the current moment.
    const total = events.length;
    const ranked = events.map((e, i) => ({ ...e, _contextRelevanceRank: i + 1, _contextRelevanceTotal: total }));

    const ordered = _orderEventsForPresentation(ranked);

    const format = String(_settings?.eventbase_injection_format || 'densetext').toLowerCase();
    const body = format === 'densetext'
        ? _formatAsDenseText(ordered)
        : format === 'summaryonly'
            ? _formatAsSummaryOnly(ordered)
            : _formatAsJson(ordered);

    return {
        text: `${INJECTION_HEADER}\n${body}`,
        includedCount: ordered.length,
        requestedCount: events.length,
    };
}

