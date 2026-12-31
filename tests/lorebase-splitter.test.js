/**
 * LoreBase's splitter (src/features/lorebase/lorebase-splitter.js) cuts an entry at its author's markers first and by
 * windows last, as the benchmark's lore_passages.py does; the live tests matched the two on every entry of the three
 * test books. These fixtures are shaped like those books: Date A Live's '---' / '[NAME]' / '---' sections with
 * all-capitals lines inside, a Chinese card's <tag> wrapper and 【】 headings, and Mushoku's short entries.
 */
import { describe, expect, it } from 'vitest';
import { entryCategory, entryPassages, entryTitle, estimatedTokens, openingWords, splitEntry } from '../src/features/lorebase/lorebase-splitter.js';

const words = (count, word = 'lantern') => Array.from({ length: count }, () => word).join(' ');

describe('estimated tokens', () => {
    it('counts a CJK character as one and a Latin word as 1.3, rounding half to even as the benchmark does', () => {
        expect(estimatedTokens('魔法使い')).toBe(4);
        expect(estimatedTokens('the keeper trims the lamp')).toBe(6); // 6.5 rounds to the even 6
        expect(estimatedTokens('爆裂 magic')).toBe(3); // 2 + 1.3
        expect(estimatedTokens('Người gác đèn biển')).toBe(9); // Ng, i, g, c, n, bi, n: an accented letter ends a word and counts nothing
    });

    it('counts a Cyrillic character as 0.4 and one of any other script as 0.5, vowel signs too, so no alphabet counts as nothing', () => {
        expect(estimatedTokens('смотритель маяка')).toBe(6); // 15
        expect(estimatedTokens('ὁ φύλαξ τοῦ φάρου')).toBe(7); // 14, 2 of them from the block of accented Greek
        expect(estimatedTokens('حارس منارة البحر')).toBe(7); // 14
        expect(estimatedTokens('שומר המגדלור בלילה')).toBe(8); // 16
        expect(estimatedTokens('ผู้ดูแลประภาคารริมทะเล')).toBe(11); // 22, 4 of them signs over or under a letter
        expect(estimatedTokens('दीपक की लौ')).toBe(4); // 8, 3 of them vowel signs
        expect(estimatedTokens('შუქურის მცველი')).toBe(6); // 13
        expect(estimatedTokens('የመብራት ቤት ጠባቂ')).toBe(5); // 10
        expect(estimatedTokens('Vell: маяк 魔法')).toBe(5); // 1.3 + 1.6 + 2
    });
});

describe('titles and categories', () => {
    it('reads the category prefix off the comment, in brackets, 【】 or a short "name:"', () => {
        expect(entryTitle({ comment: '[DAL Spirits] Miku Izayoi' })).toBe('Miku Izayoi');
        expect(entryCategory({ comment: '[DAL Spirits] Miku Izayoi' })).toBe('[DAL Spirits]');
        expect(entryTitle({ comment: '角色:惠惠' })).toBe('惠惠');
        expect(entryTitle({ uid: 12 })).toBe('entry 12');
    });
});

describe('the words an entry opens with', () => {
    const opening = content => openingWords({ content });

    it('are its first line, cut between words at 60 characters', () => {
        expect(opening('  Name: Keeper Orrin\r\nAge: 61')).toBe('Name: Keeper Orrin');
        expect(opening('The lighthouse of Vell stands at the mouth of the harbor and burns whale oil.')).toBe('The lighthouse of Vell stands at the mouth of the harbor');
        expect(opening(`${'x'.repeat(59)}y`)).toBe(`${'x'.repeat(59)}y`);
    });

    it('keep the text of a script that writes no spaces, and never half of a character', () => {
        const lamp = '灯塔守望者每晚点亮灯火'.repeat(8);
        expect(opening(`姓名: ${lamp}`)).toBe(`姓名: ${lamp.slice(0, 56)}`);
        expect(opening('🏮'.repeat(10) + '灯'.repeat(80))).toBe('🏮'.repeat(10) + '灯'.repeat(50));
        expect(opening(`${'灯'.repeat(59)}🏮🏮`)).toBe(`${'灯'.repeat(59)}🏮`);
    });

    it('pass over a line that says nothing of the entry: a decorator, a lone tag, a code fence, a rule, a number', () => {
        expect(opening('@@if wren_is_here\n<keeper>\n```yaml\n---\n131\n\nOrrin trims the lamp.\n```\n</keeper>')).toBe('Orrin trims the lamp.');
    });

    it('drop a list number, which the pick could answer in place of its line number, and keep any other number', () => {
        expect(['1. No lamp, no landing.', '2) Ring the bell.', '3、先敲钟', '4.Ring twice.'].map(opening)).toEqual(['No lamp, no landing.', 'Ring the bell.', '先敲钟', 'Ring twice.']);
        expect(['3.5 fathoms at low tide', '1920s lamp room'].map(opening)).toEqual(['3.5 fathoms at low tide', '1920s lamp room']);
    });

    it('are empty when no line says anything', () => {
        expect([undefined, '', ' \n ', '---\n***\n42'].map(opening)).toEqual(['', '', '', '']);
    });
});

