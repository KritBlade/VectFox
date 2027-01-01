/**
 * What an import of a collection file writes over, worked out before the Database Browser's Import a collection asks.
 * An import puts the file's collection in place of the one here with its ID (importCollection): its chunks, the
 * StoryArc lists and Entity-Lore record the file carries, its name, its locks, its auto-sync and its pause. These say
 * what a collection here loses, and what it keeps because the file carries none: an older VectFox exported fewer
 * StoryArc lists, and 3.6 none. Pure: collection-export.js reads the collection here, and imports.
 */
import { parseCollectionId } from '../../shared/collection-ids.js';
import { counted } from '../../shared/counted.js';

// Each Merge into another name on StoryArc's Entity tab folds one name into the one kept.
const mergedNameCount = merges => Object.values(merges ?? {}).reduce((sum, others) => sum + (Array.isArray(others) ? others.length : 0), 0);
const hiddenNameCount = hiddenNames => (Array.isArray(hiddenNames) ? hiddenNames.length : 0);
const nameCountByKey = valuesByName => Object.keys(valuesByName ?? {}).length;

/**
 * StoryArc's lists of a collection's names, which its record and a file's `settings` hold under the same fields: the
 * field of each, an empty one, how many names one holds, and what the Entity tab shows those names as, in the order the
 * confirm says them. Export, import and a branch's copy carry every list here (storyArcListsIn).
 */
const STORY_ARC_LISTS = Object.freeze([
    { field: 'storyEntityMerges', emptyList: {}, countNames: mergedNameCount, namesAre: 'merged into another' },
    { field: 'storyEntityCategories', emptyList: {}, countNames: nameCountByKey, namesAre: 'put in another category' },
    { field: 'storyEntityWordKinds', emptyList: {}, countNames: nameCountByKey, namesAre: 'sorted from everyday words' },
    { field: 'storyEntityWordKindsByUser', emptyList: {}, countNames: nameCountByKey, namesAre: 'sorted by hand' },
    { field: 'storyEntityHiddenNames', emptyList: [], countNames: hiddenNameCount, namesAre: 'hidden' },
]);

/**
 * StoryArc's lists in a collection's record or in a file's `settings`, as a file, an import or a branch's copy takes
 * them: copies, so no collection shares a list with another. A list it lacks is left out, so the collection an import
 * writes over keeps its own.
 *
 * @param {object|undefined} record - From getCollectionMeta, or a file's `settings`
 * @returns {{storyEntityMerges?: object, storyEntityCategories?: object, storyEntityWordKinds?: object,
 *   storyEntityWordKindsByUser?: object, storyEntityHiddenNames?: string[]}}
 */
export function storyArcListsIn(record) {
    if (!record || typeof record !== 'object') return {};
    return Object.fromEntries(STORY_ARC_LISTS
        .filter(({ field }) => Object.hasOwn(record, field))
        .map(({ field, emptyList }) => [field, structuredClone(record[field] || emptyList)]));
}

/**
 * The name a file gives its collection when someone typed one. An export of a collection with no typed name carries
 * its ID as the name, so no ID is a typed name: neither the file's, nor the one it is imported under, nor any other
 * VectFox collection ID (parseCollectionId), as a file whose ID was changed by hand still carries the old one as its
 * name. With none, the imported collection shows the automatic name.
 *
 * @param {object|undefined} sourceCollection - The file's `collection`
 * @param {string} sourceId - The ID it is imported under, before it moves to this backend and account
 * @returns {string|undefined}
 */
export function typedNameOfFile(sourceCollection, sourceId) {
    const name = sourceCollection?.name;
    if (!name || name === sourceCollection.id || name === sourceId) return undefined;
    return parseCollectionId(name).format === 'vectfox' ? undefined : name;
}

/**
 * StoryArc's lists in words, or '' when they hold no name.
 * @param {object} lists - From storyArcListsIn
 * @returns {string}
 */
