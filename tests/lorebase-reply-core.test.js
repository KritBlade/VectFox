/**
 * LoreBase on a reply, the pure rules (src/features/lorebase/lorebase-reply-core.js, plan §5.6, §5.8 and D8 of
 * InternalProject/Vectfox/plans/executed/lorebook-semantic-overhaul-passage-index.md): which generations get a pick, the
 * books taking part and the entries LoreBase decides in them, the pick with each entry's keys as the route trials asked
 * it, its picks sent whole within the lore budget (D18), what a failed pick leaves out (D14) and what it says, for a
 * reply or for Try a pick; when a reply says it leaves out selected entries that have no keys (D17): once per chat, and
 * again when the books or their counts change; the choice a lorebase_accuracy value runs (plan §2 of InternalProject/
 * Vectfox/plans/executed/lorebook-multi-vector.md) and whether Jev picks on it, the Pick limit and Lore budget each
 * choice starts from, and the Pick timeout each model call of the pick gets on every choice.
 */
import { describe, expect, it, vi } from 'vitest';
import { pickMessages, tableOfContents } from '../src/features/lorebase/lorebase-pick-core.js';
import {
    LORE_BUDGET_DEFAULT, LORE_BUDGET_MAX, LORE_BUDGET_MIN, PICK_TIMEOUT_SECONDS_DEFAULT, PICK_TIMEOUT_SECONDS_MAX, PICK_TIMEOUT_SECONDS_MIN,
    accuracyPresetOf, activeBookNames, couldNotPickMessage, decidedEntries, inputFilterRefusalMessage, isJevAccuracy, isReplyGeneration,
    loreBaseAccuracyOf, loreBudgetOf, loreForReply, pickTimeoutSecondsOf, unreadyEntriesNotice, wholeEntryTokens, withinLoreBudget,
} from '../src/features/lorebase/lorebase-reply-core.js';

describe('which generations get a pick (D8)', () => {
    it('picks for normal sends, swipes, regenerates and continues', () => {
        for (const type of ['normal', 'swipe', 'regenerate', 'continue']) expect(isReplyGeneration(type, null), type).toBe(true);
    });

    it('picks for a quiet generation only when it is quiet-to-loud, and never for impersonate', () => {
        expect(isReplyGeneration('quiet', null)).toBe(false);
        expect(isReplyGeneration('quiet', { type: 'quiet', isQuietToLoud: false })).toBe(false);
        expect(isReplyGeneration('quiet', { type: 'quiet', isQuietToLoud: true })).toBe(true);
        // A record another kind of generation left says nothing about this one.
        expect(isReplyGeneration('quiet', { type: 'continue', isQuietToLoud: true })).toBe(false);
        expect(isReplyGeneration('impersonate', { type: 'impersonate', isQuietToLoud: true })).toBe(false);
    });
});

describe('the books taking part', () => {
    it('lists each book SillyTavern loads, in the order it loads them: global, character, chat, then persona', () => {
        expect(activeBookNames({ globalBooks: ['Harbor Atlas'], characterBooks: ['Keeper Notes', 'Tide Tables'], chatBook: 'Voyage Log', personaBook: 'Wren Journal' }))
            .toEqual(['Harbor Atlas', 'Keeper Notes', 'Tide Tables', 'Voyage Log', 'Wren Journal']);
    });

    it('takes a book that is in two places once, where SillyTavern loads it', () => {
        expect(activeBookNames({ globalBooks: ['Harbor Atlas'], characterBooks: ['Harbor Atlas', 'Voyage Log', 'Wren Journal'], chatBook: 'Voyage Log', personaBook: 'Wren Journal' }))
            .toEqual(['Harbor Atlas', 'Voyage Log', 'Wren Journal']);
        expect(activeBookNames({ globalBooks: ['Voyage Log'], characterBooks: [], chatBook: 'Voyage Log', personaBook: 'Voyage Log' })).toEqual(['Voyage Log']);
        expect(activeBookNames({ globalBooks: [], characterBooks: [], chatBook: null, personaBook: null })).toEqual([]);
    });

    // LoreBase adds them to the scan after SillyTavern loaded its own (L1 of InternalProject/Vectfox/plans/entity-lore.md).
    it("lists the books added to the chat through LoreBase last, each once, and one SillyTavern loads already where SillyTavern loads it", () => {
        expect(activeBookNames({
            globalBooks: ['Harbor Atlas'], characterBooks: ['Keeper Notes'], chatBook: 'Voyage Log', personaBook: null,
            addedBooks: ['Coral Index', 'Harbor Atlas', 'Reef Charts', 'Coral Index'],
        })).toEqual(['Harbor Atlas', 'Keeper Notes', 'Voyage Log', 'Coral Index', 'Reef Charts']);
    });
});

