/**
 * Tests for running StoryArc's name check (src/features/eventbase/story-arc-name-check.js) on the real job loop, call
 * queue and saved answers, with a stand-in link model. Its part in a link pass is in story-arc-links.test.js.
 *
 * Guards that:
 *   - each call's answers are saved with the collection as it ends, beside earlier ones, and the user's stay,
 *   - it asks the link model at low effort, with StoryArc's Max tokens, as many calls at once as the tab says,
 *   - a failed call leaves its names as they were, for the next check to ask about, and the others go on,
 *   - an invalid model, a run of failures and Stop end it, and no call starts after,
 *   - Sort names again asks about every name but those the user sorted,
 *   - a collection that never had a check is never asked about unprompted.
 *
 * Names are made up and match no story.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const savedMeta = vi.hoisted(() => ({ byKey: {} }));
vi.mock('../src/features/collections/index.js', () => ({
    getCollectionMeta: key => savedMeta.byKey[key] ?? {},
    setCollectionMeta: (key, fields) => { savedMeta.byKey[key] = { ...savedMeta.byKey[key], ...fields }; },
}));
// The real module reaches SillyTavern host modules.
vi.mock('../src/shared/collection-ids.js', () => ({ buildRegistryKey: id => `qdrant:${id}` }));
// The link model's connection is a real queue, with no limit unless a test sets one.
const connection = vi.hoisted(() => ({ queue: null }));
vi.mock('../src/features/llm-provider/index.js', () => ({ LLM_CALL_FEATURES: { storyArc: 'storyarc' }, modelCallQueueOf: () => connection.queue }));
const askModel = vi.fn();
const resolveLinkConfig = vi.fn();
vi.mock('../src/features/eventbase/agentic-retrieval.js', () => ({
    callLlmForJson: (...args) => askModel(...args),
    linkModelAtLowEffort: linkConnection => ({ ...linkConnection, isAtLowEffort: true }),
    resolveStoryLinkLlmConfig: (...args) => resolveLinkConfig(...args),
}));
const listStoryEvents = vi.fn();
vi.mock('../src/features/eventbase/story-arc-retrieval.js', () => ({ listStoryEvents: (...args) => listStoryEvents(...args) }));
const notifyInvalidModel = vi.fn();
vi.mock('../src/shared/model-config-notifier.js', () => ({
    isInvalidModelConfigError: err => err?.code === 'invalid_model_config',
    notifyInvalidModel: (...args) => notifyInvalidModel(...args),
}));
const panel = vi.hoisted(() => ({
    show: vi.fn(), setCancelHandler: vi.fn(), clearCancelHandler: vi.fn(), updateProgress: vi.fn(), updateEmbeddingProgress: vi.fn(), addError: vi.fn(), complete: vi.fn(),
}));
vi.mock('../src/shared/progress-tracker.js', () => ({ progressTracker: panel }));
const logWarn = vi.fn();
const logLifecycle = vi.fn();
vi.mock('../src/sillytavern/log.js', () => ({ log: { warn: (...args) => logWarn(...args), lifecycle: (...args) => logLifecycle(...args), error: vi.fn(), domain: vi.fn() } }));

const { checkNewNames, planNameCheck, runNameCheck } = await import('../src/features/eventbase/story-arc-name-check.js');
const { CallQueue } = await import('../src/shared/call-queue.js');
const { startTimedRun } = await import('../src/shared/timed-run.js');

const COLLECTION = 'vf_eventbase_chat';
const KEY = `qdrant:${COLLECTION}`;
const settings = { story_arc_max_tokens: 9000 };
const LINK_MODEL = { ok: true, provider: 'openrouter', model: 'openai/gpt-6-luna' };
const EVERYDAY_WORDS = ['master', 'the pier'];

let nextHash = 1;
const eventOf = (summary, tags) => ({ _hash: nextHash, event_id: `id${nextHash}`, source_window_start: nextHash++ * 10, text: `[other] ${summary}`, schema_version: 1.4, ...tags });
/** Events that tag so many people, each once: "Person 0" first. */
const eventsWithPeople = count => Array.from({ length: count }, (_, place) => eventOf(`Person ${String(place).padStart(4, '0')} lands.`, { characters: [`Person ${String(place).padStart(4, '0')}`] }));
/** The names a call asks about, as its message lists them. */
const namesAskedIn = ({ userMessage }) => [...userMessage.matchAll(/^\d+\. \w+: "(.*?)"\. An event with it/gm)].map(([, name]) => name);
/** A stand-in model's answer to a call: each name by whether EVERYDAY_WORDS has it. */
const answerOf = call => ({ tags: namesAskedIn(call).map((tag, place) => ({ number: place + 1, tag, answer: EVERYDAY_WORDS.includes(tag.toLowerCase()) ? 'everyday_word' : 'name' })) });
const namesAsked = () => askModel.mock.calls.map(([call]) => namesAskedIn(call));
const savedKinds = () => savedMeta.byKey[KEY]?.storyEntityWordKinds;
const verdict = () => panel.complete.mock.calls.at(-1);
const pressStop = () => panel.setCancelHandler.mock.lastCall[0]();
const invalidModel = () => Object.assign(new Error('no such model'), { code: 'invalid_model_config' });
const check = (options = {}) => runNameCheck({ collectionId: COLLECTION, settings, parallelCalls: 2, isAgain: false, ...options });

