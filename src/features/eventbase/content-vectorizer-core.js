/**
 * ============================================================================
 * VECTORIZE CONTENT: RULES
 * ============================================================================
 * What content-vectorizer.js wires and content-vectorizer-markup.js draws, kept
 * free of the page: the messages a run starts from and ends at, by their numbers
 * in story order or by the IDs SillyTavern gives them; how a run ends, and how a
 * read without the dialog answers; the questions Sync chat, /vf-vectorize and the
 * auto-sync switch ask before a read, which unread messages are new and which
 * older, and Sync chat's up-to-date answer; and how an uploaded chat file becomes
 * messages.
 * ============================================================================
 */

/** The chat files the Chat page takes. */
export const CHAT_FILE_FORMATS = Object.freeze(['.txt', '.jsonl', '.json']);

/**
 * How a read of the open chat without the dialog went, as Sync chat, /vf-sync and /vf-vectorize answer it (§3.5 of
 * InternalProject/Vectfox/plans/slash-commands.md): read cleanly; nothing to read; a question cancelled; the run
 * stopped; failed, which is also a run that left windows unread; a run already going; no chat open; nothing stored
 * yet, Vectorize Content opened for the first read; the question's New collection, Vectorize Content opened on it; the
 * EventBase model not set. Every answer but read and cancelled has been said on the page.
 */
export const READ_OUTCOME = Object.freeze({
    read: 'read',
    upToDate: 'up-to-date',
    cancelled: 'cancelled',
    stopped: 'stopped',
    failed: 'failed',
    busy: 'busy',
    noChat: 'no-chat',
    noCollection: 'no-collection',
    newCollection: 'new-collection',
    noModel: 'no-model',
});

/**
 * The stretch a run reads for messages named by the IDs SillyTavern gives them, as /hide takes them: from the first
 * message EventBase reads at or after the first ID to the last one at or before the second, by their numbers in story
 * order, a summary standing for the messages it holds. Null when none of the messages named holds words EventBase reads.
 *
 * @param {Array<{start: number, end: number}>} places - Each chat message's places in story order, by its ID
 *   (storyOrderOf)
 * @param {{startMessageId: number, endMessageId: number}} ids - From 0, within the chat, the end not before the start
 * @returns {{startFromMessage: number, endAtMessage: number}|null} Messages counted from 1
 */
export function stretchOfMessageIds(places, { startMessageId, endMessageId }) {
    const startFromMessage = places[startMessageId].start + 1;
    const endAtMessage = places[endMessageId].end;
    return endAtMessage >= startFromMessage ? { startFromMessage, endAtMessage } : null;
}

/**
 * The ID SillyTavern gives the chat message that holds a message of story order: for a message a summary stands for,
 * the summary's.
 *
 * @param {Array<{start: number, end: number}>} places - As stretchOfMessageIds takes them
 * @param {number} storyNumber - From 1
 * @returns {number} -1 past the story's end
 */
export function messageIdOfStoryNumber(places, storyNumber) {
    return places.findIndex(place => place.start < storyNumber && storyNumber <= place.end);
}

/**
 * The question before a read of the open chat that pays for its windows, as Sync chat and /vf-vectorize ask it (D5 of
 * InternalProject/Vectfox/plans/slash-commands.md): what EventBase has not read, the windows that failed before, which
 * it reads again, and what reading them takes, its button named for the read.
 *
 * @param {{unreadLines: object[], failedWindowCount: number, readName: string}} read - unreadLines: the count's line,
 *   and what else there is to say of the messages; readName: Sync or Vectorize
 * @returns {{lines: object[], okButton: string}} confirmPopup's lines and button
 */
export function readQuestionOf({ unreadLines, failedWindowCount, readName }) {
    return {
        lines: [
            ...unreadLines,
            ...(failedWindowCount > 0 ? [{ text: 'Windows that failed before, read again:', name: String(failedWindowCount) }] : []),
            { text: `${readName} reads them on the EventBase model, with a progress bar you can stop.` },
        ],
        okButton: readName,
    };
}

/** What older messages EventBase has not read are, as Sync chat's question and the auto-sync switch's say it. */
const OLDER_MESSAGES_NOTE = Object.freeze({ text: 'Older ones are messages you skipped or edited, or whose read failed or was lost.' });