describe('the entries LoreBase decides', () => {
    const book = {
        entries: {
            0: { uid: 0, comment: 'Lighthouse of Vell', content: 'Orrin keeps the lamp.' },
            1: { uid: 1, comment: 'Tidewardens', content: 'They read the bells.' },
            2: { uid: 2, comment: 'Old Pier', content: 'Rotten boards.', disable: true },
            3: { uid: 3, comment: 'Harbor Bell', content: 'The bell.', constant: true },
            4: { uid: 4, comment: 'Storm Watch', content: 'A watch.', sticky: 2 },
            5: { uid: 5, comment: 'Fog Season', content: 'Fog in spring.', cooldown: 3 },
            6: { uid: 6, comment: 'Net Market', content: 'Nets for sale.', sticky: 0, cooldown: null },
            7: { uid: 7, comment: 'Buoy Line' },
            8: { uid: 8, comment: 'Salt Flats', content: ' \n ' },
            9: { uid: 9, comment: 'Lamp Oil', content: '@@activate\nOil for the lamp.' },
            10: { uid: 10, comment: 'Wreck Map', content: '@@if wren_is_here\n@@dont_activate\nThe wreck lies north.' },
            11: { uid: 11, comment: 'Gull Roost', content: '@@if wren_is_here\nGulls roost on the roof.\n@@activate' },
        },
    };

    it("keeps the selected entries in the book's order, and leaves SillyTavern its disabled, constant, sticky and cooldown ones", () => {
        expect(decidedEntries(book, { selectedEntries: ['0', '2-6'] }).map(entry => entry.uid)).toEqual([0, 6]);
    });

    it('never decides a selected entry with no text, which has nothing to key, pick or send', () => {
        expect(decidedEntries(book, { selectedEntries: ['1', '7-8'] }).map(entry => entry.uid)).toEqual([1]);
    });

    it('leaves SillyTavern an entry an @@activate or @@dont_activate line opens, which its scan reads before the keys', () => {
        expect(decidedEntries(book, { selectedEntries: ['9-11'] }).map(entry => entry.uid)).toEqual([11]);
    });

    it('decides nothing in a book with no selection, or one SillyTavern could not load', () => {
        expect(decidedEntries(book, { selectedEntries: [] })).toEqual([]);
        expect(decidedEntries(book, null)).toEqual([]);
        expect(decidedEntries(null, { selectedEntries: ['0'] })).toEqual([]);
    });
});

describe('the choice a lorebase_accuracy value runs', () => {
    it('is each Jev choice on its own value, and High Accuracy on high and on any value the dropdown no longer offers', () => {
        expect(['fast', 'accurate', 'high', 'default', undefined].map(loreBaseAccuracyOf)).toEqual(['fast', 'accurate', 'high', 'high', 'high']);
    });

    it('is one Jev picks on for fast and accurate alone, whatever else a profile holds', () => {
        expect(['fast', 'accurate', 'high', 'default', 'Accurate', '', null, undefined].map(isJevAccuracy))
            .toEqual([true, true, false, false, false, false, false, false]);
    });
});

