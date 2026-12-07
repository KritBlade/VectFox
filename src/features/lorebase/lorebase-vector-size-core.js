/**
 * LoreBase's vectors of another size than the embedding model makes. Pure: no host imports. What each entry whose
 * vectors were not written says (vectorSizeMismatchDetail), and the question before LoreBase deletes them to write them
 * again (vectorRewriteConfirmLines, asked by lorebase-vector-size.js). In the account's own Qdrant collection,
 * vf_lorebase_<account>, LoreBase can delete them all and write them again at the new size. vectfox_main, where
 * "One shared collection" puts them, holds chat memory too, so there the way out is the embedding model used before.
 * Either way the keys collection stays: it holds no vectors.
 */
import { counted } from '../../shared/counted.js';

/** Similharity's collection of LoreBase's keys: it holds no vectors, so a new embedding model never needs it deleted. */
export const LOREBASE_KEYS_COLLECTION = 'vectfox_lorebase_keys';

const KEEP_KEYS = `Keep ${LOREBASE_KEYS_COLLECTION} in Qdrant: it holds your keys, not vectors.`;

/**
 * What an entry whose vectors were not written says, as its failure and in the popup a wrong setup raises.
 * @param {{collection: string, storedSize: number|null, modelSize: number|null}} mismatch - The insert error's
 *   vectorSizeMismatch (features/vector-backend/qdrant.js)
 * @param {{isAccountCollection: boolean}} where - isAccountCollection: whether the collection is the account's own
 *   LoreBase collection, which LoreBase may delete
 * @returns {string}
 */
export function vectorSizeMismatchDetail({ collection, storedSize, modelSize }, { isAccountCollection }) {
    const sizes = storedSize && modelSize
        ? `are size ${storedSize}, and your embedding model makes size ${modelSize}`
        : 'are another size than your embedding model makes';
    const wayOut = isAccountCollection
        ? 'Press Generate vectors and agree to delete them: VectFox writes them again with your embedding model.'
        : `"One shared collection" keeps your chat memory in ${collection} too, so switch back to the embedding model you used.`;
    return `LoreBase's vectors in ${collection} ${sizes}, so none were written. ${wayOut} ${KEEP_KEYS}`;
}

/**
 * The question before LoreBase deletes the account's own collection to write its vectors again: why, what goes, how
 * much of it, and what stays.
 * @param {{collection: string, storedSize: number|null, modelSize: number|null}} mismatch - As vectorSizeMismatchDetail
 *   takes it
 * @param {{bookCount: number, partCount: number}|null} held - What the collection holds, or null when it could not be
 *   counted
 * @returns {object[]} confirmPopup's lines
 */
export function vectorRewriteConfirmLines({ collection, storedSize, modelSize }, held) {
    const why = storedSize && modelSize
        ? {
            icon: 'fa-triangle-exclamation',
            parts: [
                { text: "LoreBase's vectors are size " }, { name: storedSize }, { text: ', and your embedding model makes size ' }, { name: modelSize },
                { text: ', so no new vectors fit beside them.' },
            ],
        }
        : { icon: 'fa-triangle-exclamation', text: "LoreBase's vectors are another size than your embedding model makes, so no new vectors fit beside them." };
    return [
        why,
        { text: "Delete every LoreBase vector of this account, and write them again with your embedding model?", status: 'danger' },
        { text: 'Qdrant collection:', name: collection },
        { text: 'Vectors:', name: held ? `${counted(held.partCount, 'part')} of ${counted(held.bookCount, 'lorebook')}` : 'not counted, as Similharity could not list them' },
        { text: 'Your keys, selections and locks stay. Writing the vectors again calls your embedding model, not the LoreBase model.' },
        { text: KEEP_KEYS },
        { text: 'Delete and write again deletes them now. Not now keeps them, and LoreBase writes no new vectors.' },
    ];
}
