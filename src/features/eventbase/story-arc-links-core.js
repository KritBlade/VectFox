/**
 * ============================================================================
 * STORY ARC LINKS CORE
 * ============================================================================
 * Pure logic for the links between story events. An event stores backward links
 * to the earlier events it builds on, in its `story_links` payload field, so a
 * thread can be walked to its earliest event. One LLM call per event picks those
 * links from its nearest earlier events and the events just before it.
 *
 * `story_links` is absent until a link pass has decided the event, and null once
 * its links are deleted, which reads the same. An empty array means a pass decided
 * the event has no earlier step. A link names the earlier
 * event by `event_id`, which stays with the event when an import or a text edit
 * gives its point a new hash.
 *
 * @see InternalProject/Vectfox/plans/executed/story-arc.md
 * ============================================================================
 */

import { counted } from '../../shared/counted.js';
import { packTimelineSortKey, parseEmbedText } from './eventbase-schema.js';

export const STORY_LINK_TYPE = Object.freeze({
    /** The next step of the same thread. */
    CONTINUES: 'continues',
    /** That earlier event made this one happen. */
    CAUSED_BY: 'caused_by',
    /** This event ties that earlier matter to a bigger plot. */
    REVEALS: 'reveals',
});

/** Every link type, for a walk that follows them all. */
export const ALL_STORY_LINK_TYPES = Object.freeze(Object.values(STORY_LINK_TYPE));

export const STORY_LINK_PROMPT =
    'You connect events in a long roleplay story into threads. A thread is one specific quest, mystery, project, conflict or relationship arc that moves forward step by step.\n'
    + 'You get one NEW event and a list of EARLIER events, oldest first, each with an id such as E3 and its message number. Find the earlier events that are direct previous steps of a thread the new event belongs to.\n'
    + 'For each link give its type:\n'
    + `- "${STORY_LINK_TYPE.CONTINUES}": the new event is the next step of the same thread.\n`
    + `- "${STORY_LINK_TYPE.CAUSED_BY}": that earlier event made the new event happen.\n`
    + `- "${STORY_LINK_TYPE.REVEALS}": the new event uncovers something that ties that earlier event to a bigger plot, or shows that two separate matters are one.\n`
    + 'Also name the thread in a few words, in the language of the story. The name must say what the thread is about, such as a named quest or the two people in a relationship arc.\n'
    + 'Rules:\n'
    + '- If you cannot name one specific thread that both events are steps of, there is no link.\n'
    + '- Sharing a person, place or topic is not a link. The protagonist is in nearly every event: his general promises, plans, authority or bond with his companions are not a thread.\n'
    + '- A vague follow-up is not a link: someone who read only the earlier event must be able to see that the new event picks up that same matter.\n'
    + '- At most 3 links, the strongest first.\n'
    + '- No links is a common and correct answer: many events start something new, or their earlier steps are not in this list.\n'
    + `Reply with JSON only: {"links": [{"id": "E3", "type": "${STORY_LINK_TYPE.CONTINUES}", "thread": "..."}]}`;

/** Nearest earlier events an LLM sees for one event. */
export const LINK_NEAREST_COUNT = 10;
/** Events just before it, so a scene can join up when its steps read differently. */
const LINK_RECENT_COUNT = 3;

/** Below this share of decided events, walks would stop at undecided events, so recipes do not use links. */
export const USABLE_DECIDED_SHARE = 0.9;

/**
 * Events a link pass from the StoryArc tab decides at once, its Events at once slider: as many as Vectorize Content
 * reads windows at once, by default and at most. A browser on plain HTTP sends at most 6 to one server at a time.
 */
export const LINK_PARALLEL_CALLS_DEFAULT = 3;
export const LINK_PARALLEL_CALLS_MAX = 8;
/** Per event, measured on a 1,437-event pass with GPT-6 Luna at medium reasoning, from a browser on plain HTTP. */
const LINK_INPUT_TOKENS_PER_EVENT = 1810;
const LINK_OUTPUT_TOKENS_PER_EVENT = 320;
/** One event's call, from the same pass: 0.78 seconds an event with 8 at once. */
const LINK_CALL_SECONDS = 6.24;

/**
 * The events a link pass decides at once, from the Events at once box: a whole number from 1 to the most, or the
 * default for a box that holds no number.
 *
 * @param {string|number} value
 * @returns {number}
 */