beforeEach(() => {
    vi.clearAllMocks();
    savedMeta.byKey = {};
    connection.queue = new CallQueue();
    askModel.mockReset().mockImplementation(async call => answerOf(call));
    resolveLinkConfig.mockReset().mockReturnValue(LINK_MODEL);
    listStoryEvents.mockReset().mockResolvedValue([
        eventOf('Ilse calls Bram Master on the pier.', { characters: ['Ilse', 'Bram', 'Master'], locations: ['the pier'] }),
    ]);
});

describe('runNameCheck', () => {
    it('saves what the model says each name is, with the collection, and says how many', async () => {
        const tally = await check();
        expect(namesAsked()).toEqual([['Bram', 'Ilse', 'Master', 'the pier']]);
        expect(savedKinds()).toEqual({ ilse: 'name', bram: 'name', master: 'everyday_word', 'the pier': 'everyday_word' });
        expect(tally).toMatchObject({ nameCount: 4, sortedCount: 4, everydayWordCount: 2, failedCount: 0, stopReason: '' });
        expect(verdict()).toEqual([true, '4 of 4 names sorted, 2 of them everyday words']);
        expect(logLifecycle).toHaveBeenCalledWith(expect.stringContaining('4 of 4 names sorted, 2 of them everyday words'));
        expect(panel.clearCancelHandler).toHaveBeenCalled();
    });

    it('asks the link model at low effort, as StoryArc, with its Max tokens', async () => {
        await check({ settings: { story_arc_max_tokens: 5000 } });
        const [call] = askModel.mock.calls[0];
        expect(call).toMatchObject({ llmConnection: { ...LINK_MODEL, isAtLowEffort: true }, maxTokens: 5000, feature: 'storyarc', contextLabel: 'StoryArc name check' });
        expect(call.systemPrompt).toContain('You sort the tags');
    });

    it('asks about the names with no answer alone, and keeps the answers and the merges there are', async () => {
        savedMeta.byKey[KEY] = { storyEntityMerges: { Ilse: ['Bram'] }, storyEntityWordKinds: { ilse: 'everyday_word', gone: 'name' }, storyEntityWordKindsByUser: { master: 'name' } };
        await check();
        expect(namesAsked()).toEqual([['Bram', 'the pier']]);
        expect(savedMeta.byKey[KEY]).toEqual({
            storyEntityMerges: { Ilse: ['Bram'] },
            storyEntityWordKinds: { ilse: 'everyday_word', gone: 'name', bram: 'name', 'the pier': 'everyday_word' },
            storyEntityWordKindsByUser: { master: 'name' },
        });
    });

    it('calls nothing with every name sorted, and says so', async () => {
        savedMeta.byKey[KEY] = { storyEntityWordKinds: { ilse: 'name', bram: 'name', master: 'everyday_word', 'the pier': 'name' } };
        await check();
        expect(askModel).not.toHaveBeenCalled();
        expect(verdict()).toEqual([true, 'Every name was sorted already']);
    });

    it('asks 60 names a call, as many calls at once as the tab says', async () => {
        listStoryEvents.mockResolvedValue(eventsWithPeople(330));
        let running = 0, mostAtOnce = 0;
        askModel.mockImplementation(async (call) => {
            running++;
            mostAtOnce = Math.max(mostAtOnce, running);
            await new Promise(resolve => setTimeout(resolve, 1));
            running--;
            return answerOf(call);
        });
        await check({ parallelCalls: 3 });
        expect(namesAsked().map(names => names.length)).toEqual([60, 60, 60, 60, 60, 30]);
        expect(mostAtOnce).toBe(3);
        expect(Object.keys(savedKinds())).toHaveLength(330);
    });

    it('tells the panel the names done, and sets the status last', async () => {
        listStoryEvents.mockResolvedValue(eventsWithPeople(70));
        await check({ parallelCalls: 1 });
        expect(panel.show).toHaveBeenLastCalledWith('Sorting names', 70, 'Names', { unitLabel: 'Names' });
        expect(panel.updateEmbeddingProgress.mock.calls).toEqual([[60, 70], [70, 70]]);
        expect(panel.updateProgress).toHaveBeenLastCalledWith(70, '70 of 70 names sorted, 0 of them everyday words');
        expect(panel.updateProgress.mock.invocationCallOrder.at(-1)).toBeGreaterThan(panel.updateEmbeddingProgress.mock.invocationCallOrder.at(-1));
    });

    it('leaves a name the reply does not answer for the next check', async () => {
        askModel.mockImplementationOnce(async call => ({ tags: answerOf(call).tags.slice(0, 2) }));
        await check();
        expect(savedKinds()).toEqual({ bram: 'name', ilse: 'name' });
        expect(verdict()).toEqual([false, '2 of 4 names sorted, 0 of them everyday words. Press the button again to sort the rest.']);

        await check();
        expect(namesAsked().at(-1)).toEqual(['Master', 'the pier']);
    });

    it('asks a failed call once more, then leaves its names as they were and goes on', async () => {
        listStoryEvents.mockResolvedValue(eventsWithPeople(130));
        askModel.mockImplementation(async (call) => {
            if (namesAskedIn(call).includes('Person 0000')) throw new Error('a blip');
            return answerOf(call);
        });
        const tally = await check();
        expect(askModel).toHaveBeenCalledTimes(4);
        expect(tally).toMatchObject({ finishedCount: 130, sortedCount: 70, failedCount: 60 });
        expect(Object.keys(savedKinds())).toHaveLength(70);
        expect(panel.addError).toHaveBeenCalledWith('60 names not sorted: a blip');
        expect(verdict()).toEqual([false, '70 of 130 names sorted, 0 of them everyday words, 60 failed. Press the button again to sort the rest.']);
    });

    it('recovers when the second try answers, a reply that answers nothing included', async () => {
        askModel.mockResolvedValueOnce({ tags: [] });
        await check();
        expect(askModel).toHaveBeenCalledTimes(2);
        expect(logWarn).toHaveBeenCalledWith(expect.stringContaining('The check of 4 names failed on attempt 1 of 2'), expect.objectContaining({ message: expect.stringContaining('answers none of its 4 names') }));
        expect(verdict()[0]).toBe(true);
    });

    it('ends on an invalid model, which the popup tells, with one call', async () => {
        listStoryEvents.mockResolvedValue(eventsWithPeople(300));
        askModel.mockRejectedValue(invalidModel());
        const tally = await check({ parallelCalls: 1 });
        expect(askModel).toHaveBeenCalledTimes(1);
        expect(notifyInvalidModel.mock.calls).toEqual([['no such model']]);
        expect(tally).toMatchObject({ isModelInvalid: true, stopReason: 'no such model', failedCount: 60 });
        expect(verdict()).toEqual([false, 'Stopped: no such model (0 of 300 names sorted, 0 of them everyday words, 60 failed)']);
        expect(savedKinds()).toBeUndefined();
    });

    it('ends after 10 calls failed in a row', async () => {
        listStoryEvents.mockResolvedValue(eventsWithPeople(1000));
        askModel.mockRejectedValue(new Error('connection refused'));
        const tally = await check({ parallelCalls: 1 });
        expect(askModel).toHaveBeenCalledTimes(20);
        expect(tally.stopReason).toBe('10 name checks failed in a row. Last error: connection refused');
        expect(tally.isModelInvalid).toBe(false);
        expect(verdict()[1]).toContain('Stopped: 10 name checks failed in a row');
    });

    it('goes on past any number of failures that do not come in a row', async () => {
        listStoryEvents.mockResolvedValue(eventsWithPeople(1800));
        const isEveryOtherCall = call => (Number(namesAskedIn(call)[0].split(' ')[1]) / 60) % 2 === 0;
        askModel.mockImplementation(async (call) => {
            if (isEveryOtherCall(call)) throw new Error('a blip');
            return answerOf(call);
        });
        expect(await check({ parallelCalls: 1 })).toMatchObject({ finishedCount: 1800, failedCount: 900, stopReason: '' });
    });

    it('starts no call once stopped, and keeps the answers of those already sent', async () => {
        listStoryEvents.mockResolvedValue(eventsWithPeople(300));
        askModel.mockImplementation(async (call) => {
            pressStop();
            return answerOf(call);
        });
        const tally = await check();
        expect(askModel).toHaveBeenCalledTimes(1);
        expect(tally).toMatchObject({ sortedCount: 60, failedCount: 0, stopReason: '' });
        expect(Object.keys(savedKinds())).toHaveLength(60);
        expect(verdict()).toEqual([false, 'Stopped by you: 60 of 300 names sorted, 0 of them everyday words. Press the button again to sort the rest.']);
    });

    it('asks nothing when stopped while the events are read', async () => {
        listStoryEvents.mockImplementation(async () => {
            pressStop();
            return eventsWithPeople(5);
        });
        await check();
        expect(askModel).not.toHaveBeenCalled();
        expect(verdict()).toEqual([false, 'Stopped by you: 0 of 5 names sorted, 0 of them everyday words. Press the button again to sort the rest.']);
    });

    describe('again', () => {
        it('asks about every name but those the user sorted, and replaces the model\'s answers', async () => {
            savedMeta.byKey[KEY] = { storyEntityWordKinds: { ilse: 'everyday_word', bram: 'everyday_word', master: 'name', 'the pier': 'name' }, storyEntityWordKindsByUser: { bram: 'everyday_word' } };
            await check({ isAgain: true });
            expect(namesAsked()).toEqual([['Ilse', 'Master', 'the pier']]);
            expect(savedMeta.byKey[KEY]).toEqual({
                storyEntityWordKinds: { ilse: 'name', bram: 'everyday_word', master: 'everyday_word', 'the pier': 'everyday_word' },
                storyEntityWordKindsByUser: { bram: 'everyday_word' },
            });
        });

        it('says the names it did not reach keep their answers', async () => {
            savedMeta.byKey[KEY] = { storyEntityWordKinds: { ilse: 'everyday_word' } };
            askModel.mockRejectedValue(new Error('a blip'));
            await check({ isAgain: true });
            expect(savedKinds()).toEqual({ ilse: 'everyday_word' });
            expect(verdict()).toEqual([false, '0 of 4 names sorted, 0 of them everyday words, 4 failed. The rest keep the answer they had.']);
        });
    });

    it('fails in the open when the events cannot be read', async () => {
        listStoryEvents.mockResolvedValue(null);
        await expect(check()).rejects.toThrow('Could not read this chat\'s events');
        expect(verdict()).toEqual([false, 'Sorting names failed']);
        expect(panel.clearCancelHandler).toHaveBeenCalled();
    });

    it('refuses to start without a usable model', async () => {
        resolveLinkConfig.mockReturnValue({ ok: false, reason: 'missing_model' });
        await expect(check()).rejects.toThrow('missing_model');
        resolveLinkConfig.mockReturnValue({ ok: false, reason: 'connection_profile', problem: 'StoryArc: no connection profile is chosen.' });
        await expect(check()).rejects.toThrow('StoryArc: no connection profile is chosen.');
        expect(panel.show).not.toHaveBeenCalled();
    });
});

