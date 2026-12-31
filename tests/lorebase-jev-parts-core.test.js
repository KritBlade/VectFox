/**
 * The parts of LoreBase's Accurate and Fast [Jev] choice, the pure rules (src/features/lorebase/lorebase-jev-parts-core.js,
 * InternalProject/Vectfox/plans/lorebase-accurate-and-fast.md): Jev reads the parts of the best entries it rated above its
 * cut, up to twice the Lore budget, in T61's request word for word; the parts it rates 0.3 or more go in, best first,
 * until the first that would pass the Lore budget, each entry sending its own in their order and going whole when every
 * one is chosen; none makes an entry as big as SillyTavern's whole World Info budget; an entry with template code, a
 * macro around text, or a macro that a cut would fall inside is never cut; and an entry that no longer cuts into as many
 * parts as the pick read has no text of parts to send.
 */
import { describe, expect, it } from 'vitest';
import {
    JEV_PART_CUT, entriesToRead, jevPartsFill, jevPartsRequest, partChances, partsReadLimit, textOfSentParts,
} from '../src/features/lorebase/lorebase-jev-parts-core.js';
import { jevState } from '../src/features/lorebase/lorebase-jev-core.js';
import { entryPassages } from '../src/features/lorebase/lorebase-splitter.js';

const BOOK = 'Harbor Atlas';
const lighthouse = {
    uid: 3,
    comment: '[Places] Lighthouse of Vell',
    content: '[Cliff]\nThe lighthouse stands on the north cliff.\n[Lamp]\nIts lamp burns all night.\n[Keeper]\nKeeper Orrin lights it at dusk.',
};
const tidewardens = { uid: 7, comment: 'Tidewardens', content: 'The tidewardens read the harbor bells.' };
const pickOf = (entry, title, yes) => ({ bookName: BOOK, uid: entry.uid, title, yes });
const booksOf = (...entries) => [{ bookName: BOOK, entries }];
const partTokens = (entry, index) => entryPassages(entry).passages[index].tokens;
const entryTokens = entry => entryPassages(entry).passages.reduce((total, passage) => total + passage.tokens, 0);
const titlesOf = read => read.map(({ pick }) => pick.title);
const roomy = { loreBudget: 4000, worldInfoBudget: 100_000 };

/** An entry of one-line sections, each of so many words, so its parts and their sizes are plain to see. */
function sectionedEntry(uid, comment, wordCounts) {
    const sections = wordCounts.map((words, index) => `[Section ${index + 1}]\n${Array(words).fill('tide').join(' ')}`);
    return { uid, comment, content: sections.join('\n') };
}

