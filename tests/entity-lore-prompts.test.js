/**
 * Tests for Entity-Lore's prompts and the reading of their answers (src/features/entity-lore/entity-lore-prompts.js,
 * plan §4.3, §4.4 and §5.2 of InternalProject/Vectfox/plans/entity-lore.md).
 *
 * Guards that:
 *   - the name check lists the entries already written and each candidate with its count and one event, and under it
 *     the names Allow again kept it apart from, and says what each answer means, names in the list that are one
 *     character answered as one, two kept apart never same_as each other; its second ask shows each title's keys on a
 *     line under it, the heading saying so, and keeps a job, a title or a role an entry is keyed by not_named,
 *   - its answers are read by the candidate's own name in any case, each once, a same_as only when it names an entry's
 *     title or another candidate the same answer calls named, or else, the candidate's own name too, the one title it
 *     equals bare of its tags and note, never a title of more than one entry, one naming a name the candidate is kept
 *     apart from as named, and a candidate with no answer read is left out,
 *   - the entry is asked for as a profile, not a summary, in five sections under their headings, its past as now known
 *     and its key events one turning point a line, never merged, from the events or the notes on them, in the story's
 *     language, and a rewrite also reads the entry as it stands, keeping its ties and picking its key events again; a
 *     catch-up reads the entry as it stands and only the events since it was last written, which it says,
 *   - a slice's notes are asked for with its place in the arc, in two lists, each its share of the arc's lines,
 *   - the entry and the notes say under the events who an everyday word in them means, and ask for that person's name,
 *   - an entry is read from its first heading, each heading alone on its line as the splitter reads it, and an answer
 *     with fewer than three headings or too short is not one; notes are read without their fences.
 *
 * Names are made up and match no story.
 */
import { describe, expect, it } from 'vitest';
import {
    NAME_CHECK_ANSWER, entryMessages, nameCheckMessages, notesMessages, readEntryAnswer, readNameCheck, readNotesAnswer,
} from '../src/features/entity-lore/entity-lore-prompts.js';
import { RECORD_STATE } from '../src/features/entity-lore/entity-lore-core.js';

const userText = messages => messages[1].content;

