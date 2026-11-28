/**
 * The question another extension's write waits on (src/features/public-api/public-api-questions-core.js, §2 of
 * InternalProject/Vectfox/plans/public-api-writes.md): one question per extension and group for the page load; Deny,
 * or a question closed, answering no with no question after; a call that asks every time asking after Allow too, and
 * declined with no question after Deny; questions opened one at a time, in the order the writes came; Suppress all
 * warnings skipping every question and keeping no answer, a Deny given before it still holding; a group added to the
 * table asked and suppressed with no other change; LoreBase's group asked apart from EventBase's; the PublicAPI page's
 * list of the page load's answers, a Deny at once from its switch, and the group's question asked again in its turn
 * (§2.2); and the lines each question shows: a delete of events, a delete of a LoreBase selection in the selection
 * delete's own words, and LoreBase's writing of what selected entries lack, which opens on Cancel as it costs model
 * calls.
 */

import { describe, expect, it } from 'vitest';
import {
    PUBLIC_WRITE_GROUPS, createWriteQuestions, deleteEventsQuestionOf, deleteSelectionQuestionOf, entityLoreQuestionOf, groupQuestionOf,
    writeMissingQuestionOf, writeOwnerOf,
} from '../src/features/public-api/public-api-questions-core.js';
import { deleteSelectionLines } from '../src/features/lorebase/lorebase-selection-markup.js';

/** A line as the dialog shows it: its fixed words and its value. */
const lineText = line => (line.parts
    ? line.parts.map(part => part.text ?? part.name).join('')
    : [line.text, line.name].filter(Boolean).join(' '));

/**
 * The user, as the questions see them: each question kept with its lines, answered at once with `answer`, or held
 * open until the test answers it when `answer` is null.
 */
function userAnswering(answer) {
    const user = { asked: [], answer };
    user.askUser = question => new Promise((resolve) => {
        user.asked.push({ ...question, text: question.lines.map(lineText), answer: resolve });
        if (user.answer !== null) resolve(user.answer);
    });
    return user;
}

/**
 * The questions over the table given, the user and Suppress all warnings as the test sets them, and the listener told
 * as each answer is kept.
 */
function questionsFor(user, { groups = PUBLIC_WRITE_GROUPS, suppressed = { isOn: false }, onAnswerChange } = {}) {
    return createWriteQuestions({ groups, askUser: user.askUser, isSuppressed: () => suppressed.isOn, onAnswerChange });
}