/**
 * Where a chat's new messages start, for Sync chat and the auto-sync switch: where EventBase's reading of the chat
 * stands, or where auto-sync reads from when that is further, as Keep up from here puts it. The latest turn, which has
 * not settled, is new even once read, as a swipe after a read leaves it unread again. Both places count messages, so a
 * new message with the words of one read long ago moves neither. One past the chat's end, stamped on a longer chat, says
 * nothing of this one, and with neither every message is new.
 *
 * @param {{messageCount: number, commitBoundary: number, tip: number|null|undefined, autoSyncStart?: number}} chat -
 *   commitBoundary: how many of the chat's messages have settled (getCommitBoundary); tip: one past the last message
 *   any window read holds; autoSyncStart: the first message auto-sync reads (autoSyncReadStart), none for the auto-sync
 *   switch, which is about to place it
 * @returns {number} The first new message's place in story order, from 0
 */
export function newMessagesStartOf({ messageCount, commitBoundary, tip, autoSyncStart = 0 }) {
    const isInChat = place => typeof place === 'number' && place <= messageCount;
    const settledTip = isInChat(tip) ? Math.min(tip, commitBoundary) : 0;
    return Math.max(settledTip, isInChat(autoSyncStart) ? autoSyncStart : 0);
}

/**
 * The unread messages that are new and those that are older, left unread before the new ones start.
 *
 * @param {number[]} unreadPositions - The unread messages' places in story order, from 0, in order
 * @param {{messageCount: number, commitBoundary: number, tip: number|null|undefined, autoSyncStart?: number}} chat - As
 *   newMessagesStartOf takes it
 * @returns {{older: number[], newer: number[]}}
 */
export function splitUnreadMessages(unreadPositions, chat) {
    const newMessagesStart = newMessagesStartOf(chat);
    return {
        older: unreadPositions.filter(position => position < newMessagesStart),
        newer: unreadPositions.filter(position => position >= newMessagesStart),
    };
}

/**
 * Sync chat's question for a chat with one kind of unread messages: new ones, or older ones, whose button opens on
 * Cancel, as they are ones the user may have skipped on purpose.
 *
 * @param {{unreadCount: number, isOlder: boolean, failedWindowCount: number}} unread
 * @returns {{lines: object[], okButton: string, isCostly: boolean}} confirmPopup's lines and options
 */
export function syncQuestionOf({ unreadCount, isOlder, failedWindowCount }) {
    const countLine = { icon: 'fa-rotate', text: isOlder ? 'Older messages EventBase has not read:' : 'Messages EventBase has not read:', name: String(unreadCount) };
    return { ...readQuestionOf({ unreadLines: isOlder ? [countLine, OLDER_MESSAGES_NOTE] : [countLine], failedWindowCount, readName: 'Sync' }), isCostly: isOlder };
}

/**
 * Sync chat's question for a chat with both kinds of unread messages: how many of each, and which to read, the new ones
 * alone first.
 *
 * @param {{newerCount: number, olderCount: number, failedWindowCount: number}} unread
 * @returns {{lines: object[], choices: {text: string, value: 'newer'|'everything'}[]}} choicePopup's lines and choices
 */
export function syncChoiceQuestionOf({ newerCount, olderCount, failedWindowCount }) {
    return {
        lines: [
            { icon: 'fa-rotate', text: 'New messages EventBase has not read:', name: String(newerCount) },
            { text: 'Older messages it has not read:', name: String(olderCount) },
            OLDER_MESSAGES_NOTE,
            ...(failedWindowCount > 0 ? [{ text: 'Windows that failed before, which Everything reads again:', name: String(failedWindowCount) }] : []),
            { text: 'New messages only leaves the older ones unread. Everything reads both. Either pays for each window it reads on the EventBase model, with a progress bar you can stop.' },
        ],
        choices: [{ text: 'New messages only', value: 'newer' }, { text: 'Everything', value: 'everything' }],
    };
}

/**
 * The auto-sync switch's question for a chat far behind: how many new messages EventBase has not read and the extraction
 * calls they take, the same for the older ones when some are unread, and what to do with them before auto-sync starts.
 *
 * @param {{newerCount: number, newerCallCount: number, olderCount: number, everyCallCount: number}} unread -
 *   everyCallCount: the calls for the new messages and the older ones together
 * @returns {{lines: object[], choices: {text: string, value: 'newer'|'everything'|'keep-up'}[]}} choicePopup's lines and
 *   choices
 */
