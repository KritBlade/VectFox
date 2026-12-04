/**
 * Where the open chat stands, as /vf-status gives it (src/features/slash-commands/slash-commands-core.js, §3.2 of
 * InternalProject/Vectfox/plans/slash-commands.md): each AutoSync state in the words a script reads, the counts of a
 * collection in use and none without one, and the status as one line, with the AutoSync page's note on a latest turn
 * waiting to settle; /vf-enable's argument read, with what it leaves VectFox at; and /vf-vectorize's message IDs and
 * again= read.
 */
import { describe, expect, it } from 'vitest';
import {
    chatStatusOf, chatStatusText, enabledText, enableRequestOf, isEnabledAfter, isReadingAgainOf, messageRangeOf,
} from '../src/features/slash-commands/slash-commands-core.js';

describe('/vf-enable\'s argument', () => {
    it('reads on, off and toggle, true and false as on and off, in any case, and nothing as a question', () => {
        expect(['on', ' ON ', 'true', 'True'].map(enableRequestOf)).toEqual(['on', 'on', 'on', 'on']);
        expect(['off', 'Off', 'false', 'FALSE'].map(enableRequestOf)).toEqual(['off', 'off', 'off', 'off']);
        expect(enableRequestOf('toggle')).toBe('toggle');
        expect(['', '   ', undefined].map(enableRequestOf)).toEqual(['ask', 'ask', 'ask']);
    });

    it('reads any other word as none of them', () => {
        expect(['maybe', '1', 'yes', 'on off'].map(enableRequestOf)).toEqual([null, null, null, null]);
    });

    it('gives whether VectFox is to be on after it', () => {
        expect([isEnabledAfter('on', false), isEnabledAfter('on', true)]).toEqual([true, true]);
        expect([isEnabledAfter('off', false), isEnabledAfter('off', true)]).toEqual([false, false]);
        expect([isEnabledAfter('toggle', false), isEnabledAfter('toggle', true)]).toEqual([true, false]);
        expect([isEnabledAfter('ask', false), isEnabledAfter('ask', true)]).toEqual([false, true]);
    });

    it('says whether VectFox is on in the words /vf-status starts with', () => {
        expect([enabledText(true), enabledText(false)]).toEqual(['VectFox is on.', 'VectFox is off.']);
    });
});

const BEHIND = Object.freeze({
    state: 'partial', collectionId: 'vf_eventbase_c1', collectionName: 'Harbor chat', isAutoSyncOn: true,
    chatMessageCount: 40, readMessageCount: 30, unfinishedWindowCount: 2,
});

describe('chatStatusOf', () => {
    it('gives a collection in use with its counts', () => {
        expect(chatStatusOf({ isVectFoxOn: true, status: BEHIND })).toEqual({
            isVectFoxOn: true, state: 'behind', collectionName: 'Harbor chat', isAutoSyncOn: true,
            messageCount: 40, readMessageCount: 30, unreadMessageCount: 10, failedWindowCount: 2,
        });
    });

    it('names every state in the AutoSync page\'s words', () => {
        const words = {
            'no-chat': 'no-chat', 'no-collection': 'not-vectorized', 'none-locked': 'none-in-use', partial: 'behind',
            'fully-vectorized': 'up-to-date', 'vectorization-ahead': 'read-past-chat-end',
        };
        for (const [state, word] of Object.entries(words)) {
            expect(chatStatusOf({ isVectFoxOn: true, status: { state } }).state, state).toBe(word);
        }
    });

    it('says a collection in use is paused while VectFox is off, as the AutoSync page does, keeping its counts', () => {
        expect(chatStatusOf({ isVectFoxOn: false, status: BEHIND })).toMatchObject({ isVectFoxOn: false, state: 'paused', messageCount: 40, readMessageCount: 30 });
        expect(chatStatusOf({ isVectFoxOn: false, status: { ...BEHIND, state: 'fully-vectorized' } }).state).toBe('paused');
        expect(chatStatusText(chatStatusOf({ isVectFoxOn: false, status: BEHIND }))).toMatch(/failed windows: 2\. Paused while VectFox is off\.$/);
    });

    it('gives no counts without a collection in use', () => {
        const noneInUse = { state: 'none-locked', collections: [{ registryKey: 'qdrant:vf_eventbase_c1', name: 'Harbor chat' }], noneInUseText: 'None in use here.' };
        expect(chatStatusOf({ isVectFoxOn: false, status: noneInUse })).toEqual({
            isVectFoxOn: false, state: 'none-in-use', collectionName: null, isAutoSyncOn: null,
            messageCount: null, readMessageCount: null, unreadMessageCount: null, failedWindowCount: null,
        });
    });

    it('counts nothing unread once EventBase read past the chat\'s end, and leaves both counts unknown with no tip or marker', () => {
        expect(chatStatusOf({ isVectFoxOn: true, status: { ...BEHIND, state: 'vectorization-ahead', readMessageCount: 52 } }).unreadMessageCount).toBe(0);
        const unknown = chatStatusOf({ isVectFoxOn: true, status: { ...BEHIND, readMessageCount: null } });
        expect([unknown.readMessageCount, unknown.unreadMessageCount]).toEqual([null, null]);
    });

    it('reads auto-sync as off unless the status says it is on', () => {
        expect(chatStatusOf({ isVectFoxOn: true, status: { ...BEHIND, isAutoSyncOn: undefined } }).isAutoSyncOn).toBe(false);
    });
});

