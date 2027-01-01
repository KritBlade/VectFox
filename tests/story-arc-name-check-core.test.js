/**
 * Tests for the pure logic of StoryArc's name check (src/features/eventbase/story-arc-name-check-core.js): which names
 * have no answer yet, the messages that ask about them, and the reading of the answers.
 *
 * Guards that:
 *   - every name the Entity tab lists or merges is asked about once, under its own category, and none it does not list,
 *     such as a theme of an old event; a name that has its answer, from a check or from the user, is not,
 *   - each goes with part of one event that shows it, cut around the name without splitting a character,
 *   - new events' names alone are asked about after a sync,
 *   - a call holds the wording tried on real chats, with the rules of the categories it asks about alone,
 *   - an answer counts only for its own line, and a reply that answers nothing is an error, so it is asked again,
 *   - one call never asks for more answers than its Max tokens has room for.
 *
 * Names are made up and match no story.
 */

import { describe, expect, it } from 'vitest';
import {
    describeNameCheck, estimateNameCheck, nameCheckMessages, namesToCheck, newNamesToCheck, readNameCheck, splitIntoCalls,
} from '../src/features/eventbase/story-arc-name-check-core.js';
import { buildEmbedText } from '../src/features/eventbase/eventbase-schema.js';

const NO_RULES = { merges: {}, categories: {}, wordKinds: {} };
let nextHash = 1;
/** A stored event, its text as EventBase writes it. */
const eventOf = ({ at = nextHash, summary, ...tags }) => {
    const event = { event_type: 'other', summary, characters: [], locations: [], concepts: [], schema_version: 1.4, ...tags };
    return { ...event, summary: undefined, text: buildEmbedText(event), _hash: nextHash++, source_window_start: at };
};
const namesOf = asked => asked.map(({ name }) => name);
const excerptOf = (asked, name) => asked.find(each => each.name === name).excerpt;

