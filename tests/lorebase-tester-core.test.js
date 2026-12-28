/**
 * LoreBase's tester, the pure rules (src/features/lorebase/lorebase-tester-core.js, plan §5.10 of InternalProject/
 * Vectfox/plans/executed/lorebook-semantic-overhaul-passage-index.md): a reply's report joins each pick with Luna's reasons,
 * the entry it sends whole as the World Info scan gets it, and whether the lore budget left it out or it is as big as
 * SillyTavern's whole World Info budget; lists the selected entries the pick skipped; keeps a failed pick; counts the picks' tokens; and finds what SillyTavern's keys would send
 * among the entries a scan as SillyTavern alone activated.
 */
import { describe, expect, it } from 'vitest';

const { pickTokens, replyReport, selectedTextsSentByKeys } = await import('../src/features/lorebase/lorebase-tester-core.js');

const lighthouse = {
    uid: 0, comment: 'Lighthouse of Vell',
    content: '[Overview]\nThe lighthouse stands on the north cliff of Vell.\n[Keepers]\nKeeper Orrin tends the lamp each night.',
};
const tidewardens = { uid: 1, comment: 'Tidewardens', content: '@@activate\nThe tidewardens read the harbor bells.' };
const oldPier = { uid: 2, comment: 'Old Pier', content: 'The old pier fell in the long storm.' };
const fogSeason = { uid: 4, comment: 'Fog Season', content: 'Fog closes the strait each spring.' };
const books = [
    { bookName: 'Harbor Atlas', entries: [lighthouse, tidewardens, oldPier] },
    { bookName: 'Wren Journal', entries: [fogSeason] },
];
const picked = (bookName, entry, number, certain = true) => ({
    number, bookName, uid: entry.uid, title: entry.comment, basis: 'named in the chat', certain, why: `why ${number}`, needs: `needs ${number}`,
});
const timeout = new Error('timed out');
// Three picks, the lore budget full before the third.
const lore = {
    contentCount: 4,
    picks: [picked('Harbor Atlas', lighthouse, 1), picked('Harbor Atlas', tidewardens, 2, false), picked('Wren Journal', fogSeason, 4)],
    unreadItemCount: 1,
    pickSeconds: 2.5,
    sentPicks: [
        { bookName: 'Harbor Atlas', uid: 0, title: 'Lighthouse of Vell', hasFrame: false },
        { bookName: 'Harbor Atlas', uid: 1, title: 'Tidewardens', hasFrame: false },
    ],
    oversizedPicks: [],
    failure: null,
};
const wordCount = async text => text.split(/\s+/u).filter(Boolean).length;