describe('chatStatusText', () => {
    it('says the status in one line, the state last as the AutoSync page says it', () => {
        expect(chatStatusText(chatStatusOf({ isVectFoxOn: true, status: BEHIND }))).toBe(
            'VectFox is on. Collection in use: Harbor chat, auto-sync on. Chat: 40 messages, read: 30, not read: 10, failed windows: 2. Behind.',
        );
    });

    it('says the latest turn waits to settle when the chat is up to date but for it, as the AutoSync page does', () => {
        const settling = { ...BEHIND, state: 'fully-vectorized', chatMessageCount: 40, readMessageCount: 38, unfinishedWindowCount: 0 };
        expect(chatStatusText(chatStatusOf({ isVectFoxOn: true, status: settling }))).toBe(
            'VectFox is on. Collection in use: Harbor chat, auto-sync on. Chat: 40 messages, read: 38, not read: 2, failed windows: 0. Up to date. The latest turn waits to settle.',
        );
        expect(chatStatusText(chatStatusOf({ isVectFoxOn: true, status: { ...settling, readMessageCount: 40 } }))).toMatch(/Up to date\.$/);
    });

    it('says only whether VectFox is on and the state without a collection in use', () => {
        expect(chatStatusText(chatStatusOf({ isVectFoxOn: false, status: { state: 'no-chat' } }))).toBe('VectFox is off. No chat open.');
    });

    it('says the read count is not known yet when neither a tip nor a marker is', () => {
        expect(chatStatusText(chatStatusOf({ isVectFoxOn: true, status: { ...BEHIND, state: 'fully-vectorized', readMessageCount: null } }))).toBe(
            'VectFox is on. Collection in use: Harbor chat, auto-sync on. Chat: 40 messages, read: not known yet, failed windows: 2. Up to date.',
        );
    });
});

describe("/vf-vectorize's arguments", () => {
    it('reads start= and end= as message IDs from 0, within the chat, the end not before the start', () => {
        expect(messageRangeOf({ start: '5', end: ' 9 ', messageCount: 12 })).toEqual({ startMessageId: 5, endMessageId: 9, problem: '' });
        expect(messageRangeOf({ start: '0', end: '11', messageCount: 12 })).toEqual({ startMessageId: 0, endMessageId: 11, problem: '' });
        expect(messageRangeOf({ start: '7', end: '7', messageCount: 12 })).toEqual({ startMessageId: 7, endMessageId: 7, problem: '' });
    });

    it('says why it cannot read them: one left out, one not a whole number from 0, the end before the start or past the chat', () => {
        expect(messageRangeOf({ start: undefined, end: '9', messageCount: 12 }).problem).toBe('start= is left out; it takes the ID of the first message to read.');
        expect(messageRangeOf({ start: '5', end: '', messageCount: 12 }).problem).toBe('end= is left out; it takes the ID of the last message to read.');
        expect(messageRangeOf({ start: '-1', end: '9', messageCount: 12 }).problem).toBe("start= takes a message's ID, a whole number from 0, not \"-1\".");
        expect(messageRangeOf({ start: '5', end: '9.5', messageCount: 12 }).problem).toBe("end= takes a message's ID, a whole number from 0, not \"9.5\".");
        expect(messageRangeOf({ start: '9', end: '5', messageCount: 12 }).problem).toBe('end=5 comes before start=9.');
        expect(messageRangeOf({ start: '5', end: '12', messageCount: 12 }).problem).toBe("end=12 is past the chat's last message, #11.");
    });

    it('reads again=true as reading the windows already read again, false or nothing as not, and any other word as neither', () => {
        expect(['true', ' TRUE '].map(isReadingAgainOf)).toEqual([true, true]);
        expect(['false', '', undefined].map(isReadingAgainOf)).toEqual([false, false, false]);
        expect(['yes', '1', 'on'].map(isReadingAgainOf)).toEqual([null, null, null]);
    });
});