describe('namesToCheck', () => {
    it('asks about every name the events tag once: people, then locations, then concepts, the most tagged first', () => {
        const events = [
            eventOf({ summary: 'Ilse lands at the pier.', characters: ['Ilse'], locations: ['the pier', 'Corran Bay'], concepts: ['Tideward Pact'] }),
            eventOf({ summary: 'Ilse meets Bram at Corran Bay.', characters: ['Bram', 'Ilse'], locations: ['Corran Bay'] }),
            eventOf({ summary: 'Corran Bay floods.', locations: ['Corran Bay'] }),
        ];
        expect(namesToCheck(events, NO_RULES)).toEqual([
            { name: 'Ilse', category: 'people', excerpt: 'Ilse lands at the pier.' },
            { name: 'Bram', category: 'people', excerpt: 'Ilse meets Bram at Corran Bay.' },
            { name: 'Corran Bay', category: 'locations', excerpt: 'Ilse meets Bram at Corran Bay.' },
            { name: 'the pier', category: 'locations', excerpt: 'Ilse lands at the pier.' },
            { name: 'Tideward Pact', category: 'concepts', excerpt: 'Ilse lands at the pier.' },
        ]);
    });

    it('asks about a name once, in the spelling most events tag', () => {
        const events = [
            eventOf({ summary: 'ILSE signs.', characters: ['ILSE'] }),
            eventOf({ summary: 'Ilse waits.', characters: ['Ilse'] }),
            eventOf({ summary: 'Ilse leaves.', characters: ['Ilse'] }),
        ];
        expect(namesOf(namesToCheck(events, NO_RULES))).toEqual(['Ilse']);
    });

    it('asks about a name two categories tag once, under the one most events tag it under', () => {
        const events = [
            eventOf({ summary: 'The Lantern School opens.', concepts: ['Lantern School'] }),
            eventOf({ summary: 'Ilse enters the Lantern School.', locations: ['Lantern School'] }),
            eventOf({ summary: 'Ilse leaves the Lantern School.', locations: ['Lantern School'] }),
        ];
        expect(namesToCheck(events, NO_RULES).map(({ name, category }) => [name, category])).toEqual([['Lantern School', 'locations']]);
    });

    it('asks about a name under the category the user put it in, with an event that tags it under another', () => {
        const events = [eventOf({ summary: 'Ilse swears by Corran.', locations: ['Corran'] })];
        expect(namesToCheck(events, { ...NO_RULES, categories: { corran: 'concepts' } })).toEqual([{ name: 'Corran', category: 'concepts', excerpt: 'Ilse swears by Corran.' }]);
    });

    it('asks about no name the Entity tab does not list: a person known by a title alone, and the themes of an old event', () => {
        const events = [
            eventOf({ summary: 'Ilse kneels to the Tide Queen.', characters: ['Ilse', 'the Tide Queen'], sub_tags: { 'the Tide Queen': ['title'] } }),
            eventOf({ summary: 'Ilse learns to trust.', characters: ['Ilse'], concepts: ['trust'], schema_version: 1.3 }),
        ];
        expect(namesOf(namesToCheck(events, NO_RULES))).toEqual(['Ilse']);
    });

    it('leaves out a name that has its answer, whichever it is and however it is spelled', () => {
        const events = [eventOf({ summary: 'ILSE calls Bram Master on the pier.', characters: ['ILSE', 'Bram', 'Master'], locations: ['the pier'] })];
        expect(namesOf(namesToCheck(events, { ...NO_RULES, wordKinds: { ilse: 'name', master: 'everyday_word' } }))).toEqual(['Bram', 'the pier']);
        expect(namesToCheck(events, { ...NO_RULES, wordKinds: { ilse: 'name', master: 'everyday_word', bram: 'name', 'the pier': 'everyday_word' } })).toEqual([]);
    });

    it('asks about a name that reads as an object\'s own property', () => {
        const events = [eventOf({ summary: 'constructor boots up.', characters: ['constructor', 'toString'] })];
        expect(namesOf(namesToCheck(events, NO_RULES))).toEqual(['constructor', 'toString']);
    });

    describe('with names merged', () => {
        const events = [
            eventOf({ summary: 'Ilse lands.', characters: ['Ilse'] }),
            eventOf({ summary: 'Bram calls Ilse Cap.', characters: ['Bram', 'Ilse'] }),
            eventOf({ summary: 'The home of Ilse burns.', characters: ['Ilse'], locations: ['home'] }),
        ];

        it('asks about each name by itself, as its own events tag it', () => {
            expect(namesToCheck(events, { ...NO_RULES, merges: { Ilse: ['Bram', 'home'] } }).map(({ name, category }) => [name, category]))
                .toEqual([['Ilse', 'people'], ['Bram', 'people'], ['home', 'locations']]);
        });

        it('asks about a merged name that only a text holds, and about no name that nothing holds', () => {
            const asked = namesToCheck(events, { ...NO_RULES, merges: { Ilse: ['Cap', 'Nobody'] } });
            expect(namesOf(asked)).toEqual(['Ilse', 'Bram', 'Cap', 'home']);
            expect(asked.find(({ name }) => name === 'Cap')).toEqual({ name: 'Cap', category: 'people', excerpt: 'Bram calls Ilse Cap.' });
        });

        it('asks about a kept name that only a text holds', () => {
            const asked = namesToCheck([eventOf({ summary: 'Ilse Varga, or Ilse, lands.', characters: ['Ilse'] })], { ...NO_RULES, merges: { 'Ilse Varga': ['Ilse'] } });
            expect(asked.map(({ name, category }) => [name, category])).toEqual([['Ilse', 'people'], ['Ilse Varga', 'people']]);
        });

        it('leaves out a merged everyday word that has its answer, and asks about the others', () => {
            expect(namesOf(namesToCheck(events, { ...NO_RULES, merges: { Ilse: ['Cap', 'home'] }, wordKinds: { cap: 'everyday_word', home: 'everyday_word', ilse: 'name' } }))).toEqual(['Bram']);
        });
    });

    describe('the event each name goes with', () => {
        it('is the first in the story that tags it and whose summary holds it', () => {
            const events = [
                eventOf({ at: 30, summary: 'Ilse sails at dusk.', characters: ['Ilse'] }),
                eventOf({ at: 10, summary: 'The captain sleeps.', characters: ['Ilse'] }),
                eventOf({ at: 20, summary: 'Ilse wakes.', characters: ['Ilse'] }),
            ];
            expect(excerptOf(namesToCheck(events, NO_RULES), 'Ilse')).toBe('Ilse wakes.');
        });

        it('is the first that tags it when no summary holds it', () => {
            const events = [
                eventOf({ at: 20, summary: 'The crew rests.', characters: ['Ilse'] }),
                eventOf({ at: 10, summary: 'The captain sleeps.', characters: ['Ilse'] }),
            ];
            expect(excerptOf(namesToCheck(events, NO_RULES), 'Ilse')).toBe('The captain sleeps.');
        });

        it('is one that tags it under its category, before an earlier one that tags it under another', () => {
            const events = [
                eventOf({ summary: 'Ilse reaches Lantern.', locations: ['Lantern'] }),
                eventOf({ summary: 'The Lantern hunts smugglers.', concepts: ['Lantern'] }),
                eventOf({ summary: 'The Lantern disbands.', concepts: ['Lantern'] }),
            ];
            expect(namesToCheck(events, NO_RULES)).toEqual([{ name: 'Lantern', category: 'concepts', excerpt: 'The Lantern hunts smugglers.' }]);
        });

        // A tag the user added to an event is not in its text, and the name may be put in another category since.
        it('is one that tags it under another category when none does under its own, though no text holds it', () => {
            const events = [{ ...eventOf({ summary: 'x', locations: ['Corran'] }), text: '[other] The crew swears an oath.' }];
            expect(namesToCheck(events, { ...NO_RULES, categories: { corran: 'concepts' } })).toEqual([{ name: 'Corran', category: 'concepts', excerpt: 'The crew swears an oath.' }]);
        });

        it('is not one that holds it only inside a longer word', () => {
            const events = [
                eventOf({ at: 10, summary: 'Ashen dunes stretch on.', characters: ['Ash'] }),
                eventOf({ at: 20, summary: 'Ash digs a well.', characters: ['Ash'] }),
            ];
            expect(excerptOf(namesToCheck(events, NO_RULES), 'Ash')).toBe('Ash digs a well.');
        });

        it('shows the summary alone, without the event\'s other lines, and as one line', () => {
            const events = [{ ...eventOf({ summary: 'x', characters: ['Ilse'] }), text: '[other] Ilse  lands\tat noon.\nCAUSE: a storm\nCHARS: Ilse' }];
            expect(excerptOf(namesToCheck(events, NO_RULES), 'Ilse')).toBe('Ilse lands at noon.');
        });

        it('shows the first line of a text that has no summary, as a user\'s own can', () => {
            const events = [{ ...eventOf({ summary: 'x', characters: ['Ilse'] }), text: 'Ilse lands at noon.\nShe is tired.' }];
            expect(excerptOf(namesToCheck(events, NO_RULES), 'Ilse')).toBe('Ilse lands at noon.');
        });

        it('shows 160 characters of a long summary, around the name, and marks each cut end', () => {
            const before = 'a'.repeat(300), after = 'b'.repeat(300);
            const excerpt = excerptOf(namesToCheck([eventOf({ summary: `${before} Ilse ${after}`, characters: ['Ilse'] })], NO_RULES), 'Ilse');
            expect(excerpt).toMatch(/^…a+ Ilse b+…$/);
            expect([...excerpt]).toHaveLength(162);
            expect(Math.abs(excerpt.indexOf('Ilse') - (excerpt.length - excerpt.indexOf('Ilse') - 4))).toBeLessThanOrEqual(1);
        });

        it('shows the start or the end of a long summary that holds the name there, with one mark', () => {
            const long = 'a'.repeat(300);
            expect(excerptOf(namesToCheck([eventOf({ summary: `Ilse ${long}`, characters: ['Ilse'] })], NO_RULES), 'Ilse')).toBe(`Ilse ${'a'.repeat(155)}…`);
            expect(excerptOf(namesToCheck([eventOf({ summary: `${long} Ilse`, characters: ['Ilse'] })], NO_RULES), 'Ilse')).toBe(`…${'a'.repeat(155)} Ilse`);
        });

        it('shows the start of a long summary that does not hold the name', () => {
            expect(excerptOf(namesToCheck([eventOf({ summary: 'a'.repeat(300), characters: ['Ilse'] })], NO_RULES), 'Ilse')).toBe(`${'a'.repeat(160)}…`);
        });

        it('goes around the place that holds the name as a word, not inside another', () => {
            const excerpt = excerptOf(namesToCheck([eventOf({ summary: `Ashen ${'x'.repeat(300)} Ash ${'y'.repeat(300)}`, characters: ['Ash'] })], NO_RULES), 'Ash');
            expect(excerpt).toMatch(/^…x+ Ash y+…$/);
        });

        it('splits no character that two code units make', () => {
            const excerpt = excerptOf(namesToCheck([eventOf({ summary: `${'🌊'.repeat(200)}Ilse${'🔥'.repeat(200)}`, characters: ['Ilse'] })], NO_RULES), 'Ilse');
            expect(excerpt).toMatch(/^…🌊+Ilse🔥+…$/u);
            expect([...excerpt]).toHaveLength(162);
        });
    });
});