describe('planNameCheck', () => {
    const plan = storedEvents => planNameCheck({ collectionKey: KEY, storedEvents, pricePerToken: { input: 0.000001, output: 0.000002 }, settings, parallelCalls: 2 });

    it('counts the names with no answer yet, and what they cost', () => {
        savedMeta.byKey[KEY] = { storyEntityWordKinds: { 'person 0000': 'name' } };
        expect(plan(eventsWithPeople(5))).toEqual({ isAgain: false, estimate: { nameCount: 4, inputTokens: 496, outputTokens: 124, minutes: 1, costUsd: expect.closeTo(0.000744, 9) } });
    });

    it('counts every name but the user\'s, once all have an answer', () => {
        savedMeta.byKey[KEY] = { storyEntityWordKinds: { 'person 0000': 'name', 'person 0001': 'name' }, storyEntityWordKindsByUser: { 'person 0001': 'everyday_word', 'person 0002': 'name' } };
        expect(plan(eventsWithPeople(3))).toMatchObject({ isAgain: true, estimate: { nameCount: 1 } });
    });

    it('is null with no name to ask about', () => {
        expect(plan([eventOf('It rains.', {})])).toBeNull();
        savedMeta.byKey[KEY] = { storyEntityWordKindsByUser: { 'person 0000': 'name' } };
        expect(plan(eventsWithPeople(1))).toBeNull();
    });
});