describe('the Pick limit and Lore budget each choice starts from (D18)', () => {
    it('starts High Accuracy at its T43 Pick limit of 12 and Lore budget of 6,000, and both Jev choices at the defaults, 6 and 4,000', () => {
        expect(accuracyPresetOf('high')).toEqual({ pickLimit: 12, loreBudget: 6000 });
        expect(accuracyPresetOf('fast')).toEqual({ pickLimit: 6, loreBudget: 4000 });
        expect(accuracyPresetOf('accurate')).toEqual({ pickLimit: 6, loreBudget: 4000 });
        expect(accuracyPresetOf('default')).toEqual(accuracyPresetOf('high'));
        expect(Object.isFrozen(accuracyPresetOf('high'))).toBe(true);
    });
});

describe('the lore budget, on every choice', () => {
    it('is 4,000 tokens by default, and a whole number from 1,000 to 12,000 from its saved value', () => {
        expect([LORE_BUDGET_DEFAULT, LORE_BUDGET_MIN, LORE_BUDGET_MAX]).toEqual([4000, 1000, 12000]);
        expect([undefined, '', 'many', null].map(loreBudgetOf)).toEqual([4000, 4000, 4000, 4000]);
        expect([4500, '6000', 500, 20000, 2750.8].map(loreBudgetOf)).toEqual([4500, 6000, 1000, 12000, 2750]);
    });

    it('keeps the most needed always, then each next one that fits, skipping one that would pass the budget (T37)', () => {
        const sizes = { a: 700, b: 2500, c: 400, d: 300 };
        const keep = (budget, order = ['a', 'b', 'c', 'd']) => withinLoreBudget(order, pick => sizes[pick], budget);
        expect(keep(1500)).toEqual(['a', 'c', 'd']);
        expect(keep(600, ['b', 'a', 'c', 'd'])).toEqual(['b']);
        expect(keep(5000)).toEqual(['a', 'b', 'c', 'd']);
        expect(keep(1000, [])).toEqual([]);
    });

    it("stops at the first pick that would pass the budget when asked, as the Jev choices' fills do (T55)", () => {
        const sizes = { a: 700, b: 2500, c: 400, d: 300 };
        const keep = (budget, order = ['a', 'b', 'c', 'd']) => withinLoreBudget(order, pick => sizes[pick], budget, { shouldStopAtFirstMisfit: true });
        // b would pass 1,500, so c and d, which would still fit, stay out.
        expect(keep(1500)).toEqual(['a']);
        expect(keep(600, ['b', 'a', 'c', 'd'])).toEqual(['b']);
        expect(keep(5000)).toEqual(['a', 'b', 'c', 'd']);
        expect(keep(1000, [])).toEqual([]);
    });

    it("lets a pick that takes nothing of it through wherever it stands, without counting it as the first or ending the fill", () => {
        const sizes = { big: 0, a: 2000, small: 0, b: 300 };
        for (const shouldStopAtFirstMisfit of [false, true]) {
            const keep = budget => withinLoreBudget(['big', 'a', 'small', 'b'], pick => sizes[pick], budget, { shouldStopAtFirstMisfit });
            expect(keep(1000)).toEqual(['big', 'a', 'small']);
            expect(keep(2300)).toEqual(['big', 'a', 'small', 'b']);
        }
    });
});

describe('the Pick timeout, the limit of each model call of the pick on every choice', () => {
    it('is 30 s by default, and a whole number of seconds from 10 to 300 from its saved value', () => {
        expect([PICK_TIMEOUT_SECONDS_DEFAULT, PICK_TIMEOUT_SECONDS_MIN, PICK_TIMEOUT_SECONDS_MAX]).toEqual([30, 10, 300]);
        expect([undefined, '', 'slow', null].map(pickTimeoutSecondsOf)).toEqual([30, 30, 30, 30]);
        expect([90, '120', 5, 0, -40, 900, 45.9].map(pickTimeoutSecondsOf)).toEqual([90, 120, 10, 10, 10, 300, 45]);
    });
});