describe('the name check (§4.3)', () => {
    const candidates = [
        { name: 'Tamsin', eventCount: 112, eventLine: 'Day 3 | Tamsin crosses the\nsalt flats | cause: the well ran dry | result: she finds the old road' },
        { name: 'the ferryman', eventCount: 14, eventLine: 'Day 4 | the ferryman takes Tamsin over the river' },
        { name: 'Tamsin Vale', eventCount: 28, eventLine: 'Day 9 | Tamsin Vale signs the guild ledger' },
        { name: 'Hollis', eventCount: 1, eventLine: 'Day 2 | Hollis sells a map' },
    ];
    const check = { candidates, entryTitles: ['Captain Brannoc'] };

    it('lists the entries already written, then each name with its count and one event on one line, and says what each answer means', () => {
        const messages = nameCheckMessages(check);
        expect(messages[0]).toEqual({ role: 'system', content: expect.stringContaining('Return JSON only.') });
        const prompt = userText(messages);
        expect(prompt).toContain('Entries already written for this story, by title:\n- Captain Brannoc\n');
        expect(prompt).toContain('1. Tamsin: 112 events. One of them: Day 3 | Tamsin crosses the salt flats | cause: the well ran dry | result: she finds the old road\n');
        expect(prompt).toContain('4. Hollis: 1 event. One of them: Day 2 | Hollis sells a map\n');
        expect(prompt).toContain('- named: a personal name, a family name with a title (Lord Ashford, Captain Reyes, Mrs. Hale), or a nickname used as a name.\n');
        expect(prompt).toContain('- not_named: a job, a title with no name in it, a role or a description (a waitress, the bus driver, the boss, the captain, the old man, the protagonist), ');
        expect(prompt).toContain('When names in this list are one character, answer named for the one with the most events, and same_as with that name for each of the others.');
        expect(prompt.endsWith('Return {"names": [{"name": "...", "answer": "named" | "not_named" | "same_as", "same_as": "<title or name>"}, ...]}')).toBe(true);
    });

    it('says when no entry is written yet', () => {
        expect(userText(nameCheckMessages({ candidates, entryTitles: [] }))).toMatch(/^Entries already written for this story: none\.\n/u);
    });

    it("shows the second ask each title's keys on a line under it, says so in the heading, and keeps a keyed job, title or role not_named (E5)", () => {
        const keysByTitle = new Map([['[NPC] Orla Vance', ['Wren', 'The Gray Gull']]]);
        const prompt = userText(nameCheckMessages({ candidates, entryTitles: ['Captain Brannoc', '[NPC] Orla Vance', 'Gull Rock'], keysByTitle }));
        expect(prompt).toContain('Entries already written for this story, by title, each with the other names and words its entry is keyed by:\n'
            + '- Captain Brannoc\n- [NPC] Orla Vance\n  Keyed by: Wren, The Gray Gull\n- Gull Rock\n\n');
        expect(prompt).toContain('a group (the guards, the villagers), or a pronoun. A job, a title or a role is not_named even when an entry is keyed by it.\n');

        const firstAsk = userText(nameCheckMessages(check));
        expect(firstAsk).not.toContain('Keyed by');
        expect(firstAsk).toContain('a group (the guards, the villagers), or a pronoun.\n');
    });

    it("reads each candidate's answer by its own name in any case, in the candidates' order, and leaves out one with no answer", () => {
        const { answers, unreadItemCount } = readNameCheck([
            { name: ' THE FERRYMAN ', answer: 'Not_Named' },
            { name: 'tamsin', answer: 'named' },
        ], check);
        expect(answers).toEqual([
            { name: 'Tamsin', answer: NAME_CHECK_ANSWER.named },
            { name: 'the ferryman', answer: NAME_CHECK_ANSWER.notNamed },
        ]);
        expect(unreadItemCount).toBe(0);
        expect([NAME_CHECK_ANSWER.notNamed, NAME_CHECK_ANSWER.sameAs]).toEqual([RECORD_STATE.notNamed, RECORD_STATE.sameAs]);
    });

    it('counts the items it cannot read: a name not asked, an answer not offered, a second answer for a name', () => {
        const { answers, unreadItemCount } = readNameCheck([
            { name: 'Orla', answer: 'named' },
            { name: 'Hollis', answer: 'maybe' },
            { name: 'Hollis', answer: 'named' },
            { name: 'Hollis', answer: 'not_named' },
            null,
            { answer: 'named' },
        ], check);
        expect(answers).toEqual([{ name: 'Hollis', answer: NAME_CHECK_ANSWER.named }]);
        expect(unreadItemCount).toBe(5);
    });

    it("reads a same_as naming an entry's title, in any case, as that title", () => {
        const { answers } = readNameCheck([{ name: 'Hollis', answer: 'same_as', same_as: 'captain brannoc' }], check);
        expect(answers).toEqual([{ name: 'Hollis', answer: NAME_CHECK_ANSWER.sameAs, sameAs: 'Captain Brannoc' }]);
    });

    it('reads a same_as naming another candidate the same answer calls named, so two names of one character get one entry', () => {
        const { answers, unreadItemCount } = readNameCheck([
            { name: 'Tamsin Vale', answer: 'same_as', same_as: 'TAMSIN' },
            { name: 'Tamsin', answer: 'named' },
        ], check);
        expect(answers).toEqual([
            { name: 'Tamsin', answer: NAME_CHECK_ANSWER.named },
            { name: 'Tamsin Vale', answer: NAME_CHECK_ANSWER.sameAs, sameAs: 'Tamsin' },
        ]);
        expect(unreadItemCount).toBe(0);
    });

    it('leaves out a same_as naming itself when no title is that name bare, nothing asked, a candidate not called named, or one that is itself a same_as', () => {
        const { answers, unreadItemCount } = readNameCheck([
            { name: 'Tamsin', answer: 'same_as', same_as: 'Tamsin' },
            { name: 'Hollis', answer: 'same_as', same_as: 'Orla' },
            { name: 'Tamsin Vale', answer: 'same_as', same_as: 'the ferryman' },
            { name: 'the ferryman', answer: 'same_as', same_as: 'Tamsin' },
        ], check);
        expect(answers).toEqual([]);
        expect(unreadItemCount).toBe(4);
        expect(readNameCheck([{ name: 'Hollis', answer: 'same_as' }], check)).toEqual({ answers: [], unreadItemCount: 1 });
    });

    it('writes under a name the names Allow again kept it apart from, and the rule for them only when one is', () => {
        const apart = { candidates: [{ ...candidates[3], keptApartFrom: ['Captain Brannoc', 'Brannoc'] }, candidates[0]], entryTitles: ['Captain Brannoc'] };
        const prompt = userText(nameCheckMessages(apart));
        expect(prompt).toContain('1. Hollis: 1 event. One of them: Day 2 | Hollis sells a map\n   Not the same character as Captain Brannoc, Brannoc.\n2. Tamsin: 112 events. One of them: ');
        expect(prompt).toContain('and same_as with that name for each of the others. Two names marked not the same character are never same_as each other.\n');
        expect(userText(nameCheckMessages(check))).not.toContain('not the same character');
    });

    it('reads a same_as naming a name the candidate is kept apart from as named, naming it, as the user said the two are not one', () => {
        const apart = {
            candidates: [{ ...candidates[3], keptApartFrom: ['captain brannoc'] }, { ...candidates[2], keptApartFrom: ['Tamsin'] }, candidates[0]],
            entryTitles: ['Captain Brannoc'],
        };
        const { answers, unreadItemCount } = readNameCheck([
            { name: 'Hollis', answer: 'same_as', same_as: 'Captain Brannoc' },
            { name: 'Tamsin Vale', answer: 'same_as', same_as: 'Tamsin' },
            { name: 'Tamsin', answer: 'named' },
        ], apart);
        expect(answers).toEqual([
            { name: 'Hollis', answer: NAME_CHECK_ANSWER.named, keptApartFrom: 'Captain Brannoc' },
            { name: 'Tamsin Vale', answer: NAME_CHECK_ANSWER.named, keptApartFrom: 'Tamsin' },
            { name: 'Tamsin', answer: NAME_CHECK_ANSWER.named },
        ]);
        expect(unreadItemCount).toBe(0);
    });

    it('reads an answer that is no list as no answers', () => {
        expect(readNameCheck(undefined, check)).toEqual({ answers: [], unreadItemCount: 0 });
    });

    it('reads a same_as naming no title as written for the one title it equals bare, its leading tags and trailing note taken off (E1)', () => {
        const tagged = { candidates, entryTitles: ['[NPC] Ysolde', '【NPC】 Orrin (the ferryman)', 'Captain Brannoc'] };
        const { answers, unreadItemCount } = readNameCheck([
            { name: 'Hollis', answer: 'same_as', same_as: 'YSOLDE' },
            { name: 'the ferryman', answer: 'same_as', same_as: '[Ferry] Orrin （old）' },
            { name: 'Tamsin Vale', answer: 'same_as', same_as: '[NPC] Ysolde' },
        ], tagged);
        expect(answers).toEqual([
            { name: 'the ferryman', answer: NAME_CHECK_ANSWER.sameAs, sameAs: '【NPC】 Orrin (the ferryman)' },
            { name: 'Tamsin Vale', answer: NAME_CHECK_ANSWER.sameAs, sameAs: '[NPC] Ysolde' },
            { name: 'Hollis', answer: NAME_CHECK_ANSWER.sameAs, sameAs: '[NPC] Ysolde' },
        ]);
        expect(unreadItemCount).toBe(0);
    });

    it('leaves a same_as unread when two titles are bare alike, or the title is nothing bare, and reads a name it holds as that candidate first', () => {
        const tagged = { candidates, entryTitles: ['[NPC] Ysolde', '[Tavern] Ysolde', '[DLC][NPC][Brannoc]', '[NPC] Tamsin'] };
        const { answers, unreadItemCount } = readNameCheck([
            { name: 'Hollis', answer: 'same_as', same_as: 'Ysolde' },
            { name: 'the ferryman', answer: 'same_as', same_as: 'Brannoc' },
            { name: 'Tamsin Vale', answer: 'same_as', same_as: 'tamsin' },
            { name: 'Tamsin', answer: 'named' },
        ], tagged);
        expect(answers).toEqual([
            { name: 'Tamsin', answer: NAME_CHECK_ANSWER.named },
            { name: 'Tamsin Vale', answer: NAME_CHECK_ANSWER.sameAs, sameAs: 'Tamsin' },
        ]);
        expect(unreadItemCount).toBe(2);
    });

    it("reads a same_as writing the candidate's own name for the one title that name is bare, as it names no other candidate (E6)", () => {
        const orla = { name: 'Orla Vance', eventCount: 12, eventLine: 'Day 5 | Orla Vance pilots the ferry in' };
        const tagged = { candidates: [...candidates, orla], entryTitles: ['Captain Brannoc', '[NPC] Orla Vance', '【NPC】 Hollis (the mapmaker)'] };
        const { answers, unreadItemCount } = readNameCheck([
            { name: 'Orla Vance', answer: 'same_as', same_as: 'orla vance' },
            { name: 'Hollis', answer: 'same_as', same_as: 'Hollis' },
            { name: 'Tamsin', answer: 'same_as', same_as: 'Tamsin' },
        ], tagged);
        expect(answers).toEqual([
            { name: 'Hollis', answer: NAME_CHECK_ANSWER.sameAs, sameAs: '【NPC】 Hollis (the mapmaker)' },
            { name: 'Orla Vance', answer: NAME_CHECK_ANSWER.sameAs, sameAs: '[NPC] Orla Vance' },
        ]);
        expect(unreadItemCount).toBe(1);

        const ownName = [{ name: 'Orla Vance', answer: 'same_as', same_as: 'Orla Vance' }];
        const apart = { ...tagged, candidates: [{ ...orla, keptApartFrom: ['[NPC] Orla Vance'] }] };
        expect(readNameCheck(ownName, apart).answers).toEqual([{ name: 'Orla Vance', answer: NAME_CHECK_ANSWER.named, keptApartFrom: '[NPC] Orla Vance' }]);
        const bareAlike = { candidates: [orla], entryTitles: ['[NPC] Orla Vance', '[Ship] Orla Vance'] };
        expect(readNameCheck(ownName, bareAlike)).toEqual({ answers: [], unreadItemCount: 1 });
    });

    it('links no same_as to a title of more than one entry, which stays unread, unless the candidate is kept apart from it', () => {
        const shared = {
            candidates: [candidates[3], { ...candidates[1], keptApartFrom: ['Harbor Watch'] }],
            entryTitles: ['Captain Brannoc', 'Harbor Watch'], sharedTitles: ['harbor watch'],
        };
        const { answers, unreadItemCount } = readNameCheck([
            { name: 'Hollis', answer: 'same_as', same_as: 'Harbor Watch' },
            { name: 'the ferryman', answer: 'same_as', same_as: 'HARBOR WATCH' },
        ], shared);
        expect(answers).toEqual([{ name: 'the ferryman', answer: NAME_CHECK_ANSWER.named, keptApartFrom: 'Harbor Watch' }]);
        expect(unreadItemCount).toBe(1);
        expect(readNameCheck([{ name: 'Hollis', answer: 'same_as', same_as: 'Captain Brannoc' }], shared).answers)
            .toEqual([{ name: 'Hollis', answer: NAME_CHECK_ANSWER.sameAs, sameAs: 'Captain Brannoc' }]);
    });
});

