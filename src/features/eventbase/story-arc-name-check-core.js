/**
 * ============================================================================
 * STORY ARC NAME CHECK CORE
 * ============================================================================
 * Pure logic for telling a name from an everyday word. A chat's events tag people, places
 * and concepts, and some of those tags are words anyone or any place can be called by, such
 * as Master, I or the kitchen. The link model says of each tag, once, which of the two it
 * is, by what the tag means in its own language, so there is no word list. What an answer
 * changes is in story-arc-entity-core.js.
 *
 * Here: which names have no answer yet, the messages that ask about them, the reading of
 * the answers, and what a check would likely cost.
 * ============================================================================
 */

import { parseEmbedText } from './eventbase-schema.js';
import { ALL_ENTITY_CATEGORIES, ENTITY_CATEGORIES, WORD_KINDS, hasEntityMerges, holdsName, listEntities, placeOfName, taggedNames } from './story-arc-entity-core.js';
import { inTimelineOrder } from './story-arc-links-core.js';

const CATEGORIES = Object.keys(ENTITY_CATEGORIES);

/** The most names one call asks about. */
const NAMES_PER_CALL = 60;
/** What one name takes of a call's Max tokens: its answer, and room for the model's thinking. */
const MAX_TOKENS_PER_NAME = 75;
/** The characters of an event a name goes with. */
const EXCERPT_CHARACTERS = 160;
/** Per name, and per call, measured on one chat's 489 names in 9 calls, with GPT-6 Luna at low effort. */
const INPUT_TOKENS_PER_NAME = 124;
const OUTPUT_TOKENS_PER_NAME = 31;
const CALL_SECONDS = 7.3;

const SYSTEM_PROMPT = 'You sort the tags on a roleplay story\'s events, in any language, so that a program can tell a name from an everyday word. '
    + 'Return JSON only.';

const QUESTION = 'Say of each tag what it is. The question behind every answer: when someone who knows this story reads the tag alone, '
    + 'without the event, do they know which person, place or thing of this story it means?';

/**
 * Each category as a check asks about it: what its tags are called, its rules, and what each answer it may get says the
 * word is. A call holds only the rules of the categories it asks about, as one set for all three trades one category's
 * misses for another's. A location has a third answer, for a spot named in ordinary words with what it is part of or
 * whose it is, such as the castle courtyard: it is no name, and it tells where it is, so it is kept as one.
 */
const CATEGORY_IN_PROMPT = Object.freeze({
    people: Object.freeze({
        called: 'person',
        rules: 'A person is one of two:\n'
            + '- name: any tag that holds a personal name, a family name or a nickname made for one person, even when other people in the story share that name, '
            + 'and whatever title, form of address or other word stands with it (Lord Ashford, Uncle Theo, Coach Reed).\n'
            + '- everyday_word: a pronoun, a form of address with no name in it (sir, my lady), a family word (father), a job, a part in the story '
            + '(the hero, the villain), a title with no name in it, a description, or a group.',
        wordKindByAnswer: new Map([['name', WORD_KINDS.name], ['everyday_word', WORD_KINDS.everydayWord]]),
    }),
    locations: Object.freeze({
        called: 'location',
        rules: 'A location is one of three:\n'
            + '- name: the tag holds the name of a place or of a person (Vell, Harbor Inn, Theo\'s workshop).\n'
            + '- part: the tag is a spot and also says, in ordinary words, what the spot is part of or whose it is: a building, a place or a person '
            + '(castle courtyard, temple library, the innkeeper\'s room).\n'
            + '- everyday_word: the tag is a kind of building, place, room or spot and says nothing more (castle, courtyard, library, the market).',
        wordKindByAnswer: new Map([['name', WORD_KINDS.name], ['part', WORD_KINDS.name], ['everyday_word', WORD_KINDS.everydayWord]]),
    }),
    concepts: Object.freeze({
        called: 'concept',
        rules: 'A concept is one of two:\n'
            + '- name: a term this story\'s world has of its own: an organization, a club, a family, a rank, an office, a kind of being, an art, a technique, '
            + 'a system, a document or a law of that world. It can be made of ordinary words, when together they mean one thing of that world '
            + '(the Ember Accord, Lesser Herald, Harbor Rowing Club).\n'
            + '- everyday_word: a word that means here what it means in any story: a kind of group, rank, skill or document on its own, with or without "the" '
            + '(a club, the council, swordplay), a feeling, a theme, an ordinary thing or activity (courage, a weapon, travel).',
        wordKindByAnswer: new Map([['name', WORD_KINDS.name], ['everyday_word', WORD_KINDS.everydayWord]]),
    }),
});

const RULES_FOR_ALL = 'A tag is an everyday word even when this story has used it for only one person, place or thing so far.\n'
    + 'Judge the tag itself, by what it means in its own language. The event only shows how the story uses it: '
    + 'the same word can be a person\'s name in one story and an everyday word in another.\n'
    + 'Answer every tag once, with its number and the tag exactly as written:\n'
    + '{"tags": [{"number": 1, "tag": "...", "answer": "..."}, ...]}';

