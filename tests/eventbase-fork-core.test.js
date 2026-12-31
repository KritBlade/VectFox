/**
 * Which of another chat's events are this chat's too (matchCollectionToChat in src/features/eventbase/
 * eventbase-fork-core.js): each event whose messages stand together here, by their hashes, for a branch and for an
 * imported copy of a chat alike, and at which place, also after messages were deleted or added before them; the windows
 * a copy counts as read, and those it must not; the numbers a copied event takes; and the question the auto-sync switch
 * asks before the copy.
 *
 * Message hashes go through hashSourceMessage, the same function the extractor stores in `source_message_hashes` and
 * the window record's fingerprints, so the fixtures below are built with it.
 */

import { describe, it, expect } from 'vitest';
import { hashSourceMessage, sourceMessageHashes } from '../src/features/eventbase/eventbase-message-hash.js';
import { packTimelineSortKey } from '../src/features/eventbase/eventbase-schema.js';
import { windowFingerprint } from '../src/features/eventbase/eventbase-window-record-core.js';
import {
    copyEventsQuestionOf,
    findEmbeddingMismatch,
    hasWindowsOfStory,
    matchCollectionToChat,
    toChunkOfChat,
} from '../src/features/eventbase/eventbase-fork-core.js';

/** A story: the greeting, message 0, then the user's at every odd place, each message with words of its own. */
const storyOf = (messageCount, name = 'line') => Array.from({ length: messageCount }, (_, place) => ({
    name: place % 2 ? 'Wren' : 'Harbor Keeper', is_user: place % 2 === 1, mes: `${name} ${place}`,
}));
const edited = (messages, place) => messages.map((message, index) => (index === place ? { ...message, mes: `${message.mes}, reworded` } : message));
/** The event of a window of the chat it was read from, by its first and last message. */
const eventOf = (messages, start, end) => ({
    source_window_start: start, source_window_end: end, source_message_hashes: messages.slice(start, end + 1).map(hashSourceMessage),
});
const windowOf = (messages, start, end) => windowFingerprint(messages.slice(start, end + 1).map(hashSourceMessage));
/** The greeting's window, then one event for each turn. */
const eventsOf = messages => [
    eventOf(messages, 0, 0),
    ...Array.from({ length: Math.floor((messages.length - 1) / 2) }, (_, turn) => eventOf(messages, turn * 2 + 1, turn * 2 + 2)),
];
/** The windows that match, by their first and last message in this chat. */
const placesOf = match => [...match.placeByEvent].map(([event, place]) => [place, place + event.source_message_hashes.length - 1]);
const withoutPlaces = (messages, ...places) => messages.filter((_message, place) => !places.includes(place));

const STORY = storyOf(13);

describe('hashSourceMessage', () => {
    it('keeps the stored hash values (window record and stored events depend on them)', () => {
        expect(hashSourceMessage({ name: 'Kai', mes: '  早安！\n' })).toBe(1144484477);
        expect(hashSourceMessage({ name: 'Rin', mes: 'Hello there' })).toBe(2680015622);
    });

    it('prefers the message\'s own hash', () => {
        expect(hashSourceMessage({ hash: 42, name: 'x', mes: 'y' })).toBe(42);
    });
});