/** Let every question that can open do so. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

const DELETE_QUESTION = deleteEventsQuestionOf('Lore Organizer', { collectionName: 'Harbor events', summaries: ['Mara finds a key'] });

describe('the group question', () => {
    it('asks once for an extension and group: Allow lets every later write of it through with no question', async () => {
        const user = userAnswering(true);
        const questions = questionsFor(user);

        expect(await questions.mayWrite('Lore Organizer', 'eventbase')).toBe(true);
        expect(await questions.mayWrite('Lore Organizer', 'eventbase')).toBe(true);

        expect(user.asked.map(question => question.text)).toEqual([[
            'Lore Organizer wants to change your EventBase events.',
            'It can change them until you reload SillyTavern.',
            'Allow lets it. Deny refuses this change and the next ones.',
        ]]);
    });

    it('answers no after Deny, with no question for that extension\'s later writes, while another extension is asked its own', async () => {
        const user = userAnswering(false);
        const questions = questionsFor(user);

        expect(await questions.mayWrite('Lore Organizer', 'eventbase')).toBe(false);
        expect(await questions.mayWrite('Lore Organizer', 'eventbase')).toBe(false);
        user.answer = true;
        expect(await questions.mayWrite('Tide Sorter', 'eventbase')).toBe(true);

        expect(user.asked.map(question => question.text[0])).toEqual([
            'Lore Organizer wants to change your EventBase events.',
            'Tide Sorter wants to change your EventBase events.',
        ]);
    });

    it('counts a question closed with no answer as Deny', async () => {
        const user = userAnswering(null);
        const questions = questionsFor(user);

        const asked = questions.mayWrite('Lore Organizer', 'eventbase');
        await settle();
        user.asked[0].answer(null);

        expect(await asked).toBe(false);
        expect(await questions.mayWrite('Lore Organizer', 'eventbase')).toBe(false);
        expect(user.asked).toHaveLength(1);
    });

    it('opens on Deny, with Allow and Deny as its buttons', () => {
        const { okButton, cancelButton, isDestructive, lines } = groupQuestionOf(PUBLIC_WRITE_GROUPS[0], 'Lore Organizer');

        expect({ okButton, cancelButton, isDestructive }).toEqual({ okButton: 'Allow', cancelButton: 'Deny', isDestructive: true });
        // The extension's name is a value, never part of a fixed sentence.
        expect(lines[0].parts[0]).toEqual({ name: 'Lore Organizer' });
    });
});

describe('a call that asks every time', () => {
    it('asks after Allow too, each answer for that call only', async () => {
        const user = userAnswering(true);
        const questions = questionsFor(user);
        await questions.mayWrite('Lore Organizer', 'eventbase');

        expect(await questions.mayRunAfterAsking('Lore Organizer', 'eventbase', DELETE_QUESTION)).toBe(true);
        user.answer = false;
        expect(await questions.mayRunAfterAsking('Lore Organizer', 'eventbase', DELETE_QUESTION)).toBe(false);
        user.answer = true;
        expect(await questions.mayWrite('Lore Organizer', 'eventbase')).toBe(true);

        expect(user.asked.map(question => question.okButton)).toEqual(['Allow', 'Delete', 'Delete']);
    });

    it('asks its own question alone when the group has no answer yet, which answers nothing for the group', async () => {
        const user = userAnswering(true);
        const questions = questionsFor(user);

        expect(await questions.mayRunAfterAsking('Lore Organizer', 'eventbase', DELETE_QUESTION)).toBe(true);
        expect(await questions.mayWrite('Lore Organizer', 'eventbase')).toBe(true);

        expect(user.asked.map(question => question.okButton)).toEqual(['Delete', 'Allow']);
    });

    it('answers no with no question after a Deny of its group', async () => {
        const user = userAnswering(false);
        const questions = questionsFor(user);
        await questions.mayWrite('Lore Organizer', 'eventbase');

        expect(await questions.mayRunAfterAsking('Lore Organizer', 'eventbase', DELETE_QUESTION)).toBe(false);
        expect(user.asked).toHaveLength(1);
    });
});

describe('the queue', () => {
    it('opens one question at a time, in the order the writes came, and a write waiting behind its own question goes with that answer', async () => {
        const user = userAnswering(null);
        const questions = questionsFor(user);

        const organizerFirst = questions.mayWrite('Lore Organizer', 'eventbase');
        const sorter = questions.mayWrite('Tide Sorter', 'eventbase');
        const organizerAgain = questions.mayWrite('Lore Organizer', 'eventbase');
        const organizerDelete = questions.mayRunAfterAsking('Lore Organizer', 'eventbase', DELETE_QUESTION);
        await settle();
        expect(user.asked.map(question => question.text[0])).toEqual(['Lore Organizer wants to change your EventBase events.']);

        user.asked[0].answer(true);
        expect(await organizerFirst).toBe(true);
        await settle();
        expect(user.asked.map(question => question.text[0])).toEqual([
            'Lore Organizer wants to change your EventBase events.',
            'Tide Sorter wants to change your EventBase events.',
        ]);

        user.asked[1].answer(false);
        expect(await sorter).toBe(false);
        expect(await organizerAgain).toBe(true);
        await settle();
        expect(user.asked).toHaveLength(3);
        expect(user.asked[2].okButton).toBe('Delete');
        user.asked[2].answer(true);
        expect(await organizerDelete).toBe(true);
    });

    it('lets a write that already has its answer go at once, past a question open for another extension', async () => {
        const user = userAnswering(true);
        const questions = questionsFor(user);
        await questions.mayWrite('Lore Organizer', 'eventbase');
        user.answer = null;

        const sorter = questions.mayWrite('Tide Sorter', 'eventbase');
        await settle();
        expect(await questions.mayWrite('Lore Organizer', 'eventbase')).toBe(true);

        user.asked[1].answer(true);
        expect(await sorter).toBe(true);
    });
});

describe('Suppress all warnings', () => {
    it('lets every write through with no question, deletes included, and keeps no answer', async () => {
        const user = userAnswering(false);
        const suppressed = { isOn: true };
        const questions = questionsFor(user, { suppressed });

        expect(await questions.mayWrite('Lore Organizer', 'eventbase')).toBe(true);
        expect(await questions.mayRunAfterAsking('Lore Organizer', 'eventbase', DELETE_QUESTION)).toBe(true);
        expect(user.asked).toHaveLength(0);

        suppressed.isOn = false;
        expect(await questions.mayWrite('Lore Organizer', 'eventbase')).toBe(false);
        expect(user.asked).toHaveLength(1);
    });

    it('keeps a Deny given before it was turned on', async () => {
        const user = userAnswering(false);
        const suppressed = { isOn: false };
        const questions = questionsFor(user, { suppressed });
        await questions.mayWrite('Lore Organizer', 'eventbase');

        suppressed.isOn = true;
        expect(await questions.mayWrite('Lore Organizer', 'eventbase')).toBe(false);
        expect(await questions.mayRunAfterAsking('Lore Organizer', 'eventbase', DELETE_QUESTION)).toBe(false);
        expect(user.asked).toHaveLength(1);
    });

    it('skips a question waiting in the queue once turned on', async () => {
        const user = userAnswering(null);
        const suppressed = { isOn: false };
        const questions = questionsFor(user, { suppressed });

        const organizer = questions.mayWrite('Lore Organizer', 'eventbase');
        const sorter = questions.mayWrite('Tide Sorter', 'eventbase');
        await settle();
        suppressed.isOn = true;
        user.asked[0].answer(true);

        expect(await organizer).toBe(true);
        expect(await sorter).toBe(true);
        expect(user.asked).toHaveLength(1);
    });
});

describe('a group added to the table', () => {
    const groups = [...PUBLIC_WRITE_GROUPS, { id: 'storyarc', changes: 'your StoryArc links and names' }];

    it('asks its own question, apart from the other groups\' answers, and Suppress all warnings skips it, with no other change', async () => {
        const user = userAnswering(true);
        const suppressed = { isOn: false };
        const questions = questionsFor(user, { groups, suppressed });
        await questions.mayWrite('Lore Organizer', 'eventbase');

        expect(await questions.mayWrite('Lore Organizer', 'storyarc')).toBe(true);
        expect(user.asked.map(question => question.text[0])).toEqual([
            'Lore Organizer wants to change your EventBase events.',
            'Lore Organizer wants to change your StoryArc links and names.',
        ]);

        suppressed.isOn = true;
        expect(await questions.mayWrite('Tide Sorter', 'storyarc')).toBe(true);
        expect(user.asked).toHaveLength(2);
    });

    it('is the only way a group is asked: one the table does not hold is a bug in VectFox', () => {
        const questions = questionsFor(userAnswering(true));
        expect(() => questions.mayWrite('Lore Organizer', 'storyarc')).toThrow("'storyarc' is not a group of writes");
    });
});

describe("LoreBase's group", () => {
    it("asks its own question, apart from EventBase's: an Allow of one lets no write of the other through", async () => {
        const user = userAnswering(true);
        const questions = questionsFor(user);
        await questions.mayWrite('Lore Organizer', 'eventbase');
        user.answer = false;

        expect(await questions.mayWrite('Lore Organizer', 'lorebase')).toBe(false);
        expect(await questions.mayWrite('Lore Organizer', 'eventbase')).toBe(true);
        expect(user.asked.map(question => question.text[0])).toEqual([
            'Lore Organizer wants to change your EventBase events.',
            'Lore Organizer wants to change your LoreBase selections, pins, locks and keys.',
        ]);
        expect(PUBLIC_WRITE_GROUPS.map(group => group.id)).toEqual(['lorebase', 'entitylore', 'eventbase']);
    });
});

describe("Entity-Lore's group", () => {
    it("asks its own question, apart from LoreBase's and EventBase's, naming Entity-Lore's characters and their entries", async () => {
        const user = userAnswering(true);
        const questions = questionsFor(user);
        await questions.mayWrite('Lore Organizer', 'lorebase');
        user.answer = false;

        expect(await questions.mayWrite('Lore Organizer', 'entitylore')).toBe(false);
        expect(await questions.mayWrite('Lore Organizer', 'lorebase')).toBe(true);
        expect(user.asked.map(question => question.text[0])).toEqual([
            'Lore Organizer wants to change your LoreBase selections, pins, locks and keys.',
            'Lore Organizer wants to change your Entity-Lore characters and their entries.',
        ]);
    });
});

describe("a question Entity-Lore asks, asked for another extension", () => {
    const RUN_NOW_LINES = [{ text: 'Write lorebook entries for 2 characters?' }, { text: "They go into this chat's lorebook." }];

    it("names the extension and what it wants Entity-Lore to do, then Entity-Lore's own lines and action, opening on Cancel as it costs", () => {
        const question = entityLoreQuestionOf('Lore Organizer', { wants: 'run now', lines: RUN_NOW_LINES, okButton: 'Write' });

        expect(question.lines.map(lineText)).toEqual([
            'Lore Organizer wants Entity-Lore to run now.',
            'Write lorebook entries for 2 characters?',
            "They go into this chat's lorebook.",
        ]);
        expect(question).toMatchObject({ okButton: 'Write', cancelButton: 'Cancel', isCostly: true });
        expect(question.isDestructive).toBeUndefined();
    });

    it("opens as a destructive question for one that writes over the user's own text", () => {
        const question = entityLoreQuestionOf('Lore Organizer', { wants: 'rewrite an entry you edited', lines: [{ text: 'Rewrite this entry anyway?' }], okButton: 'Rewrite', isDestructive: true });

        expect(question.lines.map(lineText)).toEqual(['Lore Organizer wants Entity-Lore to rewrite an entry you edited.', 'Rewrite this entry anyway?']);
        expect(question).toMatchObject({ okButton: 'Rewrite', cancelButton: 'Cancel', isDestructive: true });
        expect(question.isCostly).toBeUndefined();
    });
});

describe("a LoreBase selection's delete question", () => {
    it("names the extension and the lorebook, then asks in the selection delete's own words, opening on Cancel", () => {
        const question = deleteSelectionQuestionOf('Lore Organizer', { bookName: 'Harbor Atlas', selectionLines: deleteSelectionLines('Night watch') });

        expect(question.lines.map(lineText)).toEqual([
            'Lore Organizer wants to delete a selection of the lorebook Harbor Atlas.',
            ...deleteSelectionLines('Night watch').map(lineText),
        ]);
        expect(question.lines.map(lineText)).toContain('Selection: Night watch');
        expect({ okButton: question.okButton, cancelButton: question.cancelButton, isDestructive: question.isDestructive })
            .toEqual({ okButton: 'Delete', cancelButton: 'Cancel', isDestructive: true });
    });
});

describe("LoreBase's writing question", () => {
    it('names the extension, the books, the calls to LoreBase\'s model and the entries the embedding model writes, opening on Cancel as it costs', () => {
        const question = writeMissingQuestionOf('Lore Organizer', {
            bookNames: ['Harbor Atlas', 'Tide Tables', 'Voyage Log', 'Keeper Notes', 'Fog Lore'], count: 12, missingKeyCount: 9, missingVectorCount: 12,
        });

        expect(question.lines.map(lineText)).toEqual([
            'Lore Organizer wants LoreBase to write what 12 selected entries lack.',
            'Lorebooks: Harbor Atlas; Tide Tables; Voyage Log; and 2 more',
            "Keys: 9 calls to LoreBase's model, one for each entry without keys, once.",
            "Vectors: 12 entries, from VectFox's embedding model.",
            'A progress panel shows the writing, and its Stop drops what is not yet sent.',
            'Write starts it. Cancel writes nothing.',
        ]);
        expect({ okButton: question.okButton, cancelButton: question.cancelButton, isCostly: question.isCostly })
            .toEqual({ okButton: 'Write', cancelButton: 'Cancel', isCostly: true });
    });

    it('counts one of each as one, names every book when there are 3 or fewer, and leaves out the vectors when none lacks them', () => {
        const question = writeMissingQuestionOf('Lore Organizer', { bookNames: ['Harbor Atlas'], count: 1, missingKeyCount: 1, missingVectorCount: 0 });
        expect(question.lines.map(lineText)).toEqual([
            'Lore Organizer wants LoreBase to write what 1 selected entry lacks.',
            'Lorebooks: Harbor Atlas',
            "Keys: 1 call to LoreBase's model, one for each entry without keys, once.",
            'A progress panel shows the writing, and its Stop drops what is not yet sent.',
            'Write starts it. Cancel writes nothing.',
        ]);
    });

    it("leaves out the keys when every entry has them, so a run of vectors alone names no call to LoreBase's model", () => {
        const question = writeMissingQuestionOf('Lore Organizer', { bookNames: ['Harbor Atlas', 'Tide Tables'], count: 4, missingKeyCount: 0, missingVectorCount: 4 });
        expect(question.lines.map(lineText)).toEqual([
            'Lore Organizer wants LoreBase to write what 4 selected entries lack.',
            'Lorebooks: Harbor Atlas; Tide Tables',
            "Vectors: 4 entries, from VectFox's embedding model.",
            'A progress panel shows the writing, and its Stop drops what is not yet sent.',
            'Write starts it. Cancel writes nothing.',
        ]);
    });
});

describe('the delete question', () => {
    it('names the extension, the collection, how many go and the first three by the start of their summaries', () => {
        const summaries = [
            'Mara finds a brass key under the pier, where the storm broke the old lamps and the tide left the nets',
            'Tobin keeps the key', '', 'The ferry runs again', 'The lighthouse goes dark',
        ];
        const question = deleteEventsQuestionOf('Lore Organizer', { collectionName: 'Harbor events', summaries });

        expect(question.lines.map(lineText)).toEqual([
            'Lore Organizer wants to delete 5 events.',
            'Collection: Harbor events',
            'Events: Mara finds a brass key under the pier, where the storm broke…; Tobin keeps the key; No summary; and 2 more',
            'Lost: their text and vectors. It cannot be undone.',
            'Delete removes them. Cancel keeps them.',
        ]);
        expect({ okButton: question.okButton, cancelButton: question.cancelButton, isDestructive: question.isDestructive })
            .toEqual({ okButton: 'Delete', cancelButton: 'Cancel', isDestructive: true });
    });

    it('counts one event as one, with nothing more', () => {
        const question = deleteEventsQuestionOf('Lore Organizer', { collectionName: 'Harbor events', summaries: ['Tobin keeps the key'] });
        expect(question.lines.slice(0, 3).map(lineText)).toEqual([
            'Lore Organizer wants to delete 1 event.', 'Collection: Harbor events', 'Events: Tobin keeps the key',
        ]);
    });
});

describe('the owner a write names', () => {
    it('is the extension\'s name, and a write that names none is a bug in the calling code', () => {
        expect(writeOwnerOf('Lore Organizer', 'VectFox.eventBase.updateEvent()')).toBe('Lore Organizer');
        for (const owner of [undefined, '', '   ', 7, {}]) {
            expect(() => writeOwnerOf(owner, 'VectFox.eventBase.updateEvent()'), String(owner)).toThrow(TypeError);
        }
    });
});

describe("the PublicAPI page's answers (§2.2)", () => {
    const EVENTBASE = { id: 'eventbase', label: 'EventBase', changes: 'your EventBase events' };
    const LOREBASE = { id: 'lorebase', label: 'LoreBase', changes: 'your LoreBase selections, pins, locks and keys' };
    const ENTITYLORE = { id: 'entitylore', label: 'Entity-Lore', changes: 'your Entity-Lore characters and their entries' };

    it('lists each extension that got an answer, in the order each first got one, its groups in the table\'s order, telling each answer kept', async () => {
        const user = userAnswering(true);
        let told = 0;
        const questions = questionsFor(user, { onAnswerChange: () => { told += 1; } });
        await questions.mayWrite('Lore Organizer', 'eventbase');
        user.answer = false;
        await questions.mayWrite('Lore Organizer', 'lorebase');
        user.answer = true;
        await questions.mayWrite('Tide Sorter', 'entitylore');
        await questions.mayRunAfterAsking('Quiet Helper', 'eventbase', DELETE_QUESTION);

        expect(questions.listAnswers()).toEqual([
            { owner: 'Lore Organizer', groups: [{ ...LOREBASE, isAllowed: false }, { ...EVENTBASE, isAllowed: true }] },
            { owner: 'Tide Sorter', groups: [{ ...ENTITYLORE, isAllowed: true }] },
        ]);
        expect(told).toBe(3);
        expect(PUBLIC_WRITE_GROUPS.map(group => group.label)).toEqual(['LoreBase', 'Entity-Lore', 'EventBase']);
    });

    it('denies a group at once with no question, so the extension\'s next write and delete answer no with no question', async () => {
        const user = userAnswering(true);
        let told = 0;
        const questions = questionsFor(user, { onAnswerChange: () => { told += 1; } });
        await questions.mayWrite('Lore Organizer', 'eventbase');

        questions.denyGroup('Lore Organizer', 'eventbase');

        expect(await questions.mayWrite('Lore Organizer', 'eventbase')).toBe(false);
        expect(await questions.mayRunAfterAsking('Lore Organizer', 'eventbase', DELETE_QUESTION)).toBe(false);
        expect(user.asked).toHaveLength(1);
        expect(questions.listAnswers()).toEqual([{ owner: 'Lore Organizer', groups: [{ ...EVENTBASE, isAllowed: false }] }]);
        expect(told).toBe(2);
    });

    it('asks the group\'s question again, keeping its answer as the first: Allow lets the next write through, Deny keeps it denied', async () => {
        const user = userAnswering(false);
        const questions = questionsFor(user);
        await questions.mayWrite('Lore Organizer', 'eventbase');

        user.answer = true;
        expect(await questions.askGroupQuestion('Lore Organizer', 'eventbase')).toBe(true);
        expect(await questions.mayWrite('Lore Organizer', 'eventbase')).toBe(true);
        expect(user.asked.map(question => question.text[0])).toEqual([
            'Lore Organizer wants to change your EventBase events.', 'Lore Organizer wants to change your EventBase events.',
        ]);
        expect(user.asked[1].okButton).toBe('Allow');

        questions.denyGroup('Lore Organizer', 'eventbase');
        user.answer = false;
        expect(await questions.askGroupQuestion('Lore Organizer', 'eventbase')).toBe(false);
        expect(await questions.mayWrite('Lore Organizer', 'eventbase')).toBe(false);
        expect(user.asked).toHaveLength(3);
        expect(questions.listAnswers()[0].groups[0].isAllowed).toBe(false);
    });

    it('asks nothing for a group already allowed, and with Suppress all warnings on allows a denied group with no question, the answer kept', async () => {
        const user = userAnswering(true);
        const suppressed = { isOn: false };
        const questions = questionsFor(user, { suppressed });
        await questions.mayWrite('Lore Organizer', 'eventbase');
        expect(await questions.askGroupQuestion('Lore Organizer', 'eventbase')).toBe(true);
        expect(user.asked).toHaveLength(1);

        questions.denyGroup('Lore Organizer', 'eventbase');
        suppressed.isOn = true;
        expect(await questions.askGroupQuestion('Lore Organizer', 'eventbase')).toBe(true);
        suppressed.isOn = false;
        expect(await questions.mayWrite('Lore Organizer', 'eventbase')).toBe(true);
        expect(user.asked).toHaveLength(1);
        expect(questions.listAnswers()[0].groups[0].isAllowed).toBe(true);
    });

    it('waits its turn behind a question already open, then asks', async () => {
        const user = userAnswering(false);
        const questions = questionsFor(user);
        await questions.mayWrite('Lore Organizer', 'eventbase');
        user.answer = null;

        const sorter = questions.mayWrite('Tide Sorter', 'eventbase');
        const again = questions.askGroupQuestion('Lore Organizer', 'eventbase');
        await settle();
        expect(user.asked.map(question => question.text[0])).toEqual([
            'Lore Organizer wants to change your EventBase events.', 'Tide Sorter wants to change your EventBase events.',
        ]);

        user.asked[1].answer(true);
        expect(await sorter).toBe(true);
        await settle();
        expect(user.asked).toHaveLength(3);
        user.asked[2].answer(true);
        expect(await again).toBe(true);
    });

    it('names only the groups of the table: another is a bug in VectFox', () => {
        const questions = questionsFor(userAnswering(true));
        expect(() => questions.denyGroup('Lore Organizer', 'storyarc')).toThrow("'storyarc' is not a group of writes");
        expect(() => questions.askGroupQuestion('Lore Organizer', 'storyarc')).toThrow("'storyarc' is not a group of writes");
    });
});
