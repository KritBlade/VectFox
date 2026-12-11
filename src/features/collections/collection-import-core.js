/**
 * What an import of a collection file writes over, worked out before the Database Browser's Import a collection asks.
 * An import puts the file's collection in place of the one here with its ID (importCollection): its chunks, the
 * StoryArc lists and Entity-Lore record the file carries, its name, its locks, its auto-sync and its pause. These say
 * what a collection here loses, and what it keeps because the file carries none: VectFox 3.6 and earlier exported no
 * StoryArc lists. Pure: collection-export.js reads the collection here, and imports.
 */
import { parseCollectionId } from '../../shared/collection-ids.js';
import { counted } from '../../shared/counted.js';

/**
 * StoryArc's lists a file carries, each as importCollection writes it. A list the file lacks is left out, so the
 * collection's own stays: VectFox 3.6 and earlier exported neither.
 *
 * @param {object|undefined} fileSettings - The file's `settings`
 * @returns {{storyEntityMerges?: object, storyEntityHiddenNames?: string[]}}
 */
export function storyArcListsOfFile(fileSettings) {
    const lists = {};
    if (!fileSettings || typeof fileSettings !== 'object') return lists;
    if (Object.hasOwn(fileSettings, 'storyEntityMerges')) lists.storyEntityMerges = fileSettings.storyEntityMerges || {};
    if (Object.hasOwn(fileSettings, 'storyEntityHiddenNames')) lists.storyEntityHiddenNames = fileSettings.storyEntityHiddenNames || [];
    return lists;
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

// Each Merge into another name on StoryArc's Entity tab folds one name into the one kept.
const mergedNameCount = merges => Object.values(merges ?? {}).reduce((sum, others) => sum + (Array.isArray(others) ? others.length : 0), 0);
const hiddenNameCount = hiddenNames => (Array.isArray(hiddenNames) ? hiddenNames.length : 0);

/**
 * StoryArc's lists in words, or '' when they hold no name.
 * @param {object|undefined} merges
 * @param {string[]|undefined} hiddenNames
 * @returns {string}
 */
function storyArcListWords(merges, hiddenNames) {
    const words = [];
    const mergedCount = mergedNameCount(merges);
    const hiddenCount = hiddenNameCount(hiddenNames);
    if (mergedCount) words.push(`${counted(mergedCount, 'name')} merged into another`);
    if (hiddenCount) words.push(`${counted(hiddenCount, 'name')} hidden`);
    return words.join(', ');
}

/**
 * The confirm's line for StoryArc's lists a file carries, or null when it carries none, or they hold no name.
 * @param {object|undefined} fileSettings - The file's `settings`
 * @returns {{text: string, name: string}|null}
 */
export function storyArcListsLine(fileSettings) {
    const lists = storyArcListsOfFile(fileSettings);
    const words = storyArcListWords(lists.storyEntityMerges, lists.storyEntityHiddenNames);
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
    const fileLists = storyArcListsOfFile(file.settings);
    const replaced = [];

    if (here.chunkCount === null) {
        replaced.push({ text: 'Deleted:', name: 'any chunks it holds, which the backend could not count (see the console)' });
    } else if (here.chunkCount > 0) {
        replaced.push({ text: 'Deleted:', name: `${counted(here.chunkCount, 'chunk')}${here.hasStoryLinks ? ', with the StoryArc links of their events' : ''}` });
    }
    const hereMergedCount = mergedNameCount(meta.storyEntityMerges);
    if (hereMergedCount && fileLists.storyEntityMerges) {
        replaced.push({ text: "Names merged into another on StoryArc's Entity tab:", name: `${hereMergedCount}, with the file's ${mergedNameCount(fileLists.storyEntityMerges)}` });
    }
    const hereHiddenCount = hiddenNameCount(meta.storyEntityHiddenNames);
    if (hereHiddenCount && fileLists.storyEntityHiddenNames) {
        replaced.push({ text: "Names hidden on StoryArc's Entity tab:", name: `${hereHiddenCount}, with the file's ${hiddenNameCount(fileLists.storyEntityHiddenNames)}` });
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
        storyArcListWords(fileLists.storyEntityMerges ? undefined : meta.storyEntityMerges, fileLists.storyEntityHiddenNames ? undefined : meta.storyEntityHiddenNames),
        meta.entityLore && !file.settings?.entityLore ? "Entity-Lore's record of the entries it wrote" : '',
    ].filter(Boolean);
    const kept = keptWords.length ? [{ text: 'Kept, as the file carries none:', name: keptWords.join(', ') }] : [];
    return { replaced, kept };
}