export function linkParallelCallsOf(value) {
    const count = Number.parseInt(value, 10);
    return Number.isFinite(count) ? Math.min(LINK_PARALLEL_CALLS_MAX, Math.max(1, count)) : LINK_PARALLEL_CALLS_DEFAULT;
}

/**
 * What a link pass would likely cost, and how long it takes with so many events at once. Other models think more or
 * less, so this is a guide.
 *
 * @param {number} eventCount
 * @param {{input: number, output: number}|null} pricePerToken - Null when the price is unknown
 * @param {number} parallelCalls - Events decided at once
 * @returns {{eventCount: number, inputTokens: number, outputTokens: number, minutes: number, costUsd: number|null}}
 */
export function estimateStoryLinkPass(eventCount, pricePerToken, parallelCalls) {
    const inputTokens = eventCount * LINK_INPUT_TOKENS_PER_EVENT;
    const outputTokens = eventCount * LINK_OUTPUT_TOKENS_PER_EVENT;
    return {
        eventCount,
        inputTokens,
        outputTokens,
        minutes: Math.ceil(eventCount * LINK_CALL_SECONDS / parallelCalls / 60),
        costUsd: pricePerToken ? inputTokens * pricePerToken.input + outputTokens * pricePerToken.output : null,
    };
}

/**
 * An event's place in true chat order: its `timeline_sort_key`, or for an older event
 * without one its window start and order on the same scale, so a mixed set compares
 * as one sequence.
 *
 * @param {object} event
 * @returns {number}
 */
export function timelineValueOf(event) {
    return typeof event.timeline_sort_key === 'number'
        ? event.timeline_sort_key
        : packTimelineSortKey(event.source_window_start ?? event.source_window_end, event.window_event_order);
}

/**
 * Events in true chat order (timelineValueOf).
 *
 * @param {object[]} events
 * @returns {object[]} a new array
 */
export function inTimelineOrder(events) {
    return [...events].sort((a, b) => timelineValueOf(a) - timelineValueOf(b));
}

/** @param {object} event @returns {boolean} whether a link pass has decided this event */
export function isDecided(event) {
    return Array.isArray(event?.story_links);
}

/**
 * Stored events by `event_id`, which is how a link names the event it reaches.
 *
 * @param {object[]} events
 * @returns {Map<string, object>}
 */
export function eventsByEventId(events) {
    return new Map(events.filter(event => event.event_id).map(event => [event.event_id, event]));
}

/**
 * How far a collection's link pass has got. An event counts as linked only when a
 * link of its reaches a stored event, so links that lead nowhere show as none.
 *
 * @param {object[]} events
 * @returns {{totalCount: number, decidedCount: number, linkedCount: number, isMostlyDecided: boolean, hasUsableLinks: boolean}}
 *   `isMostlyDecided` is true from USABLE_DECIDED_SHARE of events decided; `hasUsableLinks` is true when they are, and
 *   at least one has a link, for a walk to be useful.
 */
export function measureStoryLinkCoverage(events) {
    const decided = events.filter(isDecided);
    const eventById = eventsByEventId(events);
    const linkedCount = decided.filter(event => event.story_links.some(link => eventById.has(link.event_id))).length;
    const isMostlyDecided = events.length > 0 && decided.length >= events.length * USABLE_DECIDED_SHARE;
    return {
        totalCount: events.length,
        decidedCount: decided.length,
        linkedCount,
        isMostlyDecided,
        hasUsableLinks: linkedCount > 0 && isMostlyDecided,
    };
}

/** How far a collection is linked, for the StoryArc tab's colour (storyLinkState). */
export const STORY_LINK_STATE = Object.freeze({
    /** Every event decided: green. */
    LINKED: 'linked',
    /** Some decided: yellow, for Regenerate links to catch up. */
    PARTLY_LINKED: 'partly-linked',
    /** None decided: red, for Regenerate links to link, its cost shown first. */
    UNLINKED: 'unlinked',
});

/**
 * How far a collection's events are linked, from its coverage (measureStoryLinkCoverage).
 * @param {{totalCount: number, decidedCount: number}} coverage - Of a collection with events
 * @returns {string} A STORY_LINK_STATE
 */
export function storyLinkState({ totalCount, decidedCount }) {
    if (decidedCount === 0) return STORY_LINK_STATE.UNLINKED;
    return decidedCount >= totalCount ? STORY_LINK_STATE.LINKED : STORY_LINK_STATE.PARTLY_LINKED;
}