describe("a reply's pick and what it sends (D18)", () => {
    const scene = 'Wren: Who keeps the lamp at Vell tonight?';
    const lighthouse = { uid: 0, comment: 'Lighthouse of Vell', content: '[Overview]\nThe lighthouse stands on the north cliff of Vell.\n[Keepers]\nKeeper Orrin tends the lamp each night.\n[History]\nIt was raised after the long storm.' };
    const tidewardens = { uid: 1, comment: 'Tidewardens', content: '[Duties]\nThe tidewardens read the harbor bells.\n[Ranks]\nA warden rises by the bells they read.' };
    const fogSeason = { uid: 4, comment: 'Fog Season', content: '[Season]\nFog closes the strait for a month each spring.\n[Crossings]\nFerries wait at the pier until it lifts.' };
    const harborAtlas = { bookName: 'Harbor Atlas', entries: [lighthouse, tidewardens] };
    const wrenJournal = { bookName: 'Wren Journal', entries: [fogSeason] };
    const pickItem = (number, why = `why ${number}`) => ({ number, basis: 'named in the chat', certain: true, why, needs: `needs ${number}` });
    const roomy = { pickLimit: 12, loreBudget: 6000 };

    it('asks the pick once, at low effort with room for 1500 tokens and 8000 of thinking, and sends its picks whole, most needed first', async () => {
        const ask = vi.fn(async () => [pickItem(3, 'fog decides the crossing'), pickItem(1, 'the keeper is asked after')]);
        const books = [harborAtlas, wrenJournal];
        const lore = await loreForReply({ scene, books, ask, pickLimit: 6, loreBudget: 6000 });

        expect(ask).toHaveBeenCalledTimes(1);
        expect(ask.mock.calls[0]).toEqual([pickMessages(scene, tableOfContents(books), 6), { maxTokens: 9500, reasoningEffort: 'low', identKeys: ['number'], onUsage: expect.any(Function) }]);
        expect(lore.contentCount).toBe(3);
        expect(lore.picks.map(pick => pick.title)).toEqual(['Fog Season', 'Lighthouse of Vell']);
        expect(lore.sentPicks).toEqual([
            { bookName: 'Wren Journal', uid: 4, title: 'Fog Season', hasFrame: false },
            { bookName: 'Harbor Atlas', uid: 0, title: 'Lighthouse of Vell', hasFrame: false },
        ]);
        expect(lore.failure).toBeNull();
    });

    it("sends the picks within the lore budget by each entry's whole size, and keeps every pick for the tester", async () => {
        const ask = vi.fn(async () => [pickItem(1), pickItem(3), pickItem(2)]);
        const books = [harborAtlas, wrenJournal];
        const [first, second, third] = [lighthouse, fogSeason, tidewardens].map(wholeEntryTokens);
        expect(second).toBeGreaterThan(third);
        const lore = await loreForReply({ scene, books, ask, pickLimit: 6, loreBudget: first + third });
        expect(lore.picks.map(pick => pick.title)).toEqual(['Lighthouse of Vell', 'Fog Season', 'Tidewardens']);
        expect(lore.sentPicks.map(pick => pick.title)).toEqual(['Lighthouse of Vell', 'Tidewardens']);

        const tight = await loreForReply({ scene, books, ask, pickLimit: 6, loreBudget: first - 1 });
        expect(tight.sentPicks.map(pick => pick.title)).toEqual(['Lighthouse of Vell']);
    });

    it('holds entries in any alphabet to the lore budget and to SillyTavern\'s', async () => {
        const inRussian = { uid: 5, comment: 'Маяк Велл', content: 'Смотритель Оррин зажигает лампу каждую ночь.\n'.repeat(20) };
        const inThai = { uid: 6, comment: 'ประภาคารเวลล์', content: 'ผู้ดูแลออร์รินจุดตะเกียงทุกคืน\n'.repeat(20) };
        const ask = vi.fn(async () => [pickItem(1), pickItem(2)]);
        const books = [{ bookName: 'Harbor Atlas', entries: [inRussian, inThai] }];
        const titles = async budgets => {
            const lore = await loreForReply({ scene, books, ask, pickLimit: 6, ...budgets });
            return [lore.sentPicks, lore.oversizedPicks].map(picks => picks.map(pick => pick.title));
        };

        expect(await titles({ loreBudget: 1000 })).toEqual([['Маяк Велл', 'ประภาคารเวลล์'], []]);
        expect(await titles({ loreBudget: 400 })).toEqual([['Маяк Велл'], []]);
        expect(await titles({ loreBudget: 1000, worldInfoBudget: 250 })).toEqual([[], ['Маяк Велл', 'ประภาคารเวลล์']]);
    });

    it("passes over a pick as big as SillyTavern's whole World Info budget, which takes none of the lore budget, but not one on Ignore budget", async () => {
        const ask = vi.fn(async () => [pickItem(1), pickItem(3), pickItem(2)]);
        const [first, second, third] = [lighthouse, fogSeason, tidewardens].map(wholeEntryTokens);
        expect(first).toBeGreaterThan(second);
        const titles = lore => [lore.sentPicks, lore.oversizedPicks].map(picks => picks.map(pick => pick.title));
        const books = [harborAtlas, wrenJournal];
        const lore = await loreForReply({ scene, books, ask, pickLimit: 6, loreBudget: second + third, worldInfoBudget: first });
        expect(titles(lore)).toEqual([['Fog Season', 'Tidewardens'], ['Lighthouse of Vell']]);
        expect(lore.picks.map(pick => pick.title)).toEqual(['Lighthouse of Vell', 'Fog Season', 'Tidewardens']);
        expect(lore.oversizedPicks).toEqual([{ bookName: 'Harbor Atlas', uid: 0, title: 'Lighthouse of Vell' }]);

        const roomier = await loreForReply({ scene, books, ask, pickLimit: 6, loreBudget: 6000, worldInfoBudget: first + 1 });
        expect(titles(roomier)).toEqual([['Lighthouse of Vell', 'Fog Season', 'Tidewardens'], []]);
        const past = [{ ...harborAtlas, entries: [{ ...lighthouse, ignoreBudget: true }, tidewardens] }, wrenJournal];
        const exempt = await loreForReply({ scene, books: past, ask, pickLimit: 6, loreBudget: 6000, worldInfoBudget: third });
        expect(titles(exempt)).toEqual([['Lighthouse of Vell'], ['Fog Season', 'Tidewardens']]);
    });

    it('marks a pick whose entry has wrapper tags, which go into the block as they are', async () => {
        const wrapped = { uid: 7, comment: 'Vell Lamp', content: '<VellLamp>\nThe lamp burns whale oil.\n</VellLamp>' };
        const ask = vi.fn(async () => [pickItem(1)]);
        const lore = await loreForReply({ scene, books: [{ bookName: 'Harbor Atlas', entries: [wrapped] }], ask, ...roomy });
        expect(lore.sentPicks).toEqual([{ bookName: 'Harbor Atlas', uid: 7, title: 'Vell Lamp', hasFrame: true }]);
    });

    it("shows each entry's keys after its title in the pick's table, which ends its system prompt", async () => {
        const keyed = { ...harborAtlas, keysByUid: { 0: ['lighthouse', 'Keeper Orrin'], 1: ['tidewardens', 'harbor bells'] } };
        const ask = vi.fn(async () => []);
        await loreForReply({ scene, books: [keyed], ask, ...roomy });
        expect(ask.mock.calls[0][0][0].content.endsWith('\n\n1. Lighthouse of Vell (lighthouse, Keeper Orrin)\n2. Tidewardens (tidewardens, harbor bells)')).toBe(true);
    });

    it('asks the pick for at most the Pick limit, and keeps only the picks within it', async () => {
        const ask = vi.fn(async () => [pickItem(2), pickItem(1), pickItem(3)]);
        const lore = await loreForReply({ scene, books: [harborAtlas, wrenJournal], ask, pickLimit: 1, loreBudget: 6000 });
        expect(ask.mock.calls[0][0]).toEqual(pickMessages(scene, tableOfContents([harborAtlas, wrenJournal]), 1));
        expect(ask.mock.calls[0][0][1].content).toContain('most relevant first, at most 1:');
        expect(lore.picks.map(pick => pick.title)).toEqual(['Tidewardens']);
        expect(lore.sentPicks.map(pick => pick.title)).toEqual(['Tidewardens']);
    });

    it('sends nothing when the pick names none', async () => {
        const ask = vi.fn(async () => []);
        const lore = await loreForReply({ scene, books: [harborAtlas], ask, ...roomy });
        expect(lore).toMatchObject({ picks: [], sentPicks: [], oversizedPicks: [], failure: null });
    });

    it('times the pick for the tester (§5.10)', async () => {
        const ask = vi.fn(async () => {
            await new Promise(resolve => { setTimeout(resolve, 40); });
            return [pickItem(1), pickItem(2)];
        });
        const lore = await loreForReply({ scene, books: [harborAtlas], ask, ...roomy });
        expect(lore.pickSeconds).toBeGreaterThanOrEqual(0.03);
    });

    it('leaves every selected entry out when the pick fails, saying what the call threw', async () => {
        const error = new Error('LoreBase: profile "Harbor" could not be used: the server answered HTTP 500');
        const ask = vi.fn(async () => { throw error; });
        const lore = await loreForReply({ scene, books: [harborAtlas], ask, ...roomy });
        expect(ask).toHaveBeenCalledTimes(1);
        expect(lore).toEqual({
            contentCount: 2, picks: [], unreadItemCount: 0, pickSeconds: expect.any(Number), pickTokens: null, sentPicks: [], oversizedPicks: [],
            failure: { detail: 'LoreBase: profile "Harbor" could not be used: the server answered HTTP 500', error },
        });
    });

    it("keeps the pick's prompt tokens and those its provider read from the cache, as the call reported them (§7.5)", async () => {
        const reported = async (usage, items) => {
            const ask = vi.fn(async (_messages, request) => {
                request.onUsage?.(usage);
                return items;
            });
            return (await loreForReply({ scene, books: [harborAtlas], ask, ...roomy })).pickTokens;
        };
        expect(await reported({ prompt_tokens: 15070, cached_tokens: 10141 }, [])).toEqual({ prompt: 15070, cached: 10141 });
        expect(await reported({ prompt_tokens: 15070, cached_tokens: null }, [])).toEqual({ prompt: 15070, cached: null });
        expect(await reported(null, [])).toBeNull();
    });

    it('fails a pick whose answer cannot be read', async () => {
        const unreadable = Object.assign(new Error('Unable to find record array in LoreBase response.'), { kind: 'parse' });
        const ask = vi.fn(async () => { throw unreadable; });
        expect((await loreForReply({ scene, books: [harborAtlas], ask, ...roomy })).failure)
            .toEqual({ detail: 'its answer could not be read', error: unreadable });
    });
});

