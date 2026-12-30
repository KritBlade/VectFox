/**
 * Vectorize Content's rules (src/features/eventbase/content-vectorizer-core.js): the message a chat run starts from,
 * the stretch for messages named by their IDs and the ID naming a message of story order; how an uploaded chat file
 * becomes messages and whose chat it is; what the dialog does once an EventBase run ends, and how a read without the
 * dialog answers; the questions before a read, the auto-sync switch's among them, which unread messages are new, and
 * Sync chat's answer for a chat that is up to date.
 */

import { describe, expect, it } from 'vitest';
import {
    CHAT_FILE_FORMATS,
    READ_OUTCOME,
    catchUpQuestionOf,
    chatCharacterName,
    eventBaseRunEnding,
    extractCharNameFromArchiveFilename,
    fileExtension,
    messageIdOfStoryNumber,
    newMessagesStartOf,
    parseChatFile,
    readOutcomeOf,
    readQuestionOf,
    splitUnreadMessages,
    startFromMessageOf,
    stretchOfMessageIds,
    syncChoiceQuestionOf,
    syncQuestionOf,
    syncUpToDateLines,
} from '../src/features/eventbase/content-vectorizer-core.js';

describe('the message a run starts from', () => {
    it('holds a start message to whole numbers from 1', () => {
        expect([startFromMessageOf('2000'), startFromMessageOf('0'), startFromMessageOf(''), startFromMessageOf('-3')]).toEqual([2000, 1, 1, 1]);
    });
});

describe('the stretch a run reads for messages named by their IDs', () => {
    // Story order's places of a chat: #0 and #1 with words, #2 with none, #3 a summary standing for 3 messages, #4 with
    // words.
    const places = [{ start: 0, end: 1 }, { start: 1, end: 2 }, { start: 2, end: 2 }, { start: 2, end: 5 }, { start: 5, end: 6 }];

    it("runs from the first ID's message to the last ID's, by their numbers in story order from 1", () => {
        expect(stretchOfMessageIds(places, { startMessageId: 0, endMessageId: 1 })).toEqual({ startFromMessage: 1, endAtMessage: 2 });
        expect(stretchOfMessageIds(places, { startMessageId: 4, endMessageId: 4 })).toEqual({ startFromMessage: 6, endAtMessage: 6 });
    });

    it('starts at the next message with words, ends at the last one before, and takes a summary as the messages it holds', () => {
        expect(stretchOfMessageIds(places, { startMessageId: 2, endMessageId: 3 })).toEqual({ startFromMessage: 3, endAtMessage: 5 });
        expect(stretchOfMessageIds(places, { startMessageId: 1, endMessageId: 2 })).toEqual({ startFromMessage: 2, endAtMessage: 2 });
    });

    it('holds no stretch when none of the messages named has words', () => {
        expect(stretchOfMessageIds(places, { startMessageId: 2, endMessageId: 2 })).toBeNull();
    });

    it("names a message of story order by the ID of the chat message holding it, a summary's for those it stands for", () => {
        expect([1, 2, 3, 4, 5, 6].map(storyNumber => messageIdOfStoryNumber(places, storyNumber))).toEqual([0, 1, 3, 3, 3, 4]);
        expect(messageIdOfStoryNumber(places, 7)).toBe(-1);
    });
});