/**
 * Whether a run's new events get their links in the background: only in a collection that has had a link pass, its
 * older events decided well enough for a new event's link to be worth paying for. A collection with no older event
 * (a chat's first read, New collection, Start over), or with older events never linked, waits for Regenerate links,
 * which shows the cost first, so no link is paid for unasked.
 *
 * @param {object[]} olderEvents - Stored events other than the new ones
 * @returns {boolean}
 */
export function shouldLinkNewEvents(olderEvents) {
    return olderEvents.length > 0 && olderEvents.filter(isDecided).length >= olderEvents.length * USABLE_DECIDED_SHARE;
}

/**
 * Events from windows before this event's, in timeline order. Events of the same
 * window are left out, since their order within a window says little.
 *
 * @param {object} event
 * @param {object[]} orderedEvents - All events, in timeline order
 * @returns {object[]}
 */
export function earlierEventsOf(event, orderedEvents) {
    return orderedEvents.filter(other => other.source_window_start < event.source_window_start);
}

/**
 * The events closest to a vector. Stored vectors have unit length, since Qdrant
 * normalizes them for cosine distance, so a dot product gives the cosine.
 *
 * @param {Float32Array} vector
 * @param {object[]} events - Each with `vector` as a Float32Array
 * @param {number} limit
 * @returns {object[]} closest first
 */
export function nearestByVector(vector, events, limit) {
    const nearest = [];
    for (const event of events) {
        const other = event.vector;
        if (other?.length !== vector.length) continue;
        let similarity = 0;
        for (let i = 0; i < vector.length; i++) similarity += vector[i] * other[i];
        if (nearest.length === limit && similarity <= nearest[limit - 1].similarity) continue;
        let position = nearest.length;
        while (position > 0 && nearest[position - 1].similarity < similarity) position--;
        nearest.splice(position, 0, { event, similarity });
        if (nearest.length > limit) nearest.pop();
    }
    return nearest.map(item => item.event);
}

/**
 * What an LLM chooses links from: the nearest earlier events and the events just
 * before this one, oldest first and without repeats.
 *
 * @param {object[]} nearestEvents - Earlier events closest to this event
 * @param {object[]} earlierEvents - All earlier events, in timeline order
 * @returns {object[]}
 */
export function mergeLinkCandidates(nearestEvents, earlierEvents) {
    const byHash = new Map([...nearestEvents, ...earlierEvents.slice(-LINK_RECENT_COUNT)].map(event => [event._hash, event]));
    return inTimelineOrder([...byHash.values()]);
}

/** One event as the link prompt shows it. */
function describeEventForLink(event) {
    const { summary, cause, result } = parseEmbedText(event.text);
    return `(message ${event.source_window_start}) ${summary ?? String(event.text ?? '').split('\n')[0]}`
        + (cause ? ` | CAUSE: ${cause}` : '')
        + (result ? ` | RESULT: ${result}` : '');
}

/**
 * The link prompt's user message. Candidates get ids E1..En, because their message
 * numbers read too much like list positions.
 *
 * @param {object} event
 * @param {object[]} candidates - Oldest first
 * @returns {string}
 */
export function buildStoryLinkMessage(event, candidates) {
    const listed = candidates.map((candidate, i) => `E${i + 1}: ${describeEventForLink(candidate)}`).join('\n');
    return `EARLIER:\n${listed}\n\nNEW:\n${describeEventForLink(event)}`;
}

/**
 * Read an LLM's link reply into `story_links`, strongest first. A link that names
 * no candidate, a candidate with no `event_id`, or an unknown type is dropped and counted.
 *
 * @param {unknown} reply - Parsed JSON from the LLM
 * @param {object[]} candidates - The list its ids refer to
 * @returns {{links: {event_id: string, type: string, thread: string}[], droppedCount: number}}
 * @throws {Error} when the reply has no `links` array, so a malformed reply never reads as "no links"
 */
