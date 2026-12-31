/**
 * The windows EventBase reads a chat in (src/features/eventbase/eventbase-window-grid-core.js): the greeting's own, then
 * full windows on the chat's grid, a short tail left for later, a stretch snapped outward to the windows that hold its
 * ends, the grid a window size and the settings' overlap make, and how many windows hold any of the messages given.
 */

import { describe, it, expect } from 'vitest';
import { chatWindowsOf, countWindowsHolding, lastChatWindowOf, stretchWindowsOf, windowStepOf, windowsInStretch } from '../src/features/eventbase/eventbase-window-grid-core.js';

describe('chatWindowsOf', () => {
    it('reads the greeting alone, then full windows after it, leaving a tail shorter than a window', () => {
        expect(chatWindowsOf({ messageCount: 8, windowSize: 2, step: 2 })).toEqual([
            { start: 0, end: 0 }, { start: 1, end: 2 }, { start: 3, end: 4 }, { start: 5, end: 6 },
        ]);
    });

    it('holds each message of the user with its reply, at every even size, while the two take turns after a greeting', () => {
        // The greeting is message 0, so the user's messages are the odd ones and each reply is the one after.
        for (const windowSize of [2, 4, 6]) {
            const [, ...turnWindows] = chatWindowsOf({ messageCount: 25, windowSize, step: windowSize });
            expect(turnWindows).toHaveLength(24 / windowSize);
            expect(turnWindows.every(({ start, end }) => start % 2 === 1 && end % 2 === 0)).toBe(true);
        }
    });

    it('reads the greeting without waiting for more, and nothing in a chat with no message or none it may read', () => {
        expect(chatWindowsOf({ messageCount: 1, windowSize: 4, step: 4 })).toEqual([{ start: 0, end: 0 }]);
        expect(chatWindowsOf({ messageCount: 0, windowSize: 4, step: 4 })).toEqual([]);
        expect(chatWindowsOf({ messageCount: 2, windowSize: 2, step: 2, boundary: 0 })).toEqual([]);
    });

    it('repeats the overlap, each window starting a step after the last', () => {
        expect(chatWindowsOf({ messageCount: 7, windowSize: 3, step: 2 })).toEqual([{ start: 0, end: 0 }, { start: 1, end: 3 }, { start: 3, end: 5 }]);
    });

    it('starts the windows after the greeting later, and stops at a boundary before the chat\'s end', () => {
        expect(chatWindowsOf({ messageCount: 12, windowSize: 2, step: 2, turnWindowsStart: 3, boundary: 9 })).toEqual([
            { start: 0, end: 0 }, { start: 3, end: 4 }, { start: 5, end: 6 }, { start: 7, end: 8 },
        ]);
    });
});

describe('lastChatWindowOf', () => {
    it('is the last window chatWindowsOf builds, for every length, size, overlap and start', () => {
        for (let messageCount = 0; messageCount <= 14; messageCount += 1) {
            for (const windowSize of [2, 3, 4]) {
                for (let step = 1; step <= windowSize; step += 1) {
                    for (const turnWindowsStart of [undefined, 1, 3]) {
                        const grid = { messageCount, windowSize, step, turnWindowsStart };
                        expect(lastChatWindowOf(grid), JSON.stringify(grid)).toEqual(chatWindowsOf(grid).at(-1) ?? null);
                    }
                }
            }
        }
    });
});

describe('windowsInStretch', () => {
    const windows = chatWindowsOf({ messageCount: 12, windowSize: 2, step: 2 });

    it('snaps outward to the window that holds each end, counting messages from 1', () => {
        expect(windowsInStretch(windows, { startFromMessage: 3, endAtMessage: 6 })).toEqual([
            { start: 1, end: 2 }, { start: 3, end: 4 }, { start: 5, end: 6 },
        ]);
    });

    it('leaves the greeting out of a stretch that starts after it', () => {
        expect(windowsInStretch(windows, { startFromMessage: 2, endAtMessage: 3 })).toEqual([{ start: 1, end: 2 }]);
        expect(windowsInStretch(windows, { startFromMessage: 1, endAtMessage: 1 })).toEqual([{ start: 0, end: 0 }]);
    });

    it('reaches the chat\'s end with no end, and starts at its first window from message 1', () => {
        expect(windowsInStretch(windows, { startFromMessage: 1, endAtMessage: null })).toEqual(windows);
    });

    it('takes every window holding an end where windows overlap', () => {
        const overlapping = chatWindowsOf({ messageCount: 9, windowSize: 3, step: 2 });
        expect(windowsInStretch(overlapping, { startFromMessage: 4, endAtMessage: 4 })).toEqual([{ start: 1, end: 3 }, { start: 3, end: 5 }]);
    });

    it('holds no window when the end comes before the start', () => {
        expect(windowsInStretch(windows, { startFromMessage: 9, endAtMessage: 4 })).toEqual([]);
    });
});

describe("a stretch's windows on the settings' grid", () => {
    it('steps windows by their size less the overlap, the overlap held from 0 to one below the size', () => {
        expect([windowStepOf(4, 1), windowStepOf(4, 0), windowStepOf(4, undefined), windowStepOf(4, 9), windowStepOf(4, -2)]).toEqual([3, 4, 4, 1, 4]);
    });

    it("takes the whole windows that hold the stretch's ends, on that grid, and the chat's from its first message", () => {
        expect(stretchWindowsOf({ messageCount: 13, windowSize: 4, overlap: 1, startFromMessage: 6, endAtMessage: 9 })).toEqual([{ start: 4, end: 7 }, { start: 7, end: 10 }]);
        expect(stretchWindowsOf({ messageCount: 13, windowSize: 4 })).toEqual([{ start: 0, end: 0 }, { start: 1, end: 4 }, { start: 5, end: 8 }, { start: 9, end: 12 }]);
    });
});

describe('countWindowsHolding', () => {
    // The greeting's window, then 1 to 4, 5 to 8 and 9 to 12, message 13 in none.
    const windows = stretchWindowsOf({ messageCount: 14, windowSize: 4 });

    it('counts a window once however many of the messages it holds, and none for a message in no whole window', () => {
        expect(countWindowsHolding(windows, [1, 2, 4])).toBe(1);
        expect(countWindowsHolding(windows, [0, 4, 5, 12])).toBe(4);
        expect(countWindowsHolding(windows, [13])).toBe(0);
        expect(countWindowsHolding(windows, [])).toBe(0);
    });

    it('counts each window that holds a message where windows overlap, as each is a call', () => {
        const overlapping = stretchWindowsOf({ messageCount: 13, windowSize: 4, overlap: 1 });
        expect(countWindowsHolding(overlapping, [4])).toBe(2);
    });
});
