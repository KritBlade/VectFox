/**
 * The `entityLore` group of the `VectFox` object (§3.2 and §4.2 of InternalProject/Vectfox/plans/executed/public-api-writes.md):
 * the open chat's characters as the Entity-Lore card reads them, and the writes of the `entitylore` group, on the open
 * chat alone (D7), each through the function the card's button calls: Lock, Allow again, Write now, Catch up and Run
 * now. A write on a character takes it only in a state whose row offers its button (entityLoreRowActions), so it does
 * what the card would, and answers `entitylore-blocked` with Entity-Lore's own reason in the console when Entity-Lore
 * cannot do it now. Write now, Catch up and Run now answer once their run ends, with what it wrote. Run now and Write now
 * ask their own question every time (D6), as what each costs on LoreBase's model grows with what it reads: Run now's
 * names how many entries it writes, Write now's the character and how many events the entry is written from, and that
 * it writes over the entry when the user edited it. Catch up, which reads only the events since the entry's last write,
 * Lock and Allow again ask the group's question, Catch up on an entry the user edited too. A question waits as long as
 * the user does, so a write answers `no-chat` when another chat opened meanwhile.
 */
import { log } from '../../sillytavern/log.js';
import { getChatUUID } from '../../shared/collection-ids.js';
import {
    ENTITY_LORE_ACTION, ENTITY_STATE, allowEntityLoreAgain, catchUpEntityLoreEntryNow, entityLoreBlocker, entityLoreProblem,
    entityLoreRowActions, isEntityLoreWriting, isSameName, lockEntityLoreCharacter, readEntityLoreCharacters, runEntityLoreNow,
    writeEntityLoreEntryNow, writeNowQuestion,
} from '../entity-lore/index.js';
import {
    PUBLIC_API_REASONS, PUBLIC_ENTITY_STATES, entityLoreCharactersAnswer, entityLoreRunAnswer, refusal, requestObjectOf, writtenAnswer,
} from './public-api-core.js';
import { entityLoreQuestionOf, writeOwnerOf } from './public-api-questions-core.js';

/** The group of writes Entity-Lore's calls ask under (PUBLIC_WRITE_GROUPS). */
const ENTITYLORE_WRITE_GROUP = 'entitylore';

/** What the console says of a run under way, which refuses every write until it ends. */
const RUN_UNDER_WAY = 'an Entity-Lore run is writing; the progress panel shows it, so call again once it ends';

/** The buttons of a row each write on a character presses, the first its row offers. */
const LOCK_ACTIONS = Object.freeze([ENTITY_LORE_ACTION.lock, ENTITY_LORE_ACTION.unlock]);
const ALLOW_AGAIN_ACTIONS = Object.freeze([ENTITY_LORE_ACTION.allowAgain]);
const WRITE_NOW_ACTIONS = Object.freeze([ENTITY_LORE_ACTION.write, ENTITY_LORE_ACTION.rewrite, ENTITY_LORE_ACTION.rewriteAnyway]);
const CATCH_UP_ACTIONS = Object.freeze([ENTITY_LORE_ACTION.catchUp, ENTITY_LORE_ACTION.catchUpAnyway]);

/** What each button Write now presses wants, as its question names it after "wants Entity-Lore to", and the question's yes. */
const WRITE_NOW_ASKS = Object.freeze({
    [ENTITY_LORE_ACTION.write]: Object.freeze({ wants: 'write an entry', okButton: 'Write' }),
    [ENTITY_LORE_ACTION.rewrite]: Object.freeze({ wants: 'rewrite an entry', okButton: 'Rewrite' }),
    [ENTITY_LORE_ACTION.rewriteAnyway]: Object.freeze({ wants: 'rewrite an entry you edited', okButton: 'Rewrite' }),
});

/** A run's answer when it had nothing to write. */
const NOTHING_WRITTEN = Object.freeze({ written: 0, caughtUp: 0, rewritten: 0, failed: 0 });

/**
 * A character's name a call names.
 * @param {unknown} name
 * @param {string} call
 * @returns {string}
 * @throws {TypeError}
 */