describe('the entries whose parts Jev reads', () => {
    it('reads the best first while they stay within twice the Lore budget, and stops at the first that would pass it', () => {
        const [first, second, third, small] = [[100], [80], [90], [5]].map((words, uid) => sectionedEntry(uid, `Entry ${uid}`, words));
        const rated = [first, second, third, small].map((entry, index) => pickOf(entry, entry.comment, 0.9 - index / 10));
        const budget = (entryTokens(first) + entryTokens(second) + entryTokens(small)) / 2;

        expect(partsReadLimit(4000)).toBe(8000);
        // The third would pass the limit, so the smaller fourth, which would still fit, is left out too.
        expect(titlesOf(entriesToRead(rated, booksOf(first, second, third, small), budget))).toEqual(['Entry 0', 'Entry 1']);
        expect(titlesOf(entriesToRead(rated, booksOf(first, second, third, small), 4000))).toEqual(['Entry 0', 'Entry 1', 'Entry 2', 'Entry 3']);
    });

    it('reads the best one whatever its size, and the next only when both fit', () => {
        const long = sectionedEntry(0, 'Harbor Chronicle', [200, 200]);
        const rated = [pickOf(long, 'Harbor Chronicle', 0.9), pickOf(tidewardens, 'Tidewardens', 0.8)];
        expect(titlesOf(entriesToRead(rated, booksOf(long, tidewardens), 50))).toEqual(['Harbor Chronicle']);
    });

    it('skips an entry with no part, and goes on to the next', () => {
        const empty = { uid: 1, comment: 'Empty tags', content: '<notes>\n\n</notes>' };
        const rated = [pickOf(empty, 'Empty tags', 0.9), pickOf(tidewardens, 'Tidewardens', 0.8)];
        expect(titlesOf(entriesToRead(rated, booksOf(empty, tidewardens), 4000))).toEqual(['Tidewardens']);
        expect(entriesToRead([rated[0]], booksOf(empty), 4000)).toEqual([]);
    });

    it("cuts the text SillyTavern sends, with no decorator line, and keeps whether the entry ignores SillyTavern's budget", () => {
        const decorated = { ...tidewardens, content: `@@depth 4\n${tidewardens.content}`, ignoreBudget: true };
        const [read] = entriesToRead([pickOf(decorated, 'Tidewardens', 0.8)], booksOf(decorated), 4000);
        expect(read.parts.map(part => part.text)).toEqual(['The tidewardens read the harbor bells.']);
        expect(read.isIgnoringWorldInfoBudget).toBe(true);
        expect(entriesToRead([pickOf(tidewardens, 'Tidewardens', 0.8)], booksOf(tidewardens), 4000)[0].isIgnoringWorldInfoBudget).toBe(false);
    });

    /** The lighthouse's entry, which cuts into 3 parts, its text changed. */
    const readWith = change => {
        const entry = { ...lighthouse, content: change(lighthouse.content) };
        expect(entryPassages(entry).passages.length).toBeGreaterThan(1);
        return { entry, read: entriesToRead([pickOf(entry, 'Lighthouse of Vell', 0.9)], booksOf(entry), 4000)[0] };
    };

    it('keeps an entry with template code in one part, which goes whole or not at all, so never without the condition around it', () => {
        const { entry, read } = readWith(text => `<%_ if (getvar('harbor_level') > 70) { _%>\n${text}\n<%_ } _%>`);
        expect(read.parts).toEqual([{ text: entry.content, passageIndex: 0, tokens: entryTokens(entry) }]);
        expect(jevPartsFill([read], [[0.3]], roomy)).toEqual([{ ...read.pick, isOversized: false }]);
        expect(jevPartsFill([read], [[0.29]], roomy)).toEqual([]);
    });

    it.each([
        ['{{if .has_map}}', '{{/if}}'],
        ['{{#if harbor_open}}', '{{ /if }}'],
        ['{{setvar::harbor_notes}}', '{{/setvar}}'],
        ['{{//}}', '{{///}}'],
    ])('keeps an entry with a macro around its text in one part: %s … %s', (opening, closing) => {
        const { entry, read } = readWith(text => `${opening}\n${text}\n${closing}`);
        expect(read.parts).toEqual([{ text: entry.content, passageIndex: 0, tokens: entryTokens(entry) }]);
    });

    it.each([
        ['a note', '{{// For authors:\n[Rules]\nKeep the harbor quiet.}}'],
        ['a choice', '{{random::Fog rolls in.\n[Storm]\nA storm breaks.}}'],
        ['a choice with a macro in it', '{{random::{{char}} waits.\n[Storm]\n{{char}} runs.}}'],
        ['a note after braces that open no macro', '{"sea": {"tide": "high"}}\n{{// For authors:\n[Rules]\nKeep the harbor quiet.}}'],
    ])('keeps an entry in one part when a cut would fall inside a macro written over several lines: %s', (_, macro) => {
        const { entry, read } = readWith(text => `${macro}\n${text}`);
        expect(read.parts).toEqual([{ text: entry.content, passageIndex: 0, tokens: entryTokens(entry) }]);
    });

    it.each([
        ['one alone', '{{char}} knows the keeper.'],
        ['a note', '{{// a note to authors}}'],
        ['one naming a path', '{{getvar::harbor/level}}'],
        ['a choice over lines no cut falls between', '{{random::fog\n::rain}}'],
        ['braces that open no macro', '{"sea": {"tide": "high"}}'],
    ])('cuts an entry whose macros each stand in one part: %s', (_, macro) => {
        const { entry, read } = readWith(text => `${text}\n${macro}`);
        expect(read.parts).toEqual(entryPassages(entry).passages.map(part => expect.objectContaining({ text: part.text, passageIndex: part.passageIndex })));
    });
});