describe('sections', () => {
    it('cuts at the strongest heading kind, and keeps an all-capitals line inside its section', () => {
        const content = [
            'Miku sings for the crowd.',
            '---', '[BASIC INFO]', '---',
            'Name: Miku Izayoi',
            '---', '[BEHAVIOR]', '---',
            'PHASE 3 — THE CRACK',
            'She stops singing.',
        ].join('\n');

        const { passages } = splitEntry(content);

        expect(passages.map(passage => passage.section)).toEqual(['(intro)', 'BASIC INFO', 'BEHAVIOR']);
        expect(passages[2].text).toContain('PHASE 3 — THE CRACK');
    });

    it('keeps a section whole up to one and a half windows, and cuts a longer one into units no larger than a window', () => {
        const longSection = ['[HISTORY]', ...Array.from({ length: 6 }, (_, index) => `◆ Beat ${index}: ${words(60)}`)].join('\n');

        const { passages } = splitEntry(longSection, 150);

        expect(passages.length).toBeGreaterThan(1);
        expect(passages.every(passage => passage.section === 'HISTORY')).toBe(true);
        expect(passages.every(passage => estimatedTokens(passage.text) <= 150)).toBe(true);
        expect(passages[0].text.startsWith('[HISTORY]')).toBe(true);
    });

    it('cuts a unit longer than a window at sentence ends, never inside a sentence', () => {
        const sentence = `${words(20)}.`;
        const { passages } = splitEntry(['# Lore', Array.from({ length: 12 }, () => sentence).join(' ')].join('\n'), 60);

        expect(passages.length).toBeGreaterThan(1);
        for (const passage of passages) {
            expect(passage.text.replace(/^# Lore\n/, '').trim().endsWith('.')).toBe(true);
        }
    });

    it('cuts a long section in another alphabet into windows too, every line of it kept', () => {
        const lines = Array.from({ length: 30 }, (_, index) => `Ночь ${index}: смотритель Оррин зажигает лампу на маяке.`);
        const { passages } = splitEntry(lines.join('\n'), 100);

        expect(passages.length).toBeGreaterThan(3);
        expect(passages.every(passage => estimatedTokens(passage.text) <= 100)).toBe(true);
        expect(passages.flatMap(passage => passage.text.split('\n'))).toEqual(lines);
    });

    it('joins a unit smaller than a tenth of the window to the passage before it in the same section', () => {
        const content = ['[RULES]', `◆ First: ${words(120)}`, `◆ Second: ${words(120)}`, '◆ Last'].join('\n');

        const { passages } = splitEntry(content, 200);

        expect(passages.at(-1).text.endsWith('◆ Last')).toBe(true);
        expect(passages.some(passage => passage.text === '◆ Last')).toBe(false);
    });
});

describe('the wrapper frame', () => {
    it('keeps a <tag> wrapper around the whole entry apart, so what is sent can keep the tags balanced', () => {
        const { frame, passages } = splitEntry('<second_character>\n【姓名】\n阿克娅\n</second_character>');

        expect(frame).toEqual({ open: '<second_character>', close: '</second_character>' });
        expect(passages.map(passage => passage.text).join('\n')).not.toContain('second_character');
    });
});

describe('passages as the review numbers them', () => {
    it('gives each passage its section and its place in the entry, under the entry title', () => {
        const { title, passages } = entryPassages({ uid: 4, comment: '[Harbor] Keeper Orrin', content: 'Orrin trims the lamp at dusk.\n## Speech\nHe speaks in short words.' });

        expect(title).toBe('Keeper Orrin');
        expect(passages.map(passage => [passage.section, passage.text])).toEqual([
            ['(intro)', 'Orrin trims the lamp at dusk.'],
            ['Speech', '## Speech\nHe speaks in short words.'],
        ]);
        expect(passages.map(passage => [passage.passageIndex, passage.passageCount])).toEqual([[0, 2], [1, 2]]);
    });
});
