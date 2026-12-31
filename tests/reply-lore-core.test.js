/**
 * The lore of a reply, the pure rules (src/features/reply-lore/reply-lore-core.js): the entries SillyTavern's World Info
 * scan activated, by book, LoreBase's picks each with Jev's chance and the parts it sent when it has them, and every other
 * entry as SillyTavern's own, with what fired it; and how many each chose.
 */
import { describe, expect, it } from 'vitest';
import { LOREBASE_SOURCE, SILLYTAVERN_SOURCE, replyLoreBooks, replyLoreCounts } from '../src/features/reply-lore/reply-lore-core.js';

const titleOf = entry => entry.comment || `entry ${entry.uid}`;
const PICKS = {
    'Harbor Atlas.0': { bookName: 'Harbor Atlas', uid: 0, title: 'Lighthouse of Vell', jevChance: null, sentParts: null },
    'Keeper Notes.7': { bookName: 'Keeper Notes', uid: 7, title: "Oil's Store", jevChance: 0.82, sentParts: { indexes: [0, 2], count: 7, tokens: 90 } },
};
const loreBasePickOf = entry => PICKS[`${entry.world}.${entry.uid}`] ?? null;
const sillyTavern = (uid, title) => ({ uid, title, source: SILLYTAVERN_SOURCE, jevChance: null, sentParts: null, activation: null });
const loreBase = (uid, title, chosen) => ({ uid, title, source: LOREBASE_SOURCE, ...chosen, activation: null });

describe('replyLoreBooks', () => {
    it("lists each of LoreBase's picks and every other entry as SillyTavern's own, under its own book, in the scan's order", () => {
        const activated = [
            { world: 'Tide Tables', uid: 3, comment: 'Spring tides' },
            { world: 'Harbor Atlas', uid: 0, comment: 'Lighthouse', content: '<VectLorebook>…</VectLorebook>' },
            { world: 'Harbor Atlas', uid: 2, comment: '' },
            { world: 'Keeper Notes', uid: 7, comment: '' },
        ];
        expect(replyLoreBooks(activated, loreBasePickOf, titleOf)).toEqual([
            { bookName: 'Tide Tables', entries: [sillyTavern(3, 'Spring tides')] },
            {
                bookName: 'Harbor Atlas',
                entries: [loreBase(0, 'Lighthouse of Vell', { jevChance: null, sentParts: null }), sillyTavern(2, 'entry 2')],
            },
            {
                bookName: 'Keeper Notes',
                entries: [loreBase(7, "Oil's Store", { jevChance: 0.82, sentParts: { indexes: [0, 2], count: 7, tokens: 90 } })],
            },
        ]);
    });

    it("gives SillyTavern's own entries what fired them, and LoreBase's picks none, as the scan said", () => {
        const activationOf = entry => (entry.uid === 3 ? { primaryKey: 'spring tide', loop: 2 } : null);
        const books = replyLoreBooks([{ world: 'Tide Tables', uid: 3, comment: 'Spring tides' }, { world: 'Harbor Atlas', uid: 0 }], loreBasePickOf, titleOf, activationOf);
        expect(books.flatMap(book => book.entries).map(entry => [entry.title, entry.activation]))
            .toEqual([['Spring tides', { primaryKey: 'spring tide', loop: 2 }], ['Lighthouse of Vell', null]]);
    });

    it('lists nothing for a scan with no entry', () => {
        expect(replyLoreBooks([], loreBasePickOf, titleOf)).toEqual([]);
        expect(replyLoreBooks(null, loreBasePickOf, titleOf)).toEqual([]);
    });
});

describe('replyLoreCounts', () => {
    it('counts the entries LoreBase picked and those SillyTavern chose', () => {
        const books = replyLoreBooks([{ world: 'Harbor Atlas', uid: 0 }, { world: 'Tide Tables', uid: 3 }, { world: 'Keeper Notes', uid: 7 }], loreBasePickOf, titleOf);
        expect(replyLoreCounts(books)).toEqual({ loreBase: 2, sillyTavern: 1 });
    });
});
