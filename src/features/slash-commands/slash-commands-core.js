/**
 * VectFox's slash commands, the part that needs no host (§3 of InternalProject/Vectfox/plans/slash-commands.md): where
 * the open chat stands, as /vf-status gives it, in the words the AutoSync page says it in, and as one line of text for
 * a toast, a popup or the chat; /vf-enable's argument read; and /vf-vectorize's, its message IDs and again=. Pure: no
 * SillyTavern, no network.
 */

/**
 * A message's ID as SillyTavern gives it and /hide takes it: a whole number from 0, or null for anything else.
 * @param {unknown} value
 * @returns {number|null}
 */
function messageIdOf(value) {
    const text = String(value ?? '').trim();
    return /^\d+$/.test(text) ? Number(text) : null;
}

/**
 * /vf-vectorize's start= and end=: the IDs of its first and last messages, the end not before the start and within
 * the chat, or why they cannot be read.
 * @param {{start: unknown, end: unknown, messageCount: number}} range - start and end as the script gave them;
 *   messageCount: the chat's messages
 * @returns {{startMessageId: number, endMessageId: number, problem: ''}|{problem: string}}
 */
export function messageRangeOf({ start, end, messageCount }) {
    for (const [name, value] of [['start', start], ['end', end]]) {
        if (String(value ?? '').trim() === '') return { problem: `${name}= is left out; it takes the ID of the ${name === 'start' ? 'first' : 'last'} message to read.` };
        if (messageIdOf(value) === null) return { problem: `${name}= takes a message's ID, a whole number from 0, not "${String(value).trim()}".` };
    }
    const startMessageId = messageIdOf(start);
    const endMessageId = messageIdOf(end);
    if (endMessageId < startMessageId) return { problem: `end=${endMessageId} comes before start=${startMessageId}.` };
    if (endMessageId > messageCount - 1) return { problem: `end=${endMessageId} is past the chat's last message, #${messageCount - 1}.` };
    return { startMessageId, endMessageId, problem: '' };
}

/**
 * /vf-vectorize's again=: whether it reads the windows already read again. true reads them again; false, or left out,
 * reads only those EventBase has not read. Null for anything else.
 * @param {unknown} value
 * @returns {boolean|null}
 */
export function isReadingAgainOf(value) {
    const word = String(value ?? '').trim().toLowerCase();
    if (word === '' || word === 'false') return false;
    if (word === 'true') return true;
    return null;
}

/**
 * /vf-enable's argument, read as SillyTavern's own on/off/toggle commands read theirs: on, off or toggle, true and
 * false taken as on and off, nothing to only ask. Null for anything else.
 * @param {string} text
 * @returns {'on'|'off'|'toggle'|'ask'|null}
 */
export function enableRequestOf(text) {
    const word = String(text ?? '').trim().toLowerCase();
    if (word === '') return 'ask';
    if (word === 'on' || word === 'true') return 'on';
    if (word === 'off' || word === 'false') return 'off';
    if (word === 'toggle') return 'toggle';
    return null;
}

/**
 * Whether VectFox is to be on once /vf-enable's request is done, from whether it is on now.
 * @param {'on'|'off'|'toggle'|'ask'} request
 * @param {boolean} isEnabled
 * @returns {boolean}
 */
export function isEnabledAfter(request, isEnabled) {
    if (request === 'toggle') return !isEnabled;
    if (request === 'ask') return isEnabled;
    return request === 'on';
}

/**
 * Whether VectFox is on, as /vf-enable and /vf-status say it.
 * @param {boolean} isEnabled
 * @returns {string}
 */
export function enabledText(isEnabled) {
    return isEnabled ? 'VectFox is on.' : 'VectFox is off.';
}