describe('chat files', () => {
    it('takes a .txt, .jsonl or .json file, read by its extension in any case', () => {
        expect(CHAT_FILE_FORMATS).toEqual(['.txt', '.jsonl', '.json']);
        expect([fileExtension('Harbor Keeper - 2026-04-14@15h56m11s.JSONL'), fileExtension('notes.txt')]).toEqual(['jsonl', 'txt']);
    });

    it('reads a SillyTavern .jsonl: its header, its messages and their reasoning, without system lines', () => {
        const text = [
            JSON.stringify({ user_name: 'Rin', character_name: 'Harbor Keeper', chat_metadata: { integrity: 'abc' } }),
            JSON.stringify({ name: 'Rin', is_user: true, mes: 'Open the gate.' }),
            JSON.stringify({ name: 'System', is_system: true, mes: 'Note' }),
            JSON.stringify({ name: 'Harbor Keeper', mes: 'It opens.', extra: { reasoning: 'Evening, at the dock.' } }),
        ].join('\n');
        const { messages, metadata } = parseChatFile(text, 'jsonl');
        expect(metadata.chat_metadata.integrity).toBe('abc');
        expect(messages.map(message => message.mes)).toEqual(['Open the gate.', 'It opens.']);
        expect(messages[1].reasoning).toBe('Evening, at the dock.');
        expect(chatCharacterName(messages, metadata)).toBe('Harbor Keeper');
    });

    it('reads a .json export or array, and a .txt log of "Name: words" lines or one block', () => {
        expect(parseChatFile(JSON.stringify({ chat: [{ name: 'A', mes: 'x' }] }), 'json').messages).toHaveLength(1);
        expect(parseChatFile(JSON.stringify([{ name: 'A', mes: 'x' }, { mes: '' }]), 'json').messages).toHaveLength(1);
        const log = parseChatFile('You: hello\nKeeper: welcome\nYou: thanks', 'txt');
        expect(log.messages.map(message => message.is_user)).toEqual([true, false, true]);
        expect(parseChatFile('Just one paragraph.', 'txt').messages).toEqual([{ mes: 'Just one paragraph.', name: 'Document', is_user: false }]);
        expect(chatCharacterName(log.messages, null)).toBe('Keeper');
    });

    it('names an export\'s character from its file name', () => {
        expect(extractCharNameFromArchiveFilename('Harbor Keeper - 2026-04-14@15h56m11s.jsonl')).toBe('Harbor Keeper');
        expect(extractCharNameFromArchiveFilename('notes.txt')).toBe('notes');
    });
});

describe('the end of an EventBase run', () => {
    it('closes after a clean read of something new', () => {
        expect(eventBaseRunEnding({ windowsProcessed: 4 }, { unfinishedWindowCount: 0 })).toEqual({ shouldClose: true, message: '', hasReadNothing: false, isStopped: false });
    });

    it('stays open saying so when nothing was new, a message short of a window included', () => {
        const ending = eventBaseRunEnding({ windowsProcessed: 0 }, { unfinishedWindowCount: 0 });
        expect(ending.shouldClose).toBe(false);
        expect(ending.message).toBe('Nothing new to read. A message that does not fill a window waits for the next one.');
        expect(ending.hasReadNothing).toBe(true);
    });

    it('stays open on a stop, with or without a result, pointing at Resume', () => {
        expect(eventBaseRunEnding({ windowsProcessed: 2 }, { isStopped: true }).message).toContain('Resume');
        expect(eventBaseRunEnding({ windowsProcessed: 2 }, { isStopped: true }).isStopped).toBe(true);
        expect(eventBaseRunEnding({ windowsProcessed: 0 }, { isStopped: true }).hasReadNothing).toBe(false);
        expect(eventBaseRunEnding(null, { isStopped: true }).shouldClose).toBe(false);
    });

    it('stays open quietly when windows were left, whose notice says the rest, or when the run never started', () => {
        expect(eventBaseRunEnding({ windowsProcessed: 3 }, { unfinishedWindowCount: 1 })).toEqual({ shouldClose: false, message: '', hasReadNothing: false, isStopped: false });
        expect(eventBaseRunEnding({ windowsProcessed: 0 }, { unfinishedWindowCount: 1 }).hasReadNothing).toBe(false);
        expect(eventBaseRunEnding(null)).toEqual({ shouldClose: false, message: '', hasReadNothing: false, isStopped: false });
    });
});

