/**
 * The one notification that a lorebook's LoreBase record or keys changed (src/features/lorebase/lorebase-book-changes.js,
 * §6 of InternalProject/Vectfox/plans/executed/public-api-writes.md): each book told once its changes settle, a burst of them
 * once, each book on its own, every listener told until it stops, and a listener that throws logged, the others still
 * told.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/sillytavern/log.js', () => ({ log: { warn: vi.fn(), error: vi.fn(), lifecycle: vi.fn(), verbose: vi.fn(), trace: vi.fn() } }));

const { log } = await import('../src/sillytavern/log.js');
const { noteLoreBookChanged, onLoreBookChange } = await import('../src/features/lorebase/lorebase-book-changes.js');

let stops = [];
const listen = (listener) => {
    stops.push(onLoreBookChange(listener));
    return listener;
};

beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(log.warn).mockClear();
});

afterEach(() => {
    for (const stop of stops) stop();
    stops = [];
    vi.useRealTimers();
});

describe("a lorebook's changes", () => {
    it('tells each listener once a burst of changes to a book settles, a second after the last of them', () => {
        const heard = listen(vi.fn());
        noteLoreBookChanged('Harbor Atlas');
        vi.advanceTimersByTime(600);
        noteLoreBookChanged('Harbor Atlas');
        vi.advanceTimersByTime(999);
        expect(heard).not.toHaveBeenCalled();

        vi.advanceTimersByTime(1);
        expect(heard.mock.calls).toEqual([['Harbor Atlas']]);
        vi.advanceTimersByTime(5000);
        expect(heard).toHaveBeenCalledTimes(1);
    });

    it('settles each book on its own, so a change to one never holds back another', () => {
        const heard = listen(vi.fn());
        noteLoreBookChanged('Harbor Atlas');
        vi.advanceTimersByTime(500);
        noteLoreBookChanged('Tide Tables');
        vi.advanceTimersByTime(500);
        expect(heard.mock.calls).toEqual([['Harbor Atlas']]);
        vi.advanceTimersByTime(500);
        expect(heard.mock.calls).toEqual([['Harbor Atlas'], ['Tide Tables']]);
    });

    it('tells every listener until it stops, and logs one that throws, still telling the others', () => {
        const failure = new Error('the card was taken down');
        listen(() => { throw failure; });
        const heard = listen(vi.fn());
        const stopped = vi.fn();
        onLoreBookChange(stopped)();

        noteLoreBookChanged('Harbor Atlas');
        vi.advanceTimersByTime(1000);

        expect(heard.mock.calls).toEqual([['Harbor Atlas']]);
        expect(stopped).not.toHaveBeenCalled();
        expect(log.warn).toHaveBeenCalledWith('LoreBase: a listener to the changes of lorebook "Harbor Atlas" failed:', failure);
    });
});