describe("Jev's second request, T61's word for word", () => {
    it("sends the rating's state, then each entry cut into numbered parts, and one question per part", () => {
        const rated = [pickOf(lighthouse, 'Lighthouse of Vell', 0.64), pickOf(tidewardens, 'Tidewardens', 0.4)];
        const { state, questions } = jevPartsRequest(jevState('Wren: Who keeps the lamp tonight?'), entriesToRead(rated, booksOf(lighthouse, tidewardens), 4000));

        expect(state).toBe([
            "The chat so far. The last message is the user's; the next reply answers it.",
            '',
            'Wren: Who keeps the lamp tonight?',
            '',
            'Lorebook entry 1, "Lighthouse of Vell", cut into numbered parts:',
            '',
            '[1.1] [Cliff]\nThe lighthouse stands on the north cliff.',
            '',
            '[1.2] [Lamp]\nIts lamp burns all night.',
            '',
            '[1.3] [Keeper]\nKeeper Orrin lights it at dusk.',
            '',
            'Lorebook entry 2, "Tidewardens", cut into numbered parts:',
            '',
            '[2.1] The tidewardens read the harbor bells.',
        ].join('\n'));
        const ask = (label, title) => ({
            type: 'noul',
            instructions: `Will the next reply use part [${label}] of the lorebook entry "${title}": is it about the people, place or topic at hand?`,
        });
        expect(questions).toEqual({
            p1_1: ask('1.1', 'Lighthouse of Vell'),
            p1_2: ask('1.2', 'Lighthouse of Vell'),
            p1_3: ask('1.3', 'Lighthouse of Vell'),
            p2_1: ask('2.1', 'Tidewardens'),
        });
    });
});

describe("Jev's chances of the parts", () => {
    const read = entriesToRead([pickOf(lighthouse, 'Lighthouse of Vell', 0.64), pickOf(tidewardens, 'Tidewardens', 0.4)], booksOf(lighthouse, tidewardens), 4000);

    it('gives them by entry, in the parts\' order, a chance of 0 among them', () => {
        expect(partChances({ p2_1: 0, p1_3: 0.7, p1_1: 0.1, p1_2: 0.9 }, read)).toEqual([[0.1, 0.9, 0.7], [0]]);
    });

    it('fails when a part has no chance, naming it, rather than leave it out unsaid', () => {
        expect(() => partChances({ p1_1: 0.1, p1_2: 0.9, p2_1: 0.5 }, read)).toThrow('Jev gave no rating for part 3 of "Lighthouse of Vell"');
        expect(() => partChances({ p1_1: 0.1, p1_2: '0.9', p1_3: 0.2, p2_1: 0.5 }, read)).toThrow('Jev gave no rating for part 2 of "Lighthouse of Vell"');
        expect(() => partChances(undefined, read)).toThrow('Jev gave no rating for part 1 of "Lighthouse of Vell"');
    });
});