function characterNameOf(name, call) {
    if (typeof name !== 'string' || !name.trim() || /[\r\n]/.test(name)) {
        throw new TypeError(`${call}: name must be a character's name on one line, as listCharacters gives it`);
    }
    return name;
}

/**
 * A character's entry, by its book and uid: Entity-Lore's own, while its book holds it, or the entry of another book
 * the name check linked the character to, or whose title or keys hold its name; null with none.
 * @param {string} bookName - The chat's own book
 * @param {object} row - A character from readEntityLoreCharacters
 * @returns {{bookName: string, uid: number}|null}
 */
function entryOf(bookName, row) {
    if (row.lorebookEntry) return { bookName: row.lorebookEntry.bookName, uid: Number(row.lorebookEntry.uid) };
    if (row.uid === undefined || row.state === ENTITY_STATE.deletedByUser) return null;
    return { bookName, uid: Number(row.uid) };
}

/**
 * The `entityLore` group, answering from VectFox's settings once VectFox is ready, each write after the user's answer.
 * @param {object} parts
 * @param {() => boolean} parts.isReady
 * @param {() => object} parts.readSettings - VectFox settings, the store itself
 * @param {{mayWrite: (owner: string, groupId: string) => Promise<boolean>,
 *   mayRunAfterAsking: (owner: string, groupId: string, question: object) => Promise<boolean>}} parts.writeQuestions
 * @returns {{listCharacters: Function, lock: Function, allowAgain: Function, writeNow: Function, catchUp: Function,
 *   runNow: Function}}
 */