export function catchUpQuestionOf({ newerCount, newerCallCount, olderCount, everyCallCount }) {
    const keepUpChoice = { text: 'Keep up from here', value: 'keep-up' };
    if (olderCount === 0) {
        return {
            lines: [
                { icon: 'fa-clock-rotate-left', text: 'Messages not vectorized yet:', name: String(newerCount) },
                { text: 'Extraction calls, about:', name: String(newerCallCount) },
                { text: 'Catch up now reads them with a progress bar you can stop. Keep up from here skips them. Cancel leaves auto-sync off.' },
            ],
            choices: [{ text: 'Catch up now', value: 'newer' }, keepUpChoice],
        };
    }
    return {
        lines: [
            { icon: 'fa-clock-rotate-left', text: 'New messages not vectorized yet:', name: String(newerCount) },
            { text: 'Extraction calls for them, about:', name: String(newerCallCount) },
            { text: 'Older messages not vectorized yet:', name: String(olderCount) },
            { text: 'Extraction calls for both, about:', name: String(everyCallCount) },
            OLDER_MESSAGES_NOTE,
            { text: 'New messages only leaves the older ones unread, as auto-sync skips them. Everything reads both. Either shows a progress bar you can stop. Keep up from here skips both. Cancel leaves auto-sync off.' },
        ],
        choices: [{ text: 'New messages only', value: 'newer' }, { text: 'Everything', value: 'everything' }, keepUpChoice],
    };
}

/** The message a chat run starts from: a whole number from 1, and 1 for anything else. */
export function startFromMessageOf(text) {
    const message = parseInt(text, 10);
    return Number.isFinite(message) && message >= 1 ? message : 1;
}

/** The message a chat run ends at: a whole number from 1, and null, the chat's end, for anything else. */
export function endAtMessageOf(text) {
    const message = parseInt(text, 10);
    return Number.isFinite(message) && message >= 1 ? message : null;
}

/**
 * The messages a run reads, as a question names them: from its first, and to its last when it has one.
 *
 * @param {{startFromMessage: number, endAtMessage: number|null}} run
 * @returns {string}
 */
export function stretchWords({ startFromMessage, endAtMessage }) {
    return `from message ${startFromMessage}${endAtMessage == null ? '' : ` to message ${endAtMessage}`}`;
}

/**
 * What the dialog does once an EventBase run ends: it closes after a clean read of something new, and otherwise stays
 * open, its page saying why where nothing else has. Windows left unread get a sticky notice of their own. hasReadNothing
 * marks a run that found nothing new, which Sync chat says itself, as no page of the dialog is open to say it, and
 * isStopped a run the user stopped.
 *
 * @param {{windowsProcessed: number}|null} result - The run's result; null when a stop threw before it had one
 * @param {{isStopped?: boolean, unfinishedWindowCount?: number}} ending
 * @returns {{shouldClose: boolean, message: string, hasReadNothing: boolean, isStopped: boolean}}
 */
export function eventBaseRunEnding(result, { isStopped = false, unfinishedWindowCount = 0 } = {}) {
    if (isStopped) return { shouldClose: false, message: 'Stopped. Resume adds what EventBase has not read yet.', hasReadNothing: false, isStopped: true };
    if (!result || unfinishedWindowCount > 0) return { shouldClose: false, message: '', hasReadNothing: false, isStopped: false };
    if (result.windowsProcessed === 0) {
        return { shouldClose: false, message: 'Nothing new to read. A message that does not fill a window waits for the next one.', hasReadNothing: true, isStopped: false };
    }
    return { shouldClose: true, message: '', hasReadNothing: false, isStopped: false };
}

/**
 * How a run went, in READ_OUTCOME's words: read cleanly, found nothing new, stopped, or failed, which is also a run that
 * could not start and one that left windows unread or a stretch read again short of its verdict, each having said why.
 *
 * @param {{shouldClose: boolean, hasReadNothing: boolean, isStopped: boolean}|null} ending - The run's (eventBaseRunEnding);
 *   null when it did not start or failed
 * @returns {string}
 */
export function readOutcomeOf(ending) {
    if (!ending) return READ_OUTCOME.failed;
    if (ending.isStopped) return READ_OUTCOME.stopped;
    if (ending.hasReadNothing) return READ_OUTCOME.upToDate;
    return ending.shouldClose ? READ_OUTCOME.read : READ_OUTCOME.failed;
}