/** The AutoSync page's states (getChatAutoSyncStatus), in the words a script reads them in. */
const STATE_WORDS = Object.freeze({
    'no-chat': 'no-chat',
    'no-collection': 'not-vectorized',
    'none-locked': 'none-in-use',
    partial: 'behind',
    'fully-vectorized': 'up-to-date',
    'vectorization-ahead': 'read-past-chat-end',
});

/** Each state as the AutoSync page's status line says it. */
const STATE_LINES = Object.freeze({
    'no-chat': 'No chat open.',
    'not-vectorized': 'Not vectorized yet.',
    'none-in-use': 'None of its collections is in use here.',
    behind: 'Behind.',
    'up-to-date': 'Up to date.',
    'read-past-chat-end': 'EventBase read further than the chat now goes.',
    paused: 'Paused while VectFox is off.',
});

/**
 * Where the open chat stands, as /vf-status gives it: whether VectFox is on, the state in the AutoSync page's words,
 * and with a collection in use, its name, whether auto-sync is on for it, the chat's messages, how many EventBase has
 * read, how many it has not and how many windows failed; each of those null without one.
 * @param {{isVectFoxOn: boolean, status: {state: string, collectionName?: string, isAutoSyncOn?: boolean,
 *   chatMessageCount?: number, readMessageCount?: number|null, unfinishedWindowCount?: number}}} read - status: from
 *   getChatAutoSyncStatus
 * @returns {{isVectFoxOn: boolean, state: string, collectionName: string|null, isAutoSyncOn: boolean|null,
 *   messageCount: number|null, readMessageCount: number|null, unreadMessageCount: number|null,
 *   failedWindowCount: number|null}}
 */
export function chatStatusOf({ isVectFoxOn, status }) {
    const hasCollectionInUse = typeof status.chatMessageCount === 'number';
    // While VectFox is off, the AutoSync page says a collection in use is paused, as its status lists no events then
    // (getChatAutoSyncStatus with shouldProbeBackend false) and so cannot tell behind from up to date.
    const state = hasCollectionInUse && !isVectFoxOn ? 'paused' : STATE_WORDS[status.state] ?? status.state;
    const readMessageCount = hasCollectionInUse && typeof status.readMessageCount === 'number' ? status.readMessageCount : null;
    return {
        isVectFoxOn,
        state,
        collectionName: hasCollectionInUse ? status.collectionName ?? null : null,
        isAutoSyncOn: hasCollectionInUse ? status.isAutoSyncOn === true : null,
        messageCount: hasCollectionInUse ? status.chatMessageCount : null,
        readMessageCount,
        unreadMessageCount: readMessageCount === null ? null : Math.max(0, status.chatMessageCount - readMessageCount),
        failedWindowCount: hasCollectionInUse ? status.unfinishedWindowCount ?? 0 : null,
    };
}

/**
 * The status as one line: VectFox on or off, the collection in use with its auto-sync, the counts, then the state as
 * the AutoSync page says it, with its note that the latest turn waits to settle when the chat is up to date but for it.
 * @param {ReturnType<typeof chatStatusOf>} chatStatus
 * @returns {string}
 */
export function chatStatusText(chatStatus) {
    const parts = [enabledText(chatStatus.isVectFoxOn)];
    if (chatStatus.messageCount !== null) {
        parts.push(`Collection in use: ${chatStatus.collectionName ?? 'unnamed'}, auto-sync ${chatStatus.isAutoSyncOn ? 'on' : 'off'}.`);
        const read = chatStatus.readMessageCount === null
            ? 'read: not known yet'
            : `read: ${chatStatus.readMessageCount}, not read: ${chatStatus.unreadMessageCount}`;
        parts.push(`Chat: ${chatStatus.messageCount} messages, ${read}, failed windows: ${chatStatus.failedWindowCount}.`);
    }
    parts.push(STATE_LINES[chatStatus.state] ?? chatStatus.state);
    if (chatStatus.state === 'up-to-date' && chatStatus.unreadMessageCount > 0) parts.push('The latest turn waits to settle.');
    return parts.join(' ');
}