export function createEntityLoreGroup({ isReady, readSettings, writeQuestions }) {
    /**
     * Entity-Lore's refusal of a call: `entitylore-blocked`, its reason said in the console.
     * @param {string} what - The call, as the console names it
     * @param {string} reason
     * @returns {Readonly<object>}
     */
    function blockedBy(what, reason) {
        log.warn(`VectFox public API: ${what} answers entitylore-blocked: ${reason}`);
        return refusal(PUBLIC_API_REASONS.entityLoreBlocked);
    }

    /**
     * `entityLore.listCharacters()`: the open chat's characters as the Entity-Lore card reads them, each with its names,
     * how many events name it, its state, whether it is locked and its entry; and the chat's own book. Reads the chat's
     * stored events each time, as the card does as it opens.
     * @returns {Promise<Readonly<object>>} `{ ok: true, chatId, bookName, isBookMade, characters }`, or a refusal with
     *   `not-ready`, `no-chat`, `entitylore-blocked` or `read-failed`
     */
    async function listCharacters() {
        if (!isReady()) return refusal(PUBLIC_API_REASONS.notReady);
        const chatId = getChatUUID();
        if (!chatId) return refusal(PUBLIC_API_REASONS.noChat);
        const settings = readSettings();
        const blocker = entityLoreBlocker(settings);
        if (blocker) return blockedBy('listCharacters', blocker.fix);
        try {
            const reading = await readEntityLoreCharacters(settings);
            if (reading.problem) return blockedBy('listCharacters', reading.problem);
            if (getChatUUID() !== chatId) return refusal(PUBLIC_API_REASONS.noChat);
            return entityLoreCharactersAnswer({
                chatId,
                bookName: reading.bookName,
                isBookMade: reading.isBookMade,
                characters: reading.states.map(row => ({
                    name: row.name, otherNames: row.otherNames, eventCount: row.eventCount, state: row.state, entry: entryOf(reading.bookName, row),
                })),
            });
        } catch (error) {
            log.warn("VectFox public API: listCharacters could not read the open chat's characters, so it answers read-failed:", error);
            return refusal(PUBLIC_API_REASONS.readFailed);
        }
    }

    /**
     * The character a write names as the open chat's Entity-Lore reads it now, and the button of its row the write
     * presses; or the write's refusal: `entitylore-blocked` while a run writes, for a write that runs while
     * Entity-Lore cannot run (entityLoreProblem), when the chat's characters cannot be read, or for a row whose state
     * offers none of the write's buttons, the console saying which; `no-character` for a name no row has, in any case.
     * With the character, the chat's book as Write now's question names it.
     * @param {{what: string, name: string, actions: ReadonlyArray<string>, isRun: boolean}} write
     * @returns {Promise<{refused: Readonly<object>}|{row: object, action: string, bookName: string, isBookMade: boolean}>}
     */
    async function characterFor({ what, name, actions, isRun }) {
        if (isEntityLoreWriting()) return { refused: blockedBy(what, RUN_UNDER_WAY) };
        const settings = readSettings();
        const problem = isRun ? entityLoreProblem(settings) : null;
        if (problem) return { refused: blockedBy(what, problem) };
        const reading = await readEntityLoreCharacters(settings);
        if (reading.problem) return { refused: blockedBy(what, reading.problem) };
        const row = reading.states.find(each => isSameName(each.name, name));
        if (!row) return { refused: refusal(PUBLIC_API_REASONS.noCharacter) };
        const action = entityLoreRowActions(row).find(each => actions.includes(each));
        if (!action) return { refused: blockedBy(what, `${row.name} is '${PUBLIC_ENTITY_STATES[row.state]}', whose row offers no such button`) };
        return { row, action, bookName: reading.bookName, isBookMade: reading.isBookMade };
    }

    /**
     * One write on a character, of the `entitylore` group: refused before VectFox is ready, with no chat open, or by its
     * character as it stands (characterFor); then the user's answer, to the write's own question every time when it has
     * one (Write now's), else to the group's; then refused again by its character as it stands, with `no-chat` once
     * another chat is open, and as `entitylore-blocked` when the button its own question asked about is no longer the one
     * the row offers, as when the user edited the entry while it waited; then written. A throw answers `write-failed`.
     * @param {object} write
     * @param {string} write.owner
     * @param {string} write.what - The write, as the console names it
     * @param {string} write.name - The character it names
     * @param {ReadonlyArray<string>} write.actions - The buttons it presses, the first its character's row offers
     * @param {boolean} [write.isRun] - Whether it runs, which Entity-Lore refuses while it cannot run
     * @param {(target: {row: object, action: string, bookName: string, isBookMade: boolean}) => object} [write.questionOf] -
     *   The write's own question, asked every time, for the character as characterFor found it
     * @param {(target: {row: object, action: string}) => Promise<Readonly<object>>} write.run - Writes, and gives the answer
     * @returns {Promise<Readonly<object>>}
     */
    async function writeCharacter({ owner, what, name, actions, isRun = false, questionOf = null, run }) {
        if (!isReady()) return refusal(PUBLIC_API_REASONS.notReady);
        const chatId = getChatUUID();
        if (!chatId) return refusal(PUBLIC_API_REASONS.noChat);
        try {
            const before = await characterFor({ what, name, actions, isRun });
            if (before.refused) return before.refused;
            const question = questionOf ? questionOf(before) : null;
            const isAllowed = question
                ? await writeQuestions.mayRunAfterAsking(owner, ENTITYLORE_WRITE_GROUP, question)
                : await writeQuestions.mayWrite(owner, ENTITYLORE_WRITE_GROUP);
            if (!isAllowed) return refusal(PUBLIC_API_REASONS.declined);
            if (getChatUUID() !== chatId) return refusal(PUBLIC_API_REASONS.noChat);
            const after = await characterFor({ what, name, actions, isRun });
            if (after.refused) return after.refused;
            if (question && after.action !== before.action) {
                return blockedBy(what, `${after.row.name}'s entry changed while the question waited, so call again to be asked about writing it as it is now`);
            }
            return await run(after);
        } catch (error) {
            log.warn(`VectFox public API: ${what} did not get through, so it answers write-failed:`, error);
            return refusal(PUBLIC_API_REASONS.writeFailed);
        }
    }

    /**
     * A run's answer: `entitylore-blocked` for Entity-Lore's own reason it did not run; `write-failed` when it wrote
     * nothing as it could not read the chat or failed, or could not save the chat's book, the console saying why; else
     * what it wrote, caught up, rewrote and failed.
     * @param {string} what - The call, as the console names it
     * @param {{problem: string|null, outcome?: object|null}} ran - As runEntityLoreNow, writeEntityLoreEntryNow and
     *   catchUpEntityLoreEntryNow answer
     * @returns {Readonly<object>}
     */
    function runAnswerOf(what, { problem, outcome = null }) {
        if (problem) return blockedBy(what, problem);
        if (!outcome || outcome.bookProblem) {
            log.warn(`VectFox public API: ${what} answers write-failed: ${outcome?.bookProblem ?? 'its run wrote nothing, and the console says why'}`);
            return refusal(PUBLIC_API_REASONS.writeFailed);
        }
        log.lifecycle(`VectFox public API: ${what}: ${outcome.text}`);
        return entityLoreRunAnswer(outcome);
    }

    /**
     * `entityLore.lock()`: locks a character, so Entity-Lore leaves its entry as it is, or unlocks it, after the group's
     * answer, as its row's Lock does.
     * @param {{owner: string, name: string, isLocked: boolean}} request
     * @returns {Promise<Readonly<object>>} `{ ok: true }`, or a refusal (writeCharacter)
     * @throws {TypeError} When the request cannot be right, as a rejection
     */
    async function lock(request) {
        const call = 'VectFox.entityLore.lock()';
        const { owner, name, isLocked } = requestObjectOf(request, call, '{ owner, name, isLocked }');
        writeOwnerOf(owner, call);
        characterNameOf(name, call);
        if (typeof isLocked !== 'boolean') throw new TypeError(`${call}: isLocked must be true to lock or false to unlock`);
        const what = `${owner}'s lock of ${name}`;
        return writeCharacter({
            owner, what, name, actions: LOCK_ACTIONS,
            run: async ({ row }) => {
                const { problem } = await lockEntityLoreCharacter(row, isLocked);
                if (problem) return blockedBy(what, problem);
                log.lifecycle(`VectFox public API: ${owner} ${isLocked ? 'locked' : 'unlocked'} ${row.name} in Entity-Lore`);
                return writtenAnswer();
            },
        });
    }

    /**
     * `entityLore.allowAgain()`: forgets what Entity-Lore's record says of a character's name, so it is counted as new,
     * after the group's answer, as its row's Allow again does.
     * @param {{owner: string, name: string}} request
     * @returns {Promise<Readonly<object>>} `{ ok: true }`, or a refusal (writeCharacter)
     * @throws {TypeError} When the request cannot be right, as a rejection
     */
    async function allowAgain(request) {
        const call = 'VectFox.entityLore.allowAgain()';
        const { owner, name } = requestObjectOf(request, call, '{ owner, name }');
        writeOwnerOf(owner, call);
        characterNameOf(name, call);
        const what = `${owner}'s allowAgain of ${name}`;
        return writeCharacter({
            owner, what, name, actions: ALLOW_AGAIN_ACTIONS,
            run: async ({ row }) => {
                const { problem } = await allowEntityLoreAgain(row.name);
                if (problem) return blockedBy(what, problem);
                log.lifecycle(`VectFox public API: ${owner} allowed ${row.name} again in Entity-Lore`);
                return writtenAnswer();
            },
        });
    }

    /**
     * `entityLore.writeNow()`: writes a due character's first entry, or rewrites a written one from every event naming
     * the character, as its row's Write now, Rewrite now and Rewrite anyway do, after its own question every time (D6),
     * which names the character, how many events the entry is written from, the requests it makes and, for an entry the
     * user edited, that it writes over it; a Deny of the `entitylore` group answers `declined` with no question. It
     * answers once the run ends.
     * @param {{owner: string, name: string}} request
     * @returns {Promise<Readonly<object>>} `{ ok: true, written, caughtUp, rewritten, failed }`, or a refusal
     *   (writeCharacter, runAnswerOf)
     * @throws {TypeError} When the request cannot be right, as a rejection
     */
    async function writeNow(request) {
        const call = 'VectFox.entityLore.writeNow()';
        const { owner, name } = requestObjectOf(request, call, '{ owner, name }');
        writeOwnerOf(owner, call);
        characterNameOf(name, call);
        const what = `${owner}'s writeNow of ${name}`;
        return writeCharacter({
            owner, what, name, actions: WRITE_NOW_ACTIONS, isRun: true,
            questionOf: ({ row, action, bookName, isBookMade }) => entityLoreQuestionOf(owner, {
                wants: WRITE_NOW_ASKS[action].wants,
                lines: writeNowQuestion({
                    name: row.name, eventCount: row.eventCount, isRewrite: action !== ENTITY_LORE_ACTION.write,
                    isEdited: action === ENTITY_LORE_ACTION.rewriteAnyway, bookName, isBookMade,
                }),
                okButton: WRITE_NOW_ASKS[action].okButton,
                isDestructive: action === ENTITY_LORE_ACTION.rewriteAnyway,
            }),
            run: async ({ row }) => runAnswerOf(what, await writeEntityLoreEntryNow(row.name)),
        });
    }

    /**
     * `entityLore.catchUp()`: catches a written entry up from the events since its last write, as its row's Catch up now
     * and Catch up anyway do, after the group's answer, an entry the user edited too (D6). With no event since, it
     * answers `entitylore-blocked` and asks the model nothing. It answers once the run ends.
     * @param {{owner: string, name: string}} request
     * @returns {Promise<Readonly<object>>} `{ ok: true, written, caughtUp, rewritten, failed }`, or a refusal
     *   (writeCharacter, runAnswerOf)
     * @throws {TypeError} When the request cannot be right, as a rejection
     */
    async function catchUp(request) {
        const call = 'VectFox.entityLore.catchUp()';
        const { owner, name } = requestObjectOf(request, call, '{ owner, name }');
        writeOwnerOf(owner, call);
        characterNameOf(name, call);
        const what = `${owner}'s catchUp of ${name}`;
        return writeCharacter({
            owner, what, name, actions: CATCH_UP_ACTIONS, isRun: true,
            run: async ({ row }) => runAnswerOf(what, await catchUpEntityLoreEntryNow(row.name)),
        });
    }

    /**
     * `entityLore.runNow()`: writes every entry due, new, to catch up or to rewrite, as the card's Run now does, after
     * Run now's own question every time, naming who asks; a Deny of the `entitylore` group answers `declined` with no
     * question. With nothing due it asks nothing and answers zeros. It answers once the run ends.
     * @param {{owner: string}} request
     * @returns {Promise<Readonly<object>>} `{ ok: true, written, caughtUp, rewritten, failed }`, or a refusal with
     *   `not-ready`, `no-chat`, `entitylore-blocked`, `declined` or `write-failed`
     * @throws {TypeError} When the request cannot be right, as a rejection
     */
    async function runNow(request) {
        const call = 'VectFox.entityLore.runNow()';
        const { owner } = requestObjectOf(request, call, '{ owner }');
        writeOwnerOf(owner, call);
        if (!isReady()) return refusal(PUBLIC_API_REASONS.notReady);
        const chatId = getChatUUID();
        if (!chatId) return refusal(PUBLIC_API_REASONS.noChat);
        const what = `${owner}'s runNow`;
        if (isEntityLoreWriting()) return blockedBy(what, RUN_UNDER_WAY);
        try {
            let refusedOnAnswer = null;
            const ran = await runEntityLoreNow({
                askToRun: async (lines, { okButton }) => {
                    const question = entityLoreQuestionOf(owner, { wants: 'run now', lines, okButton });
                    if (!await writeQuestions.mayRunAfterAsking(owner, ENTITYLORE_WRITE_GROUP, question)) refusedOnAnswer = refusal(PUBLIC_API_REASONS.declined);
                    else if (getChatUUID() !== chatId) refusedOnAnswer = refusal(PUBLIC_API_REASONS.noChat);
                    else if (isEntityLoreWriting()) refusedOnAnswer = blockedBy(what, RUN_UNDER_WAY);
                    return !refusedOnAnswer;
                },
            });
            if (refusedOnAnswer) return refusedOnAnswer;
            if (ran.isNothingDue) return entityLoreRunAnswer(NOTHING_WRITTEN);
            return runAnswerOf(what, ran);
        } catch (error) {
            log.warn(`VectFox public API: ${what} did not get through, so it answers write-failed:`, error);
            return refusal(PUBLIC_API_REASONS.writeFailed);
        }
    }

    return { listCharacters, lock, allowAgain, writeNow, catchUp, runNow };
}