describe('the events that are this chat\'s too', () => {
    it('are all of them in a copy of the chat they were read from, as an import is', () => {
        const match = matchCollectionToChat({ events: eventsOf(STORY), recordWindows: [] }, storyOf(13));
        expect(match.placeByEvent.size).toBe(7);
        expect(match).toMatchObject({ movedEventCount: 0, isSameStory: true, tip: 13, olderUnreadCount: 0, newerUnreadCount: 0 });
    });

    it('are those before the split in a branch, none of a window the split falls in or of the parent\'s later story', () => {
        const branch = [...STORY.slice(0, 8), ...storyOf(12, 'another way').slice(8)];
        const match = matchCollectionToChat({ events: eventsOf(STORY), recordWindows: [] }, branch);
        expect(placesOf(match)).toEqual([[0, 0], [1, 2], [3, 4], [5, 6]]);
        expect(match).toMatchObject({ isSameStory: true, tip: 7, olderUnreadCount: 0, newerUnreadCount: 5 });
    });

    it('leave out only the window of a message edited since, and go on after it', () => {
        const match = matchCollectionToChat({ events: eventsOf(STORY), recordWindows: [] }, edited(STORY, 4));
        expect(placesOf(match)).toEqual([[0, 0], [1, 2], [5, 6], [7, 8], [9, 10], [11, 12]]);
        expect(match).toMatchObject({ tip: 13, olderUnreadCount: 2, newerUnreadCount: 0 });
    });

    it('go on after a window that gave no event, whose window stays read when the record holds it', () => {
        const events = eventsOf(STORY).filter(event => event.source_window_start !== 3);
        const noEvent = windowOf(STORY, 3, 4);
        expect(matchCollectionToChat({ events, recordWindows: [noEvent] }, STORY)).toMatchObject({ tip: 13, olderUnreadCount: 0 });
        expect(matchCollectionToChat({ events, recordWindows: [noEvent] }, STORY).windows).toContain(noEvent);
        const withoutRecord = matchCollectionToChat({ events, recordWindows: [] }, STORY);
        expect(withoutRecord.placeByEvent.size).toBe(6);
        expect(withoutRecord).toMatchObject({ tip: 13, olderUnreadCount: 2 });
    });

    it('leave out only the window of a message deleted in the middle, and go on after it, one place up', () => {
        const match = matchCollectionToChat({ events: eventsOf(STORY), recordWindows: [] }, withoutPlaces(STORY, 4));
        expect(placesOf(match)).toEqual([[0, 0], [1, 2], [4, 5], [6, 7], [8, 9], [10, 11]]);
        expect(match).toMatchObject({ movedEventCount: 4, isSameStory: true, tip: 12, olderUnreadCount: 1, newerUnreadCount: 0 });
    });

    it('are found on both sides of several deletions, and further down after messages added between them', () => {
        const added = { name: 'Wren', is_user: true, mes: 'A line of its own' };
        const changed = [...withoutPlaces(STORY.slice(0, 7), 1, 2, 5), added, added, added, added, ...STORY.slice(7)];
        const match = matchCollectionToChat({ events: eventsOf(STORY), recordWindows: [] }, changed);
        expect(placesOf(match)).toEqual([[0, 0], [1, 2], [8, 9], [10, 11], [12, 13]]);
        expect(match).toMatchObject({ movedEventCount: 4, tip: 14, olderUnreadCount: 5 });
    });

    it('are where the windows around them moved to when the story repeats their words', () => {
        const again = [{ name: 'Wren', is_user: true, mes: 'Go on.' }, { name: 'Harbor Keeper', is_user: false, mes: 'The tide turns.' }];
        const story = [...STORY.slice(0, 3), ...again, ...STORY.slice(5, 9), ...again, ...STORY.slice(11)];
        expect(placesOf(matchCollectionToChat({ events: eventsOf(story), recordWindows: [] }, story)))
            .toEqual([[0, 0], [1, 2], [3, 4], [5, 6], [7, 8], [9, 10], [11, 12]]);
        // Message 6 deleted: the first repeat stays, the second moves up with the windows after it.
        expect(placesOf(matchCollectionToChat({ events: eventsOf(story), recordWindows: [] }, withoutPlaces(story, 6))))
            .toEqual([[0, 0], [1, 2], [3, 4], [6, 7], [8, 9], [10, 11]]);
        // The first repeat deleted: its event does not take the second one's place.
        const match = matchCollectionToChat({ events: eventsOf(story), recordWindows: [] }, withoutPlaces(story, 3, 4));
        expect([...match.placeByEvent].map(([event, place]) => [event.source_window_start, place])).toEqual([[0, 0], [1, 1], [5, 3], [7, 5], [9, 7], [11, 9]]);
    });

    it('go by the nearest window before a repeated one, between two deletions, in whatever order the store lists them', () => {
        const again = [{ name: 'Wren', is_user: true, mes: 'Go on.' }, { name: 'Harbor Keeper', is_user: false, mes: 'The tide turns.' }];
        const long = storyOf(19);
        const story = [...long.slice(0, 7), ...again, ...long.slice(9, 13), ...again, ...long.slice(15)];
        const match = matchCollectionToChat({ events: eventsOf(story).reverse(), recordWindows: [] }, withoutPlaces(story, 3, 16));
        expect(placesOf(match).reverse()).toEqual([[0, 0], [1, 2], [4, 5], [6, 7], [8, 9], [10, 11], [12, 13], [15, 16]]);
    });

    it('leave out a repeated window whose place nothing tells, and its messages stay unread, whatever the record holds', () => {
        const again = [{ name: 'Wren', is_user: true, mes: 'Go on.' }, { name: 'Harbor Keeper', is_user: false, mes: 'The tide turns.' }];
        const chat = [STORY[0], STORY[1], ...again, STORY[2], ...again];
        const event = { ...eventOf(again, 0, 1), source_window_start: 3, source_window_end: 4 };
        const match = matchCollectionToChat({ events: [event], recordWindows: [windowFingerprint(event.source_message_hashes)] }, chat);
        expect(match).toMatchObject({ isSameStory: false, windows: [], tip: 0, newerUnreadCount: 7 });
        expect(match.placeByEvent.size).toBe(0);
    });

    it('keep one message alone, as the greeting, at its own place, or where the windows after it moved to', () => {
        const greetingLater = [...storyOf(3, 'another story'), STORY[0]];
        expect(placesOf(matchCollectionToChat({ events: [eventOf(STORY, 0, 0)], recordWindows: [] }, greetingLater))).toEqual([]);
        const prologue = { name: 'Harbor Keeper', is_user: false, mes: 'Before the harbor' };
        expect(placesOf(matchCollectionToChat({ events: eventsOf(STORY), recordWindows: [] }, [prologue, ...STORY])).slice(0, 2)).toEqual([[1, 1], [2, 3]]);
        // Message 1 deleted: the greeting stands where it was, though every window after it moved.
        expect(placesOf(matchCollectionToChat({ events: eventsOf(STORY), recordWindows: [] }, withoutPlaces(STORY, 1))).slice(0, 2)).toEqual([[0, 0], [2, 3]]);
    });

    it('keep no window of the record that is not this chat\'s', () => {
        const other = storyOf(13, 'another story');
        const match = matchCollectionToChat({ events: eventsOf(STORY), recordWindows: [windowOf(other, 3, 4), ''] }, STORY);
        expect(match.windows).not.toContain(windowOf(other, 3, 4));
        expect(match.windows).not.toContain('');
    });

    it('match a message under the hash of its whole text, as earlier versions recorded it', () => {
        const withPicture = [...STORY.slice(0, 2), { ...STORY[2], mes: '<maintext>The gate opens.\n\n<img src="gate.png"></maintext>' }];
        const [, wholeTextHash] = sourceMessageHashes(withPicture[2]);
        expect(wholeTextHash).toBeDefined();
        const event = { source_window_start: 1, source_window_end: 2, source_message_hashes: [hashSourceMessage(withPicture[1]), Number(wholeTextHash)] };
        const match = matchCollectionToChat({ events: [event], recordWindows: [] }, withPicture);
        expect(match).toMatchObject({ isSameStory: true, olderUnreadCount: 1 });
        expect(match.placeByEvent).toEqual(new Map([[event, 1]]));
    });

    it('are none for payloads that cannot be placed: no hashes, no place, hashes alone, or a count that differs from the window\'s', () => {
        const whole = eventOf(STORY, 1, 2);
        const events = [
            { ...whole, source_message_hashes: undefined }, { ...whole, source_message_hashes: [] }, { ...whole, source_window_start: undefined },
            { ...whole, source_window_end: undefined }, { ...whole, source_window_end: 3 },
            { _hash: 7 }, undefined,
        ];
        expect(matchCollectionToChat({ events, recordWindows: [] }, STORY)).toMatchObject({ placeByEvent: new Map(), isSameStory: false, windows: [], tip: 0, newerUnreadCount: 13 });
        expect(matchCollectionToChat({ events: [whole], recordWindows: [] }, [])).toMatchObject({ placeByEvent: new Map(), isSameStory: false, tip: 0 });
    });
});