describe('the parts that go in', () => {
    const books = booksOf(lighthouse, tidewardens);
    const read = entriesToRead([pickOf(lighthouse, 'Lighthouse of Vell', 0.64), pickOf(tidewardens, 'Tidewardens', 0.4)], books, 4000);
    /** What each pick sends: 'whole', 'oversized', or its parts' places. */
    const sentOf = picks => picks.map(pick => [pick.title, pick.isOversized ? 'oversized' : pick.sentParts?.indexes ?? 'whole']);

    it('are those rated 0.3 or more, never one below it, each entry sending its own in their order', () => {
        expect(JEV_PART_CUT).toBe(0.3);
        const picks = jevPartsFill(read, [[0.3, 0.29, 0.9], [0.299]], roomy);
        const tokens = partTokens(lighthouse, 0) + partTokens(lighthouse, 2);
        expect(picks).toEqual([
            { bookName: BOOK, uid: 3, title: 'Lighthouse of Vell', yes: 0.64, isOversized: false, sentParts: { indexes: [0, 2], count: 3, tokens } },
        ]);
        expect(jevPartsFill(read, [[0.1, 0.2, 0.29], [0]], roomy)).toEqual([]);
    });

    it('send an entry whole when every part of it is chosen, with no parts named', () => {
        const picks = jevPartsFill(read, [[0.5, 0.4, 0.9], [0.3]], roomy);
        expect(picks).toEqual([
            { bookName: BOOK, uid: 3, title: 'Lighthouse of Vell', yes: 0.64, isOversized: false },
            { bookName: BOOK, uid: 7, title: 'Tidewardens', yes: 0.4, isOversized: false },
        ]);
    });

    it('put the entry of the best part first, though Jev rated another entry higher', () => {
        expect(sentOf(jevPartsFill(read, [[0.5, 0.1, 0.1], [0.8]], roomy))).toEqual([['Tidewardens', 'whole'], ['Lighthouse of Vell', [0]]]);
    });

    it('fill the Lore budget best first over every entry, and stop at the first that would pass it', () => {
        const long = sectionedEntry(0, 'Harbor Chronicle', [30, 60, 5]);
        const short = sectionedEntry(1, 'Bell code', [20, 5]);
        const both = entriesToRead([pickOf(long, 'Harbor Chronicle', 0.9), pickOf(short, 'Bell code', 0.8)], booksOf(long, short), 4000);
        const chances = [[0.9, 0.6, 0.4], [0.8, 0.5]];
        const twoBest = partTokens(long, 0) + partTokens(short, 0);
        // After the two best, the 60-word part would pass the budget, so the smaller ones rated lower are left out too.
        expect(sentOf(jevPartsFill(both, chances, { ...roomy, loreBudget: twoBest + partTokens(long, 1) - 1 })))
            .toEqual([['Harbor Chronicle', [0]], ['Bell code', [0]]]);
        expect(sentOf(jevPartsFill(both, chances, { ...roomy, loreBudget: twoBest + partTokens(long, 1) })))
            .toEqual([['Harbor Chronicle', [0, 1]], ['Bell code', [0]]]);
    });

    it('hold the best part always, even one bigger than the Lore budget, and nothing after it', () => {
        const long = sectionedEntry(0, 'Harbor Chronicle', [100, 5]);
        const both = entriesToRead([pickOf(long, 'Harbor Chronicle', 0.9)], booksOf(long), 4000);
        expect(sentOf(jevPartsFill(both, [[0.9, 0.8]], { ...roomy, loreBudget: 10 }))).toEqual([['Harbor Chronicle', [0]]]);
    });

    it('take the entry shown earlier when Jev rates two parts the same, then the part earlier in its entry', () => {
        const [long, short] = [sectionedEntry(0, 'Harbor Chronicle', [10, 10]), sectionedEntry(1, 'Bell code', [10, 10])];
        const both = entriesToRead([pickOf(long, 'Harbor Chronicle', 0.9), pickOf(short, 'Bell code', 0.8)], booksOf(long, short), 4000);
        const room = parts => ({ ...roomy, loreBudget: parts * partTokens(long, 0) });
        const equal = [[0.5, 0.5], [0.5, 0.5]];
        expect(sentOf(jevPartsFill(both, equal, room(1)))).toEqual([['Harbor Chronicle', [0]]]);
        expect(sentOf(jevPartsFill(both, equal, room(3)))).toEqual([['Harbor Chronicle', 'whole'], ['Bell code', [0]]]);
    });

    describe("beside SillyTavern's World Info budget", () => {
        const chronicle = sectionedEntry(0, 'Harbor Chronicle', [40, 60, 10]);
        const readChronicle = (entry = chronicle) => entriesToRead([pickOf(entry, 'Harbor Chronicle', 0.9), pickOf(tidewardens, 'Tidewardens', 0.4)], booksOf(entry, tidewardens), 4000);
        const allChosen = [[0.9, 0.8, 0.7], [0.5]];
        const tokens = index => partTokens(chronicle, index);

        it('leave out one that would make its entry as big as that whole budget, and go on with the smaller ones', () => {
            const budgets = { loreBudget: 4000, worldInfoBudget: tokens(0) + tokens(1) };
            expect(sentOf(jevPartsFill(readChronicle(), allChosen, budgets))).toEqual([['Harbor Chronicle', [0, 2]], ['Tidewardens', 'whole']]);
            // One token more, and the first two fit; then the third would reach it.
            const wider = { loreBudget: 4000, worldInfoBudget: tokens(0) + tokens(1) + 1 };
            expect(sentOf(jevPartsFill(readChronicle(), allChosen, wider))).toEqual([['Harbor Chronicle', [0, 1]], ['Tidewardens', 'whole']]);
        });

        it('name an entry oversized when none of its chosen parts fits, taking nothing of the Lore budget', () => {
            const budgets = { loreBudget: entryTokens(tidewardens), worldInfoBudget: entryTokens(tidewardens) + 1 };
            const picks = jevPartsFill(readChronicle(), allChosen, budgets);
            expect(sentOf(picks)).toEqual([['Harbor Chronicle', 'oversized'], ['Tidewardens', 'whole']]);
            expect(picks[0]).toEqual({ bookName: BOOK, uid: 0, title: 'Harbor Chronicle', yes: 0.9, isOversized: true });
        });

        it('go in whatever their size on an entry that ignores that budget', () => {
            const ignoring = { ...chronicle, ignoreBudget: true };
            expect(sentOf(jevPartsFill(readChronicle(ignoring), allChosen, { loreBudget: 4000, worldInfoBudget: 1 })))
                .toEqual([['Harbor Chronicle', 'whole'], ['Tidewardens', 'oversized']]);
        });

        it('do not call an entry oversized that the Lore budget left out', () => {
            const budgets = { loreBudget: tokens(0), worldInfoBudget: 100_000 };
            expect(sentOf(jevPartsFill(readChronicle(), allChosen, budgets))).toEqual([['Harbor Chronicle', [0]]]);
        });
    });
});