export function readStoryLinks(reply, candidates) {
    if (!Array.isArray(reply?.links)) {
        throw new Error(`Link reply has no links array: ${JSON.stringify(reply)?.slice(0, 200)}`);
    }
    const links = [];
    const seenEventIds = new Set();
    let droppedCount = 0;
    for (const item of reply.links) {
        const position = Number(/^E(\d+)$/.exec(String(item?.id ?? '').trim())?.[1]);
        const candidate = candidates[position - 1];
        if (!candidate?.event_id || !ALL_STORY_LINK_TYPES.includes(item?.type) || seenEventIds.has(candidate.event_id)) {
            droppedCount++;
            continue;
        }
        seenEventIds.add(candidate.event_id);
        links.push({ event_id: candidate.event_id, type: item.type, thread: typeof item.thread === 'string' ? item.thread.trim() : '' });
    }
    return { links, droppedCount };
}

/**
 * The walkable links between events. A link to a deleted event is left out.
 *
 * @param {object[]} events
 * @param {(position: number, messageGap: number) => boolean} [keepsLink] - Which links to keep, given a link's place in its event's list (0 is the strongest) and how many messages it spans
 * @returns {{parents: Map<number, {hash: number, type: string}[]>, children: Map<number, {hash: number, type: string}[]>}}
 */
export function buildStoryLinkGraph(events, keepsLink = () => true) {
    const eventById = eventsByEventId(events);
    const parents = new Map();
    const children = new Map();
    const addNeighbour = (neighbours, hash, neighbour) => {
        if (!neighbours.has(hash)) neighbours.set(hash, []);
        neighbours.get(hash).push(neighbour);
    };
    for (const event of events) {
        (event.story_links ?? []).forEach((link, position) => {
            const parent = eventById.get(link.event_id);
            if (!parent || !keepsLink(position, event.source_window_start - parent.source_window_start)) return;
            addNeighbour(parents, event._hash, { hash: parent._hash, type: link.type });
            addNeighbour(children, parent._hash, { hash: event._hash, type: link.type });
        });
    }
    return { parents, children };
}

/**
 * Every event reachable from the seeds over the allowed link types.
 *
 * @param {Iterable<number>} seedHashes
 * @param {Map<number, {hash: number, type: string}[]>} neighbours - `parents` or `children` of a link graph
 * @param {readonly string[]} allowedTypes
 * @returns {Map<number, number>} each reached hash and how many links away it is; seeds are 0
 */
export function walkStoryLinks(seedHashes, neighbours, allowedTypes) {
    const hopsByHash = new Map([...seedHashes].map(hash => [hash, 0]));
    const waiting = [...hopsByHash.keys()];
    for (let next = 0; next < waiting.length; next++) {
        const hash = waiting[next];
        for (const neighbour of neighbours.get(hash) ?? []) {
            if (!allowedTypes.includes(neighbour.type) || hopsByHash.has(neighbour.hash)) continue;
            hopsByHash.set(neighbour.hash, hopsByHash.get(hash) + 1);
            waiting.push(neighbour.hash);
        }
    }
    return hopsByHash;
}

/** Tells a links file from any other JSON a person might pick. */
export const STORY_LINKS_FILE_TYPE = 'vectfox-story-links';

/**
 * A collection's links in a few words, for its row in the Database Browser and the StoryArc page's links line: how
 * many of its events the link model has decided, which is all of them once its links are done, then how many of those
 * have a link. A decided event without one starts a thread of its own, as a chat's first event does.
 *
 * @param {{totalCount: number, decidedCount: number, linkedCount: number}|null} coverage - Null when its events could not be read
 * @returns {string}
 */
export function describeStoryLinkCoverage(coverage) {
    if (!coverage) return 'Could not read its events. See the console.';
    if (!coverage.totalCount) return 'No events yet';
    return `${coverage.decidedCount} of ${counted(coverage.totalCount, 'event')} decided, ${coverage.linkedCount} with links`;
}

/**
 * A collection's links as a file of their own, so they can be saved and put back
 * without touching its events. An undecided event stays out, having no decision to keep.
 *
 * @param {object[]} events - The collection's stored events
 * @param {{id: string, name: string}} collection
 * @param {{version: string, exportDate: string, generator: string}} header - The header every VectFox file opens with
 * @returns {{version: string, exportDate: string, generator: string, type: string, collection: {id: string, name: string},
 *   events: {event_id: string, story_links: object[]}[]}}
 * @throws {Error} when a decided event or one of its links has no `event_id`, since a file could never match it
 */
