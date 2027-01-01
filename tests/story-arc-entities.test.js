/**
 * How StoryArc's Entity tab saves and reads what it knows of a collection's names (src/features/eventbase/
 * story-arc-entities.js), on the real collection metadata: the merges and the categories go in the collection's own
 * metadata, a collection saved before any of them was there reads as having none, and with more than one collection
 * read, a later one's kept name, category or word kind wins. What the user said a name is wins over what any check said,
 * and a check's answers go in beside the earlier ones.
 * Entity-Lore gets the rows left once the names the tab hides and the everyday words are out.
 *
 * Names are made up and match no story.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../extensions.js', () => ({ extension_settings: {} }));
vi.mock('../../../../../script.js', () => ({ saveSettingsDebounced: () => {} }));
vi.mock('../src/sillytavern/log.js', () => ({ log: { error: () => {}, warn: () => {}, verbose: () => {}, trace: () => {} } }));
vi.mock('../src/features/collections/index.js', async () => {
    const { getCollectionMeta, setCollectionMeta } = await import('../src/features/collections/collection-metadata.js');
    return { getCollectionMeta, setCollectionMeta };
});

import { extension_settings } from '../../../../extensions.js';
import {
    hasCheckedNames, readEntityNameRules, readWordKindsByUser, saveCheckedWordKinds, saveEntityCategories, saveEntityMerges, saveHiddenEntityNames, saveWordKindByUser,
    shownEntityRows,
} from '../src/features/eventbase/story-arc-entities.js';

const HARBOR = 'qdrant:vf_eventbase_qdrant_wren_harbor';
const LIGHTHOUSE = 'qdrant:vf_eventbase_qdrant_wren_lighthouse';

beforeEach(() => {
    extension_settings.vectfox = { collections: {} };
});

describe('readEntityNameRules', () => {
    it('reads what was saved for the collection, each list on its own', () => {
        saveEntityMerges(HARBOR, { Orrin: ['Keeper'] });
        saveEntityCategories(HARBOR, { orrin: 'people' });
        saveEntityMerges(HARBOR, { Orrin: ['Keeper', 'Old Orrin'] });

        expect(readEntityNameRules([HARBOR])).toEqual({ merges: { Orrin: ['Keeper', 'Old Orrin'] }, categories: { orrin: 'people' }, wordKinds: {} });
        expect(readEntityNameRules([LIGHTHOUSE])).toEqual({ merges: {}, categories: {}, wordKinds: {} });
    });

    it('reads a collection saved before categories and word kinds as having none', () => {
        extension_settings.vectfox.collections[HARBOR] = { storyEntityMerges: { Orrin: ['Keeper'] } };
        expect(readEntityNameRules([HARBOR])).toEqual({ merges: { Orrin: ['Keeper'] }, categories: {}, wordKinds: {} });
    });

    it('takes a later collection\'s kept name and category where two differ', () => {
        saveEntityMerges(HARBOR, { Orrin: ['Keeper'], Vell: ['the harbor'] });
        saveEntityCategories(HARBOR, { orrin: 'people', vell: 'people' });
        saveEntityMerges(LIGHTHOUSE, { Orrin: ['Lamplighter'] });
        saveEntityCategories(LIGHTHOUSE, { vell: 'locations' });

        expect(readEntityNameRules([HARBOR, LIGHTHOUSE])).toEqual({
            merges: { Orrin: ['Lamplighter'], Vell: ['the harbor'] },
            categories: { orrin: 'people', vell: 'locations' },
            wordKinds: {},
        });
    });

    it('takes what the user said a name is over what a check said, then the later collection', () => {
        extension_settings.vectfox.collections = {
            [HARBOR]: { storyEntityWordKinds: { keeper: 'name', master: 'name', dawn: 'everyday_word' }, storyEntityWordKindsByUser: { master: 'everyday_word' } },
            [LIGHTHOUSE]: { storyEntityWordKinds: { keeper: 'everyday_word', master: 'name' } },
        };
        expect(readEntityNameRules([HARBOR, LIGHTHOUSE]).wordKinds).toEqual({ keeper: 'everyday_word', master: 'everyday_word', dawn: 'everyday_word' });
        expect(readEntityNameRules([LIGHTHOUSE]).wordKinds).toEqual({ keeper: 'everyday_word', master: 'name' });
    });

    it('reads no collection as no rules', () => {
        expect(readEntityNameRules([])).toEqual({ merges: {}, categories: {}, wordKinds: {} });
    });
});

describe('what a name check said', () => {
    it('is saved beside what earlier checks said, in place of their answer for the same name', () => {
        saveCheckedWordKinds(HARBOR, { keeper: 'name', orrin: 'name' });
        saveCheckedWordKinds(HARBOR, { keeper: 'everyday_word', dawn: 'everyday_word' });
        expect(readEntityNameRules([HARBOR]).wordKinds).toEqual({ keeper: 'everyday_word', orrin: 'name', dawn: 'everyday_word' });
        expect(readEntityNameRules([LIGHTHOUSE]).wordKinds).toEqual({});
    });

    it('leaves what the user said, which still wins', () => {
        extension_settings.vectfox.collections[HARBOR] = { storyEntityWordKindsByUser: { keeper: 'name' } };
        saveCheckedWordKinds(HARBOR, { keeper: 'everyday_word' });
        expect(readWordKindsByUser(HARBOR)).toEqual({ keeper: 'name' });
        expect(readEntityNameRules([HARBOR]).wordKinds).toEqual({ keeper: 'name' });
    });

    it('tells a collection that had a check from one that had none, whatever the user said there', () => {
        expect(hasCheckedNames(HARBOR)).toBe(false);
        extension_settings.vectfox.collections[HARBOR] = { storyEntityWordKindsByUser: { keeper: 'name' } };
        expect(hasCheckedNames(HARBOR)).toBe(false);
        saveCheckedWordKinds(HARBOR, {});
        expect(hasCheckedNames(HARBOR)).toBe(false);
        saveCheckedWordKinds(HARBOR, { orrin: 'name' });
        expect(hasCheckedNames(HARBOR)).toBe(true);
        expect(readWordKindsByUser(LIGHTHOUSE)).toEqual({});
    });
});

describe('what the user said a name is', () => {
    it('is saved for the name in any case, beside what they said of others, and wins over a check before and after it', () => {
        saveCheckedWordKinds(HARBOR, { keeper: 'everyday_word', dawn: 'name' });
        saveWordKindByUser(HARBOR, 'Keeper', 'name');
        saveWordKindByUser(HARBOR, 'Dawn', 'everyday_word');
        expect(readWordKindsByUser(HARBOR)).toEqual({ keeper: 'name', dawn: 'everyday_word' });
        saveCheckedWordKinds(HARBOR, { keeper: 'everyday_word' });
        expect(readEntityNameRules([HARBOR]).wordKinds).toEqual({ keeper: 'name', dawn: 'everyday_word' });

        saveWordKindByUser(HARBOR, 'KEEPER', 'everyday_word');
        expect(readWordKindsByUser(HARBOR)).toEqual({ keeper: 'everyday_word', dawn: 'everyday_word' });
        expect(readWordKindsByUser(LIGHTHOUSE)).toEqual({});
    });
});

describe('shownEntityRows', () => {
    it('leaves out the rows of hidden names, in any case, and of everyday words', () => {
        const rows = [
            { name: 'Orrin', otherNames: [], isEverydayWord: false },
            { name: 'the guard', otherNames: [], isEverydayWord: true },
            { name: 'Vell', otherNames: [], isEverydayWord: false },
        ];
        saveHiddenEntityNames(HARBOR, ['vell']);
        expect(shownEntityRows(HARBOR, rows)).toEqual([rows[0]]);
        expect(shownEntityRows(LIGHTHOUSE, rows)).toEqual([rows[0], rows[2]]);
    });
});
