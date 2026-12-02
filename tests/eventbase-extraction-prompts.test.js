/**
 * Tests for the EventBase extraction prompt in every story language
 * (src/features/eventbase/prompts-i18n.js).
 *
 * Guards that:
 *   - each language's example is valid JSON: one event with every field the schema asks for,
 *   - its cast is made up and written in English, whatever language the example is in,
 *   - characters lists people by the names the story gives them, an unnamed one going in summary, and the
 *     player by the name their messages are sent under,
 *   - locations and factions list only named places and groups, a room going under its place,
 *   - concepts lists the named things of the world, a theme going in keywords, and the example names one,
 *   - the BAD list of concepts names a character in English too.
 */

import { describe, it, expect } from 'vitest';

import { getEventBaseExtractionPrompt } from '../src/features/eventbase/prompts-i18n.js';

const STORY_LANGUAGE_MODES = ['intl', 'jieba', 'jieba_tw', 'tiny_segmenter', 'korean', 'others'];
const MODES_LISTING_A_BAD_NAME = ['jieba', 'jieba_tw', 'tiny_segmenter', 'korean'];
const SCHEMA_FIELDS = [
    'DateTime', 'cause', 'characters', 'concepts', 'event_type', 'factions', 'importance', 'items',
    'keywords', 'locations', 'open_threads', 'result', 'scene_time', 'should_persist', 'summary',
];

const exampleEventsOf = (prompt) => {
    const exampleLine = prompt.split(/\r?\n/).find(line => line.startsWith('[{"event_type"'));
    return JSON.parse(exampleLine);
};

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

    it('lists people by the names the story gives them, an unnamed one in summary, and the player by the name their messages are sent under', () => {
        const rule = prompt.split(/\r?\n/).find(line => line.startsWith('- characters:'));
        expect(rule).toContain('each by a name the story gives them');
        expect(rule).toContain('is not listed: say who they are in summary');
        expect(rule).toContain('by the name their messages are sent under');
    });

    it('lists only named places, a room under its place, and only named groups, a country as a place', () => {
        const lines = prompt.split(/\r?\n/);
        const locationRule = lines.find(line => line.startsWith('- locations:'));
        const factionRule = lines.find(line => line.startsWith('- factions:'));
        expect(locationRule).toContain('A room or a spot inside a named place is that place');
        expect(locationRule).toContain('is not listed: say where in summary');
        expect(factionRule).toContain('is not listed: say who they are in summary');
        expect(factionRule).toContain('A kingdom or a country is a location, not a faction');
        const [event] = exampleEventsOf(prompt);
        expect(event.locations.every(place => place === 'Harbor Inn')).toBe(true);
    });

    it('lists the named things of the world as concepts, a theme going in keywords, and its example names one', () => {
        const rule = prompt.split(/\r?\n/).find(line => line.startsWith('- concepts:'));
        expect(rule).toContain('The named things of the story\'s world');
        expect(rule).toContain('is not a concept: it goes in keywords');
        const [event] = exampleEventsOf(prompt);
        expect(event.concepts).toHaveLength(1);
        expect(event.keywords).toContain(event.concepts[0]);
        expect(event.summary).toContain(event.concepts[0].replace(/^the /, ''));
    });
});

describe.each(MODES_LISTING_A_BAD_NAME)('extraction prompt in %s', (mode) => {
    it('shows a character name as a bad concept in English', () => {
        expect(getEventBaseExtractionPrompt(mode)).toMatch(/[「"]Aria[」"] ?\(/);
    });
});