describe('how a read without the dialog answers', () => {
    it('names each answer in the words a script reads', () => {
        expect(Object.values(READ_OUTCOME)).toEqual(['read', 'up-to-date', 'cancelled', 'stopped', 'failed', 'busy', 'no-chat', 'no-collection', 'new-collection', 'no-model']);
    });

    it("reads a run's ending: a clean read, nothing new, a stop, and a run that left windows or never started", () => {
        expect(readOutcomeOf(eventBaseRunEnding({ windowsProcessed: 4 }))).toBe('read');
        expect(readOutcomeOf(eventBaseRunEnding({ windowsProcessed: 0 }))).toBe('up-to-date');
        expect(readOutcomeOf(eventBaseRunEnding({ windowsProcessed: 2 }, { isStopped: true }))).toBe('stopped');
        expect(readOutcomeOf(eventBaseRunEnding({ windowsProcessed: 3 }, { unfinishedWindowCount: 1 }))).toBe('failed');
        expect(readOutcomeOf(null)).toBe('failed');
    });

    it('takes a stretch read again short of its verdict as failed', () => {
        expect(readOutcomeOf({ ...eventBaseRunEnding({ windowsProcessed: 4 }), shouldClose: false })).toBe('failed');
    });
});

describe('the question before a read', () => {
    it('asks with the count, the windows that failed before, and what reading them takes, its button named for the read', () => {
        const unreadLine = { icon: 'fa-rotate', text: 'Messages EventBase has not read:', name: '10' };
        expect(readQuestionOf({ unreadLines: [unreadLine], failedWindowCount: 2, readName: 'Sync' })).toEqual({
            lines: [
                unreadLine,
                { text: 'Windows that failed before, read again:', name: '2' },
                { text: 'Sync reads them on the EventBase model, with a progress bar you can stop.' },
            ],
            okButton: 'Sync',
        });
    });

    it('leaves out the failed windows when none failed', () => {
        expect(readQuestionOf({ unreadLines: [{ text: 'Messages EventBase has not read:', name: '3' }], failedWindowCount: 0, readName: 'Vectorize' }).lines).toEqual([
            { text: 'Messages EventBase has not read:', name: '3' },
            { text: 'Vectorize reads them on the EventBase model, with a progress bar you can stop.' },
        ]);
    });

    it('says what older messages are and opens on Cancel when Sync chat asks for them alone', () => {
        const older = syncQuestionOf({ unreadCount: 84, isOlder: true, failedWindowCount: 0 });
        expect(older.lines.slice(0, 2)).toEqual([
            { icon: 'fa-rotate', text: 'Older messages EventBase has not read:', name: '84' },
            { text: 'Older ones are messages you skipped or edited, or whose read failed or was lost.' },
        ]);
        expect(older.isCostly).toBe(true);
        expect(syncQuestionOf({ unreadCount: 10, isOlder: false, failedWindowCount: 0 })).toMatchObject({ okButton: 'Sync', isCostly: false });
    });

    it('counts both kinds when both are unread, the new ones alone the first choice, and says Everything reads the failed windows', () => {
        const { lines, choices } = syncChoiceQuestionOf({ newerCount: 10, olderCount: 800, failedWindowCount: 3 });
        expect(lines.filter(line => line.name)).toEqual([
            { icon: 'fa-rotate', text: 'New messages EventBase has not read:', name: '10' },
            { text: 'Older messages it has not read:', name: '800' },
            { text: 'Windows that failed before, which Everything reads again:', name: '3' },
        ]);
        expect(choices).toEqual([{ text: 'New messages only', value: 'newer' }, { text: 'Everything', value: 'everything' }]);
        expect(syncChoiceQuestionOf({ newerCount: 10, olderCount: 800, failedWindowCount: 0 }).lines.filter(line => line.name)).toHaveLength(2);
    });
});

