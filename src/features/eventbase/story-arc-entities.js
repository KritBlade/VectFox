/**
 * ============================================================================
 * STORY ARC ENTITIES, SAVED
 * ============================================================================
 * Where a collection's entity merges, the categories its names were put in and the
 * names the Entity tab hides live: its metadata, which Export and Import carry. What
 * they mean is in story-arc-entity-core.js. Hidden names are read by the Entity tab,
 * and by Entity-Lore, which lists and writes the rows the tab shows (shownEntityRows).
 * ============================================================================
 */

import { getCollectionMeta, setCollectionMeta } from '../collections/index.js';
import { separateHiddenEntities } from './story-arc-entity-core.js';

/**
 * How the names of the collections a turn reads read. A chat normally has one; with more,
 * a later collection's kept name or category wins.
 *
 * @param {string[]} collectionKeys - Registry keys
 * @returns {import('./story-arc-entity-core.js').EntityNameRules}
 */
export function readEntityNameRules(collectionKeys) {
    const metas = collectionKeys.map(key => getCollectionMeta(key));
    return {
        merges: Object.assign({}, ...metas.map(meta => meta.storyEntityMerges)),
        categories: Object.assign({}, ...metas.map(meta => meta.storyEntityCategories)),
    };
}

/**
 * @param {string} collectionKey - Registry key
 * @param {Record<string, string[]>} merges
 */
export function saveEntityMerges(collectionKey, merges) {
    setCollectionMeta(collectionKey, { storyEntityMerges: merges });
}

/**
 * @param {string} collectionKey - Registry key
 * @param {Record<string, string>} categories - Of EntityNameRules
 */
export function saveEntityCategories(collectionKey, categories) {
    setCollectionMeta(collectionKey, { storyEntityCategories: categories });
}

/**
 * The kept names the Entity tab keeps off its list, and Entity-Lore off its own. StoryArc still reads every one of them.
 *
 * @param {string} collectionKey - Registry key
 * @returns {string[]}
 */
export function readHiddenEntityNames(collectionKey) {
    const hiddenNames = getCollectionMeta(collectionKey).storyEntityHiddenNames;
    return Array.isArray(hiddenNames) ? hiddenNames : [];
}

/**
 * The rows the Entity tab shows for a collection: every row but those of a name it hides, in any case
 * (separateHiddenEntities). Entity-Lore lists and writes these alone.
 *
 * @param {string} collectionKey - Registry key
 * @param {{name: string}[]} rows - From listEntities, or rows that carry its names
 * @returns {object[]} a new array
 */
export function shownEntityRows(collectionKey, rows) {
    return separateHiddenEntities(rows, readHiddenEntityNames(collectionKey)).shownRows;
}

/**
 * @param {string} collectionKey - Registry key
 * @param {string[]} hiddenNames
 */
export function saveHiddenEntityNames(collectionKey, hiddenNames) {
    setCollectionMeta(collectionKey, { storyEntityHiddenNames: hiddenNames });
}