describe('newNamesToCheck', () => {
    const older = eventOf({ at: 10, summary: 'Ilse and Bram land.', characters: ['Ilse', 'Bram'] });
    const newer = eventOf({ at: 20, summary: 'Ilse finds a cellar.', characters: ['Ilse', 'Odile'], locations: ['cellar'] });

    it('asks about the names with no answer that new events tag, and no others', () => {
        expect(namesOf(newNamesToCheck([newer], [older, newer], { ...NO_RULES, wordKinds: { ilse: 'name' } }))).toEqual(['Odile', 'cellar']);
    });

    it('goes with the first event of the whole story that shows the name', () => {
        expect(excerptOf(newNamesToCheck([newer], [older, newer], NO_RULES), 'Ilse')).toBe('Ilse and Bram land.');
    });

    it('asks about nothing when new events bring no new name', () => {
        expect(newNamesToCheck([newer], [older, newer], { ...NO_RULES, wordKinds: { ilse: 'name', odile: 'name', cellar: 'everyday_word' } })).toEqual([]);
        expect(newNamesToCheck([], [older, newer], NO_RULES)).toEqual([]);
    });
});

describe('splitIntoCalls', () => {
    const names = count => Array.from({ length: count }, (_, place) => ({ name: `Name ${place}`, category: 'people', excerpt: '' }));
    const sizesOf = (count, maxTokens) => splitIntoCalls(names(count), maxTokens).map(({ length }) => length);

    it('asks about 60 names a call, each name in one call', () => {
        expect(sizesOf(130, 9000)).toEqual([60, 60, 10]);
        expect(splitIntoCalls(names(130), 9000).flat()).toEqual(names(130));
        expect(sizesOf(60, 9000)).toEqual([60]);
        expect(sizesOf(0, 9000)).toEqual([]);
    });

    it('asks about fewer under a low Max tokens, which must hold the answers, and about one at least', () => {
        expect(sizesOf(30, 1000)).toEqual([13, 13, 4]);
        expect(sizesOf(2, 10)).toEqual([1, 1]);
    });
});

