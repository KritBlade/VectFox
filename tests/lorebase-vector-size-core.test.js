/**
 * LoreBase's vectors of another size than the embedding model makes, the pure part
 * (src/features/lorebase/lorebase-vector-size-core.js): what an entry whose vectors were not written says, in the
 * account's own collection the way to write them again and in vectfox_main the model used before, the keys collection
 * kept either way; and the question before the account's own collection is deleted, naming the collection, both
 * sizes, how many parts of how many lorebooks go, and what stays, or that they could not be counted.
 */
import { describe, expect, it } from 'vitest';
import { dialogLineSegments } from '../src/sillytavern/popup-core.js';
import { LOREBASE_KEYS_COLLECTION, vectorRewriteConfirmLines, vectorSizeMismatchDetail } from '../src/features/lorebase/lorebase-vector-size-core.js';

const OWN = { collection: 'vf_lorebase_heron', storedSize: 1024, modelSize: 4096 };
// A line as the dialog shows it: its fixed words and its values in order.
const shownText = line => dialogLineSegments(line).map(segment => segment.key ?? segment.value ?? '').join('');

describe('what an entry whose vectors were not written says', () => {
    it("names the account's own collection, both sizes and the way to write them again, and keeps the keys collection", () => {
        expect(vectorSizeMismatchDetail(OWN, { isAccountCollection: true })).toBe(
            "LoreBase's vectors in vf_lorebase_heron are size 1024, and your embedding model makes size 4096, so none were written. "
            + 'Press Generate vectors and agree to delete them: VectFox writes them again with your embedding model. '
            + `Keep ${LOREBASE_KEYS_COLLECTION} in Qdrant: it holds your keys, not vectors.`,
        );
    });

    it('sends vectfox_main back to the embedding model used before, as it holds chat memory too', () => {
        const detail = vectorSizeMismatchDetail({ ...OWN, collection: 'vectfox_main' }, { isAccountCollection: false });
        expect(detail).toContain('"One shared collection" keeps your chat memory in vectfox_main too, so switch back to the embedding model you used.');
        expect(detail).not.toContain('Generate vectors');
        expect(detail).toContain(`Keep ${LOREBASE_KEYS_COLLECTION} in Qdrant`);
    });

    it('says the sizes differ when Qdrant named neither', () => {
        expect(vectorSizeMismatchDetail({ collection: 'vf_lorebase_heron', storedSize: null, modelSize: null }, { isAccountCollection: true }))
            .toMatch(/^LoreBase's vectors in vf_lorebase_heron are another size than your embedding model makes, so none were written\. /);
    });
});

describe('the question before the account\'s own collection is deleted', () => {
    it('names both sizes, the collection, how many parts of how many lorebooks go, and what stays', () => {
        const lines = vectorRewriteConfirmLines(OWN, { bookCount: 12, partCount: 1379 }).map(shownText);
        expect(lines).toEqual([
            "LoreBase's vectors are size 1024, and your embedding model makes size 4096, so no new vectors fit beside them.",
            'Delete every LoreBase vector of this account, and write them again with your embedding model?',
            'Qdrant collection: vf_lorebase_heron',
            'Vectors: 1379 parts of 12 lorebooks',
            'Your keys, selections and locks stay. Writing the vectors again calls your embedding model, not the LoreBase model.',
            `Keep ${LOREBASE_KEYS_COLLECTION} in Qdrant: it holds your keys, not vectors.`,
            'Delete and write again deletes them now. Not now keeps them, and LoreBase writes no new vectors.',
        ]);
        expect(vectorRewriteConfirmLines(OWN, { bookCount: 1, partCount: 1 }).map(shownText)[3]).toBe('Vectors: 1 part of 1 lorebook');
    });

    it('says when what goes could not be counted, and when Qdrant named no sizes', () => {
        const lines = vectorRewriteConfirmLines({ collection: 'vf_lorebase_heron', storedSize: null, modelSize: null }, null).map(shownText);
        expect(lines[0]).toBe("LoreBase's vectors are another size than your embedding model makes, so no new vectors fit beside them.");
        expect(lines[3]).toBe('Vectors: not counted, as Similharity could not list them');
    });
});
