/**
 * Tests for the EventBase event validator (validateEvent in src/features/eventbase/eventbase-schema.js), on the fields
 * of named things.
 *
 * Guards that:
 *   - sub_tags keeps each known mark on a name its mark's tag holds, keyed as the tag writes the name, each mark in
 *     lower case and once,
 *   - a mark not known, a name its mark's tag does not hold, marks not given as a list, and a sub_tags that is not an
 *     object are dropped, each with a note,
 *   - a reply without sub_tags stores no marks, and a factions list is not stored.
 */

import { describe, it, expect } from 'vitest';

import { validateEvent } from '../src/features/eventbase/eventbase-schema.js';

const replyEvent = fields => ({ event_type: 'dialogue_significant', importance: 5, summary: 'Aria bows to the Tide Queen at Grey Harbor.', ...fields });

describe('validateEvent, sub_tags', () => {
    it('keeps a known mark on a name its tag holds, keyed as the tag writes the name', () => {
        const { event, errors } = validateEvent(replyEvent({
            characters: ['Aria', 'the Tide Queen'],
            locations: ['Grey Harbor'],
            sub_tags: { 'The Tide Queen ': ['Title', 'title'], 'Grey Harbor': ['faction'] },
        }));
        expect(event.sub_tags).toEqual({ 'the Tide Queen': ['title'], 'Grey Harbor': ['faction'] });
        expect(errors).toEqual([]);
    });

    it('drops a mark not known, a name its mark\'s tag does not hold, and marks not given as a list, with a note each', () => {
        const { event, errors } = validateEvent(replyEvent({
            characters: ['Aria'],
            locations: ['Grey Harbor'],
            sub_tags: { Aria: ['elsewhere'], 'Grey Harbor': ['title'], Leon: ['title'], Vell: 'faction' },
        }));
        expect(event.sub_tags).toEqual({});
        expect(errors).toEqual([
            'sub_tags "Aria": mark "elsewhere" is not known — dropped',
            'sub_tags "Grey Harbor": not in characters, so "title" is dropped',
            'sub_tags "Leon": not in characters, so "title" is dropped',
            'sub_tags "Vell": its marks are not a list — dropped',
        ]);
    });

    it('stores no marks for a reply without sub_tags, and drops one that is not an object', () => {
        expect(validateEvent(replyEvent({})).event.sub_tags).toEqual({});
        const { event, errors } = validateEvent(replyEvent({ characters: ['the Tide Queen'], sub_tags: ['the Tide Queen'] }));
        expect(event.sub_tags).toEqual({});
        expect(errors).toEqual(['sub_tags is not an object — dropped']);
    });
});

describe('validateEvent, factions', () => {
    it('stores no factions list', () => {
        expect(validateEvent(replyEvent({ factions: ['the Iron Company'] })).event).not.toHaveProperty('factions');
    });
});