describe("a reply's report", () => {
    it("joins each pick with Luna's reasons, the entry it sends whole, and whether the lore budget left it out", () => {
        const report = replyReport({ lore, books, seconds: 3.2 });
        const reasons = (number, certain = true) => ({ basis: 'named in the chat', certain, why: `why ${number}`, needs: `needs ${number}`, yes: null });
        expect(report.picks).toEqual([
            { bookName: 'Harbor Atlas', uid: 0, title: 'Lighthouse of Vell', ...reasons(1), wholeText: lighthouse.content, isSent: true, isOversized: false, scanOutcome: null },
            {
                bookName: 'Harbor Atlas', uid: 1, title: 'Tidewardens', ...reasons(2, false), wholeText: 'The tidewardens read the harbor bells.',
                isSent: true, isOversized: false, scanOutcome: null,
            },
            { bookName: 'Wren Journal', uid: 4, title: 'Fog Season', ...reasons(4), wholeText: fogSeason.content, isSent: false, isOversized: false, scanOutcome: null },
        ]);
    });

    it("tells a pick as big as SillyTavern's whole World Info budget from one the lore budget left out", () => {
        const { picks } = replyReport({ lore: { ...lore, oversizedPicks: [{ bookName: 'Wren Journal', uid: 4, title: 'Fog Season' }] }, books, seconds: 3.2 });
        expect(picks.map(pick => [pick.title, pick.isSent, pick.isOversized])).toEqual([
            ['Lighthouse of Vell', true, false], ['Tidewardens', true, false], ['Fog Season', false, true],
        ]);
    });

    it('lists the selected entries the pick skipped, and the seconds', () => {
        const report = replyReport({ lore, books, seconds: 3.2 });
        expect(report.skipped).toEqual([{ bookName: 'Harbor Atlas', uid: 2, title: 'Old Pier' }]);
        expect(report.failure).toBeNull();
        expect(report.seconds).toEqual({ search: null, pick: 2.5, total: 3.2 });
        expect([report.contentCount, report.unreadItemCount]).toEqual([4, 1]);
        expect(report.search).toBeNull();
    });

    it("keeps Fast and Cheap [Jev]'s search: the seats, the entries it kept, and its seconds", () => {
        const searched = replyReport({ lore: { ...lore, search: { seats: 100, poolCount: 100, seconds: 0.6 } }, books, seconds: 1.8 });
        expect(searched.search).toEqual({ seats: 100, poolCount: 100 });
        expect(searched.seconds.search).toBe(0.6);
        const unsearched = replyReport({ lore: { ...lore, search: { seats: 100, poolCount: null, seconds: null } }, books, seconds: 1.2 });
        expect(unsearched.search).toEqual({ seats: 100, poolCount: null });
        expect(unsearched.seconds.search).toBeNull();
    });

    it("keeps High Accuracy's pick tokens, those read from the provider's cache among them, and none when the call reported none", () => {
        expect(replyReport({ lore: { ...lore, pickTokens: { prompt: 15070, cached: 10141 } }, books, seconds: 6 }).pickTokens).toEqual({ prompt: 15070, cached: 10141 });
        expect(replyReport({ lore: { ...lore, pickTokens: { prompt: 15070, cached: null } }, books, seconds: 6 }).pickTokens).toEqual({ prompt: 15070, cached: null });
        expect(replyReport({ lore: { ...lore, pickTokens: null }, books, seconds: 6 }).pickTokens).toBeNull();
        expect(replyReport({ lore, books, seconds: 6 }).pickTokens).toBeNull();
    });

    it('skips every selected entry when the pick fails, and keeps what it reported without its error', () => {
        const failed = {
            contentCount: 4, picks: [], unreadItemCount: 0, pickSeconds: 30, sentPicks: [], oversizedPicks: [], failure: { detail: 'its answer could not be read', error: timeout },
        };
        const report = replyReport({ lore: failed, books, seconds: 30.1 });
        expect(report.picks).toEqual([]);
        expect(report.skipped.map(entry => entry.title)).toEqual(['Lighthouse of Vell', 'Tidewardens', 'Old Pier', 'Fog Season']);
        expect(report.failure).toEqual({ detail: 'its answer could not be read' });
        expect(report.seconds).toEqual({ search: null, pick: 30, total: 30.1 });
    });
});

describe("a reply's tokens", () => {
    it('counts each pick whole: those that went in, those of every pick, and each pick on its own', async () => {
        const report = replyReport({ lore, books, seconds: 3.2 });
        expect(await pickTokens(report, wordCount)).toEqual({ sent: 24, picked: 30, picks: [18, 6, 6] });
    });

    it("finds what SillyTavern's keys would send among the selected entries a scan as SillyTavern alone activated, each whole", () => {
        const report = replyReport({ lore, books, seconds: 3.2 });
        const activated = new Set([
            { world: 'Harbor Atlas', uid: 0, content: lighthouse.content },
            { world: 'Harbor Atlas', uid: 9, content: 'Not selected.' },
            { world: 'Keeper Notes', uid: 2, content: 'Another book, the same uid.' },
            { world: 'Harbor Atlas', uid: 1, content: tidewardens.content },
            { world: 'Harbor Atlas', uid: 2, content: oldPier.content },
        ]);
        expect(selectedTextsSentByKeys(report, activated)).toEqual([lighthouse.content, 'The tidewardens read the harbor bells.', oldPier.content]);
    });
});
