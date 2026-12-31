/**
 * A yellow toast when ghosting leaves many old messages in a prompt because nothing shows that EventBase read them:
 * neither the collection's window record nor its events. Such a prompt costs far more than ghosting promises, and
 * nothing else says so. It happens when the record lost windows, as when a SillyTavern tab left open saves its old
 * settings over newer ones, and when old messages were never read, as Keep up from here leaves them.
 */
import { log } from '../../sillytavern/log.js';

/** How many messages are worth a toast: a few stay by design, each edited after EventBase read it. */
const UNREAD_MESSAGES_WORTH_A_TOAST = 10;

/** The collections already told of, until a prompt keeps fewer unread messages, so a chat says it once a page load. */
const collectionsToldOf = new Set();

/**
 * Message IDs as the console names them, each run of them as one stretch: "162-171, 450".
 * @param {number[]} messageIds - In order
 * @returns {string}
 */
function stretchesOf(messageIds) {
    const stretches = [];
    for (const id of messageIds) {
        const last = stretches.at(-1);
        if (last && last.end === id - 1) last.end = id;
        else stretches.push({ start: id, end: id });
    }
    return stretches.map(({ start, end }) => (start === end ? `${start}` : `${start}-${end}`)).join(', ');
}

/**
 * Warn of the old messages ghosting left in this prompt unread, when there are enough of them: how many and how long
 * they are, and what reads them. The console names them by SillyTavern's message IDs.
 * @param {string} registryKey - The collection ghosting goes by
 * @param {Array<{messageId: number, characterCount: number}>} messages - The unread messages older than those ghosting
 *   keeps word for word, in the chat's order
 */
export function warnOfUnreadMessagesKept(registryKey, messages) {
    if (messages.length < UNREAD_MESSAGES_WORTH_A_TOAST) {
        collectionsToldOf.delete(registryKey);
        return;
    }
    if (collectionsToldOf.has(registryKey)) return;
    collectionsToldOf.add(registryKey);
    const characterCount = messages.reduce((sum, message) => sum + message.characterCount, 0).toLocaleString('en');
    log.warn(`[Ghost] ${messages.length} old message(s), ${characterCount} characters, stay in the prompt: neither the window record nor the events of ${registryKey} show that EventBase read them. Message IDs: ${stretchesOf(messages.map(message => message.messageId))}`);
    globalThis.toastr?.warning(
        `Ghosting left ${messages.length} old messages (${characterCount} characters) in this prompt, as VectFox has no record that EventBase read them. `
        + 'Each reply costs more until they are read. Resume in Vectorize Content reads them, with calls to your EventBase model. '
        + 'If EventBase had read them before, a SillyTavern tab left open may have saved its old settings over the new ones: close or reload your other tabs first.',
        'VectFox: old messages still in the prompt',
        { timeOut: 20000, extendedTimeOut: 10000 },
    );
}
