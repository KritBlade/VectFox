/**
 * ============================================================================
 * EVENTBASE WINDOW GRID — pure logic
 * ============================================================================
 * The windows EventBase reads a chat in. A chat opens with the character's
 * greeting, so its first message is a window of its own, read without waiting for
 * more. The turn windows follow: window k holds messages first + k * step to
 * first + k * step + size - 1, where step is size - overlap and first is 1, the
 * message after the greeting. So a window keeps its first and last message from
 * run to run, and one of an even size with no overlap holds whole turns, the
 * user's message with its reply, while the two take turns in the chat. A tail
 * shorter than a window waits for more messages. A stretch from one message to
 * another takes every window from the one that holds its first message to the one
 * that holds its last, so it snaps outward to whole windows.
 *
 * runEventBaseIngestion reads by these windows, and Vectorize Content counts a
 * stretch it reads again by them (eventbase-read-range-again.md), as /vf-vectorize
 * counts the messages of a stretch EventBase has not read, and the auto-sync switch
 * the calls its catch-up takes.
 * ============================================================================
 */

/** The greeting's window: the chat's first message, counted from 0, alone. */
const GREETING_WINDOW = Object.freeze({ start: 0, end: 0 });

/** How many messages the greeting's window holds. */
export const GREETING_WINDOW_SIZE = 1;

/** The message the turn windows start at: the one after the greeting. */
export const FIRST_TURN_START = 1;

/**
 * A chat's full windows up to a boundary: the greeting's, then the turn windows.
 *
 * @param {{messageCount: number, windowSize: number, step: number, turnWindowsStart?: number, boundary?: number}} grid -
 *   messageCount: the messages read, counted as the run counts them; turnWindowsStart: the message the first turn
 *   window starts at, the one after the greeting unless said; boundary: the first message no window may hold, the
 *   chat's end unless said
 * @returns {{start: number, end: number}[]} each window's first and last message, counted from 0
 */
export function chatWindowsOf({ messageCount, windowSize, step, turnWindowsStart = FIRST_TURN_START, boundary = messageCount }) {
    const windows = boundary >= GREETING_WINDOW_SIZE ? [{ ...GREETING_WINDOW }] : [];
    for (let start = turnWindowsStart; start + windowSize <= boundary; start += step) {
        windows.push({ start, end: start + windowSize - 1 });
    }
    return windows;
}

/**
 * The last of a chat's full windows (chatWindowsOf), without building the others.
 *
 * @param {{messageCount: number, windowSize: number, step: number, turnWindowsStart?: number}} grid
 * @returns {{start: number, end: number}|null} the greeting's while no turn window is full, null for an empty chat
 */
export function lastChatWindowOf({ messageCount, windowSize, step, turnWindowsStart = FIRST_TURN_START }) {
    const turnWindowCount = Math.floor((messageCount - turnWindowsStart - windowSize) / step) + 1;
    if (turnWindowCount > 0) {
        const start = turnWindowsStart + (turnWindowCount - 1) * step;
        return { start, end: start + windowSize - 1 };
    }
    return messageCount >= GREETING_WINDOW_SIZE ? { ...GREETING_WINDOW } : null;
}

/**
 * The windows of a stretch: from the window that holds its first message to the one that holds its last.
 *
 * @param {{start: number, end: number}[]} windows - From chatWindowsOf, in order
 * @param {{startFromMessage?: number, endAtMessage?: number|null}} stretch - Messages counted from 1; an end of null
 *   reaches the chat's end
 * @returns {{start: number, end: number}[]}
 */
export function windowsInStretch(windows, { startFromMessage = 1, endAtMessage = null }) {
    return windows.filter(window => window.end >= startFromMessage - 1 && (endAtMessage == null || window.start <= endAtMessage - 1));
}

/**
 * How far apart a run's windows start: its window size less its overlap, the overlap held from 0 to one below the size.
 *
 * @param {number} windowSize
 * @param {number|undefined} overlap - The settings' eventbase_window_overlap
 * @returns {number}
 */
export function windowStepOf(windowSize, overlap) {
    return windowSize - Math.max(0, Math.min(windowSize - 1, overlap ?? 0));
}

/**
 * The whole windows a run of Vectorize Content reads in a stretch of a chat: on the grid of its window size and the
 * settings' overlap, from the window that holds the stretch's first message to the one that holds its last.
 *
 * @param {{messageCount: number, windowSize: number, overlap?: number, startFromMessage?: number,
 *   endAtMessage?: number|null}} stretch - Messages counted from 1; an end of null reaches the chat's end
 * @returns {{start: number, end: number}[]}
 */
export function stretchWindowsOf({ messageCount, windowSize, overlap, startFromMessage = 1, endAtMessage = null }) {
    return windowsInStretch(chatWindowsOf({ messageCount, windowSize, step: windowStepOf(windowSize, overlap) }), { startFromMessage, endAtMessage });
}

/**
 * How many of these windows hold at least one of the messages given. A run reads a window as long as one of its messages
 * is unread, so for the unread ones this is how many extraction calls it makes; at most, when windows overlap, as one
 * window read may hold the unread message of the next.
 *
 * @param {{start: number, end: number}[]} windows - From chatWindowsOf or stretchWindowsOf
 * @param {number[]} positions - The messages' places in story order, from 0
 * @returns {number}
 */
export function countWindowsHolding(windows, positions) {
    const wanted = new Set(positions);
    return windows.filter(({ start, end }) => {
        for (let position = start; position <= end; position += 1) if (wanted.has(position)) return true;
        return false;
    }).length;
}