/**
 * Sync chat's answer for a chat that is up to date: how many of its messages EventBase has read, and why the newest wait,
 * when some do.
 *
 * @param {{readCount: number, messageCount: number}} counts - readCount: the chat's messages EventBase has read
 * @returns {object[]} noticePopup lines
 */
export function syncUpToDateLines({ readCount, messageCount }) {
    return [
        { icon: 'fa-circle-check', text: 'This chat is up to date.' },
        { parts: [{ text: 'EventBase has read ' }, { name: String(readCount) }, { text: ' of its ' }, { name: String(messageCount) }, { text: ' messages.' }] },
        ...(readCount < messageCount
            ? [{ text: 'The rest wait until the chat goes on. EventBase reads a window only once it is full, and the latest turn only once it settles.' }]
            : []),
    ];
}

/** A file's extension, lowercase and without its dot. */
export const fileExtension = name => String(name).split('.').pop().toLowerCase();

// ── Chat files ──────────────────────────────────────────────────────────────────────────────────────────

/** One message of a chat file, as EventBase reads it: its speaker, words, side and date, and the reasoning that may date it. */
function chatMessageOf(entry, fallbackName) {
    return {
        name: entry.name || fallbackName || (entry.is_user ? 'User' : 'Assistant'),
        mes: entry.mes || entry.text || entry.content || '',
        is_user: entry.is_user || false,
        send_date: entry.send_date,
        reasoning: entry.extra?.reasoning || '',
    };
}

const hasWords = entry => Boolean(entry && !entry.is_system && (entry.mes || entry.text || entry.content));

/**
 * The messages of a chat file and its header: a SillyTavern .jsonl (its first line the header), a .json array, export
 * object or single message, or a .txt log of "Name: words" lines, else one block of text. System messages are left out.
 * Throws on a file that does not parse.
 *
 * @param {string} text
 * @param {string} extension - jsonl, json or txt
 * @returns {{messages: object[], metadata: object|null}}
 */
export function parseChatFile(text, extension) {
    if (extension === 'jsonl') {
        const lines = text.split('\n').filter(line => line.trim()).map(line => JSON.parse(line));
        const first = lines[0];
        const metadata = first && (first.chat_metadata || first.user_name || first.character_name) ? first : null;
        const entries = metadata ? lines.slice(1) : lines;
        return { messages: entries.filter(hasWords).map(entry => chatMessageOf(entry)), metadata };
    }
    if (extension === 'json') {
        const data = JSON.parse(text);
        if (Array.isArray(data)) return { messages: data.filter(hasWords).map(entry => chatMessageOf(entry)), metadata: null };
        if (data.chat || data.messages) {
            return {
                messages: (data.chat || data.messages).filter(hasWords).map(entry => chatMessageOf(entry)),
                metadata: { user_name: data.user_name, character_name: data.character_name },
            };
        }
        return { messages: hasWords(data) ? [chatMessageOf(data, 'Message')] : [], metadata: null };
    }
    const lines = [...text.matchAll(/^(.+?):\s*(.+)$/gm)];
    if (lines.length > 2) {
        return {
            messages: lines.map(([, name, words]) => ({ name: name.trim(), mes: words.trim(), is_user: /^(you|user|me|myself)$/i.test(name.trim()) })),
            metadata: null,
        };
    }
    return { messages: [{ mes: text, name: 'Document', is_user: false }], metadata: null };
}

/** The character a chat file is with: its header's, else the first speaker who is not the user. */
export function chatCharacterName(messages, metadata) {
    if (metadata?.character_name) return metadata.character_name;
    return messages.find(message => !message.is_user)?.name || 'Unknown';
}

/**
 * The character's name in a SillyTavern chat export's filename, "{Character} - YYYY-MM-DD@HHhMMmSSs.jsonl", else the
 * whole name without its extension.
 */
export function extractCharNameFromArchiveFilename(filename) {
    const stem = String(filename).replace(/\.(jsonl|json|txt)$/i, '');
    const match = stem.match(/^(.*?)\s+-\s+\d{4}-\d{2}-\d{2}@\d{2}h\d{2}m\d{2}s$/);
    return (match ? match[1] : stem).trim();
}