describe('the same story', () => {
    // Two stories with one character: the greeting is the same, and nothing after it.
    const other = [STORY[0], ...storyOf(13, 'another story').slice(1)];

    it('is not told by the greeting alone, which every chat with the character starts with', () => {
        const match = matchCollectionToChat({ events: eventsOf(STORY), recordWindows: [] }, other);
        expect(placesOf(match)).toEqual([[0, 0]]);
        expect(match.isSameStory).toBe(false);
        expect(hasWindowsOfStory([windowOf(STORY, 0, 0), windowOf(STORY, 1, 2)], other)).toBe(false);
    });

    it('is told by one window holding a message of the user\'s, from the events or from the windows read alone', () => {
        expect(matchCollectionToChat({ events: [eventOf(STORY, 1, 2)], recordWindows: [] }, STORY).isSameStory).toBe(true);
        expect(hasWindowsOfStory([windowOf(STORY, 1, 2)], STORY)).toBe(true);
        expect(hasWindowsOfStory([], STORY)).toBe(false);
    });
});

describe('toChunkOfChat', () => {
    const chunk = {
        hash: 1001, text: 'an event', index: 6, vector: [0.1, 0.2],
        metadata: {
            ...eventOf(STORY, 5, 6), chat_uuid: 'source-uuid', index: 6, source_message_ids: [5, 6], window_event_order: 2,
            timeline_sort_key: packTimelineSortKey(5, 2), event_id: 'eb_1',
        },
    };

    it('sets the chat of a copied event without changing the point or its source', () => {
        const copy = toChunkOfChat(chunk, { chatUUID: 'this-uuid', place: 5 });
        expect(copy).toEqual({ ...chunk, metadata: { ...chunk.metadata, chat_uuid: 'this-uuid' } });
        expect(copy.vector).toBe(chunk.vector);
        expect(chunk.metadata.chat_uuid).toBe('source-uuid');
    });

    it('sets every message number an event holds to its place here', () => {
        const before = structuredClone(chunk);
        expect(toChunkOfChat(chunk, { chatUUID: 'this-uuid', place: 4 })).toEqual({
            ...chunk, index: 5,
            metadata: {
                ...chunk.metadata, chat_uuid: 'this-uuid', index: 5, source_window_start: 4, source_window_end: 5, source_message_ids: [4, 5],
                timeline_sort_key: packTimelineSortKey(4, 2),
            },
        });
        expect(chunk).toEqual(before);
    });
});