describe('the entry (§4.4, §5.2)', () => {
    const events = ['Day 3 | Tamsin crosses the salt flats', 'Day 9 | Tamsin signs the guild ledger'].join('\n');
    const headings = ['[Identity]', '[Personality]', '[Background]', '[Key events]', '[Relationships]'];

    it('asks for a new entry from the events, in five sections under their headings, in the story\'s language, at most 600 words', () => {
        const messages = entryMessages({ name: 'Tamsin', otherNames: ['Tamsin Vale'], storyText: events, languageName: '繁體中文 (Traditional Chinese)' });
        expect(messages[0]).toEqual({ role: 'system', content: expect.stringContaining('Write the entry only') });
        const prompt = userText(messages);
        expect(prompt.startsWith(`The story's events naming Tamsin, oldest first, one per line:\n\n${events}\n\n`)).toBe(true);
        expect(prompt).toContain('Write one lorebook entry about Tamsin, a character in this story, also called Tamsin Vale.');
        expect(prompt).toContain('so it must hold who Tamsin is, not a summary of the story: what stays true about them, and the turning points that made them who they are.');
        expect(prompt).toContain('\n[Background]: their past and where they come from: what happened to them before the story, and why, as the latest events tell it, in a few sentences; not a retelling of the story.\n');
        expect(prompt).toContain('- The events run in story order, and a later one can correct an earlier one: a secret comes out, or the reason behind something proves to be another. Write each section as the latest ones tell it, not as the account they correct.');
        expect(prompt).toContain("- [Key events] holds the turning points that changed Tamsin or the story most, picked from the story's start to now: one event per line, never two in one line, even two with the same time. Leave the smaller events out.");
        const at = headings.map(heading => prompt.indexOf(`\n${heading}: `));
        expect(at.every(index => index > 0)).toBe(true);
        expect([...at].sort((a, b) => a - b)).toEqual(at);
        expect(prompt).toContain('- Write only what the events say or plainly show. Never invent.');
        expect(prompt).toContain('where Tamsin is now, what they wear, how they look, how they feel at the moment');
        expect(prompt).toContain('- Give a time as an event\'s "when" gives it. Never write an event\'s # number, which only places it in the chat.');
        expect(prompt).toContain('- Write in the language the events are written in: 繁體中文 (Traditional Chinese). Keep the headings in English, as written.');
        expect(prompt).toContain('- At most 600 words. [Key events] at most 15 lines.');
        expect(prompt).not.toContain('as it stands');
    });

    it('names no language where none is given, and no other name for a character with none', () => {
        const prompt = userText(entryMessages({ name: 'Hollis', storyText: 'Day 2 | Hollis sells a map' }));
        expect(prompt).toContain('- Write in the language the events are written in. Keep the headings in English, as written.');
        expect(prompt).toContain('about Hollis, a character in this story. The model');
    });

    it('writes the entry from the notes of a long arc', () => {
        const prompt = userText(entryMessages({ name: 'Tamsin', storyText: 'Tamsin leaves home.\nTamsin joins the guild.', isFromNotes: true }));
        expect(prompt.startsWith('Notes on Tamsin, part by part, oldest first: what each part of the story shows of who they are, then its biggest events:\n\nTamsin leaves home.')).toBe(true);
        expect(prompt).toContain('- Write only what the notes say or plainly show. Never invent.');
        expect(prompt).toContain('- The notes run in story order, and a later one can correct an earlier one:');
    });

    it('writes an entry again from the events and the entry as it stands, keeping its ties and picking its key events again', () => {
        const standing = '[Identity]\nTamsin is a salt trader.\n[Key events]\nDay 3: she crossed the salt flats.';
        const prompt = userText(entryMessages({ name: 'Tamsin', storyText: events, standingEntry: standing }));
        expect(prompt).toContain(`${events}\n\nTamsin's entry as it stands:\n\n${standing}\n\nWrite one lorebook entry`);
        expect(prompt).toContain("Write Tamsin's entry again, whole, from the events and the entry as it stands:");
        expect(prompt).toContain('- Keep every relationship the entry holds, unless the events show it was wrong.');
        expect(prompt).toContain("- Pick [Key events] again from the whole story: keep the entry's key events and add the newer turning points. Once [Key events] is full, a newer event takes the place of a smaller one only when it is bigger.");
        expect(prompt).not.toContain('merge');
        expect(prompt).toContain('say in a few words how it changed.');
        expect(prompt).not.toContain('since their entry was last written');
        expect(prompt).not.toContain('The entry holds the story before these events.');
    });

    it('catches an entry up from the entry as it stands and the events since it was last written, which hold the story before them (D23)', () => {
        const standing = '[Identity]\nTamsin is a salt trader.\n[Key events]\nDay 3: she crossed the salt flats.';
        const prompt = userText(entryMessages({ name: 'Tamsin', storyText: events, standingEntry: standing, isCatchUp: true }));
        expect(prompt.startsWith(`The story's events naming Tamsin since their entry was last written, oldest first, one per line:\n\n${events}\n\nTamsin's entry as it stands:\n\n${standing}\n\nWrite one lorebook entry`)).toBe(true);
        expect(prompt).toContain("Write Tamsin's entry again, whole, from the entry as it stands and the events since it was written:\n"
            + '- The entry holds the story before these events. Keep what it says, unless the events show it was wrong.\n'
            + '- Keep every relationship the entry holds, unless the events show it was wrong.');
        expect(prompt).toContain("- Pick [Key events] again from the whole story: keep the entry's key events and add the newer turning points.");
        expect(prompt).not.toContain('from the events and the entry as it stands:');
        const fromNotes = userText(entryMessages({ name: 'Tamsin', storyText: 'notes', standingEntry: standing, isCatchUp: true, isFromNotes: true }));
        expect(fromNotes.startsWith('Notes on Tamsin since their entry was last written, part by part, oldest first:')).toBe(true);
        expect(fromNotes).toContain("Write Tamsin's entry again, whole, from the entry as it stands and the notes since it was written:");
    });
});