describe('checkNewNames', () => {
    const older = eventOf('Ilse lands.', { characters: ['Ilse', 'Bram'] });
    const newer = eventOf('Ilse meets Odile on the pier.', { characters: ['Ilse', 'Odile'], locations: ['the pier'] });
    const checkNew = (options = {}) => checkNewNames({
        collectionId: COLLECTION, newEvents: [newer], storedEvents: [older, newer], llmConnection: LINK_MODEL, settings, run: startTimedRun({ name: 'links', timeLimitMs: null }), ...options,
    });

    it('asks about the new events\' names with no answer, off the panel', async () => {
        savedMeta.byKey[KEY] = { storyEntityWordKinds: { ilse: 'name' } };
        await checkNew();
        expect(namesAsked()).toEqual([['Odile', 'the pier']]);
        expect(savedKinds()).toEqual({ ilse: 'name', odile: 'name', 'the pier': 'everyday_word' });
        for (const show of Object.values(panel)) expect(show).not.toHaveBeenCalled();
    });

    it('asks nothing in a collection that never had a check, whatever the user sorted in it', async () => {
        await checkNew();
        savedMeta.byKey[KEY] = { storyEntityWordKindsByUser: { ilse: 'name' } };
        await checkNew();
        expect(askModel).not.toHaveBeenCalled();
    });

    it('asks nothing once the run that links the new events has ended', async () => {
        savedMeta.byKey[KEY] = { storyEntityWordKinds: { ilse: 'name' } };
        const run = startTimedRun({ name: 'links', timeLimitMs: null });
        run.end();
        await checkNew({ run });
        expect(askModel).not.toHaveBeenCalled();
        expect(logLifecycle).not.toHaveBeenCalled();
    });

    it('logs names it could not sort, throwing nothing, and says nothing in the log when there was no new name', async () => {
        savedMeta.byKey[KEY] = { storyEntityWordKinds: { ilse: 'name' } };
        askModel.mockRejectedValue(new Error('a blip'));
        await checkNew();
        expect(logWarn).toHaveBeenCalledWith(expect.stringContaining('2 names not sorted: a blip. Regenerate links asks about them again.'), expect.objectContaining({ message: 'a blip' }));
        logLifecycle.mockClear();
        await checkNew({ newEvents: [] });
        expect(logLifecycle).not.toHaveBeenCalled();
    });

    it('asks one call at a time', async () => {
        savedMeta.byKey[KEY] = { storyEntityWordKinds: { ilse: 'name' } };
        const newEvents = eventsWithPeople(130);
        let running = 0, mostAtOnce = 0;
        askModel.mockImplementation(async (call) => {
            running++;
            mostAtOnce = Math.max(mostAtOnce, running);
            await new Promise(resolve => setTimeout(resolve, 1));
            running--;
            return answerOf(call);
        });
        await checkNew({ newEvents, storedEvents: newEvents });
        expect(askModel).toHaveBeenCalledTimes(3);
        expect(mostAtOnce).toBe(1);
    });
});
