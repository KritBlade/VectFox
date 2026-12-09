/**
 * ============================================================================
 * EVENTBASE WRITE TURNS
 * ============================================================================
 * The two kinds of write to a collection's events that must never cross. A
 * text edit writes an event's whole point again, payload and all, from the
 * point as stored when it starts (eventbase-event-edits.js). A field write sets
 * some of a point's payload fields and keeps the rest (writeStoredFields):
 * StoryArc's links (`story_links`), an event's importance, a field the Chunk
 * Visualizer saves alone. A field written between a text edit's read and its
 * write would be put back to what the read held. So, per collection, field
 * writes go on together, and a text edit goes alone: it waits for the field
 * writes under way, and the writes that come after it wait for it. Every write
 * to a collection takes its turn in the order it came (src/shared/call-queue.js).
 *
 * The turns last as long as the page, and hold within it only.
 * ============================================================================
 */

import { CallQueue } from '../../shared/call-queue.js';
import { updateChunkMetadata } from '../vector-backend/index.js';

/** Each collection's writes, in their turns. @type {Map<string, CallQueue>} */
const writesByCollection = new Map();

function writesOf(collectionId) {
    let writes = writesByCollection.get(collectionId);
    if (!writes) {
        writes = new CallQueue();
        writesByCollection.set(collectionId, writes);
    }
    return writes;
}

/**
 * Run one field write to a collection's point: beside the collection's other field writes, but never while a text
 * edit holds the collection, which it waits for.
 * @template T
 * @param {string} collectionId
 * @param {() => Promise<T>} write
 * @returns {Promise<T>} What the write answers; its failure is the caller's
 */
export function inFieldWriteTurn(collectionId, write) {
    return writesOf(collectionId).run(write);
}

/**
 * Set fields of a stored point's payload and keep the rest (Similharity's payload route), in the collection's field
 * write turn. The one way VectFox writes a field of a stored event alone.
 * @param {string} collectionId
 * @param {number|string} hash - The point's hash
 * @param {object} fields - The payload fields to set, by their stored names
 * @param {object} settings - VectFox settings
 * @returns {Promise<unknown>} What the backend answers
 * @throws {Error} When the write does not get through
 */
export function writeStoredFields(collectionId, hash, fields, settings) {
    return inFieldWriteTurn(collectionId, () => updateChunkMetadata(collectionId, hash, fields, settings));
}

/**
 * Run a text edit of a collection's event alone: after the collection's writes queued before it, while the writes that
 * come meanwhile wait for it.
 * @template T
 * @param {string} collectionId
 * @param {() => Promise<T>} edit
 * @returns {Promise<T>} What the edit answers; its failure is the caller's, and ends its turn all the same
 */
export function inTextEditTurn(collectionId, edit) {
    return writesOf(collectionId).run(edit, { isAlone: true });
}