describe('what a failed pick says, for a reply (D14) or for Try a pick', () => {
    const reply = { isReply: true };
    const tried = { isReply: false };

    it("says a reply's failed pick sends none of the selected entries, and that regenerating tries again", () => {
        expect(couldNotPickMessage('its answer could not be read', reply)).toBe(
            'LoreBase could not pick the lore for this reply, so none of the entries selected for LoreBase go in. Regenerate the message to try again. Details: its answer could not be read');
    });

    it("says a try's failed pick for the next reply, with no reply to leave lore out of or to regenerate", () => {
        expect(couldNotPickMessage('its answer could not be read', tried)).toBe(
            'LoreBase could not pick the lore for the next reply. Details: its answer could not be read');
    });

    it.each([['a reply', reply], ['a try', tried]])("keeps the details to 480 characters for %s, room for a pick's run that names two steps and their advice", (_, turn) => {
        expect(couldNotPickMessage('x'.repeat(600), turn).endsWith(`Details: ${'x'.repeat(480)}`)).toBe(true);
    });

    it("names Google's input filter and its reason, and the profile that answers, as regenerating is refused again", () => {
        expect(inputFilterRefusalMessage('prohibited_content', reply)).toBe(
            "Google's input filter refused LoreBase's request for this reply (prohibited_content), so none of the entries selected for LoreBase go in. "
            + 'Regenerating sends the same messages, which it refuses again. Jev on OpenRouter or Typesafe does not go through that filter: '
            + 'choose such a profile in the Jev group of the LoreBase model card on the WorldInfo page.');
    });

    it("words Google's input filter's refusal for a try, which trying again meets again, naming the same profile", () => {
        expect(inputFilterRefusalMessage('prohibited_content', tried)).toBe(
            "Google's input filter refused LoreBase's request for the next reply (prohibited_content). Trying again sends the same messages, "
            + 'which it refuses again. Jev on OpenRouter or Typesafe does not go through that filter: choose such a profile in the Jev group '
            + 'of the LoreBase model card on the WorldInfo page.');
    });

    it('never words a try as a reply it left lore out of or a message to regenerate', () => {
        for (const message of [couldNotPickMessage('its answer could not be read', tried), inputFilterRefusalMessage('prohibited_content', tried)]) {
            expect(message).not.toMatch(/this reply|go in|Regenerat/u);
        }
    });
});

