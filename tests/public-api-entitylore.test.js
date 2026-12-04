/**
 * The `entityLore` group (W5 of InternalProject/Vectfox/plans/executed/public-api-writes.md, §3.2 and §4.2): the open chat's
 * characters as the Entity-Lore card reads them, and Lock, Allow again, Write now, Catch up and Run now, each through
 * the function the card's button calls. Guards that:
 *   - listCharacters answers the chat's UUID, its book, and each character's names, event count, state by its public
 *     name, lock and entry, frozen throughout; and `not-ready`, `no-chat`, `entitylore-blocked` or `read-failed`,
 *   - a write on a character takes it only in a state whose row offers its button, `no-character` for a name no row
 *     has, `entitylore-blocked` for any other state and while a run writes, each before anything is asked,
 *   - Lock, Allow again and Catch up ask the group's question once for an extension, Catch up on an entry the user
 *     edited too; Write now and Run now ask their own question every time, under a line naming who asks, opening on
 *     Cancel, Write now's naming the character, how many events the entry is written from, the book and the requests
 *     it makes, and that it writes over an entry the user edited; a Deny of the group answers each `declined` with no
 *     question,
 *   - each write is refused again once its question is answered: another chat open, a run started or its character
 *     gone; Write now also when its entry changed meanwhile, which its question never covered,
 *   - Write now, Catch up and Run now answer the run's counts once it ends, zeros for Run now with nothing due, and
 *     `write-failed` for a run that wrote nothing or could not save the book; Entity-Lore's own reasons answer
 *     `entitylore-blocked`, said in the console,
 *   - Suppress all warnings skips Run now's question and Write now's, and `vectfox_entitylore_changed` carries the
 *     chat's UUID.
 * Entity-Lore's rows, its buttons and Write now's question are the real ones; its reads, record and runs stand in.
 *
 * Names are made up and match no story.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({
    listeners: {},
    // The open chat's metadata, whose integrity is the chat's UUID.
    chatMetadata: {},
    // Entity-Lore as the calls see it: the chat's characters as the card reads them, whether a run writes, why it
    // cannot run, and what each stand-in answers and was asked.
    reading: null,
    readError: null,
    isWriting: false,
    blocker: null,
    runProblem: null,
    lockProblem: null,
    allowProblem: null,
    writeAnswer: null,
    catchUpAnswer: null,
    isNothingDue: false,
    outcome: null,
    asked: [],
    // The questions the popup opened, each answered at once with `answer`, or held open when it is null.
    questions: [],
    answer: true,
}));

vi.mock('../src/sillytavern/events.js', () => ({
    eventSource: {
        on: (event, listener) => { (host.listeners[event] ??= []).push(listener); },
        removeListener: (event, listener) => {
            const listeners = host.listeners[event] ?? [];
            const index = listeners.indexOf(listener);
            if (index > -1) listeners.splice(index, 1);
        },
        emit: async (event, ...args) => {
            for (const listener of (host.listeners[event] ?? []).slice()) await listener(...args);
        },
    },
    event_types: {},
}));
vi.mock('../src/sillytavern/log.js', () => ({ log: { warn: vi.fn(), error: vi.fn(), lifecycle: vi.fn(), verbose: vi.fn(), trace: vi.fn() } }));
vi.mock('../src/shared/extension-manifest.js', () => ({ loadExtensionManifest: async () => ({ version: '3.6.300' }) }));
vi.mock('../src/sillytavern/chat.js', () => ({ getContext: () => ({}), getCurrentChatId: () => null, chat_metadata: host.chatMetadata }));
vi.mock('../src/sillytavern/settings.js', () => ({ extension_settings: {} }));
vi.mock('../src/features/eventbase/index.js', () => ({
    openChatCollectionInUse: () => ({ chatId: null, collectionId: null }), readEventFeed: vi.fn(), chatOwnCollections: () => [],
    readEventsById: vi.fn(), writeEventFields: vi.fn(), deleteEventPoints: vi.fn(),
}));
vi.mock('../src/features/collections/index.js', () => ({ collectionNameOf: () => 'Harbor events' }));
vi.mock('../src/features/lorebase/index.js', () => ({}));
// Entity-Lore: its states, its rows' buttons and Write now's question are the real ones; its reads, record and runs
// stand in, Run now asking through the asker it is given as the real one does.
vi.mock('../src/features/entity-lore/index.js', async () => {
    const core = await import('../src/features/entity-lore/entity-lore-core.js');
    const ui = await import('../src/features/entity-lore/entity-lore-ui.js');
    return {
        ENTITY_LORE_ACTION: ui.ENTITY_LORE_ACTION,
        ENTITY_STATE: core.ENTITY_STATE,
        entityLoreRowActions: ui.entityLoreRowActions,
        isSameName: core.isSameName,
        writeNowQuestion: core.writeNowQuestion,
        entityLoreBlocker: () => host.blocker,
        entityLoreProblem: () => host.runProblem,
        isEntityLoreWriting: () => host.isWriting,
        readEntityLoreCharacters: vi.fn(async () => {
            if (host.readError) throw host.readError;
            return structuredClone(host.reading);
        }),
        lockEntityLoreCharacter: vi.fn(async (row, isLocked) => {
            host.asked.push(['lock', row.name, isLocked]);
            return { problem: host.lockProblem };
        }),
        allowEntityLoreAgain: vi.fn(async (name) => {
            host.asked.push(['allowAgain', name]);
            return { problem: host.allowProblem };
        }),
        writeEntityLoreEntryNow: vi.fn(async (name) => {
            host.asked.push(['writeNow', name]);
            return host.writeAnswer ?? { problem: null, outcome: host.outcome };
        }),
        catchUpEntityLoreEntryNow: vi.fn(async (name) => {
            host.asked.push(['catchUp', name]);
            return host.catchUpAnswer ?? { problem: null, outcome: host.outcome };
        }),
        runEntityLoreNow: vi.fn(async ({ askToRun }) => {
            if (host.runProblem) return { problem: host.runProblem };
            if (host.isNothingDue) return { problem: 'No entry is due now.', isNothingDue: true };
            const lines = [{ icon: 'fa-users-viewfinder', text: 'Write lorebook entries for 2 characters?' }, { text: 'They go into the chat\'s lorebook.' }];
            if (!await askToRun(lines, { okButton: 'Write', isCostly: true })) return { problem: null, isDeclined: true };
            host.asked.push(['runNow']);
            return { problem: null, outcome: host.outcome };
        }),
    };
});
// SillyTavern's popup: each question kept with its lines as the dialog shows them.
vi.mock('../src/sillytavern/popup.js', () => ({
    confirmPopup: (lines, options) => new Promise((resolve) => {
        const text = lines.map(line => (line.parts ? line.parts.map(part => part.text ?? part.name).join('') : [line.text, line.name].filter(Boolean).join(' ')));
        host.questions.push({ text, options, answer: resolve });
        if (host.answer !== null) resolve(host.answer);
    }),
}));

const UUID = 'harbor-uuid';
const BOOK = 'VectFox NPCs - Harbor Tales';
const GROUP_QUESTION = 'Lore Organizer wants to change your Entity-Lore characters and their entries.';
const owned = parts => ({ owner: 'Lore Organizer', ...parts });

/** The open chat's characters as readEntityLoreCharacters gives them, one in each state that matters here. */
function harborCharacters() {
    return {
        chatId: 'Harbor Tales - 2026-01-01', bookName: BOOK, isBookMade: true, isBookInChat: true,
        states: [
            { name: 'Tamsin', otherNames: ['the salt trader'], eventCount: 14, state: 'due' },
            { name: 'Hollis', otherNames: [], eventCount: 30, state: 'written', uid: '2', writtenAtEvents: 12 },
            { name: 'Brannoc', otherNames: [], eventCount: 22, state: 'edited_by_user', uid: '3', writtenAtEvents: 10 },
            { name: 'Orla', otherNames: [], eventCount: 18, state: 'locked', uid: '5', writtenAtEvents: 12 },
            { name: 'the ferryman', otherNames: [], eventCount: 12, state: 'not_named' },
            { name: 'Isolde', otherNames: [], eventCount: 11, state: 'in_lorebook', lorebookEntry: { bookName: 'Harbor Atlas', uid: '1', title: '[NPC] Ysolde' } },
            { name: 'Wren', otherNames: [], eventCount: 40, state: 'excluded', exclusion: 'persona' },
            { name: 'Cass', otherNames: [], eventCount: 4, state: 'waiting', writeAt: 10 },
            { name: 'Marrow', otherNames: [], eventCount: 9, state: 'deleted_by_user', uid: '7' },
            { name: 'Ysolt', otherNames: [], eventCount: 10, state: 'rewrite_due', uid: '8', namesChangedBy: 'merge' },
        ],
    };
}