describe('nameCheckMessages', () => {
    const person = { name: 'Ilse', category: 'people', excerpt: 'Ilse lands.' };
    const location = { name: 'the pier', category: 'locations', excerpt: 'Ilse lands at the pier.' };
    const concept = { name: 'Tideward Pact', category: 'concepts', excerpt: 'Ilse signs the Tideward Pact.' };

    // The wording as it was tried, which a change of one word can undo: a new one is tried on real names first.
    it('asks in the wording tried on real chats', () => {
        const { systemPrompt, userMessage } = nameCheckMessages([person, location, concept]);
        expect(systemPrompt).toBe('You sort the tags on a roleplay story\'s events, in any language, so that a program can tell a name from an everyday word. Return JSON only.');
        expect(userMessage).toBe(`Tags on one story's events, each with what it was tagged as and one event that has it:
1. person: "Ilse". An event with it: Ilse lands.
2. location: "the pier". An event with it: Ilse lands at the pier.
3. concept: "Tideward Pact". An event with it: Ilse signs the Tideward Pact.

Say of each tag what it is. The question behind every answer: when someone who knows this story reads the tag alone, without the event, do they know which person, place or thing of this story it means?

A person is one of two:
- name: any tag that holds a personal name, a family name or a nickname made for one person, even when other people in the story share that name, and whatever title, form of address or other word stands with it (Lord Ashford, Uncle Theo, Coach Reed).
- everyday_word: a pronoun, a form of address with no name in it (sir, my lady), a family word (father), a job, a part in the story (the hero, the villain), a title with no name in it, a description, or a group.

A location is one of three:
- name: the tag holds the name of a place or of a person (Vell, Harbor Inn, Theo's workshop).
- part: the tag is a spot and also says, in ordinary words, what the spot is part of or whose it is: a building, a place or a person (castle courtyard, temple library, the innkeeper's room).
- everyday_word: the tag is a kind of building, place, room or spot and says nothing more (castle, courtyard, library, the market).

A concept is one of two:
- name: a term this story's world has of its own: an organization, a club, a family, a rank, an office, a kind of being, an art, a technique, a system, a document or a law of that world. It can be made of ordinary words, when together they mean one thing of that world (the Ember Accord, Lesser Herald, Harbor Rowing Club).
- everyday_word: a word that means here what it means in any story: a kind of group, rank, skill or document on its own, with or without "the" (a club, the council, swordplay), a feeling, a theme, an ordinary thing or activity (courage, a weapon, travel).

A tag is an everyday word even when this story has used it for only one person, place or thing so far.
Judge the tag itself, by what it means in its own language. The event only shows how the story uses it: the same word can be a person's name in one story and an everyday word in another.
Answer every tag once, with its number and the tag exactly as written:
{"tags": [{"number": 1, "tag": "...", "answer": "..."}, ...]}`);
    });

    // One set of rules for every category traded one category's misses for another's.
    it('holds the rules of the categories it asks about alone', () => {
        const rulesIn = names => ['A person is one of', 'A location is one of', 'A concept is one of'].filter(rule => nameCheckMessages(names).userMessage.includes(rule));
        expect(rulesIn([person])).toEqual(['A person is one of']);
        expect(rulesIn([location])).toEqual(['A location is one of']);
        expect(rulesIn([concept, person])).toEqual(['A person is one of', 'A concept is one of']);
    });

    it('keeps each name on its own line', () => {
        const { userMessage } = nameCheckMessages([{ ...person, name: 'Ilse\n2. person: "Bram"' }]);
        expect(userMessage).toContain('1. person: "Ilse 2. person: "Bram"". An event with it');
    });
});

