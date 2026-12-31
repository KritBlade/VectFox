/**
 * LoreBase's pick (plan §5.6 and D6 of InternalProject/Vectfox/plans/executed/lorebook-semantic-overhaul-passage-index.md)
 * asks GPT-6 Luna the route trials' prompt word for word but for its question: which entries the scene is about or rests
 * on, over all its messages, and the characters in it. Each table line ends in its entry's description as T48's
 * withDescriptions arm wrote it (InternalProject/Vectfox/plans/lorebase-vector-test.md), and the answer is read as the
 * trials read it. An entry with no title is listed by its opening words, never by its UID, which Luna answers in place
 * of the line's number. The fixture holds made-up inputs and the prompts route_trials.py and segment_trials.py themselves
 * render from them; InternalProject/Vectfox/tools/lorebase-benchmark/export_trial_prompts.py writes it.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
    PICK_LIMIT_DEFAULT, PICK_LIMIT_MAX, PICK_LIMIT_MIN, contentsLine, contentsTitle, pickLimitOf, pickMessages, readPicks, tableOfContents,
} from '../src/features/lorebase/lorebase-pick-core.js';
import { sceneText } from '../src/features/lorebase/lorebase-scene-core.js';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/lorebase-trial-prompts.json', import.meta.url), 'utf8'));

// The trials' question about the next reply, and the pick's own about the scene in its place.
const SCENE_QUESTION = [
    [
        'Pick the entries the next reply needs, most needed first, at most 6. '
            + "The reply answers the user's last message: pick what that message names or is about. "
            + "Pick an entry named only in earlier messages when the user's last message is still about it, not because it was mentioned. "
            + 'Pick none when it needs none.',
        'Pick the entries the scene is about or rests on, most relevant first, at most 6: '
            + 'what its messages, not only the last one, are doing, talking about or reaching back for. '
            + 'Also pick the characters in the scene now. '
            + 'Leave out what is only mentioned in passing, and pick none when nothing fits.',
    ],
    ['- why: one sentence on why the next reply needs it;', '- why: one sentence on what in the scene turns on it;'],
    ['- needs: what in that entry the reply needs, in a few words.', '- needs: what in that entry the scene rests on, in a few words.'],
];

const askingAboutTheScene = trialPrompt => SCENE_QUESTION.reduce((prompt, [trialWords, sceneWords]) => {
    expect(prompt.split(trialWords)).toHaveLength(2);
    return prompt.replace(trialWords, sceneWords);
}, trialPrompt);

describe("the trials' prompts, word for word, asking about the scene", () => {
    const scene = sceneText(fixture.messages);
    const contents = tableOfContents([{ bookName: fixture.bookName, entries: fixture.entries }]);
    const keysByUid = fixture.madeUpKeys;

    it("asks the pick what T28's luna_keys_table_in_system asked: toc_focus with the table of contents at the end of the system prompt", () => {
        expect(pickMessages(scene, contents, PICK_LIMIT_DEFAULT)).toEqual([
            { role: 'system', content: fixture.pick.system },
            { role: 'user', content: askingAboutTheScene(fixture.pick.prompt) },
        ]);
    });

    it("asks the pick with each entry's keys after its title as T20's luna_keys arm asked (segment_trials.py)", () => {
        const keyed = tableOfContents([{ bookName: fixture.bookName, entries: fixture.entries, keysByUid }]);
        expect(pickMessages(scene, keyed, PICK_LIMIT_DEFAULT)).toEqual([
            { role: 'system', content: fixture.keyedPick.system },
            { role: 'user', content: askingAboutTheScene(fixture.keyedPick.prompt) },
        ]);
    });

    it("ends each table line with its entry's description after a dash, as T48's withDescriptions arm wrote it, and a line with none as T20's", () => {
        const [first, second] = fixture.entries;
        const descriptionsByUid = { [first.uid]: 'The keeper of the harbor lighthouse; use when he speaks or the lamp matters.', [second.uid]: '' };
        const described = tableOfContents([{ bookName: fixture.bookName, entries: fixture.entries, keysByUid, descriptionsByUid }]);
        const system = fixture.keyedPick.system.split('\n');
        const firstLine = system.findIndex(line => line.startsWith('1. '));
        system[firstLine] = `${system[firstLine]} — ${descriptionsByUid[first.uid]}`;
        expect(pickMessages(scene, described, PICK_LIMIT_DEFAULT)).toEqual([
            { role: 'system', content: system.join('\n') },
            { role: 'user', content: askingAboutTheScene(fixture.keyedPick.prompt) },
        ]);
    });
});

describe('the table of contents', () => {
    it('numbers the selected entries across books in book order, each by its title with its keys and its description', () => {
        expect(tableOfContents([
            {
                bookName: 'Harbor Lore',
                entries: [{ uid: 4, comment: '[Harbor] Keeper Orrin' }, { uid: 9, comment: 'Ferry Tolls' }],
                keysByUid: { 4: ['Orrin', 'lighthouse'] },
                descriptionsByUid: { 4: 'The lighthouse keeper; use when he speaks.' },
            },
            { bookName: 'Hill Lore', entries: [{ uid: 0, comment: 'Places: Windmill Hill' }] },
        ])).toEqual([
            { number: 1, bookName: 'Harbor Lore', uid: 4, title: 'Keeper Orrin', contentsTitle: 'Keeper Orrin', keys: ['Orrin', 'lighthouse'], description: 'The lighthouse keeper; use when he speaks.' },
            { number: 2, bookName: 'Harbor Lore', uid: 9, title: 'Ferry Tolls', contentsTitle: 'Ferry Tolls', keys: [], description: '' },
            { number: 3, bookName: 'Hill Lore', uid: 0, title: 'Windmill Hill', contentsTitle: 'Windmill Hill', keys: [], description: '' },
        ]);
    });

    it('writes a line as its title, its keys in brackets when it has any, then its description after a dash when it has one', () => {
        expect(contentsLine({ contentsTitle: 'Keeper Orrin', keys: ['Orrin', 'lighthouse'], description: 'The keeper.' })).toBe('Keeper Orrin (Orrin, lighthouse) — The keeper.');
        expect(contentsLine({ contentsTitle: 'Keeper Orrin', keys: [], description: 'The keeper.' })).toBe('Keeper Orrin — The keeper.');
        expect(contentsLine({ contentsTitle: 'Keeper Orrin', keys: ['Orrin'] })).toBe('Keeper Orrin (Orrin)');
        expect(contentsLine({ contentsTitle: 'Keeper Orrin' })).toBe('Keeper Orrin');
    });

    it('calls an entry by its title, one with none by its opening words, and never by its UID', () => {
        expect(contentsTitle({ uid: 4, comment: '[Harbor] Keeper Orrin', content: 'Orrin trims the lamp.' })).toBe('Keeper Orrin');
        expect(contentsTitle({ uid: 131, comment: '  ', content: 'Orrin trims the lamp.' })).toBe('Orrin trims the lamp.');
        expect(contentsTitle({ uid: 131, content: '---' })).toBe('Untitled');
    });

    it('lists untitled entries with no number but the line\'s own, so an answer names the entry it means, still "entry <uid>" elsewhere', () => {
        const untitled = [[131, 'Orrin trims the lamp.'], [2, 'The ferry takes a copper.'], [1, '---']].map(([uid, content]) => ({ uid, comment: '', content }));
        const contents = tableOfContents([{ bookName: 'Harbor Lore', entries: untitled, keysByUid: { 131: ['Orrin'] }, descriptionsByUid: { 2: 'What the ferry costs.' } }]);
        const [system] = pickMessages('Wren: Who keeps the lamp?', contents, PICK_LIMIT_DEFAULT);
        expect(system.content.split('\n').slice(-3)).toEqual(['1. Orrin trims the lamp. (Orrin)', '2. The ferry takes a copper. — What the ferry costs.', '3. Untitled']);
        expect(readPicks([{ number: 1 }, { number: 2 }], contents, PICK_LIMIT_DEFAULT).picks.map(pick => [pick.uid, pick.title])).toEqual([[131, 'entry 131'], [2, 'entry 2']]);
    });
});

describe('reading the pick', () => {
    const contents = tableOfContents([{ bookName: 'Harbor Lore', entries: Array.from({ length: 9 }, (_, uid) => ({ uid, comment: `Entry ${uid}` })) }]);

    it('keeps the picks in their order with their reasons, each entry once, at most 6', () => {
        const items = [9, 3, 3, 1, 2, 4, 5, 6, 7].map(number => ({ number, basis: ' Named In The Chat ', why: ' The user asks. ', needs: ' who ', certain: number === 9 }));
        const { picks, unreadItemCount } = readPicks(items, contents, PICK_LIMIT_DEFAULT);
        expect(picks.map(pick => pick.number)).toEqual([9, 3, 1, 2, 4, 5]);
        expect(picks[0]).toEqual({
            number: 9, bookName: 'Harbor Lore', uid: 8, title: 'Entry 8', contentsTitle: 'Entry 8', keys: [], description: '', basis: 'named in the chat', why: 'The user asks.', needs: 'who', certain: true,
        });
        expect(picks[1].certain).toBe(false);
        expect(unreadItemCount).toBe(0);
    });

    it('counts the items that name no entry of the table, which the trials skipped', () => {
        const { picks, unreadItemCount } = readPicks([{ number: 0 }, { number: 10 }, { number: '2' }, { number: 2.5 }, { why: 'no number' }, null, { number: 2 }], contents, PICK_LIMIT_DEFAULT);
        expect(picks).toEqual([{ number: 2, bookName: 'Harbor Lore', uid: 1, title: 'Entry 1', contentsTitle: 'Entry 1', keys: [], description: '', basis: '', why: '', needs: '', certain: null }]);
        expect(unreadItemCount).toBe(6);
    });

    it('reads an answer that picks nothing as no picks', () => {
        expect(readPicks([], contents, PICK_LIMIT_DEFAULT)).toEqual({ picks: [], unreadItemCount: 0 });
    });
});

describe('the Pick limit', () => {
    const contents = tableOfContents([{ bookName: 'Harbor Lore', entries: Array.from({ length: 12 }, (_, uid) => ({ uid, comment: `Entry ${uid}` })) }]);
    const instructionsOf = pickLimit => pickMessages('Wren: Who keeps the lamp?', contents, pickLimit)[1].content;

    it("is the trials' 6 by default, and a whole number from 1 to 12 from its saved value", () => {
        expect([PICK_LIMIT_DEFAULT, PICK_LIMIT_MIN, PICK_LIMIT_MAX]).toEqual([6, 1, 12]);
        expect([undefined, '', 'many', null].map(pickLimitOf)).toEqual([6, 6, 6, 6]);
        expect([0, 1, '9', 9.7, 12, 40].map(pickLimitOf)).toEqual([1, 1, 9, 9, 12, 12]);
    });

    it("asks for at most the limit in the instructions, in place of the trials' 6, and leaves the system prompt, which the cache reads, as it was", () => {
        expect(instructionsOf(10)).toBe(instructionsOf(PICK_LIMIT_DEFAULT).replace('most relevant first, at most 6:', 'most relevant first, at most 10:'));
        expect(instructionsOf(10)).not.toBe(instructionsOf(PICK_LIMIT_DEFAULT));
        expect(pickMessages('Wren: Who keeps the lamp?', contents, 10)[0]).toEqual(pickMessages('Wren: Who keeps the lamp?', contents, PICK_LIMIT_DEFAULT)[0]);
    });

    it('keeps at most the limit of the picks, the most needed first', () => {
        const items = [12, 3, 5, 1, 2, 4, 6, 7, 8, 9, 10].map(number => ({ number }));
        expect(readPicks(items, contents, 2).picks.map(pick => pick.number)).toEqual([12, 3]);
        expect(readPicks(items, contents, 10).picks.map(pick => pick.number)).toEqual([12, 3, 5, 1, 2, 4, 6, 7, 8, 9]);
    });
});