describe('who an everyday word in the events means', () => {
    const wordNotes = ['the keeper usually means Hollis here.', 'I usually means Tamsin here.'];

    it('is said under the events of an entry and of a slice, which then ask for the name in its place', () => {
        const standing = '[Identity]\nTamsin is a salt trader.';
        const entry = userText(entryMessages({ name: 'Tamsin', storyText: 'Day 3 | the keeper waves', wordNotes, standingEntry: standing }));
        expect(entry).toContain(`Day 3 | the keeper waves\n\n${wordNotes.join('\n')}\n\nTamsin's entry as it stands:\n\n${standing}\n\n`);
        expect(entry).toContain("\n- Use every name exactly as the events write it, and a person's name in place of a word that usually means them.\n");
        const notes = userText(notesMessages({ name: 'Tamsin', eventLines: ['Day 3 | the keeper waves'], wordNotes, sliceNumber: 1, sliceCount: 2 }));
        expect(notes).toContain(`Day 3 | the keeper waves\n\n${wordNotes.join('\n')}\n\nTake notes on this part`);
        expect(notes).toContain("\nKeep names as written, and write a person's name in place of a word that usually means them. Leave out where they were");
    });

    it('is left out of both where the events hold none', () => {
        expect(userText(entryMessages({ name: 'Tamsin', storyText: 'Day 3 | a' }))).toContain('\n- Use every name exactly as the events write it.\n');
        const notes = userText(notesMessages({ name: 'Tamsin', eventLines: ['Day 3 | a'], sliceNumber: 1, sliceCount: 2 }));
        expect(notes).toContain('Day 3 | a\n\nTake notes on this part');
        expect(notes).toContain('\nKeep names as written. Leave out where they were');
    });
});

