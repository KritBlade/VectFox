/**
 * Tests for the EventBase extraction prompt in every story language
 * (src/features/eventbase/prompts-i18n.js).
 *
 * Guards that:
 *   - each language's example is valid JSON: one event with every field the schema asks for,
 *   - its cast is made up and written in English, whatever language the example is in,
 *   - characters lists people by the names the story gives them, a title going with its named person, a person known
 *     only by a title listed by it and marked "title" in sub_tags, an unnamed one going in summary, and the player by
 *     the name their messages are sent under,
 *   - locations lists only the named places where the event happens, each one place by its own name, a room going
 *     under its place, a nation as a place, and a place only talked about going in keywords; there is no factions field,
 *   - concepts lists the other named things of the world, never a person, title, place, nation or thing you can hold,
 *     a theme going in keywords, and the example names one,
 *   - sub_tags marks a name from characters, and the example marks its title-only person,
 *   - the BAD list of concepts sends a character name in English and a title to characters.
 */

import { describe, it, expect } from 'vitest';

import { getEventBaseExtractionPrompt } from '../src/features/eventbase/prompts-i18n.js';

const STORY_LANGUAGE_MODES = ['intl', 'jieba', 'jieba_tw', 'tiny_segmenter', 'korean', 'others'];
const MODES_LISTING_A_BAD_NAME = ['jieba', 'jieba_tw', 'tiny_segmenter', 'korean'];
const SCHEMA_FIELDS = [
    'DateTime', 'cause', 'characters', 'concepts', 'event_type', 'importance', 'items', 'keywords',
    'locations', 'open_threads', 'result', 'scene_time', 'should_persist', 'sub_tags', 'summary',
];

const exampleEventsOf = (prompt) => {
    const exampleLine = prompt.split(/\r?\n/).find(line => line.startsWith('[{"event_type"'));
    return JSON.parse(exampleLine);
};

const ruleOf = (prompt, field) => prompt.split(/\r?\n/).find(line => line.startsWith(`- ${field}:`));

describe.each(STORY_LANGUAGE_MODES)('extraction prompt in %s', (mode) => {
    const prompt = getEventBaseExtractionPrompt(mode);

    it('shows one event with every field the schema asks for', () => {
        const events = exampleEventsOf(prompt);
        expect(events).toHaveLength(1);
        expect(Object.keys(events[0]).sort()).toEqual(SCHEMA_FIELDS);
    });

    it('writes its made-up cast in English', () => {
        const [event] = exampleEventsOf(prompt);
        expect(event.characters).toEqual(expect.arrayContaining(['Aria', 'Leon']));
        expect(event.summary).toContain('Aria');
        expect(event.summary).toContain('Leon');
    });

    it('lists people by the names the story gives them, a title with its person, an unnamed one in summary, and the player by the name their messages are sent under', () => {
        const rule = ruleOf(prompt, 'characters');
        expect(rule).toContain('each by a name the story gives them');
        expect(rule).toContain('A title of rank belongs to its person');
        expect(rule).toContain('list that title, and sub_tags marks it "title"');
        expect(rule).toContain('is not listed: say who they are in summary');
        expect(rule).toContain('by the name their messages are sent under');
    });

    it('lists the named places where the event happens, one place each, a nation as a place, and a place only talked about in keywords', () => {
        const rule = ruleOf(prompt, 'locations');
        expect(rule).toContain('Each location is one place, by the one name you would find it under on a map');
        expect(rule).toContain('take only its most specific named place');
        expect(rule).toContain('A room or a spot inside a named place is that place');
        expect(rule).toContain('is not listed: say where in summary');
        expect(rule).toContain('A nation (a kingdom, an empire, a republic) is a place like any other');
        expect(rule).toContain('A place the event only talks about, a nation included, is not where it happens: it goes in keywords');
        expect(ruleOf(prompt, 'factions')).toBeUndefined();
        const [event] = exampleEventsOf(prompt);
        expect(event.locations.every(place => place === 'Harbor Inn')).toBe(true);
    });

    it('lists the other named things of the world as concepts, a theme going in keywords, and its example names one', () => {
        const rule = ruleOf(prompt, 'concepts');
        expect(rule).toContain('are never concepts, even when the event only talks about them');
        expect(rule).toContain('Every other thing the story\'s world gives a name is a concept');
        expect(rule).toContain('is not a concept: it goes in keywords');
        const [event] = exampleEventsOf(prompt);
        expect(event.concepts.length).toBeGreaterThan(0);
        expect(event.keywords).toContain(event.concepts[0]);
        expect(event.summary).toContain(event.concepts[0].replace(/^the /, ''));
    });

    it('marks a person known only by a title, and its example marks its title-only person', () => {
        expect(ruleOf(prompt, 'sub_tags')).toContain('keyed by a name from characters');
        expect(ruleOf(prompt, 'sub_tags')).toContain('"title" for a person known only by a title of rank');
        const [event] = exampleEventsOf(prompt);
        const marked = Object.entries(event.sub_tags);
        expect(marked).toHaveLength(1);
        const [[title, marks]] = marked;
        expect(marks).toEqual(['title']);
        expect(event.characters).toContain(title);
        expect(['Aria', 'Leon']).not.toContain(title);
        expect(event.summary).toContain(title.replace(/^the /, ''));
    });
});

describe.each(MODES_LISTING_A_BAD_NAME)('extraction prompt in %s', (mode) => {
    it('sends a character name in English and a title to characters, not concepts', () => {
        const lines = getEventBaseExtractionPrompt(mode).split(/\r?\n/);
        expect(lines.some(line => /[「"]Aria[」"]/.test(line) && line.includes('→ characters'))).toBe(true);
    });
});