describe("the text of a pick's parts", () => {
    it('is the parts with a blank line between them, in the entry\'s own tags when it has them', () => {
        expect(textOfSentParts(lighthouse, { indexes: [0, 2], count: 3 })).toEqual({
            text: '[Cliff]\nThe lighthouse stands on the north cliff.\n\n[Keeper]\nKeeper Orrin lights it at dusk.', hasFrame: false,
        });
        const framed = { ...lighthouse, content: `<lighthouse>\n${lighthouse.content}\n</lighthouse>` };
        expect(textOfSentParts(framed, { indexes: [1], count: 3 })).toEqual({
            text: '<lighthouse>\n[Lamp]\nIts lamp burns all night.\n</lighthouse>', hasFrame: true,
        });
    });

    it('never holds a decorator line, and names the same parts with or without one', () => {
        const decorated = { ...lighthouse, content: `@@depth 4\n@@@role assistant\n${lighthouse.content}` };
        expect(textOfSentParts(decorated, { indexes: [0], count: 3 }).text).toBe('[Cliff]\nThe lighthouse stands on the north cliff.');
    });

    it('is null once the entry cuts into another number of parts, as when another extension changed it since the pick', () => {
        const longer = { ...lighthouse, content: `${lighthouse.content}\n[Bell]\nThe bell rings in fog.` };
        const shorter = { ...lighthouse, content: '[Cliff]\nThe lighthouse stands on the north cliff.' };
        const emptied = { ...lighthouse, content: '' };
        for (const changed of [longer, shorter, emptied]) expect(textOfSentParts(changed, { indexes: [0], count: 3 })).toBeNull();
    });

    it('is null once another extension has put template code around the entry, as ST-Prompt-Template does for @@private', () => {
        const wrapped = { ...lighthouse, content: `<% await (async()=>{%>${lighthouse.content}<%})(); %>` };
        expect(entryPassages(wrapped).passages).toHaveLength(3);
        expect(textOfSentParts(wrapped, { indexes: [1], count: 3 })).toBeNull();
    });

    it('is of the entry as it is now when it still cuts into as many parts', () => {
        const rendered = { ...lighthouse, content: lighthouse.content.replace('Keeper Orrin', 'Keeper Maelis') };
        expect(textOfSentParts(rendered, { indexes: [2], count: 3 }).text).toBe('[Keeper]\nKeeper Maelis lights it at dusk.');
    });
});