describe("a slice's notes (§5.2)", () => {
    it('asks for who the character is and the biggest events of the slice, each its share of the arc\'s lines, with its place in the arc', () => {
        const prompt = userText(notesMessages({ name: 'Tamsin', eventLines: ['Day 3 | a', 'Day 4 | b'], sliceNumber: 2, sliceCount: 3 }));
        expect(prompt.startsWith("Part 2 of 3 of the story's events naming Tamsin, oldest first, one per line:\n\nDay 3 | a\nDay 4 | b\n\n")).toBe(true);
        expect(prompt).toContain("\nWho they are: at most 20 lines, one fact per line, on what this part shows of Tamsin's identity, personality, past and ties. When it shows more of their past, or shows an earlier account of it was wrong, say so.\n");
        expect(prompt).toContain('\nEvents: at most 20 lines, the events of this part that changed Tamsin or the story most, oldest first, one event per line: when it happened, what happened, their part, the outcome.\n');
        expect(prompt).toContain('\nGive a time as an event\'s "when" gives it. Never write an event\'s # number, which only places it in the chat.\n');
        expect(prompt.endsWith('Write in the language the events are written in.')).toBe(true);
    });

    it('shares the lines out so the notes stop growing with the story, at least 3 a list on a slice', () => {
        const linesOf = sliceCount => userText(notesMessages({ name: 'Tamsin', eventLines: ['Day 3 | a'], sliceNumber: 1, sliceCount })).match(/Events: at most (\d+) lines/u)[1];
        expect([2, 6, 18, 30].map(linesOf)).toEqual(['30', '10', '4', '3']);
    });
});

