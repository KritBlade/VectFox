/**
 * The keys and the description LoreBase's model writes for each entry turned on, in one call (plan D17 and §5.6 of
 * InternalProject/Vectfox/plans/executed/lorebook-semantic-overhaul-passage-index.md; T49 and T52 of
 * InternalProject/Vectfox/plans/lorebase-vector-test.md), are asked with T20's keys prompt word for word, for as many
 * keys as T20 asked, then T48's description line, and the keys read as T20 read them. The fixture holds made-up entries
 * and the prompts segment_trials.py itself renders from them; InternalProject/Vectfox/tools/lorebase-benchmark/
 * export_trial_prompts.py writes it. The keys and the description the user types are read within what Similharity
 * stores, the keys one per line, each once; and a name Entity-Lore links is added to an entry's keys, or taken off
 * them, in any case.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
    KEY_CALLS_AT_ONCE_DEFAULT, KEY_CALLS_AT_ONCE_MAX, editedDescription, editedKeys, keyCallsAtOnceOf, keyCount, keysMessages, keysWithName,
    readKeysAnswer,
} from '../src/features/lorebase/lorebase-keys-core.js';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/lorebase-trial-prompts.json', import.meta.url), 'utf8'));
const entriesByUid = new Map([...fixture.entries, fixture.keys.longEntry].map(entry => [entry.uid, entry]));

// T20's answer line, and what takes its place: T48's description line (write_descriptions_in_tab.js), then the answer
// with both.
const T20_RETURN_LINE = 'Return {"keys": ["...", ...]}';
const DESCRIPTION_AND_RETURN_LINES = 'Describe it in one line of at most 20 words: what it is, and when a reply needs it. Write it in the entry\'s language.\n'
    + 'Return {"keys": ["...", ...], "description": "..."}';

describe("T20's keys prompt, word for word, then T48's description line", () => {
    it('asks for each made-up entry as segment_trials.py renders it, its count included, its answer line asking for a description too', () => {
        expect(fixture.keys.entries.length).toBe(5);
        for (const { uid, count, prompt } of fixture.keys.entries) {
            const entry = entriesByUid.get(uid);
            expect(keyCount(entry)).toBe(count);
            expect(prompt.endsWith(`\n${T20_RETURN_LINE}`)).toBe(true);
            expect(keysMessages(entry)).toEqual([
                {
                    role: 'system',
                    content: 'You write the keys and the descriptions of lorebook entries for a roleplay app, which picks the entries each reply needs '
                        + 'by their titles, keys and descriptions. Return JSON only.',
                },
                { role: 'user', content: `${prompt.slice(0, -T20_RETURN_LINE.length)}${DESCRIPTION_AND_RETURN_LINES}` },
            ]);
        }
        expect(fixture.keys.system).toBe('You write the keys of lorebook entries for a roleplay app, which picks the entries each reply needs by their titles and keys. Return JSON only.');
    });

    it('asks a long entry for one key every 150 tokens, and a short one for 6', () => {
        expect(fixture.keys.entries.find(item => item.uid === 9).count).toBe(8);
        expect(keyCount({ content: 'маяк '.repeat(1000) })).toBe(11); // 4,000 letters, 1,600 tokens
        expect(keyCount({ content: 'A short entry.' })).toBe(6);
        expect(keyCount({})).toBe(6);
    });
});

describe('reading the keys and the description', () => {
    const description = 'The harbor lighthouse; use when ships come in at night.';

    it('keeps the strings of keys, trimmed, each once, up to the count, and the description on one line', () => {
        expect(readKeysAnswer([{ keys: [' lighthouse ', 'keeper', 'lighthouse', '', 7, 'harbor', 'tide'], description: '  The harbor\n lighthouse.  ' }], 3))
            .toEqual({ keys: ['lighthouse', 'keeper', 'harbor'], description: 'The harbor lighthouse.' });
    });

    it('reads an empty list of keys, or one of blank strings, as the model finding nothing to key, and a blank description as empty', () => {
        expect(readKeysAnswer([{ keys: [], description }], 6)).toEqual({ keys: [], description });
        expect(readKeysAnswer([{ keys: ['  ', ''], description: ' ' }], 6)).toEqual({ keys: [], description: '' });
    });

    it('reads an answer with no list of keys, a list of anything but strings, or no description Similharity stores, as unreadable, so it is asked again', () => {
        expect(readKeysAnswer([{ names: ['harbor'], description }], 6)).toBeNull();
        expect(readKeysAnswer([{ keys: 'harbor', description }], 6)).toBeNull();
        expect(readKeysAnswer([{ keys: [42, null], description }], 6)).toBeNull();
        expect(readKeysAnswer([{ keys: ['harbor'] }], 6)).toBeNull();
        expect(readKeysAnswer([{ keys: ['harbor'], description: ['a line'] }], 6)).toBeNull();
        expect(readKeysAnswer([{ keys: ['harbor'], description: 'x'.repeat(2001) }], 6)).toBeNull();
        expect(readKeysAnswer([], 6)).toBeNull();
        expect(readKeysAnswer(null, 6)).toBeNull();
    });
});

describe('Entries at once', () => {
    it('keys 6 entries at once by default, as T20 ran, and at most 8', () => {
        expect([KEY_CALLS_AT_ONCE_DEFAULT, KEY_CALLS_AT_ONCE_MAX]).toEqual([6, 8]);
    });

    it('holds a saved value to a whole number from 1 to 8, and takes the default for one that holds no number', () => {
        expect([3, '5', 0, -2, 9, 40, 2.7].map(keyCallsAtOnceOf)).toEqual([3, 5, 1, 1, 8, 8, 2]);
        expect([undefined, null, '', 'many'].map(keyCallsAtOnceOf)).toEqual([6, 6, 6, 6]);
    });
});

describe('the keys the user types', () => {
    it('takes one key per line, trimmed, each once, in order, commas kept inside a key', () => {
        expect(editedKeys(' lighthouse \r\n\nkeeper, the old\nlighthouse\n灯塔')).toEqual({ keys: ['lighthouse', 'keeper, the old', '灯塔'] });
    });

    it('refuses what Similharity would not store: no key, more than 200, or a key over 300 characters', () => {
        expect(editedKeys(' \n ')).toEqual({ problem: "An entry needs at least one key. Regenerate asks LoreBase's model for them." });
        expect(editedKeys(Array.from({ length: 201 }, (_, index) => `key ${index}`).join('\n'))).toEqual({ problem: 'An entry holds at most 200 keys, and these are 201.' });
        expect(editedKeys(`harbor\n${'b'.repeat(301)}`).problem).toBe(`A key holds at most 300 characters, and "${'b'.repeat(40)}…" holds 301.`);
        expect(editedKeys(Array.from({ length: 200 }, (_, index) => `key ${index}`).join('\n')).keys).toHaveLength(200);
    });

    it('takes the description on one line, an empty one too, and refuses one over 2,000 characters', () => {
        expect(editedDescription(' The harbor\r\nlighthouse. ')).toEqual({ description: 'The harbor lighthouse.' });
        expect(editedDescription('  ')).toEqual({ description: '' });
        expect(editedDescription('x'.repeat(2000))).toEqual({ description: 'x'.repeat(2000) });
        expect(editedDescription('x'.repeat(2001))).toEqual({ problem: 'A description holds at most 2,000 characters, and this one holds 2,001.' });
    });
});

describe('a name added to an entry\'s keys, or taken off them (E2 of InternalProject/Vectfox/plans/executed/entity-lore-names-across-languages.md)', () => {
    it('adds the name after the keys, trimmed, or takes it off in any case, the other keys kept in their order', () => {
        expect(keysWithName(['lighthouse', 'keeper'], ' Ysolde ', true)).toEqual(['lighthouse', 'keeper', 'Ysolde']);
        expect(keysWithName([], 'Ysolde', true)).toEqual(['Ysolde']);
        expect(keysWithName(['lighthouse', ' ysolde', 'keeper', 'YSOLDE'], 'Ysolde', false)).toEqual(['lighthouse', 'keeper']);
    });

    it('changes nothing when the keys hold the name already, or hold it nowhere, as asked, or the name is nothing', () => {
        expect(keysWithName(['lighthouse', 'ysolde'], 'Ysolde', true)).toBeNull();
        expect(keysWithName(['lighthouse'], 'Ysolde', false)).toBeNull();
        expect(keysWithName(['lighthouse'], '  ', true)).toBeNull();
    });
});