describe("the auto-sync switch's question", () => {
    it('counts the messages and the calls they take, and offers to read them now or to skip them', () => {
        expect(catchUpQuestionOf({ newerCount: 30, newerCallCount: 3, olderCount: 0, everyCallCount: 3 })).toEqual({
            lines: [
                { icon: 'fa-clock-rotate-left', text: 'Messages not vectorized yet:', name: '30' },
                { text: 'Extraction calls, about:', name: '3' },
                { text: 'Catch up now reads them with a progress bar you can stop. Keep up from here skips them. Cancel leaves auto-sync off.' },
            ],
            choices: [{ text: 'Catch up now', value: 'newer' }, { text: 'Keep up from here', value: 'keep-up' }],
        });
    });

    it('counts older messages left unread beside the new ones, each with its calls, the new ones alone the first choice', () => {
        const { lines, choices } = catchUpQuestionOf({ newerCount: 20, newerCallCount: 2, olderCount: 400, everyCallCount: 42 });
        expect(lines.filter(line => line.name)).toEqual([
            { icon: 'fa-clock-rotate-left', text: 'New messages not vectorized yet:', name: '20' },
            { text: 'Extraction calls for them, about:', name: '2' },
            { text: 'Older messages not vectorized yet:', name: '400' },
            { text: 'Extraction calls for both, about:', name: '42' },
        ]);
        expect(lines[4]).toEqual({ text: 'Older ones are messages you skipped or edited, or whose read failed or was lost.' });
        expect(lines[5].text).toMatch(/^New messages only leaves the older ones unread, as auto-sync skips them\./);
        expect(choices).toEqual([
            { text: 'New messages only', value: 'newer' }, { text: 'Everything', value: 'everything' }, { text: 'Keep up from here', value: 'keep-up' },
        ]);
    });
});

describe('which unread messages are new', () => {
    const chat = { messageCount: 100, commitBoundary: 98, tip: 90, autoSyncStart: 0 };
    const unreadPositions = [20, 21, 90, 91, 98, 99];

    it('takes those from the tip on, the older ones being before it', () => {
        expect(splitUnreadMessages(unreadPositions, chat)).toEqual({ older: [20, 21], newer: [90, 91, 98, 99] });
    });

    it("takes those from auto-sync's start on when it is further, as Keep up from here puts it, the chat's end included", () => {
        expect(splitUnreadMessages(unreadPositions, { ...chat, tip: 20, autoSyncStart: 91 })).toEqual({ older: [20, 21, 90], newer: [91, 98, 99] });
        expect(splitUnreadMessages(unreadPositions, { ...chat, tip: 20, autoSyncStart: 100 })).toEqual({ older: unreadPositions, newer: [] });
        expect(splitUnreadMessages(unreadPositions, { ...chat, autoSyncStart: 21 }).older).toEqual([20, 21]);
    });

    it('takes the latest turn as new though the tip is past it, as it has not settled', () => {
        expect(splitUnreadMessages([20, 99], { ...chat, tip: 100 })).toEqual({ older: [20], newer: [99] });
    });

    it("takes every message as new with no tip, or with one and a start past the chat's end", () => {
        expect(splitUnreadMessages(unreadPositions, { ...chat, tip: undefined })).toEqual({ older: [], newer: unreadPositions });
        expect(splitUnreadMessages(unreadPositions, { ...chat, tip: 140, autoSyncStart: 131 })).toEqual({ older: [], newer: unreadPositions });
    });

    it('starts them at the same place for the auto-sync switch, which has no start of auto-sync to go by yet', () => {
        expect(newMessagesStartOf({ messageCount: 100, commitBoundary: 98, tip: 90 })).toBe(90);
        expect(newMessagesStartOf({ messageCount: 100, commitBoundary: 98, tip: 100 })).toBe(98);
        expect(newMessagesStartOf({ messageCount: 100, commitBoundary: 98, tip: 140 })).toBe(0);
        expect(newMessagesStartOf({ messageCount: 100, commitBoundary: 98, tip: undefined })).toBe(0);
    });
});

describe('Sync chat\'s answer for a chat that is up to date', () => {
    it('says how far EventBase has read, and why the rest waits', () => {
        expect(syncUpToDateLines({ readCount: 12, messageCount: 13 })).toEqual([
            { icon: 'fa-circle-check', text: 'This chat is up to date.' },
            { parts: [{ text: 'EventBase has read ' }, { name: '12' }, { text: ' of its ' }, { name: '13' }, { text: ' messages.' }] },
            { text: 'The rest wait until the chat goes on. EventBase reads a window only once it is full, and the latest turn only once it settles.' },
        ]);
    });

    it('says nothing waits when every message is read', () => {
        expect(syncUpToDateLines({ readCount: 40, messageCount: 40 })).toHaveLength(2);
    });
});