describe('reading the answers', () => {
    const body = {
        identity: 'Tamsin is a salt trader from the river towns.',
        personality: 'Stubborn and patient; she keeps her word.',
        background: 'She grew up on the ferries and left after the drought.',
        keyEvents: 'Day 3: she crossed the salt flats and found the old road.',
        relationships: 'Captain Brannoc: her first employer, now a rival.',
    };
    const clean = [
        '[Identity]', body.identity, '', '[Personality]', body.personality, '', '[Background]', body.background, '',
        '[Key events]', body.keyEvents, '', '[Relationships]', body.relationships,
    ].join('\n');

    it('reads a clean answer as it is', () => {
        expect(readEntryAnswer(clean)).toEqual({ entry: clean });
    });

    it('removes the fences and the text before the first heading, and makes plain line ends', () => {
        const answer = `Here is the entry for Tamsin.\r\n\r\n\`\`\`text\r\n${clean.replace(/\n/g, '\r\n')}\r\n\`\`\`\r\n`;
        expect(readEntryAnswer(answer)).toEqual({ entry: clean });
    });

    it('puts each heading alone on its line, as the prompt writes it, whatever its case, bold or Markdown mark', () => {
        const answer = [
            `**[IDENTITY]**: ${body.identity}`, `## [personality] ${body.personality}`, '[Background]：', body.background,
            '[key events]', body.keyEvents, '[Relationships]', body.relationships,
        ].join('\n');
        expect(readEntryAnswer(answer)).toEqual({
            entry: ['[Identity]', body.identity, '[Personality]', body.personality, '[Background]', body.background,
                '[Key events]', body.keyEvents, '[Relationships]', body.relationships].join('\n'),
        });
    });

    it('reads an answer of three sections, and keeps a section the prompt did not ask for', () => {
        const answer = ['[Identity]', body.identity, '[Appearance]', 'Tall.', '[Background]', body.background, '[Key events]', body.keyEvents].join('\n');
        expect(readEntryAnswer(answer)).toEqual({ entry: answer });
    });

    it('refuses an answer with fewer than three of the headings, or shorter than 100 characters', () => {
        expect(readEntryAnswer(`[Identity]\n${body.identity}\n[Background]\n${body.background}`)).toEqual({ problem: "its answer holds 2 of the entry's 5 section headings" });
        expect(readEntryAnswer('Tamsin is a salt trader.')).toEqual({ problem: "its answer holds 0 of the entry's 5 section headings" });
        expect(readEntryAnswer('[Identity]\nA trader.\n[Background]\nThe ferries.\n[Key events]\nDay 3.')).toEqual({ problem: 'its answer holds only 66 characters' });
    });

    it('reads notes without their fences, and an empty answer as no notes', () => {
        expect(readNotesAnswer('```\nDay 3: Tamsin crosses the salt flats.\r\nDay 9: she signs the ledger.\n```')).toEqual({ notes: 'Day 3: Tamsin crosses the salt flats.\nDay 9: she signs the ledger.' });
        expect(readNotesAnswer('```\n\n```')).toEqual({ problem: 'its answer was empty' });
        expect(readNotesAnswer(undefined)).toEqual({ problem: 'its answer was empty' });
    });
});
