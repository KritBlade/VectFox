/**
 * LoreBase's Jev choices, the pure rules (src/features/lorebase/lorebase-jev-core.js, plan D16 and §5.6 of
 * InternalProject/Vectfox/plans/executed/lorebook-semantic-overhaul-passage-index.md, §5 of lorebook-multi-vector.md): Jev's
 * state and questions are T22's word for word, as segment_trials.py renders them in the fixture export_trial_prompts.py
 * writes; on Fast and Cheap [Jev] the entries above 0.25 go whole, best first, a tie in the search's order when it ranked
 * them, until the first that would pass the lore budget (T55); on Accurate and Fast [Jev] Jev is asked once more, about
 * their parts, and the parts it rates high enough go in (InternalProject/Vectfox/plans/lorebase-accurate-and-fast.md); above
 * 100 entries a search's pool is asked about, at 100 or fewer every entry; and a failed search or request is a failed
 * pick; Similharity's words for a request Google's input filter blocked give the filter's reason.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
    JEV_PICK_CUT, POOL_SEATS, inputFilterReasonOf, jevPicks, jevQuestions, jevState, loreForReplyByJev,
} from '../src/features/lorebase/lorebase-jev-core.js';
import { tableOfContents } from '../src/features/lorebase/lorebase-pick-core.js';
import { wholeEntryTokens } from '../src/features/lorebase/lorebase-reply-core.js';
import { sceneText } from '../src/features/lorebase/lorebase-scene-core.js';
import { entryPassages } from '../src/features/lorebase/lorebase-splitter.js';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/lorebase-trial-prompts.json', import.meta.url), 'utf8'));

describe("T22's request to Jev, word for word", () => {
    it('sends the state and one question per entry as segment_trials.py renders them', () => {
        const contents = tableOfContents([{ bookName: fixture.bookName, entries: fixture.entries, keysByUid: fixture.madeUpKeys }]);
        expect(fixture.jev.model).toBe('typesafe/jev-1.14');
        expect(jevState(sceneText(fixture.messages))).toBe(fixture.jev.state);
        expect(jevQuestions(contents)).toEqual(fixture.jev.questions);
    });
});

describe("Jev's question for an entry with no keys", () => {
    it('names the entry alone, with no empty list of what it is about', () => {
        expect(jevQuestions([{ number: 1, title: 'Section marker', keys: [] }])).toEqual({
            [Object.keys(jevQuestions([{ number: 1, title: 'x', keys: ['y'] }]))[0]]: {
                type: 'noul', instructions: 'Does the next reply need the lorebook entry "Section marker"?',
            },
        });
    });
});

describe("Jev's picks", () => {
    const contents = Array.from({ length: 9 }, (_, index) => ({ number: index + 1, bookName: 'Harbor Atlas', uid: index, title: `Entry ${index}`, keys: ['harbor'] }));
    const yesOf = values => Object.fromEntries(values.map((value, index) => [`e${index + 1}`, value]));
    const tokensOf = sizes => item => sizes[item.number - 1];
    const tenTokensEach = tokensOf(Array(9).fill(10));

    it('takes the entries rated above 0.25, best first, a tie in the table\'s order, and never one at 0.25', () => {
        const picks = jevPicks(yesOf([0.3, 0.25, 0.64, 0.26, 0.26, 0.1, 0.47]), contents, tenTokensEach, 3000);
        expect(picks.map(pick => [pick.number, pick.yes])).toEqual([[3, 0.64], [7, 0.47], [1, 0.3], [4, 0.26], [5, 0.26]]);
    });

    it('takes every entry above 0.25 that the budget holds, more than 6 when they fit, and none when no entry passes', () => {
        expect(jevPicks(yesOf([0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.35, 0.3, 0.28]), contents, tenTokensEach, 3000).map(pick => pick.number))
            .toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
        expect(jevPicks(yesOf([0.2, 0.1, 0.25]), contents, tenTokensEach, 3000)).toEqual([]);
    });

    it('keeps the best always, then stops at the first that would pass the budget, the smaller ones rated lower left out (T55)', () => {
        const sizes = tokensOf([1800, 900, 600, 400, 200, 10, 10, 10, 10]);
        const yes = yesOf([0.9, 0.8, 0.7, 0.6, 0.5, 0.1, 0.1, 0.1, 0.1]);
        // 1,800 + 900 = 2,700; 600 would pass 3,000, so the fill stops there, though 200 would still fit.
        expect(jevPicks(yes, contents, sizes, 3000).map(pick => pick.number)).toEqual([1, 2]);
        expect(jevPicks(yesOf([0.9, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1]), contents, tokensOf([5000, 1, 1, 1, 1, 1, 1, 1, 1]), 3000).map(pick => pick.number))
            .toEqual([1]);
    });

    it("puts entries it rates the same in the search's order when the search ranked them, which decides who fits", () => {
        const ranked = contents.map(item => ({ ...item, searchRank: 10 - item.number }));
        const yes = yesOf([0.32, 0.1, 0.32, 0.1, 0.32, 0.1, 0.9]);
        expect(jevPicks(yes, ranked, tenTokensEach, 3000).map(pick => pick.number)).toEqual([7, 5, 3, 1]);
        // Room for one more after the best: the search's better of the tied entries goes in, not the table's first.
        expect(jevPicks(yes, ranked, tenTokensEach, 20).map(pick => pick.number)).toEqual([7, 5]);
        expect(jevPicks(yes, contents, tenTokensEach, 20).map(pick => pick.number)).toEqual([7, 1]);
    });
});

describe('a reply on Fast and Cheap [Jev]', () => {
    const lighthouse = { uid: 0, comment: 'Lighthouse of Vell', content: '[Cliff]\nThe lighthouse stands on the north cliff.\n[Lamp]\nIts lamp burns all night.' };
    const tidewardens = { uid: 1, comment: 'Tidewardens', content: 'The tidewardens read the harbor bells.' };
    const books = [{ bookName: 'Harbor Atlas', entries: [lighthouse, tidewardens], keysByUid: { 0: ['lighthouse'], 1: ['tidewardens'] } }];
    const scene = 'Wren: Who keeps the lamp tonight?';
    const noSearch = vi.fn(async () => { throw new Error('no search at 100 entries or fewer'); });

    it('asks Jev once about every entry at 100 or fewer, with no search, and sends its picks whole', async () => {
        const ask = vi.fn(async () => ({ yes: { e1: 0.64, e2: 0.2 } }));
        const lore = await loreForReplyByJev({ scene, books, ask, searchPool: noSearch, loreBudget: 3000 });

        expect(noSearch).not.toHaveBeenCalled();
        expect(ask).toHaveBeenCalledTimes(1);
        expect(ask.mock.calls[0]).toEqual([jevState(scene), jevQuestions(tableOfContents(books))]);
        expect(lore.contentCount).toBe(2);
        expect(lore.search).toEqual({ seats: POOL_SEATS, poolCount: null, seconds: null });
        expect(lore.picks.map(pick => [pick.title, pick.yes])).toEqual([['Lighthouse of Vell', 0.64]]);
        expect(lore.sentPicks).toEqual([{ bookName: 'Harbor Atlas', uid: 0, title: 'Lighthouse of Vell', hasFrame: false, jevChance: 0.64 }]);
        expect(lore.failure).toBeNull();
        expect(lore.pickSeconds).toEqual(expect.any(Number));
        expect(lore).not.toHaveProperty('partsRating');
    });

    it('keeps every entry Jev rated, the ones under the cut too, best first, for the console', async () => {
        const ask = async () => ({ yes: { e1: 0.2, e2: 0.64 } });
        const lore = await loreForReplyByJev({ scene, books, ask, searchPool: noSearch, loreBudget: 3000 });
        expect(lore.jevRatings).toEqual([
            { bookName: 'Harbor Atlas', uid: 1, title: 'Tidewardens', yes: 0.64, searchRank: undefined },
            { bookName: 'Harbor Atlas', uid: 0, title: 'Lighthouse of Vell', yes: 0.2, searchRank: undefined },
        ]);
        expect(JEV_PICK_CUT).toBe(0.25);
    });

    it("counts an entry's tokens as the splitter counts its parts, against the budget", async () => {
        const ask = async () => ({ yes: { e1: 0.64, e2: 0.5 } });
        const tight = await loreForReplyByJev({ scene, books, ask, searchPool: noSearch, loreBudget: wholeEntryTokens(lighthouse) });
        expect(tight.picks.map(pick => pick.title)).toEqual(['Lighthouse of Vell']);
        const roomy = await loreForReplyByJev({ scene, books, ask, searchPool: noSearch, loreBudget: 3000 });
        expect(roomy.picks.map(pick => pick.title)).toEqual(['Lighthouse of Vell', 'Tidewardens']);
    });

    it("passes over an entry as big as SillyTavern's whole World Info budget: it takes no room, sends nothing and does not end the fill", async () => {
        const chronicle = { uid: 2, comment: 'Harbor Chronicle', content: 'The chronicle names every keeper since the first lamp was lit, and every storm that put it out.' };
        const three = [{ ...books[0], entries: [lighthouse, tidewardens, chronicle] }];
        const [first, second, big] = [lighthouse, tidewardens, chronicle].map(wholeEntryTokens);
        expect(big).toBeGreaterThan(second);
        const titlesOf = picks => picks.map(pick => pick.title);
        const lore = await loreForReplyByJev({
            scene, books: three, ask: async () => ({ yes: { e1: 0.2, e2: 0.4, e3: 0.9 } }), searchPool: noSearch, loreBudget: second, worldInfoBudget: big,
        });
        expect([lore.picks, lore.sentPicks, lore.oversizedPicks].map(titlesOf)).toEqual([['Harbor Chronicle', 'Tidewardens'], ['Tidewardens'], ['Harbor Chronicle']]);
        expect(lore.oversizedPicks).toEqual([{ bookName: 'Harbor Atlas', uid: 2, title: 'Harbor Chronicle' }]);

        // One rated below where the lore budget ended the fill was left out by that budget, as any other.
        const stopped = await loreForReplyByJev({
            scene, books: three, ask: async () => ({ yes: { e1: 0.8, e2: 0.6, e3: 0.4 } }), searchPool: noSearch, loreBudget: first, worldInfoBudget: Math.max(first, second) + 1,
        });
        expect([stopped.sentPicks, stopped.oversizedPicks].map(titlesOf)).toEqual([['Lighthouse of Vell'], []]);
    });

    describe('above 100 entries', () => {
        const many = Array.from({ length: POOL_SEATS + 5 }, (_, uid) => ({ uid, comment: `Entry ${uid}`, content: `Text of entry ${uid}.` }));
        const bigBooks = [{ bookName: 'Harbor Atlas', entries: many, keysByUid: {} }];

        it('asks Jev only about the search\'s pool, with the table\'s numbers, and keeps the pool\'s size and the search\'s seconds', async () => {
            const searchPool = vi.fn(async contents => [contents[104], contents[2]]);
            const ask = vi.fn(async () => ({ yes: { e105: 0.9, e3: 0.4 } }));
            const lore = await loreForReplyByJev({ scene, books: bigBooks, ask, searchPool, loreBudget: 3000 });

            expect(searchPool).toHaveBeenCalledWith(tableOfContents(bigBooks));
            expect(Object.keys(ask.mock.calls[0][1])).toEqual(['e105', 'e3']);
            expect(lore.contentCount).toBe(105);
            expect(lore.search).toEqual({ seats: POOL_SEATS, poolCount: 2, seconds: expect.any(Number) });
            expect(lore.picks.map(pick => pick.title)).toEqual(['Entry 104', 'Entry 2']);
        });

        it("asks Jev the pool as the search keeps it, in the table's order, and orders the entries Jev rates the same by the search's ranks", async () => {
            const searchPool = async contents => [{ ...contents[2], searchRank: 2 }, { ...contents[104], searchRank: 1 }];
            const ask = vi.fn(async () => ({ yes: { e3: 0.4, e105: 0.4 } }));
            const room = wholeEntryTokens(many[104]);
            const lore = await loreForReplyByJev({ scene, books: bigBooks, ask, searchPool, loreBudget: room });

            expect(ask.mock.calls[0][1]).toEqual(jevQuestions([tableOfContents(bigBooks)[2], tableOfContents(bigBooks)[104]]));
            expect(lore.picks.map(pick => pick.title)).toEqual(['Entry 104']);
        });

        it('fails as a failed pick when the search fails, Jev not asked, its error kept', async () => {
            const error = Object.assign(new Error('Query embedding failed'), { code: 'invalid_model_config' });
            const ask = vi.fn();
            const lore = await loreForReplyByJev({ scene, books: bigBooks, ask, searchPool: async () => { throw error; }, loreBudget: 3000 });
            expect(ask).not.toHaveBeenCalled();
            expect(lore).toEqual({
                contentCount: 105, picks: [], unreadItemCount: 0, pickSeconds: null,
                search: { seats: POOL_SEATS, poolCount: null, seconds: expect.any(Number) }, sentPicks: [], oversizedPicks: [],
                failure: { detail: 'the search failed: Query embedding failed', error },
            });
        });

        it('asks Jev nothing when the search finds no part of a ready entry', async () => {
            const ask = vi.fn();
            const lore = await loreForReplyByJev({ scene, books: bigBooks, ask, searchPool: async () => [], loreBudget: 3000 });
            expect(ask).not.toHaveBeenCalled();
            expect([lore.picks, lore.failure, lore.search.poolCount, lore.pickSeconds]).toEqual([[], null, 0, null]);
        });
    });

    it('fails as a failed pick when Jev fails, saying what the call threw, so every selected entry is left out', async () => {
        const error = new Error('Jev could not answer through Similharity (HTTP 502): refused');
        const lore = await loreForReplyByJev({ scene, books, ask: async () => { throw error; }, searchPool: noSearch, loreBudget: 3000 });
        expect(lore).toEqual({
            contentCount: 2, picks: [], unreadItemCount: 0, pickSeconds: expect.any(Number),
            search: { seats: POOL_SEATS, poolCount: null, seconds: null }, sentPicks: [], oversizedPicks: [],
            failure: { detail: 'Jev could not answer through Similharity (HTTP 502): refused', error },
        });
    });
});

describe('a reply on Accurate and Fast [Jev]', () => {
    const lighthouse = { uid: 0, comment: 'Lighthouse of Vell', content: '[Cliff]\nThe lighthouse stands on the north cliff.\n[Lamp]\nIts lamp burns all night.' };
    const tidewardens = { uid: 1, comment: 'Tidewardens', content: 'The tidewardens read the harbor bells.' };
    const pier = { uid: 2, comment: 'Old Pier', content: 'Its boards are rotten.' };
    const books = [{ bookName: 'Harbor Atlas', entries: [lighthouse, tidewardens, pier], keysByUid: { 0: ['lighthouse'] } }];
    const scene = 'Wren: Who keeps the lamp tonight?';
    const noSearch = async () => { throw new Error('no search at 100 entries or fewer'); };
    const budgets = { loreBudget: 3000, worldInfoBudget: 50_000 };
    const ask = async () => ({ yes: { e1: 0.64, e2: 0.4, e3: 0.25 } });
    // The lighthouse's second part alone.
    const lampPart = { indexes: [1], count: 2, tokens: entryPassages(lighthouse).passages[1].tokens };

    it('asks Jev about every entry, then about the parts of those it rated above 0.25, and sends the parts it rates high enough', async () => {
        const rate = vi.fn(ask);
        const askParts = vi.fn(async () => ({ yes: { p1_1: 0.1, p1_2: 0.9, p2_1: 0.3 } }));
        const lore = await loreForReplyByJev({ scene, books, ask: rate, askParts, searchPool: noSearch, ...budgets });

        expect(rate.mock.calls).toEqual([[jevState(scene), jevQuestions(tableOfContents(books))]]);
        expect(askParts).toHaveBeenCalledTimes(1);
        const [state, questions] = askParts.mock.calls[0];
        expect(state.startsWith(`${jevState(scene)}\n\nLorebook entry 1, "Lighthouse of Vell", cut into numbered parts:\n\n[1.1] [Cliff]`)).toBe(true);
        expect(state).not.toContain('Old Pier');
        expect(Object.keys(questions)).toEqual(['p1_1', 'p1_2', 'p2_1']);

        expect(lore.sentPicks).toEqual([
            { bookName: 'Harbor Atlas', uid: 0, title: 'Lighthouse of Vell', hasFrame: false, jevChance: 0.64, sentParts: lampPart },
            { bookName: 'Harbor Atlas', uid: 1, title: 'Tidewardens', hasFrame: false, jevChance: 0.4 },
        ]);
        expect(lore.picks.map(pick => pick.title)).toEqual(['Lighthouse of Vell', 'Tidewardens']);
        expect([lore.failure, lore.oversizedPicks, lore.contentCount]).toEqual([null, [], 3]);
    });

    it('keeps its ratings of the entries and of the parts, for the console and the tester, and times both calls', async () => {
        const wait = milliseconds => new Promise(resolve => { setTimeout(resolve, milliseconds); });
        const lore = await loreForReplyByJev({
            scene, books, searchPool: noSearch, ...budgets,
            ask: async () => { await wait(30); return ask(); },
            askParts: async () => { await wait(30); return { yes: { p1_1: 0.1, p1_2: 0.9, p2_1: 0.2 } }; },
        });
        expect(lore.jevRatings.map(({ title, yes }) => [title, yes])).toEqual([['Lighthouse of Vell', 0.64], ['Tidewardens', 0.4], ['Old Pier', 0.25]]);
        expect(lore.partsRating).toEqual({
            seconds: expect.any(Number),
            entries: [
                { bookName: 'Harbor Atlas', uid: 0, title: 'Lighthouse of Vell', chances: [0.1, 0.9] },
                { bookName: 'Harbor Atlas', uid: 1, title: 'Tidewardens', chances: [0.2] },
            ],
        });
        expect(lore.partsRating.seconds).toBeGreaterThan(0.02);
        expect(lore.pickSeconds).toBeGreaterThan(lore.partsRating.seconds + 0.02);
    });

    it('does not ask it again when it rated no entry above 0.25, and sends nothing', async () => {
        const askParts = vi.fn();
        const lore = await loreForReplyByJev({ scene, books, ask: async () => ({ yes: { e1: 0.25, e2: 0.1, e3: 0 } }), askParts, searchPool: noSearch, ...budgets });
        expect(askParts).not.toHaveBeenCalled();
        expect([lore.picks, lore.sentPicks, lore.failure, lore.jevRatings.length]).toEqual([[], [], null, 3]);
        expect(lore).not.toHaveProperty('partsRating');
    });

    it('sends nothing when it rates no part high enough, its ratings kept', async () => {
        const lore = await loreForReplyByJev({ scene, books, ask, askParts: async () => ({ yes: { p1_1: 0.1, p1_2: 0.29, p2_1: 0 } }), searchPool: noSearch, ...budgets });
        expect([lore.picks, lore.sentPicks, lore.failure]).toEqual([[], [], null]);
        expect(lore.partsRating.entries.map(({ chances }) => chances)).toEqual([[0.1, 0.29], [0]]);
    });

    it('fails as a failed pick when the second request fails, or leaves a part out, and sends none of the entries', async () => {
        const error = new Error('Jev could not answer through Similharity (HTTP 500): refused');
        const failed = {
            contentCount: 3, picks: [], unreadItemCount: 0, pickSeconds: expect.any(Number),
            search: { seats: POOL_SEATS, poolCount: null, seconds: null }, sentPicks: [], oversizedPicks: [],
        };
        expect(await loreForReplyByJev({ scene, books, ask, askParts: async () => { throw error; }, searchPool: noSearch, ...budgets }))
            .toEqual({ ...failed, failure: { detail: 'Jev could not answer through Similharity (HTTP 500): refused', error } });
        const unrated = await loreForReplyByJev({ scene, books, ask, askParts: async () => ({ yes: { p1_1: 0.9, p1_2: 0.9 } }), searchPool: noSearch, ...budgets });
        expect(unrated).toEqual({ ...failed, failure: { detail: 'Jev gave no rating for part 1 of "Tidewardens"', error: expect.any(Error) } });
    });

    it('does not ask about the parts when the rating fails', async () => {
        const askParts = vi.fn();
        const lore = await loreForReplyByJev({ scene, books, ask: async () => { throw new Error('refused'); }, askParts, searchPool: noSearch, ...budgets });
        expect(askParts).not.toHaveBeenCalled();
        expect(lore.failure.detail).toBe('refused');
    });

    it("tells an entry with no chosen part under SillyTavern's World Info budget as oversized, and sends the others", async () => {
        const chronicle = { uid: 1, comment: 'Harbor Chronicle', content: 'The chronicle names every keeper since the first lamp was lit, and every storm that put it out.' };
        const lore = await loreForReplyByJev({
            scene, books: [{ ...books[0], entries: [lighthouse, chronicle, pier] }], ask, searchPool: noSearch, loreBudget: 3000,
            askParts: async () => ({ yes: { p1_1: 0.1, p1_2: 0.8, p2_1: 0.9 } }), worldInfoBudget: wholeEntryTokens(chronicle),
        });
        expect(lore.oversizedPicks).toEqual([{ bookName: 'Harbor Atlas', uid: 1, title: 'Harbor Chronicle' }]);
        expect(lore.picks.map(pick => pick.title)).toEqual(['Harbor Chronicle', 'Lighthouse of Vell']);
        expect(lore.sentPicks.map(({ title, sentParts }) => [title, sentParts])).toEqual([['Lighthouse of Vell', lampPart]]);
    });

    it("reads only the parts of entries the search kept, above 100 entries", async () => {
        const many = Array.from({ length: POOL_SEATS + 5 }, (_, uid) => ({ uid, comment: `Entry ${uid}`, content: `Text of entry ${uid}.` }));
        const askParts = vi.fn(async () => ({ yes: { p1_1: 0.9, p2_1: 0.2 } }));
        const lore = await loreForReplyByJev({
            scene, books: [{ bookName: 'Harbor Atlas', entries: many, keysByUid: {} }], ask: async () => ({ yes: { e105: 0.9, e3: 0.4 } }), askParts,
            searchPool: async contents => [contents[2], contents[104]], ...budgets,
        });
        expect(askParts.mock.calls[0][0]).toContain('Lorebook entry 1, "Entry 104", cut into numbered parts:\n\n[1.1] Text of entry 104.\n\nLorebook entry 2, "Entry 2"');
        expect(lore.sentPicks.map(pick => pick.title)).toEqual(['Entry 104']);
    });
});

describe("a request Google's input filter blocked", () => {
    it("reads the filter's reason from Similharity's words, and nothing from any other failure", () => {
        expect(inputFilterReasonOf(`{"error":"Jev on Google: Google's input filter blocked the request (prohibited_content), so no question was answered."}`))
            .toBe('prohibited_content');
        expect(inputFilterReasonOf(`{"error":"Jev on Google: Google's input filter blocked the request (safety), so no question was answered."}`)).toBe('safety');
        expect(inputFilterReasonOf('{"error":"Jev on OpenRouter: 401 Unauthorized (the server refused the API key)"}')).toBeNull();
        expect(inputFilterReasonOf('Bad Gateway')).toBeNull();
    });
});