const oneLine = text => String(text ?? '').replace(/\s+/g, ' ').trim();

/** An event's summary, or the first line of a text that gives none. */
const summaryOf = ({ text }) => parseEmbedText(text).summary ?? String(text ?? '').split('\n')[0];

/** The part of a summary around a name, or its start when it does not hold the name, as one line. */
function excerptAround(summary, name) {
    const line = oneLine(summary);
    const characters = [...line];
    if (characters.length <= EXCERPT_CHARACTERS) return line;
    const place = [...line.slice(0, Math.max(0, placeOfName(line, name)))].length;
    const centred = place - Math.floor((EXCERPT_CHARACTERS - [...name].length) / 2);
    const start = Math.max(0, Math.min(centred, characters.length - EXCERPT_CHARACTERS));
    const end = start + EXCERPT_CHARACTERS;
    return `${start > 0 ? '…' : ''}${characters.slice(start, end).join('')}${end < characters.length ? '…' : ''}`;
}

/**
 * A function that finds the summary of the event a name goes with: the first that tags it under its category, or else
 * under another, or else the first whose text holds it, and of those the first whose summary holds it, if one does.
 *
 * @param {object[]} storedEvents
 * @returns {(name: string, category: string) => string|undefined} undefined for a name no event holds
 */
function exampleFinder(storedEvents) {
    const readEvents = inTimelineOrder(storedEvents).map(event => ({ event, text: String(event.text ?? ''), summary: summaryOf(event) }));
    // The events that tag each name, so a long chat is not read again for each of its names.
    const taggersByCategory = new Map(CATEGORIES.map(category => [category, new Map()]));
    for (const readEvent of readEvents) {
        for (const [category, taggersByName] of taggersByCategory) {
            for (const name of taggedNames(readEvent.event, category)) {
                const key = name.toLowerCase();
                if (!taggersByName.has(key)) taggersByName.set(key, []);
                taggersByName.get(key).push(readEvent);
            }
        }
    }
    return (name, category) => {
        const holders = [category, ...CATEGORIES].map(each => taggersByCategory.get(each).get(name.toLowerCase())).find(Boolean)
            ?? readEvents.filter(({ text }) => holdsName(text, name));
        return (holders.find(({ summary }) => holdsName(summary, name)) ?? holders[0])?.summary;
    };
}

/** Whether a name has its answer, from a check or from the user. */
const isSorted = ({ wordKinds }, name) => Object.hasOwn(wordKinds, name.toLowerCase());

/**
 * @typedef {object} NameToCheck
 * @property {string} name - In the spelling most events tag
 * @property {string} category - The one the user put it in, or else the one most events tag it under, or for a merged name no event tags, its entity's
 * @property {string} excerpt - The part of one event around it
 */

/**
 * The names with no answer yet: every name the events tag, and every name of a merge that only their texts hold. People
 * come first, then locations, then concepts, and in each the names most events tag.
 *
 * @param {object[]} storedEvents
 * @param {import('./story-arc-entity-core.js').EntityNameRules} nameRules - Of which wordKinds are the answers so far
 * @returns {NameToCheck[]}
 */
export function namesToCheck(storedEvents, nameRules) {
    const taggedRows = listEntities(storedEvents, { ...nameRules, merges: {} }, ALL_ENTITY_CATEGORIES);
    const tags = new Set(taggedRows.map(({ name }) => name.toLowerCase()));
    const mergedRows = hasEntityMerges(nameRules.merges) ? listEntities(storedEvents, nameRules, ALL_ENTITY_CATEGORIES) : [];
    const untaggedNames = mergedRows.flatMap(({ name: keptName, otherNames, category }) => [keptName, ...otherNames]
        .filter(name => !tags.has(name.toLowerCase()))
        .map(name => ({ name, category })));
    const unsorted = [...taggedRows, ...untaggedNames].filter(({ name }) => !isSorted(nameRules, name));
    if (!unsorted.length) return [];
    const exampleOf = exampleFinder(storedEvents);
    return unsorted
        .sort((a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category))
        .flatMap(({ name, category }) => {
            const example = exampleOf(name, category);
            return example === undefined ? [] : [{ name, category, excerpt: excerptAround(example, name) }];
        });
}

/**
 * The names with no answer yet that new events tag.
 *
 * @param {object[]} newEvents
 * @param {object[]} storedEvents - Every event of the collection, the new ones included
 * @param {import('./story-arc-entity-core.js').EntityNameRules} nameRules
 * @returns {NameToCheck[]}
 */
export function newNamesToCheck(newEvents, storedEvents, nameRules) {
    const newTags = new Set(newEvents
        .flatMap(event => CATEGORIES.flatMap(category => taggedNames(event, category)))
        .filter(name => !isSorted(nameRules, name))
        .map(name => name.toLowerCase()));
    return newTags.size ? namesToCheck(storedEvents, nameRules).filter(({ name }) => newTags.has(name.toLowerCase())) : [];
}

