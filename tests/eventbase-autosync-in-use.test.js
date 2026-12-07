/**
 * Auto-sync writes only the chat's collection in use (runAutoSync, src/features/eventbase/eventbase-chat-sync.js;
 * §2.2 and D18 of InternalProject/Vectfox/plans/executed/vectfox-multi-collection-per-chat.md): it asks the one route
 * (collectionInUse) and writes the collection it gives, while that one's auto-sync is on. With none in use it writes
 * nothing, and while one of the chat's collections has auto-sync on, it says so in red for each message; a model the
 * provider no longer knows turns auto-sync off for the collection in use alone. It runs one run at a time, an auto-sync
 * asked for meanwhile joining the run going on; before a reply (runAutoSyncBeforeReply) it waits for the run going on,
 * then runs with no popup, at most the Retrieval timeout, a failure logged and the reply going on.
 *
 * The module's SillyTavern wrappers and its EventBase and backend imports are stubbed; the route is a stub that gives
 * what each test sets.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    chat: [],
    inUse: null,
    runEventBaseIngestion: vi.fn(async () => ({ eventsExtracted: 0, windowsProcessed: 0, windowsSkipped: 0 })),
    showNoCollectionInUse: vi.fn(),
    pauseCollectionAutoSync: vi.fn(),
    notifyInvalidModel: vi.fn(),
    log: { error: vi.fn(), warn: vi.fn(), lifecycle: vi.fn(), verbose: vi.fn(), trace: vi.fn(), enabled: () => false },
}));

vi.mock('../src/sillytavern/chat.js', () => ({ getContext: vi.fn(() => ({ chat: mocks.chat })), getCurrentChatId: vi.fn(() => 'chat-1') }));
vi.mock('../src/sillytavern/generation.js', () => ({ is_send_press: false }));
vi.mock('../src/sillytavern/log.js', () => ({ log: mocks.log }));
vi.mock('../src/sillytavern/settings.js', () => ({ extension_settings: { vectfox: {} } }));
vi.mock('../src/shared/collection-ids.js', () => ({ getChatUUID: vi.fn(() => 'uuid-1') }));
vi.mock('../src/shared/model-config-notifier.js', () => ({
    isInvalidModelConfigError: error => error?.code === 'invalid_model_config',
    notifyInvalidModel: mocks.notifyInvalidModel,
}));
vi.mock('../src/shared/progress-tracker.js', () => ({ progressTracker: { complete: vi.fn() } }));
vi.mock('../src/features/vector-backend/index.js', () => ({ isBackendAvailable: vi.fn(async () => true) }));
vi.mock('../src/features/eventbase/eventbase-chat-collections.js', () => ({
    collectionInUse: vi.fn(() => mocks.inUse),
    showNoCollectionInUse: mocks.showNoCollectionInUse,
}));
vi.mock('../src/features/eventbase/eventbase-store.js', () => ({ pauseCollectionAutoSync: mocks.pauseCollectionAutoSync }));
vi.mock('../src/features/eventbase/eventbase-workflow.js', () => ({
    EVENT_WINDOWS_UNREAD: 'event_windows_unread', runEventBaseIngestion: mocks.runEventBaseIngestion, countUnfinishedWindows: vi.fn(() => 0), getAutoSyncWindowSize: vi.fn(() => 2), notifyUnfinishedWindows: vi.fn(),
    SLOW_EXTRACTION_ADVICE: 'Pick a faster EventBase model, or raise Retrieval timeout (Advanced view), on the Core page.',
}));

const { runAutoSync, runAutoSyncBeforeReply } = await import('../src/features/eventbase/eventbase-chat-sync.js');
const { collectionInUse } = await import('../src/features/eventbase/eventbase-chat-collections.js');
const { getChatUUID } = await import('../src/shared/collection-ids.js');

const SETTINGS = { enabled: true, vector_backend: 'qdrant' };
const collection = (registryKey, isAutoSyncOn) => ({ registryKey, collectionId: registryKey.slice(7), isAutoSyncOn, isLockedHere: false, isPaused: false });
const FIRST = collection('qdrant:vf_eventbase_first', true);
const LATER = collection('qdrant:vf_eventbase_later', false);

beforeEach(() => {
    vi.clearAllMocks();
    mocks.chat.splice(0, mocks.chat.length, { mes: 'The gate is shut.' }, { mes: 'Open it.' });
    globalThis.toastr = { warning: vi.fn() };
});

describe('the messages auto-sync reads', () => {
    it('are the open chat in story order: those with text, a summary a message source answers for as its messages', async () => {
        const { setMessageSource } = await import('../src/shared/chat-messages.js');
        const inUse = { ...FIRST, isLockedHere: true };
        mocks.inUse = { collection: inUse, reason: null, collections: [inUse], lockedElsewhere: [] };
        const kept = [{ mes: 'The gate is shut.' }, { mes: 'Open it.' }];
        mocks.chat.splice(0, mocks.chat.length, { mes: 'They argued at the gate.', stands: kept }, { mes: '' }, { mes: 'It opens.' });
        setMessageSource(message => (message.stands ? { owner: 'Gate Summaries', originals: message.stands } : null));
        try {
            await runAutoSync(SETTINGS, 'MESSAGE_RECEIVED');
        } finally {
            setMessageSource(null);
        }
        expect(mocks.runEventBaseIngestion.mock.calls[0][0].messages).toEqual([...kept, { mes: 'It opens.' }]);
    });
});

describe('auto-sync and the collection in use', () => {
    it('asks the one route for the open chat, and writes the collection it gives while that one has auto-sync on', async () => {
        const inUse = { ...LATER, isAutoSyncOn: true, isLockedHere: true };
        mocks.inUse = { collection: inUse, reason: null, collections: [FIRST, inUse], lockedElsewhere: [] };
        await runAutoSync(SETTINGS, 'MESSAGE_RECEIVED');
        expect(collectionInUse).toHaveBeenCalledWith(SETTINGS, { chatUUID: 'uuid-1', chatId: 'chat-1' });
        expect(mocks.runEventBaseIngestion).toHaveBeenCalledWith(expect.objectContaining({ collectionIdOverride: 'vf_eventbase_later', isAutoSync: true }));
        expect(mocks.showNoCollectionInUse).not.toHaveBeenCalled();
    });

    it("writes nothing while the collection in use has auto-sync off, a flag on another of the chat's collections counting for nothing", async () => {
        const inUse = { ...LATER, isLockedHere: true };
        mocks.inUse = { collection: inUse, reason: null, collections: [FIRST, inUse], lockedElsewhere: [] };
        await runAutoSync(SETTINGS, 'MESSAGE_RECEIVED');
        expect(mocks.runEventBaseIngestion).not.toHaveBeenCalled();
        expect(mocks.showNoCollectionInUse).not.toHaveBeenCalled();
    });

    it('writes nothing with none in use, and says so in red for the message while one of the chat\'s collections has auto-sync on', async () => {
        mocks.inUse = { collection: null, reason: 'none-in-use', collections: [FIRST, LATER], lockedElsewhere: [] };
        await runAutoSync(SETTINGS, 'MESSAGE_RECEIVED');
        expect(mocks.runEventBaseIngestion).not.toHaveBeenCalled();
        expect(mocks.showNoCollectionInUse).toHaveBeenCalledWith(mocks.inUse, 'auto-sync wrote nothing for this message');
    });

    it('says so too for one with auto-sync on that is locked here on the other backend', async () => {
        mocks.inUse = { collection: null, reason: 'other-backend', collections: [], lockedElsewhere: [collection('vectra:vf_eventbase_first', true)] };
        await runAutoSync(SETTINGS, 'MESSAGE_RECEIVED');
        expect(mocks.showNoCollectionInUse).toHaveBeenCalledTimes(1);
    });

    it('says nothing with none in use while none of the chat\'s collections has auto-sync on, nor for a chat with none', async () => {
        mocks.inUse = { collection: null, reason: 'none-in-use', collections: [LATER], lockedElsewhere: [] };
        await runAutoSync(SETTINGS, 'MESSAGE_RECEIVED');
        mocks.inUse = { collection: null, reason: 'no-collection', collections: [], lockedElsewhere: [] };
        await runAutoSync(SETTINGS, 'MESSAGE_RECEIVED');
        expect(mocks.showNoCollectionInUse).not.toHaveBeenCalled();
        expect(mocks.runEventBaseIngestion).not.toHaveBeenCalled();
    });

    it('turns auto-sync off for the collection in use alone when the provider no longer knows the model', async () => {
        const inUse = { ...LATER, isAutoSyncOn: true, isLockedHere: true };
        mocks.inUse = { collection: inUse, reason: null, collections: [FIRST, inUse], lockedElsewhere: [] };
        mocks.runEventBaseIngestion.mockRejectedValueOnce(Object.assign(new Error('model not found'), { code: 'invalid_model_config' }));
        await runAutoSync(SETTINGS, 'MESSAGE_RECEIVED');
        expect(mocks.notifyInvalidModel).toHaveBeenCalledWith('model not found');
        expect(mocks.pauseCollectionAutoSync).toHaveBeenCalledTimes(1);
        expect(mocks.pauseCollectionAutoSync).toHaveBeenCalledWith('qdrant:vf_eventbase_later');
    });
});

describe('one auto-sync run at a time', () => {
    const inUse = { ...FIRST, isLockedHere: true };
    /** Holds runEventBaseIngestion until the test ends it, and counts its runs. */
    function holdIngestion() {
        const ends = [];
        mocks.runEventBaseIngestion.mockImplementation(() => new Promise((resolve, reject) => {
            ends.push({ resolve: () => resolve({ eventsExtracted: 1, windowsProcessed: 1, windowsSkipped: 0 }), reject });
        }));
        return ends;
    }

    let chatsMade = 0;
    beforeEach(() => {
        mocks.inUse = { collection: inUse, reason: null, collections: [inUse], lockedElsewhere: [] };
        // A chat of its own for each test, as a stop before a reply is told once a chat.
        chatsMade += 1;
        getChatUUID.mockReturnValue(`uuid-before-reply-${chatsMade}`);
    });

    it('joins the run going on, and starts a new one once it ends', async () => {
        const ends = holdIngestion();
        const first = runAutoSync(SETTINGS, 'MESSAGE_RECEIVED');
        const joined = runAutoSync(SETTINGS, 'MESSAGE_SENT');
        await vi.waitFor(() => expect(mocks.runEventBaseIngestion).toHaveBeenCalledTimes(1));
        expect(joined).toBe(first);
        ends[0].resolve();
        await first;
        const next = runAutoSync(SETTINGS, 'MESSAGE_RECEIVED');
        await vi.waitFor(() => expect(mocks.runEventBaseIngestion).toHaveBeenCalledTimes(2));
        ends[1].resolve();
        await next;
    });

    it('before a reply, waits for the run going on, which read the chat without the message just sent, then runs with no popup in a run of its own', async () => {
        const ends = holdIngestion();
        const earlier = runAutoSync(SETTINGS, 'MESSAGE_RECEIVED');
        await vi.waitFor(() => expect(mocks.runEventBaseIngestion).toHaveBeenCalledTimes(1));
        const beforeReply = runAutoSyncBeforeReply(SETTINGS, 60000);
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(mocks.runEventBaseIngestion).toHaveBeenCalledTimes(1);

        ends[0].resolve();
        await earlier;
        await vi.waitFor(() => expect(mocks.runEventBaseIngestion).toHaveBeenCalledTimes(2));
        const [earlierRun, ownRun] = mocks.runEventBaseIngestion.mock.calls.map(([params]) => params);
        expect(earlierRun).toMatchObject({ suppressAutoSyncPopup: false, run: null });
        expect(ownRun.suppressAutoSyncPopup).toBe(true);
        expect(ownRun.run).toMatchObject({ name: 'Auto-sync', timeLimitMs: 60000 });
        ends[1].resolve();
        await expect(beforeReply).resolves.toBeUndefined();
        // Its run ends once its work settled, and nothing was told.
        expect(ownRun.run.isCurrent()).toBe(false);
        expect(globalThis.toastr.warning).not.toHaveBeenCalled();
        expect(mocks.log.warn).not.toHaveBeenCalled();
    });

    it('ends its run at the Retrieval timeout, which stops its work, the reply going on, and says why in a yellow toast and the console', async () => {
        vi.useFakeTimers();
        try {
            const ends = holdIngestion();
            const beforeReply = runAutoSyncBeforeReply(SETTINGS, 12000);
            await vi.advanceTimersByTimeAsync(0);
            const { run } = mocks.runEventBaseIngestion.mock.calls[0][0];
            await vi.advanceTimersByTimeAsync(12000);
            await expect(beforeReply).resolves.toBeUndefined();
            expect(run.signal.aborted).toBe(true);
            const message = 'Auto-sync stopped at its 12.0 s limit while none of its requests was running, before its first request.';
            expect(globalThis.toastr.warning).toHaveBeenCalledWith(
                `${message} The reply still goes out, with the messages auto-sync did not read in its prompt; auto-sync reads them after the reply.`,
                'VectFox — auto-sync before the reply',
                { timeOut: 15000, extendedTimeOut: 5000 },
            );
            expect(mocks.log.warn).toHaveBeenCalledWith(`[AutoSync] ${message} The reply still goes out, with the messages auto-sync did not read in its prompt. Steps: no requests.`);
            ends[0].resolve();
            await vi.advanceTimersByTimeAsync(0);
        } finally {
            vi.useRealTimers();
        }
    });

    it('names the step that failed, with its advice, and ends the run there', async () => {
        mocks.runEventBaseIngestion.mockImplementation(async ({ run }) => {
            await run.step({
                kind: 'model-call',
                label: 'the extraction call for messages 3 to 4',
                detail: 'openrouter (made-up/model)',
                advice: { whenSlow: 'Pick a faster EventBase model, or raise Retrieval timeout (Advanced view), on the Core page.', whenFailed: 'Test connection under EventBase model on the Core page tests it.' },
                onFailure: 'end-run',
            }, async () => { throw new Error('502 Bad Gateway'); }).catch(() => {});
            return { eventsExtracted: 0, windowsProcessed: 0, windowsSkipped: 0 };
        });
        await runAutoSyncBeforeReply(SETTINGS, 60000);
        expect(globalThis.toastr.warning).toHaveBeenCalledTimes(1);
        expect(globalThis.toastr.warning.mock.calls[0][0]).toBe('Auto-sync stopped, as the extraction call for messages 3 to 4 on openrouter (made-up/model) failed: 502 Bad Gateway. '
            + 'Test connection under EventBase model on the Core page tests it. The reply still goes out, with the messages auto-sync did not read in its prompt; auto-sync reads them after the reply.');
        expect(mocks.notifyInvalidModel).not.toHaveBeenCalled();
    });

    it('turns auto-sync off when a step met a model the provider no longer knows, with its sticky popup and no yellow toast', async () => {
        mocks.runEventBaseIngestion.mockImplementation(async ({ run }) => {
            await run.step({
                kind: 'model-call',
                label: 'the extraction call for messages 3 to 4',
                advice: { whenSlow: 'slow', whenFailed: 'failed' },
                onFailure: 'end-run',
            }, async () => { throw Object.assign(new Error('model not found'), { code: 'invalid_model_config' }); }).catch(() => {});
            return { eventsExtracted: 0, windowsProcessed: 0, windowsSkipped: 0 };
        });
        await runAutoSyncBeforeReply(SETTINGS, 60000);
        await vi.waitFor(() => expect(mocks.pauseCollectionAutoSync).toHaveBeenCalledWith('qdrant:vf_eventbase_first'));
        expect(mocks.notifyInvalidModel).toHaveBeenCalledWith('model not found');
        expect(globalThis.toastr.warning).not.toHaveBeenCalled();
    });

    it('says it once a chat until a run before a reply finishes in time', async () => {
        vi.useFakeTimers();
        try {
            const ends = holdIngestion();
            const stopAtLimit = async () => {
                const beforeReply = runAutoSyncBeforeReply(SETTINGS, 12000);
                await vi.advanceTimersByTimeAsync(12000);
                await beforeReply;
                ends.at(-1).resolve();
                await vi.advanceTimersByTimeAsync(0);
            };
            await stopAtLimit();
            await stopAtLimit();
            expect(globalThis.toastr.warning).toHaveBeenCalledTimes(1);

            const inTime = runAutoSyncBeforeReply(SETTINGS, 12000);
            await vi.advanceTimersByTimeAsync(0);
            ends.at(-1).resolve();
            await inTime;
            await stopAtLimit();
            expect(globalThis.toastr.warning).toHaveBeenCalledTimes(2);
        } finally {
            vi.useRealTimers();
        }
    });

    it('is not joined once its run has ended: the next auto-sync waits for its insert on its way, then reads what it left', async () => {
        vi.useFakeTimers();
        try {
            const ends = holdIngestion();
            const beforeReply = runAutoSyncBeforeReply(SETTINGS, 12000);
            await vi.advanceTimersByTimeAsync(12000);
            await beforeReply;
            const afterReply = runAutoSync(SETTINGS, 'MESSAGE_RECEIVED');
            await vi.advanceTimersByTimeAsync(0);
            expect(mocks.runEventBaseIngestion).toHaveBeenCalledTimes(1);
            ends[0].resolve();
            await vi.advanceTimersByTimeAsync(0);
            expect(mocks.runEventBaseIngestion).toHaveBeenCalledTimes(2);
            expect(mocks.runEventBaseIngestion.mock.calls[1][0].run).toBeNull();
            ends[1].resolve();
            await afterReply;
        } finally {
            vi.useRealTimers();
        }
    });

    it('says so when its time went in waiting for the auto-sync going on, which carries on, and starts nothing', async () => {
        vi.useFakeTimers();
        try {
            const ends = holdIngestion();
            const earlier = runAutoSync(SETTINGS, 'MESSAGE_RECEIVED');
            await vi.advanceTimersByTimeAsync(0);
            const beforeReply = runAutoSyncBeforeReply(SETTINGS, 12000);
            await vi.advanceTimersByTimeAsync(12000);
            await beforeReply;
            expect(globalThis.toastr.warning.mock.calls[0][0]).toBe('Auto-sync stopped at its 12.0 s limit while it waited for the auto-sync already reading the chat, so it read nothing itself. '
                + 'Pick a faster EventBase model, or raise Retrieval timeout (Advanced view), on the Core page. The reply still goes out, with the messages auto-sync did not read in its prompt; auto-sync reads them after the reply.');
            ends[0].resolve();
            await earlier;
            await vi.advanceTimersByTimeAsync(0);
            expect(mocks.runEventBaseIngestion).toHaveBeenCalledTimes(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('logs a fault of auto-sync itself, outside its steps, and lets the reply go on with no toast', async () => {
        const ends = holdIngestion();
        const beforeReply = runAutoSyncBeforeReply(SETTINGS, 60000);
        await vi.waitFor(() => expect(mocks.runEventBaseIngestion).toHaveBeenCalledTimes(1));
        const failure = new Error('the collection could not be resolved');
        ends[0].reject(failure);
        await expect(beforeReply).resolves.toBeUndefined();
        expect(mocks.log.warn).toHaveBeenCalledWith('[AutoSync] Auto-sync before the reply failed, so the messages it did not read stay in the prompt:', failure);
        expect(globalThis.toastr.warning).not.toHaveBeenCalled();
    });
});