describe('findEmbeddingMismatch', () => {
    const chunks = [{ metadata: { embeddingSource: 'openrouter', embeddingModel: 'baai/bge-m3' } }];

    it('passes when the embedding matches', () => {
        expect(findEmbeddingMismatch(chunks, { source: 'openrouter', model: 'baai/bge-m3' })).toBeNull();
    });

    it('reports a different model', () => {
        expect(findEmbeddingMismatch(chunks, { source: 'openrouter', model: 'text-embedding-3-small' }))
            .toEqual({ embeddingSource: 'openrouter', embeddingModel: 'baai/bge-m3' });
    });

    it('skips fields the backend did not store', () => {
        expect(findEmbeddingMismatch([{ metadata: {} }], { source: 'openrouter', model: 'x' })).toBeNull();
    });
});

describe('the question before the copy', () => {
    const source = {
        name: 'Harbor Keeper', isParentChats: false, isLockedHere: true, hasOwnCollections: false,
        eventCount: 1893, matchedEventCount: 1889, olderUnreadCount: 0, newerUnreadCount: 0,
    };
    const wordsOf = question => question.lines.map(line => [line.text, line.name].filter(part => part !== undefined).join(' '));

    it('names a collection locked here, how many of its events match, and that it is unlocked', () => {
        const question = copyEventsQuestionOf(source);
        expect(wordsOf(question)).toEqual([
            'Locked to this chat, but made from another one: Harbor Keeper',
            'Events in it that match this chat, message by message: 1889 of 1893',
            "Copy events puts them into a collection of this chat's own, which auto-sync then adds to, with no model calls and no embedding. The original keeps all its events.",
            'The original is unlocked from this chat, so a reply never reads an event twice.',
            "Vectorize from scratch reads this chat's whole history again.",
        ]);
        expect(question.choices).toEqual([{ text: 'Copy events', value: 'copy' }, { text: 'Vectorize from scratch', value: 'other' }]);
    });

    it('offers a chat with collections of its own to choose one, and counts what the copy leaves unread', () => {
        const question = copyEventsQuestionOf({ ...source, hasOwnCollections: true, olderUnreadCount: 4, newerUnreadCount: 12 });
        expect(wordsOf(question)).toEqual(expect.arrayContaining([
            'New messages after them, still to read: 12',
            'Older messages no copied event covers: 4',
            'Auto-sync skips those. Sync chat on the Action page reads them.',
            'Use another collection lets you choose one this chat already has.',
        ]));
        expect(question.choices[1]).toEqual({ text: 'Use another collection', value: 'other' });
    });

    it('says a branch is one, and nothing of a lock the parent\'s collection does not have here', () => {
        const words = wordsOf(copyEventsQuestionOf({ ...source, isParentChats: true, isLockedHere: false }));
        expect(words.slice(0, 2)).toEqual(['This chat is a branch or checkpoint.', "The parent chat's collection: Harbor Keeper"]);
        expect(words.join(' ')).not.toContain('unlocked');
    });
});