function storyArcListWords(lists) {
    return STORY_ARC_LISTS
        .map(({ field, countNames, namesAre }) => ({ count: countNames(lists[field]), namesAre }))
        .filter(({ count }) => count > 0)
        .map(({ count, namesAre }) => `${counted(count, 'name')} ${namesAre}`)
        .join(', ');
}

/**
 * The confirm's line for StoryArc's lists a file carries, or null when it carries none, or they hold no name.
 * @param {object|undefined} fileSettings - The file's `settings`
 * @returns {{text: string, name: string}|null}
 */
export function storyArcListsLine(fileSettings) {
    const words = storyArcListWords(storyArcListsIn(fileSettings));
    return words ? { text: "StoryArc's Entity tab:", name: words } : null;
}

/**
 * What importing a file writes over in the collection here with its ID, and what of that collection stays because the
 * file carries none, each as lines of the confirm. Both are empty when nothing here has the ID, or the collection that
 * has it holds nothing the import changes.
 *
 * @param {object} here - The collection here with the file's ID
 * @param {number|null} here.chunkCount - Its chunks; null when the backend could not count them
 * @param {boolean} here.hasStoryLinks - Whether its events can carry StoryArc links
 * @param {object} here.meta - Its record, as getCollectionMeta reads it
 * @param {number} here.chatLockCount - The chats it is locked to
 * @param {number} here.characterLockCount - The characters it is locked to
 * @param {{settings?: object, typedName?: string}} file - The file's `settings`, and the name typedNameOfFile gives it
 * @returns {{replaced: {text: string, name?: string}[], kept: {text: string, name: string}[]}}
 */
export function describeImportOverCollection(here, file) {
    const { meta } = here;
    const fileLists = storyArcListsIn(file.settings);
    const keptLists = storyArcListsIn(meta);
    const replaced = [];

    if (here.chunkCount === null) {
        replaced.push({ text: 'Deleted:', name: 'any chunks it holds, which the backend could not count (see the console)' });
    } else if (here.chunkCount > 0) {
        replaced.push({ text: 'Deleted:', name: `${counted(here.chunkCount, 'chunk')}${here.hasStoryLinks ? ', with the StoryArc links of their events' : ''}` });
    }
    for (const { field, countNames, namesAre } of STORY_ARC_LISTS) {
        if (!fileLists[field]) continue;
        delete keptLists[field];
        const hereCount = countNames(meta[field]);
        if (hereCount) replaced.push({ text: `Names ${namesAre} on StoryArc's Entity tab:`, name: `${hereCount}, with the file's ${countNames(fileLists[field])}` });
    }
    if (meta.entityLore && file.settings?.entityLore) {
        replaced.push({ text: "Entity-Lore's record of the entries it wrote:", name: "with the file's" });
    }
    if (meta.displayName && meta.displayName !== file.typedName) {
        replaced.push({ text: 'Name:', name: `${meta.displayName}, with ${file.typedName ?? 'the automatic name'}` });
    }
    const lockWords = [
        here.chatLockCount ? counted(here.chatLockCount, 'chat') : '',
        here.characterLockCount ? counted(here.characterLockCount, 'character') : '',
    ].filter(Boolean);
    if (lockWords.length) replaced.push({ text: 'Locked to:', name: `${lockWords.join(' and ')}, unlocked` });
    if (meta.autoSync) replaced.push({ text: 'Auto-sync:', name: 'on, turned off' });
    if (meta.enabled === false) replaced.push({ text: 'Paused:', name: 'yes, resumed' });

    const keptWords = [
        storyArcListWords(keptLists),
        meta.entityLore && !file.settings?.entityLore ? "Entity-Lore's record of the entries it wrote" : '',
    ].filter(Boolean);
    const kept = keptWords.length ? [{ text: 'Kept, as the file carries none:', name: keptWords.join(', ') }] : [];
    return { replaced, kept };
}