describe('the toast for selected entries not ready (D17, §4.4 of lorebook-multi-vector.md)', () => {
    const harbor = [{ bookName: 'Harbor Atlas', count: 21 }];

    it('says how many entries of which lorebook have no keys or vectors yet, that every reply leaves them out, and what writes them', () => {
        expect(unreadyEntriesNotice(null, 'chat-harbor', harbor).message).toBe('21 selected entries of the lorebook "Harbor Atlas" have no keys '
            + "or vectors yet, so LoreBase leaves them out of every reply. Generate all on VectFox's WorldInfo page writes what they lack.");
        expect(unreadyEntriesNotice(null, 'chat-harbor', [{ bookName: 'Harbor Atlas', count: 1 }]).message).toBe('1 selected entry of the lorebook '
            + "\"Harbor Atlas\" has no keys or vectors yet, so LoreBase leaves it out of every reply. Generate all on VectFox's WorldInfo page writes "
            + 'what it lacks.');
        expect(unreadyEntriesNotice(null, 'chat-harbor', [...harbor, { bookName: 'Keeper Notes', count: 2 }]).message).toBe('23 selected entries in 2 '
            + 'lorebooks ("Harbor Atlas", "Keeper Notes") have no keys or vectors yet, so LoreBase leaves them out of every reply. Generate all on '
            + "VectFox's WorldInfo page writes what they lack.");
    });

    it('shows once per chat, and again when the books or their counts change or another chat opens', () => {
        const first = unreadyEntriesNotice(null, 'chat-harbor', harbor);
        const same = unreadyEntriesNotice(first.notice, 'chat-harbor', harbor);
        expect(same.message).toBeNull();
        expect(unreadyEntriesNotice(same.notice, 'chat-harbor', [{ bookName: 'Harbor Atlas', count: 20 }]).message).toContain('20 selected entries');
        expect(unreadyEntriesNotice(same.notice, 'chat-harbor', [{ bookName: 'Keeper Notes', count: 21 }]).message).toContain('"Keeper Notes"');
        expect(unreadyEntriesNotice(same.notice, 'chat-voyage', harbor).message).toContain('21 selected entries');
    });

    it('shows nothing when every entry is ready, and says it again once entries lose their keys or vectors after that', () => {
        const shown = unreadyEntriesNotice(null, 'chat-harbor', harbor);
        const allReady = unreadyEntriesNotice(shown.notice, 'chat-harbor', []);
        expect(allReady.message).toBeNull();
        expect(unreadyEntriesNotice(allReady.notice, 'chat-harbor', harbor).message).toContain('21 selected entries');
    });
});
