/**
 * ============================================================================
 * STORY ARC ENTITIES, SAVED
 * ============================================================================
 * Where a collection's entity merges, the categories its names were put in, which of
 * them are everyday words and the names the Entity tab hides live: its metadata, which
 * Export and Import carry. What they mean is in story-arc-entity-core.js. Hidden names
 * are read by the Entity tab, and by Entity-Lore, which lists and writes the rows left
 * once they and the everyday words are out (shownEntityRows).
 * ============================================================================
 */

import { getCollectionMeta, setCollectionMeta } from '../collections/index.js';
import { separateHiddenEntities } from './story-arc-entity-core.js';

/**
 * How the names of the collections a turn reads read. A chat normally has one; with more,
 * a later collection's kept name, category or word kind wins. What the user said a name is
 * wins over what a check said.
 *
 * @param {string[]} collectionKeys - Registry keys
 * @returns {import('./story-arc-entity-core.js').EntityNameRules}
 */
export function readEntityNameRules(collectionKeys) {
    const metas = collectionKeys.map(key => getCollectionMeta(key));
    return {
        merges: Object.assign({}, ...metas.map(meta => meta.storyEntityMerges)),
        categories: Object.assign({}, ...metas.map(meta => meta.storyEntityCategories)),
        wordKinds: Object.assign({}, ...metas.map(meta => meta.storyEntityWordKinds), ...metas.map(meta => meta.storyEntityWordKindsByUser)),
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
 * The rows of a collection that stand for someone or something of the story: every row but those of a name the Entity
 * tab hides, in any case (separateHiddenEntities), and of an everyday word. Entity-Lore lists and writes these alone.
 *
 * @param {string} collectionKey - Registry key
 * @param {{name: string, isEverydayWord: boolean}[]} rows - From listEntities, or rows that carry what its rows say
 * @returns {object[]} a new array
 */
export function shownEntityRows(collectionKey, rows) {
    return separateHiddenEntities(rows, readHiddenEntityNames(collectionKey)).shownRows.filter(row => !row.isEverydayWord);
}

/**
 * @param {string} collectionKey - Registry key
 * @param {string[]} hiddenNames
 */
export function saveHiddenEntityNames(collectionKey, hiddenNames) {
    setCollectionMeta(collectionKey, { storyEntityHiddenNames: hiddenNames });
}