/** The modules fresh, as a page load gives them, published and ready with the store given. */
async function readyApi(storeParts = {}) {
    vi.resetModules();
    const { log } = await import('../src/sillytavern/log.js');
    const publicApi = await import('../src/features/public-api/index.js');
    publicApi.publishPublicApi();
    const store = { enabled: true, vector_backend: 'qdrant', ...storeParts };
    await publicApi.announcePublicApiReady(store);
    return { api: globalThis.VectFox, log, publicApi, store };
}

/** Let every question that can open do so. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const asked = () => host.asked;
const questionTexts = () => host.questions.map(question => question.text[0]);

beforeEach(() => {
    host.listeners = {};
    host.chatMetadata.integrity = UUID;
    host.reading = harborCharacters();
    host.readError = null;
    host.isWriting = false;
    host.blocker = null;
    host.runProblem = null;
    host.lockProblem = null;
    host.allowProblem = null;
    host.writeAnswer = null;
    host.catchUpAnswer = null;
    host.isNothingDue = false;
    host.outcome = { text: '1 entry written', isClean: true, written: 1, caughtUp: 0, rewritten: 0, failed: 0, bookProblem: null };
    host.asked = [];
    host.questions = [];
    host.answer = true;
    delete globalThis.VectFox;
});

afterEach(() => {
    delete globalThis.VectFox;
    vi.clearAllMocks();
});

describe("entityLore.listCharacters: the open chat's characters (§3.2)", () => {
    it('answers the chat by its UUID, its book, and each character by its names, events, public state, lock and entry, frozen throughout', async () => {
        const { api } = await readyApi();
        const answer = await api.entityLore.listCharacters();

        expect(answer).toMatchObject({ ok: true, chatId: UUID, bookName: BOOK, isBookMade: true });
        expect(answer.characters.map(({ name, state, isLocked, entry }) => [name, state, isLocked, entry])).toEqual([
            ['Tamsin', 'due', false, null],
            ['Hollis', 'written', false, { bookName: BOOK, uid: 2 }],
            ['Brannoc', 'edited-by-user', false, { bookName: BOOK, uid: 3 }],
            ['Orla', 'locked', true, { bookName: BOOK, uid: 5 }],
            ['the ferryman', 'not-named', false, null],
            ['Isolde', 'in-lorebook', false, { bookName: 'Harbor Atlas', uid: 1 }],
            ['Wren', 'excluded', false, null],
            ['Cass', 'waiting', false, null],
            ['Marrow', 'deleted-by-user', false, null],
            ['Ysolt', 'rewrite-due', false, { bookName: BOOK, uid: 8 }],
        ]);
        expect(answer.characters[0]).toEqual({ name: 'Tamsin', otherNames: ['the salt trader'], eventCount: 14, state: 'due', isLocked: false, entry: null });
        expect(Object.isFrozen(answer)).toBe(true);
        expect(Object.isFrozen(answer.characters)).toBe(true);
        expect(Object.isFrozen(answer.characters[0].otherNames)).toBe(true);
        expect(Object.isFrozen(answer.characters[1].entry)).toBe(true);
    });

    it('answers not-ready before VectFox is ready, and no-chat with none open or another opened as it read', async () => {
        vi.resetModules();
        const publicApi = await import('../src/features/public-api/index.js');
        publicApi.publishPublicApi();
        expect(await globalThis.VectFox.entityLore.listCharacters()).toEqual({ ok: false, reason: 'not-ready' });

        const { api } = await readyApi();
        delete host.chatMetadata.integrity;
        expect(await api.entityLore.listCharacters()).toEqual({ ok: false, reason: 'no-chat' });
        host.chatMetadata.integrity = UUID;
        const { readEntityLoreCharacters } = await import('../src/features/entity-lore/index.js');
        readEntityLoreCharacters.mockImplementationOnce(async () => {
            host.chatMetadata.integrity = 'another-uuid';
            return harborCharacters();
        });
        expect(await api.entityLore.listCharacters()).toEqual({ ok: false, reason: 'no-chat' });
    });

    it('answers entitylore-blocked while Entity-Lore cannot run or the chat cannot be read, and read-failed for a read that throws, the console saying why', async () => {
        const { api, log } = await readyApi();
        host.blocker = { need: 'storyarc', reason: 'StoryArc mode is off.', fix: 'Turn on StoryArc mode first. Entity-Lore counts characters in its events.', fixAt: null };
        expect(await api.entityLore.listCharacters()).toEqual({ ok: false, reason: 'entitylore-blocked' });
        expect(log.warn).toHaveBeenLastCalledWith('VectFox public API: listCharacters answers entitylore-blocked: Turn on StoryArc mode first. Entity-Lore counts characters in its events.');

        host.blocker = null;
        host.reading = { problem: 'This chat has no stored events yet.' };
        expect(await api.entityLore.listCharacters()).toEqual({ ok: false, reason: 'entitylore-blocked' });
        expect(log.warn).toHaveBeenLastCalledWith('VectFox public API: listCharacters answers entitylore-blocked: This chat has no stored events yet.');

        host.readError = new Error('Similharity is down');
        expect(await api.entityLore.listCharacters()).toEqual({ ok: false, reason: 'read-failed' });
        expect(log.warn).toHaveBeenLastCalledWith("VectFox public API: listCharacters could not read the open chat's characters, so it answers read-failed:", host.readError);
    });
});

describe('Lock and Allow again (§4.2)', () => {
    it("lock asks the group's question once, locks the character with its other names, and a second write asks nothing", async () => {
        const { api } = await readyApi();
        const { lockEntityLoreCharacter } = await import('../src/features/entity-lore/index.js');

        expect(await api.entityLore.lock(owned({ name: 'tamsin', isLocked: true }))).toEqual({ ok: true });
        expect(lockEntityLoreCharacter).toHaveBeenCalledWith(expect.objectContaining({ name: 'Tamsin', otherNames: ['the salt trader'] }), true);
        expect(await api.entityLore.lock(owned({ name: 'Orla', isLocked: false }))).toEqual({ ok: true });
        expect(asked()).toEqual([['lock', 'Tamsin', true], ['lock', 'Orla', false]]);
        expect(questionTexts()).toEqual([GROUP_QUESTION]);
        expect(host.questions[0].options).toMatchObject({ okButton: 'Allow', cancelButton: 'Deny', isDestructive: true });
    });

    it("allowAgain forgets a name the card offers Allow again on, after the group's question", async () => {
        const { api } = await readyApi();
        for (const name of ['the ferryman', 'Isolde', 'Marrow']) expect(await api.entityLore.allowAgain(owned({ name })), name).toEqual({ ok: true });
        expect(asked()).toEqual([['allowAgain', 'the ferryman'], ['allowAgain', 'Isolde'], ['allowAgain', 'Marrow']]);
        expect(questionTexts()).toEqual([GROUP_QUESTION]);
    });

    it('refuses before anything is asked: no-character for a name no row has, entitylore-blocked for a row with no such button and while a run writes', async () => {
        const { api, log } = await readyApi();
        expect(await api.entityLore.lock(owned({ name: 'Nobody', isLocked: true }))).toEqual({ ok: false, reason: 'no-character' });
        expect(await api.entityLore.lock(owned({ name: 'Wren', isLocked: true }))).toEqual({ ok: false, reason: 'entitylore-blocked' });
        expect(log.warn).toHaveBeenLastCalledWith("VectFox public API: Lore Organizer's lock of Wren answers entitylore-blocked: Wren is 'excluded', whose row offers no such button");
        expect(await api.entityLore.lock(owned({ name: 'the ferryman', isLocked: true }))).toEqual({ ok: false, reason: 'entitylore-blocked' });
        expect(await api.entityLore.allowAgain(owned({ name: 'Tamsin' }))).toEqual({ ok: false, reason: 'entitylore-blocked' });
        host.isWriting = true;
        expect(await api.entityLore.allowAgain(owned({ name: 'the ferryman' }))).toEqual({ ok: false, reason: 'entitylore-blocked' });
        expect(questionTexts()).toEqual([]);
        expect(asked()).toEqual([]);
    });

    it("answers declined on Deny, and every later write of the group with no question; Entity-Lore's own refusal is entitylore-blocked", async () => {
        const { api } = await readyApi();
        host.answer = false;
        expect(await api.entityLore.lock(owned({ name: 'Tamsin', isLocked: true }))).toEqual({ ok: false, reason: 'declined' });
        expect(await api.entityLore.allowAgain(owned({ name: 'Marrow' }))).toEqual({ ok: false, reason: 'declined' });
        expect(await api.entityLore.runNow(owned({}))).toEqual({ ok: false, reason: 'declined' });
        expect(questionTexts()).toEqual([GROUP_QUESTION]);
        expect(asked()).toEqual([]);

        const second = await readyApi();
        host.answer = true;
        host.lockProblem = 'Entity-Lore is writing already; the progress panel shows it.';
        expect(await second.api.entityLore.lock(owned({ name: 'Tamsin', isLocked: true }))).toEqual({ ok: false, reason: 'entitylore-blocked' });
        expect(second.log.warn).toHaveBeenLastCalledWith("VectFox public API: Lore Organizer's lock of Tamsin answers entitylore-blocked: Entity-Lore is writing already; the progress panel shows it.");
    });

    it('is refused again once its question is answered: no-chat for another chat open, entitylore-blocked for a run started, no-character for a name gone', async () => {
        const { api } = await readyApi();
        host.answer = null;
        const moved = api.entityLore.lock(owned({ name: 'Tamsin', isLocked: true }));
        await settle();
        host.chatMetadata.integrity = 'another-uuid';
        host.questions[0].answer(true);
        expect(await moved).toEqual({ ok: false, reason: 'no-chat' });

        const second = await readyApi();
        host.chatMetadata.integrity = UUID;
        const started = second.api.entityLore.allowAgain(owned({ name: 'Marrow' }));
        await settle();
        host.isWriting = true;
        host.questions[1].answer(true);
        expect(await started).toEqual({ ok: false, reason: 'entitylore-blocked' });

        host.isWriting = false;
        const third = await readyApi();
        const gone = third.api.entityLore.lock(owned({ name: 'Hollis', isLocked: true }));
        await settle();
        host.reading.states = host.reading.states.filter(row => row.name !== 'Hollis');
        host.questions[2].answer(true);
        expect(await gone).toEqual({ ok: false, reason: 'no-character' });
        expect(asked()).toEqual([]);
    });

    it("rejects with a TypeError a request that cannot be right, and asks nothing", async () => {
        const { api } = await readyApi();
        for (const request of [
            undefined, { name: 'Tamsin', isLocked: true }, owned({ isLocked: true }), owned({ name: '  ', isLocked: true }), owned({ name: 'Tam\nsin', isLocked: true }),
            owned({ name: 'Tamsin' }), owned({ name: 'Tamsin', isLocked: 'yes' }),
        ]) {
            await expect(api.entityLore.lock(request), JSON.stringify(request)).rejects.toThrow(TypeError);
        }
        await expect(api.entityLore.allowAgain(owned({ name: 7 }))).rejects.toThrow(TypeError);
        await expect(api.entityLore.writeNow({ name: 'Tamsin' })).rejects.toThrow(TypeError);
        await expect(api.entityLore.catchUp(owned({}))).rejects.toThrow(TypeError);
        await expect(api.entityLore.runNow({})).rejects.toThrow(TypeError);
        expect(questionTexts()).toEqual([]);
    });
});

describe('Write now and Catch up (§4.2)', () => {
    it("write a due character's first entry and rewrite a written one, each after its own question, and catch one up after the group's, answering the run's counts", async () => {
        const { api } = await readyApi();
        expect(await api.entityLore.writeNow(owned({ name: 'Tamsin' }))).toEqual({ ok: true, written: 1, caughtUp: 0, rewritten: 0, failed: 0 });
        host.outcome = { text: '0 entries written, 1 rewritten', isClean: true, written: 0, caughtUp: 0, rewritten: 1, failed: 0, bookProblem: null };
        expect(await api.entityLore.writeNow(owned({ name: 'Ysolt' }))).toEqual({ ok: true, written: 0, caughtUp: 0, rewritten: 1, failed: 0 });
        host.outcome = { text: '0 entries written, 1 caught up', isClean: true, written: 0, caughtUp: 1, rewritten: 0, failed: 0, bookProblem: null };
        const caughtUp = await api.entityLore.catchUp(owned({ name: 'hollis' }));
        expect(caughtUp).toEqual({ ok: true, written: 0, caughtUp: 1, rewritten: 0, failed: 0 });
        expect(Object.isFrozen(caughtUp)).toBe(true);
        expect(asked()).toEqual([['writeNow', 'Tamsin'], ['writeNow', 'Ysolt'], ['catchUp', 'Hollis']]);
        expect(questionTexts()).toEqual([
            'Lore Organizer wants Entity-Lore to write an entry.', 'Lore Organizer wants Entity-Lore to rewrite an entry.', GROUP_QUESTION,
        ]);
    });

    const NAME_CHECK_REQUESTS = "First, one request to LoreBase's model checks that the name is a named character's: a job or a title gets "
        + "no entry, and another name of a character joins that character's entry. A second request looks for it among the keys "
        + "of the chat's other lorebooks, when they have keys. The entry then takes two more requests, one for the entry and one "
        + "for its LoreBase keys, a few more for a very long story, and VectFox's embedding model writes its vectors.";
    const REWRITE_REQUESTS = "It takes two requests to LoreBase's model, one for the entry and one for its LoreBase keys, a few more for a "
        + "very long story, and VectFox's embedding model writes its vectors again.";

    it("Write now asks its own question every time, after Allow too, naming the character, its events, the book and the requests, opening on Cancel; Cancel writes nothing", async () => {
        const { api } = await readyApi();
        expect(await api.entityLore.lock(owned({ name: 'Tamsin', isLocked: true }))).toEqual({ ok: true });
        host.answer = false;
        expect(await api.entityLore.writeNow(owned({ name: 'Tamsin' }))).toEqual({ ok: false, reason: 'declined' });
        host.answer = true;
        for (const name of ['Tamsin', 'Ysolt', 'Brannoc']) expect((await api.entityLore.writeNow(owned({ name }))).ok, name).toBe(true);

        const [, cancelled, write, rewrite, edited] = host.questions;
        expect(cancelled.text).toEqual(write.text);
        expect(write.text).toEqual([
            'Lore Organizer wants Entity-Lore to write an entry.', 'Write a lorebook entry for Tamsin from 14 events?',
            `It goes into this chat's lorebook ${BOOK}.`, NAME_CHECK_REQUESTS,
        ]);
        expect(write.options).toMatchObject({ okButton: 'Write', cancelButton: 'Cancel', isCostly: true });
        expect(rewrite.text).toEqual([
            'Lore Organizer wants Entity-Lore to rewrite an entry.', 'Rewrite the lorebook entry for Ysolt from 10 events?',
            `Its entry in this chat's lorebook ${BOOK} is written again from those events, in new words.`, REWRITE_REQUESTS,
        ]);
        expect(rewrite.options).toMatchObject({ okButton: 'Rewrite', cancelButton: 'Cancel', isCostly: true });
        expect(edited.text).toEqual([
            'Lore Organizer wants Entity-Lore to rewrite an entry you edited.', 'Rewrite the lorebook entry for Brannoc from 22 events?',
            'You edited it. It is written again from the entry as you left it and from their events, in new words.', REWRITE_REQUESTS,
        ]);
        expect(edited.options).toMatchObject({ okButton: 'Rewrite', cancelButton: 'Cancel', isDestructive: true });
        expect(asked()).toEqual([['lock', 'Tamsin', true], ['writeNow', 'Tamsin'], ['writeNow', 'Ysolt'], ['writeNow', 'Brannoc']]);
    });

    it("Catch up asks nothing after the group's Allow, on an entry the user edited too", async () => {
        const { api } = await readyApi();
        expect(await api.entityLore.lock(owned({ name: 'Tamsin', isLocked: true }))).toEqual({ ok: true });
        expect((await api.entityLore.catchUp(owned({ name: 'Hollis' }))).ok).toBe(true);
        expect((await api.entityLore.catchUp(owned({ name: 'Brannoc' }))).ok).toBe(true);
        expect(questionTexts()).toEqual([GROUP_QUESTION]);
        expect(asked()).toEqual([['lock', 'Tamsin', true], ['catchUp', 'Hollis'], ['catchUp', 'Brannoc']]);
    });

    it("are refused, before anything is asked, for a row with no such button and while Entity-Lore cannot run; Entity-Lore's own reason is entitylore-blocked", async () => {
        const { api, log } = await readyApi();
        for (const [call, name] of [['writeNow', 'Cass'], ['writeNow', 'Orla'], ['catchUp', 'Tamsin'], ['catchUp', 'Ysolt'], ['writeNow', 'Marrow']]) {
            expect(await api.entityLore[call](owned({ name })), `${call} ${name}`).toEqual({ ok: false, reason: 'entitylore-blocked' });
        }
        host.runProblem = 'Use Entity-Lore is off.';
        expect(await api.entityLore.writeNow(owned({ name: 'Tamsin' }))).toEqual({ ok: false, reason: 'entitylore-blocked' });
        expect(log.warn).toHaveBeenLastCalledWith("VectFox public API: Lore Organizer's writeNow of Tamsin answers entitylore-blocked: Use Entity-Lore is off.");
        expect(questionTexts()).toEqual([]);

        host.runProblem = null;
        host.catchUpAnswer = { problem: 'No event names Hollis since their entry was last written.' };
        expect(await api.entityLore.catchUp(owned({ name: 'Hollis' }))).toEqual({ ok: false, reason: 'entitylore-blocked' });
        expect(log.warn).toHaveBeenLastCalledWith("VectFox public API: Lore Organizer's catchUp of Hollis answers entitylore-blocked: No event names Hollis since their entry was last written.");
    });

    it('answer write-failed for a run that wrote nothing or could not save the book, the console saying why', async () => {
        const { api, log } = await readyApi();
        host.writeAnswer = { problem: null, outcome: null };
        expect(await api.entityLore.writeNow(owned({ name: 'Tamsin' }))).toEqual({ ok: false, reason: 'write-failed' });
        host.writeAnswer = { problem: null, outcome: { ...host.outcome, written: 0, isClean: false, bookProblem: 'The lorebook could not be saved: disk full' } };
        expect(await api.entityLore.writeNow(owned({ name: 'Tamsin' }))).toEqual({ ok: false, reason: 'write-failed' });
        expect(log.warn).toHaveBeenLastCalledWith("VectFox public API: Lore Organizer's writeNow of Tamsin answers write-failed: The lorebook could not be saved: disk full");
    });

    it("refuse a Write now whose entry changed while its question waited, and let a Catch up through on an entry edited while the group's question waited", async () => {
        const { api } = await readyApi();
        host.answer = null;
        const write = api.entityLore.writeNow(owned({ name: 'Hollis' }));
        await settle();
        host.reading.states[1] = { ...host.reading.states[1], state: 'edited_by_user' };
        host.questions[0].answer(true);
        expect(await write).toEqual({ ok: false, reason: 'entitylore-blocked' });
        expect(asked()).toEqual([]);

        host.reading = harborCharacters();
        const catchUp = api.entityLore.catchUp(owned({ name: 'Hollis' }));
        await settle();
        expect(questionTexts()[1]).toBe(GROUP_QUESTION);
        host.reading.states[1] = { ...host.reading.states[1], state: 'edited_by_user' };
        host.questions[1].answer(true);
        expect((await catchUp).ok).toBe(true);
        expect(asked()).toEqual([['catchUp', 'Hollis']]);
    });
});

describe('Run now (§4.2, D6)', () => {
    it("asks Run now's own question every time, after Allow too, under a line naming who asks, opening on Cancel, and answers the run's counts", async () => {
        const { api } = await readyApi();
        expect(await api.entityLore.lock(owned({ name: 'Tamsin', isLocked: true }))).toEqual({ ok: true });
        host.outcome = { text: '2 entries written', isClean: true, written: 2, caughtUp: 0, rewritten: 0, failed: 0, bookProblem: null };
        expect(await api.entityLore.runNow(owned({}))).toEqual({ ok: true, written: 2, caughtUp: 0, rewritten: 0, failed: 0 });
        host.answer = false;
        expect(await api.entityLore.runNow(owned({}))).toEqual({ ok: false, reason: 'declined' });

        expect(host.questions.map(question => question.text)).toEqual([
            [GROUP_QUESTION, 'It can change them until you reload SillyTavern.', 'Allow lets it. Deny refuses this change and the next ones.'],
            ['Lore Organizer wants Entity-Lore to run now.', 'Write lorebook entries for 2 characters?', "They go into the chat's lorebook."],
            ['Lore Organizer wants Entity-Lore to run now.', 'Write lorebook entries for 2 characters?', "They go into the chat's lorebook."],
        ]);
        expect(host.questions[1].options).toMatchObject({ okButton: 'Write', cancelButton: 'Cancel', isCostly: true });
        expect(asked()).toEqual([['lock', 'Tamsin', true], ['runNow']]);
    });

    it('answers zeros with nothing due, and entitylore-blocked while Entity-Lore cannot run or a run writes, each asking nothing', async () => {
        const { api } = await readyApi();
        host.isNothingDue = true;
        expect(await api.entityLore.runNow(owned({}))).toEqual({ ok: true, written: 0, caughtUp: 0, rewritten: 0, failed: 0 });
        host.isNothingDue = false;
        host.runProblem = 'Turn on StoryArc mode first. Entity-Lore counts characters in its events.';
        expect(await api.entityLore.runNow(owned({}))).toEqual({ ok: false, reason: 'entitylore-blocked' });
        host.runProblem = null;
        host.isWriting = true;
        expect(await api.entityLore.runNow(owned({}))).toEqual({ ok: false, reason: 'entitylore-blocked' });
        delete host.chatMetadata.integrity;
        expect(await api.entityLore.runNow(owned({}))).toEqual({ ok: false, reason: 'no-chat' });
        expect(questionTexts()).toEqual([]);
    });

    it('is refused once its question is answered: no-chat for another chat open, entitylore-blocked for a run started meanwhile', async () => {
        const { api } = await readyApi();
        host.answer = null;
        const moved = api.entityLore.runNow(owned({}));
        await settle();
        host.chatMetadata.integrity = 'another-uuid';
        host.questions[0].answer(true);
        expect(await moved).toEqual({ ok: false, reason: 'no-chat' });

        host.chatMetadata.integrity = UUID;
        const started = api.entityLore.runNow(owned({}));
        await settle();
        host.isWriting = true;
        host.questions[1].answer(true);
        expect(await started).toEqual({ ok: false, reason: 'entitylore-blocked' });
        expect(asked()).toEqual([]);
    });
});

describe('Suppress all warnings, and the event (§2.3, §6)', () => {
    it("skips Run now's question and Write now's, every write going through with no question", async () => {
        const { api } = await readyApi({ public_api_write_questions_suppressed: true });
        expect((await api.entityLore.runNow(owned({}))).ok).toBe(true);
        expect((await api.entityLore.writeNow(owned({ name: 'Tamsin' }))).ok).toBe(true);
        expect((await api.entityLore.writeNow(owned({ name: 'Brannoc' }))).ok).toBe(true);
        expect((await api.entityLore.lock(owned({ name: 'Tamsin', isLocked: true }))).ok).toBe(true);
        expect(questionTexts()).toEqual([]);
        expect(asked()).toEqual([['runNow'], ['writeNow', 'Tamsin'], ['writeNow', 'Brannoc'], ['lock', 'Tamsin', true]]);
    });

    it("sends vectfox_entitylore_changed with the chat's UUID, frozen, and null with no chat", async () => {
        const { api, publicApi } = await readyApi();
        const heard = [];
        api.on('vectfox_entitylore_changed', payload => heard.push(payload));
        publicApi.announceEntityLoreChanged(UUID);
        publicApi.announceEntityLoreChanged(null);
        await settle();
        expect(heard).toEqual([{ chatId: UUID }, { chatId: null }]);
        expect(heard.every(payload => Object.isFrozen(payload))).toBe(true);
    });
});