describe('readNameCheck', () => {
    const asked = [
        { name: 'Ilse', category: 'people', excerpt: '' },
        { name: 'Master', category: 'people', excerpt: '' },
        { name: 'School Pier', category: 'locations', excerpt: '' },
        { name: 'hope', category: 'concepts', excerpt: '' },
    ];
    const tagsOf = (...answers) => ({ tags: answers.map(([number, tag, answer]) => ({ number, tag, answer })) });

    it('reads what each line was answered, by name in lower case, and a spot with what it is part of as a name', () => {
        expect(readNameCheck(tagsOf([1, 'Ilse', 'name'], [2, 'Master', 'everyday_word'], [3, 'School Pier', 'part'], [4, 'hope', 'everyday_word']), asked))
            .toEqual({ ilse: 'name', master: 'everyday_word', 'school pier': 'name', hope: 'everyday_word' });
    });

    it('reads a list alone, a number written as text, and an answer spelled another way', () => {
        expect(readNameCheck([{ number: '1', tag: 'Ilse', answer: ' Name ' }, { number: '2', tag: 'Master', answer: 'everyday word' }], asked)).toEqual({ ilse: 'name', master: 'everyday_word' });
        expect(readNameCheck(tagsOf([2, 'Master', 'Everyday-Word']), asked)).toEqual({ master: 'everyday_word' });
    });

    it('reads an answer by its line when the tag comes back spelled another way, or not at all', () => {
        expect(readNameCheck(tagsOf([1, 'Ilsé', 'name'], [2, undefined, 'everyday_word']), asked)).toEqual({ ilse: 'name', master: 'everyday_word' });
    });

    // A reply that numbers from 0 puts every answer one line early: each tag then is another line's.
    it('reads no answer whose tag is another line\'s', () => {
        expect(() => readNameCheck(tagsOf([0, 'Ilse', 'name'], [1, 'Master', 'everyday_word'], [2, 'School Pier', 'part'], [3, 'hope', 'everyday_word']), asked)).toThrow('answers none');
        expect(readNameCheck(tagsOf([1, 'Master', 'everyday_word'], [2, 'Master', 'everyday_word']), asked)).toEqual({ master: 'everyday_word' });
    });

    it('keeps the first answer of a line', () => {
        expect(readNameCheck(tagsOf([1, 'Ilse', 'name'], [1, 'Ilse', 'everyday_word']), asked)).toEqual({ ilse: 'name' });
    });

    it('leaves out a line that got no answer its category has', () => {
        expect(readNameCheck(tagsOf([1, 'Ilse', 'part'], [2, 'Master', 'unsure'], [3, 'School Pier', null], [4, 'hope', 'everyday_word']), asked)).toEqual({ hope: 'everyday_word' });
    });

    it('takes no answer for a line that was not asked', () => {
        expect(readNameCheck(tagsOf([1, 'Ilse', 'name'], [5, 'Bram', 'name'], [-1, 'hope', 'name'], [1.5, 'hope', 'name'], [null, 'hope', 'name']), asked)).toEqual({ ilse: 'name' });
    });

    it.each([[null], ['name'], [{}], [{ tags: 'Ilse' }], [{ tags: [] }], [{ tags: [null, 3] }], [[]]])('throws on a reply that answers nothing: %j', (reply) => {
        expect(() => readNameCheck(reply, asked)).toThrow('The name check\'s reply answers none of its 4 names');
    });

    it('keeps an answer for a name that reads as an object\'s own property', () => {
        const kinds = readNameCheck(tagsOf([1, '__proto__', 'everyday_word'], [2, 'constructor', 'name']), [{ name: '__proto__', category: 'people' }, { name: 'constructor', category: 'people' }]);
        expect(Object.entries(kinds)).toEqual([['__proto__', 'everyday_word'], ['constructor', 'name']]);
    });
});