export function buildStoryLinksFile(events, collection, header) {
    const decided = inTimelineOrder(events.filter(isDecided));
    const unusableCount = decided.filter(event => !event.event_id || event.story_links.some(link => !link.event_id)).length;
    if (unusableCount) {
        throw new Error(`${unusableCount} events hold links without an event_id, so they cannot be exported. Regenerate this collection's links.`);
    }
    return {
        ...header,
        type: STORY_LINKS_FILE_TYPE,
        collection: { id: collection.id, name: collection.name },
        events: decided.map(event => ({ event_id: event.event_id, story_links: event.story_links })),
    };
}

/** @param {unknown} link @returns {boolean} whether a links file's link can be stored */
function isStorableFileLink(link) {
    return typeof link?.event_id === 'string' && link.event_id !== '' && ALL_STORY_LINK_TYPES.includes(link.type);
}

/**
 * Read a links file into each event's links. The file may come from anywhere, so
 * only what a link needs is kept, and a damaged file is refused whole rather than
 * written in part.
 *
 * @param {unknown} file - Parsed JSON
 * @returns {Map<string, {event_id: string, type: string, thread: string}[]>} links by the `event_id` of the event holding them
 * @throws {Error} when it is not a links file, or is damaged
 */
export function readStoryLinksFile(file) {
    if (file?.type !== STORY_LINKS_FILE_TYPE || !Array.isArray(file.events)) {
        throw new Error('This is not a StoryArc links file. Export links on a collection\'s StoryArc links row makes one.');
    }
    const linksByEventId = new Map();
    file.events.forEach((record, place) => {
        const isValid = typeof record?.event_id === 'string' && record.event_id !== ''
            && Array.isArray(record.story_links) && record.story_links.every(isStorableFileLink);
        if (!isValid) throw new Error(`This StoryArc links file is damaged at its event number ${place + 1}, so nothing was written.`);
        linksByEventId.set(record.event_id, record.story_links.map(link => ({
            event_id: link.event_id,
            type: link.type,
            thread: typeof link.thread === 'string' ? link.thread : '',
        })));
    });
    return linksByEventId;
}

/**
 * What a links file would write to a collection. A file names events by `event_id`,
 * so the wrong file finds none. A link to an event the collection does not hold is
 * left out, since it could never be walked.
 *
 * @param {Map<string, object[]>} linksByEventId - From readStoryLinksFile
 * @param {object[]} storedEvents - The collection's stored events
 * @returns {{writes: {event: object, links: object[]}[], fileEventCount: number, storedEventCount: number, leftOutLinkCount: number}}
 */
export function planStoryLinkWrites(linksByEventId, storedEvents) {
    const eventById = eventsByEventId(storedEvents);
    const writes = [];
    let leftOutLinkCount = 0;
    for (const [eventId, links] of linksByEventId) {
        const event = eventById.get(eventId);
        if (!event) continue;
        const storableLinks = links.filter(link => eventById.has(link.event_id));
        leftOutLinkCount += links.length - storableLinks.length;
        writes.push({ event, links: storableLinks });
    }
    return { writes, fileEventCount: linksByEventId.size, storedEventCount: storedEvents.length, leftOutLinkCount };
}

/**
 * What deleting a collection's links would write. Each decided event gets a null
 * `story_links`, which reads as undecided, since a payload update cannot remove a
 * field. An undecided event has nothing to delete.
 *
 * @param {object[]} storedEvents - The collection's stored events
 * @returns {{event: object, links: null}[]}
 */
export function planStoryLinkDeletes(storedEvents) {
    return storedEvents.filter(isDecided).map(event => ({ event, links: null }));
}

/**
 * What a links import would change, one sentence each, for its confirmation popup.
 *
 * @param {{writes: object[], fileEventCount: number, storedEventCount: number, leftOutLinkCount: number}} plan - From planStoryLinkWrites
 * @returns {string[]}
 */
export function describeStoryLinksImport({ writes, fileEventCount, storedEventCount, leftOutLinkCount }) {
    const lines = [`${writes.length} of this collection's ${storedEventCount} events are in the file, and their links will be replaced.`];
    if (storedEventCount > writes.length) lines.push(`The other ${storedEventCount - writes.length} keep what they have.`);
    if (fileEventCount > writes.length) lines.push(`${fileEventCount - writes.length} events in the file are not in this collection, so they are skipped.`);
    if (leftOutLinkCount) lines.push(`${leftOutLinkCount} links reach events this collection does not hold, so they are left out.`);
    return lines;
}