/** How many names one call asks about: fewer under a low Max tokens, which the answers must fit. */
const namesPerCall = maxTokens => Math.max(1, Math.min(NAMES_PER_CALL, Math.floor(maxTokens / MAX_TOKENS_PER_NAME)));

/**
 * Names as the calls that ask about them take them.
 *
 * @param {NameToCheck[]} names
 * @param {number} maxTokens - Of one call
 * @returns {NameToCheck[][]}
 */
export function splitIntoCalls(names, maxTokens) {
    const size = namesPerCall(maxTokens);
    return Array.from({ length: Math.ceil(names.length / size) }, (_, call) => names.slice(call * size, (call + 1) * size));
}

/**
 * One call's messages: a line for each name, then the rules of the categories the lines hold.
 *
 * @param {NameToCheck[]} names
 * @returns {{systemPrompt: string, userMessage: string}}
 */
export function nameCheckMessages(names) {
    const lines = names.map(({ name, category, excerpt }, place) => `${place + 1}. ${CATEGORY_IN_PROMPT[category].called}: "${oneLine(name)}". An event with it: ${excerpt}`);
    const askedCategories = CATEGORIES.filter(category => names.some(each => each.category === category));
    return {
        systemPrompt: SYSTEM_PROMPT,
        userMessage: [
            `Tags on one story's events, each with what it was tagged as and one event that has it:\n${lines.join('\n')}`,
            QUESTION,
            ...askedCategories.map(category => CATEGORY_IN_PROMPT[category].rules),
            RULES_FOR_ALL,
        ].join('\n\n'),
    };
}

/**
 * What a call's reply says each name is. An answer is read by its line's number, as a tag can come back spelled another
 * way: it counts when the line has none yet, its category has that answer, and the tag written beside it is not another
 * line's. A name with no answer read is left out.
 *
 * @param {unknown} reply - Parsed JSON from the link model: an object with `tags`, or that list alone
 * @param {NameToCheck[]} names - As nameCheckMessages asked about them
 * @returns {Record<string, 'name'|'everyday_word'>} keyed by the name in lower case
 * @throws {Error} when it answers no name, so a malformed reply is asked for again
 */
export function readNameCheck(reply, names) {
    const isTagOf = (item, { name }) => oneLine(item.tag).toLowerCase() === oneLine(name).toLowerCase();
    const wordKinds = new Map();
    const items = Array.isArray(reply) ? reply : reply?.tags;
    for (const item of Array.isArray(items) ? items : []) {
        const asked = names[Number(item?.number) - 1];
        if (!asked || wordKinds.has(asked.name.toLowerCase())) continue;
        const answer = oneLine(item.answer).toLowerCase().replace(/[\s-]/g, '_');
        const wordKind = CATEGORY_IN_PROMPT[asked.category].wordKindByAnswer.get(answer);
        const isAnotherLine = !isTagOf(item, asked) && names.some(other => isTagOf(item, other));
        if (wordKind && !isAnotherLine) wordKinds.set(asked.name.toLowerCase(), wordKind);
    }
    if (!wordKinds.size) throw new Error(`The name check's reply answers none of its ${names.length} names: ${JSON.stringify(reply)?.slice(0, 200)}`);
    return Object.fromEntries(wordKinds);
}

/**
 * What a check would likely cost, and how long it takes with so many calls at once. Other models think more or less, so
 * this is a guide.
 *
 * @param {number} nameCount
 * @param {{input: number, output: number}|null} pricePerToken - Null when the price is unknown
 * @param {{maxTokens: number, parallelCalls: number}} calls
 * @returns {{nameCount: number, inputTokens: number, outputTokens: number, minutes: number, costUsd: number|null}}
 */
export function estimateNameCheck(nameCount, pricePerToken, { maxTokens, parallelCalls }) {
    const inputTokens = nameCount * INPUT_TOKENS_PER_NAME;
    const outputTokens = nameCount * OUTPUT_TOKENS_PER_NAME;
    const callCount = Math.ceil(nameCount / namesPerCall(maxTokens));
    return {
        nameCount,
        inputTokens,
        outputTokens,
        minutes: Math.ceil(callCount * CALL_SECONDS / parallelCalls / 60),
        costUsd: pricePerToken ? inputTokens * pricePerToken.input + outputTokens * pricePerToken.output : null,
    };
}

/**
 * How a check went, in a few words, for the progress panel and the log.
 *
 * @param {{nameCount: number, sortedCount: number, everydayWordCount: number, failedCount: number}} tally - From checkNames
 * @returns {string} '' for a check that had nothing to ask
 */
export function describeNameCheck({ nameCount, sortedCount, everydayWordCount, failedCount }) {
    if (!nameCount) return '';
    return `${sortedCount} of ${nameCount} names sorted, ${everydayWordCount} of them everyday words${failedCount ? `, ${failedCount} failed` : ''}`;
}