describe('what a check costs and did', () => {
    it('estimates from the names, the price, and the calls they take', () => {
        const estimate = estimateNameCheck(487, { input: 0.000000125, output: 0.0000005 }, { maxTokens: 9000, parallelCalls: 5 });
        expect(estimate).toMatchObject({ nameCount: 487, inputTokens: 60388, outputTokens: 15097, minutes: 1 });
        expect(estimate.costUsd).toBeCloseTo(0.0151, 4);
    });

    it('takes longer one call at a time, and under a low Max tokens, and has no cost without a price', () => {
        expect(estimateNameCheck(487, null, { maxTokens: 9000, parallelCalls: 1 })).toMatchObject({ minutes: 2, costUsd: null });
        expect(estimateNameCheck(487, null, { maxTokens: 1000, parallelCalls: 1 })).toMatchObject({ minutes: 5 });
    });

    it('says how a check went, and names failures only when there are some', () => {
        expect(describeNameCheck({ nameCount: 487, sortedCount: 480, everydayWordCount: 61, failedCount: 0 })).toBe('480 of 487 names sorted, 61 of them everyday words');
        expect(describeNameCheck({ nameCount: 487, sortedCount: 420, everydayWordCount: 50, failedCount: 60 })).toBe('420 of 487 names sorted, 50 of them everyday words, 60 failed');
        expect(describeNameCheck({ nameCount: 0, sortedCount: 0, everydayWordCount: 0, failedCount: 0 })).toBe('');
    });
});
