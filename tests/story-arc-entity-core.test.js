/**
 * Tests for StoryArc's entity merges (src/features/eventbase/story-arc-entity-core.js).
 *
 * Guards that:
 *   - events read with the kept name, and the stored events stay as they are,
 *   - a name inside quotation marks stays as the event wrote it, so "she now calls him 「主人」" keeps its meaning with
 *     主人 merged, while the player's message is written inside them too,
 *   - a short name inside a different person's name is left alone, while a full name holding it as a part and a one-off spelling are rewritten,
 *   - a kept name already in a text stays whole, also where another name that stays whole overlaps it,
 *   - the search asks for the other names of anyone the question names, except the rare ones,
 *   - the entity list counts a merged entity once and never loses one that no tag names,
 *   - each category lists the names its own tag holds, and All lists each name of them all once, by the category most of
 *     its events tag it under,
 *   - concepts are read from events of schema 1.4 on, as earlier ones tag themes,
 *   - a name put in a category by hand is listed there alone, whichever tag holds it,
 *   - a person known only by a title is not one of the people in an event that marks the name "title" (sub_tags),
 *     and a title merged into a name still counts for it,
 *   - the events an entity's row counts are the ones its count counted, for every row of every category,
 *   - merging carries a source's own other names, and splitting undoes it,
 *   - a name's spellings that differ only in case are one name, in the list, the hidden names, a merge and the search,
 *   - a Chinese, Japanese, Thai, Lao, Khmer or Burmese name counts only where it stands as a word, so a merged 家 never rewrites or counts 家族,
 *   - a Latin-script name, accented or not, counts only as a whole word, so a merged Zoë never rewrites Zoëlla,
 *   - a Korean name counts only where it starts a word with only particles after it, so a merged 바다 never rewrites 앞바다,
 *   - a name in another script, such as Russian, Greek, Arabic, Hebrew or Hindi, is found inside a longer word, and
 *     written over only as a whole word, so a merged Кит never rewrites Китай,
 *   - an everyday word in such a script is found in any case, and not in the middle of a word it is no part of, as
 *     вор is in говорит,
 *   - a merged everyday word, such as Captain or home, finds its entity's events and is never written over in a text: a
 *     person's wherever the text holds it, a place's or a concept's only where an event tags it,
 *   - a tag or a question's subject that is an everyday word alone reads as its entity's kept name,
 *   - an everyday word is no name: not one the block says it writes otherwise, nor a row of its own once merged,
 *   - a model reading events is told who an everyday word of a person means, once, and not for a word someone says,
 *   - a longer name that holds a place's or a concept's name, such as the king of Vell, is left alone whatever tags it,
 *     while a person's name is written inside a place named for them.
 *
 * A name in a script written without spaces is found where the runtime's word splitter
 * starts and ends a word, and a Korean one where it starts a word followed only by
 * particles. The tests of those paths use plain words in place of names, which stay English.
 */

import { describe, it, expect } from 'vitest';
import {
    ALL_ENTITY_CATEGORIES,
    ENTITY_CATEGORIES,
    buildEntityNameWriter,
    entityNamesInMessage,
    entityNamesLeftAlone,
    entitySearchText,
    eventsBeforeCategory,
    eventsNamingEntity,
    eventsNamingSubject,
    everydayWordNotes,
    everydayWordsOfPeople,
    filterEntities,
    hasEntityMerges,
    isHiddenEntityName,
    listEntities,
    mergeEntityNames,
    separateEntityRows,
    showEntityNameAgain,
    splitEntityName,
    withEntityCategory,
    withKeptEntityNames,
    wordsByKind,
} from '../src/features/eventbase/story-arc-entity-core.js';

/** How names read with these merges, and with no name put in a category unless one is given. */
const rulesOf = (merges, categories = {}, wordKinds = {}) => ({ merges, categories, wordKinds });
/** What writes a text with the kept names of these rules. */
const textWriterOf = (rules, events) => buildEntityNameWriter(rules, events).writeText;
/** A row of listEntities for the people, with no category chosen by hand. */
const personRow = (name, eventCount, otherNames = []) => ({ name, otherNames, everydayWords: [], isEverydayWord: false, eventCount, category: 'people', isCategoryChosen: false });

describe('buildEntityNameWriter', () => {
    it('writes every other name as its kept name', () => {
        const writeName = textWriterOf(rulesOf({ Rose: ['Rosie', '玫瑰'] }));
        expect(writeName('Rosie met 玫瑰 and Rose')).toBe('Rose met Rose and Rose');
    });

    it('leaves text alone with no merges', () => {
        expect(textWriterOf(rulesOf({}))('Rosie')).toBe('Rosie');
    });

    it('takes a Latin name only as a whole word, in any case', () => {
        const writeName = textWriterOf(rulesOf({ Rose: ['Dorin'] }));
        expect(writeName('DORIN and Dorinda, Dorin的劍')).toBe('Rose and Dorinda, Rose的劍');
    });

    it('takes an accented Latin name only as a whole word, in any case', () => {
        const writeName = textWriterOf(rulesOf({ Rose: ['Zoë'] }));
        expect(writeName('Zoëlla, ZOË, 見Zoë and Zoë的劍')).toBe('Zoëlla, Rose, 見Rose and Rose的劍');
    });

    it('counts an accent mark written apart from its letter as part of the word', () => {
        const writeName = textWriterOf(rulesOf({ Rose: ['Zoe', 'Lou'] }));
        expect(writeName('Zoë and Zoe')).toBe('Zoë and Rose');
        expect(writeName('AndréLou and Lou')).toBe('AndréLou and Rose');
    });

    it('prefers the longest name where names overlap', () => {
        const writeName = textWriterOf(rulesOf({ 雪: ['石頭·藍', '石頭'] }));
        expect(writeName('石頭·藍 見 石頭')).toBe('雪 見 雪');
    });

    it('leaves a different person\'s longer name alone, when several events tag it', () => {
        const events = Array.from({ length: 3 }, () => ({ characters: ['大石頭'] }));
        const writeName = textWriterOf(rulesOf({ 雪: ['石頭'] }), events);
        expect(writeName('石頭 和 大石頭')).toBe('雪 和 大石頭');
    });

    it('takes a one-off spelling, such as the name with a title on it', () => {
        const events = [{ characters: ['女神石頭'] }, { characters: ['石頭女神'] }];
        const writeName = textWriterOf(rulesOf({ 雪: ['石頭'] }), events);
        expect(writeName('女神石頭 和 石頭女神')).toBe('女神雪 和 雪女神');
    });

    it('rewrites a full name that holds the other name as a part', () => {
        const events = Array.from({ length: 3 }, () => ({ characters: ['石頭·霜'] }));
        const writeName = textWriterOf(rulesOf({ 雪: ['石頭'] }), events);
        expect(writeName('石頭·霜')).toBe('雪·霜');
    });

    it.each([
        ['in Chinese', { 大石頭: ['石頭'] }, '大石頭 又名 石頭', '大石頭 又名 大石頭'],
        ['in Chinese, as one of its parts', { '石頭·霜': ['石頭'] }, '石頭·霜 又名 石頭', '石頭·霜 又名 石頭·霜'],
        ['in Latin letters', { 'Rose Smith': ['Rose'] }, 'Rose Smith met Rose', 'Rose Smith met Rose Smith'],
        ['in Latin letters, in another case', { 'Rose Smith': ['rose'] }, 'ROSE SMITH met Rose', 'ROSE SMITH met Rose Smith'],
        ['in Latin letters, at its end', { 'Rose Smith': ['Smith'] }, 'Rose Smith\'s boat, Smith', 'Rose Smith\'s boat, Rose Smith'],
        ['in two scripts', { 'Rose·石頭': ['Rose'] }, 'Rose·石頭 見 Rose', 'Rose·石頭 見 Rose·石頭'],
        ['in Korean', { '대장 바다': ['바다'] }, '대장 바다가 바다를', '대장 바다가 대장 바다를'],
    ])('leaves a kept name that holds an other name whole, %s', (_script, merges, stored, written) => {
        const writeName = textWriterOf(rulesOf(merges));
        expect(writeName(stored)).toBe(written);
        expect(writeName(written)).toBe(written);
    });

    it('leaves another entity\'s kept name whole', () => {
        const writeName = textWriterOf(rulesOf({ 'Rose Smith': ['Rosie'], Ivy: ['Rose'] }));
        expect(writeName('Rose Smith met Rose and Rosie')).toBe('Rose Smith met Ivy and Rose Smith');
    });

    it('leaves a kept name whole where an other name runs into it or out of it', () => {
        const writeName = textWriterOf(rulesOf({ 'Rose Smith': ['Rose', 'Lady Rose', 'Smith-san'] }));
        expect(writeName('Lady Rose Smith met Lady Rose')).toBe('Lady Rose Smith met Rose Smith');
        expect(writeName('Rose Smith-san met Smith-san')).toBe('Rose Smith-san met Rose Smith');
        expect(textWriterOf(rulesOf({ 大石頭: ['石頭同學'] }))('大石頭同學 見 石頭同學')).toBe('大石頭同學 見 大石頭');
    });

    it.each([
        ['another kept name', rulesOf({ 'Rose Smith': ['Rose'], 'Smith Hall': ['Hall'] }), 'Rose Smith Hall met Hall', 'Rose Smith Hall met Smith Hall'],
        ['an everyday word', rulesOf({ 'Elena Vale': ['Elena', 'Vale'] }, {}, { 'queen elena': 'everyday_word' }), 'Queen Elena Vale met Vale', 'Queen Elena Vale met Elena Vale'],
        ['its own merged title that several events tag', rulesOf({ '石頭·霜': ['石頭', '女王石頭'] }), '女王石頭·霜 見 女王石頭', '女王石頭·霜 見 石頭·霜'],
        ['a different person\'s longer name', rulesOf({ '石頭·霜': ['石頭', '霜'] }), '女王石頭·霜 見 霜', '女王石頭·霜 見 石頭·霜'],
    ])('leaves a kept name whole where %s overlaps it', (_overlapping, rules, stored, written) => {
        const events = Array.from({ length: 3 }, () => ({ characters: ['女王石頭'] }));
        const writeName = textWriterOf(rules, events);
        expect(writeName(stored)).toBe(written);
        expect(writeName(written)).toBe(written);
    });

    it('takes an other name that holds the whole kept name', () => {
        expect(textWriterOf(rulesOf({ Rose: ['Rose Smith'] }))('Rose Smith met Rose')).toBe('Rose met Rose');
        expect(textWriterOf(rulesOf({ 'Rose Smith': ['Rose', 'Rose Smith-san'] }))('Rose Smith-san met Rose')).toBe('Rose Smith met Rose Smith');
    });

    it('takes a place name inside a longer place tag', () => {
        const events = [{ locations: ['河谷村.大宅'] }];
        const writeName = textWriterOf(rulesOf({ Valley: ['河谷'] }), events);
        expect(writeName('河谷村.大宅')).toBe('Valley村.大宅');
    });

    it('takes a Chinese or Japanese name only where it stands as a word, never inside a longer word', () => {
        const writeName = textWriterOf(rulesOf({ 雪: ['家', '我'] }));
        expect(writeName('家族 大家 自家料理 他回到家了')).toBe('家族 大家 自家料理 他回到雪了');
        expect(writeName('我們 自我介紹 注意到我沒有')).toBe('我們 自我介紹 注意到雪沒有');
        expect(writeName('家族の写真 母は家に帰った')).toBe('家族の写真 母は雪に帰った');
        const writeKanaName = textWriterOf(rulesOf({ Sky: ['ソラ'], Bloom: ['さくら'] }));
        expect(writeKanaName('ソラマメを食べた ソラが来た さくらんぼ さくらが咲いた')).toBe('ソラマメを食べた Skyが来た さくらんぼ Bloomが咲いた');
    });

    it('takes a Thai, Lao, Khmer or Burmese name only where it stands as a word, never inside a longer word', () => {
        // river, mother goes to market | parents, mother goes | star, beautiful flower | riverbank, big river
        expect(textWriterOf(rulesOf({ Mother: ['แม่'] }))('แม่น้ำ แม่ไปตลาด')).toBe('แม่น้ำ Motherไปตลาด');
        expect(textWriterOf(rulesOf({ Mother: ['ແມ່'] }))('ພໍ່ແມ່ ແມ່ໄປ')).toBe('ພໍ່ແມ່ Motherໄປ');
        expect(textWriterOf(rulesOf({ Flower: ['ផ្កា'] }))('ផ្កាយ ផ្កាស្អាត')).toBe('ផ្កាយ Flowerស្អាត');
        expect(textWriterOf(rulesOf({ River: ['မြစ်'] }))('မြစ်ကမ်း မြစ်ကြီး')).toBe('မြစ်ကမ်း Riverကြီး');
    });

    it('takes a Korean name where it starts a word, with only particles after it in that word', () => {
        const writeName = textWriterOf(rulesOf({ Sea: ['바다'], Tree: ['나무'], Heaven: ['하늘'] }));
        // the sea is seen, offshore, a seal, in the sea | trees, a pine, a woodcutter, a tree. | to heaven, sky blue
        expect(writeName('바다가 보인다 앞바다 바다표범 바다에서는')).toBe('Sea가 보인다 앞바다 바다표범 Sea에서는');
        expect(writeName('나무들이 소나무 나무꾼 나무.')).toBe('Tree들이 소나무 나무꾼 Tree.');
        expect(writeName('하늘님께 하늘색')).toBe('Heaven님께 하늘색');
    });

    it('still reads a one-syllable Korean name inside a word that looks like it with a particle', () => {
        // I too, a country, age: 나이 reads as 나 with the particle 이
        expect(textWriterOf(rulesOf({ Self: ['나'] }))('나도 나라 나이')).toBe('Self도 나라 Self이');
    });

    it('takes a Chinese or Korean name that touches a Latin letter, as no space parts them', () => {
        // at Mira's home | Sea TV
        expect(textWriterOf(rulesOf({ Home: ['家'], Sea: ['바다'] }))('在Mira家, 바다TV')).toBe('在MiraHome, SeaTV');
    });

    it.each([
        // the whale sees China, "the whale", a tunic, no whale, WHALE!
        ['Russian', 'Кит', 'Кит видит Китай. «Кит», китель, нет Кита, КИТ!', 'Whale видит Китай. «Whale», китель, нет Кита, Whale!'],
        // light and a luminary, the light
        ['Greek', 'Φως', 'Φως και Φωστήρας, το Φως.', 'Whale και Φωστήρας, το Whale.'],
        // the moon came, and the moon with it, its moon, and a moon
        ['Arabic', 'قمر', 'وصل قمر، وقمر معه، قمره وقمرٌ', 'وصل Whale، وقمر معه، قمره وقمرٌ'],
        // the moon came, and the moon with it, a monthly
        ['Hebrew', 'ירח', 'ירח הגיע, וירח איתו, ירחון', 'Whale הגיע, וירח איתו, ירחון'],
        // the lotus said, Kamala came, the lotus.
        ['Hindi', 'कमल', 'कमल ने कहा, कमला आई, कमल।', 'Whale ने कहा, कमला आई, Whale।'],
    ])('writes a %s name only where it is a whole word, no letter or accent mark touching it', (_script, name, stored, written) => {
        expect(textWriterOf(rulesOf({ Whale: [name] }))(stored)).toBe(written);
    });

    it('writes such a name next to a script with no spaces, and before a Korean particle', () => {
        expect(textWriterOf(rulesOf({ Whale: ['Кит'] }))('Кит的劍, 見Кит, Китの剣, Кит이 왔다')).toBe('Whale的劍, 見Whale, Whaleの剣, Whale이 왔다');
    });

    it('writes the shorter of two such names where the longer one goes on past its end', () => {
        const writeName = textWriterOf(rulesOf({ Whale: ['Кит', 'Кит Бел'] }));
        expect(writeName('Кит Белый спит, Кит Бел спит')).toBe('Whale Белый спит, Whale спит');
    });

    it('leaves a kept name of such a script whole, with an ending on it too', () => {
        const writeName = textWriterOf(rulesOf({ 'قمر الليل': ['قمر'], 'Кит Белый': ['Кит'] }));
        expect(writeName('قمر الليل وقمر الليلي، قمر')).toBe('قمر الليل وقمر الليلي، قمر الليل');
        expect(writeName('قمر الليلي، Кит Белый, Кит')).toBe('قمر الليلي، Кит Белый, Кит Белый');
    });
});

describe('buildEntityNameWriter, a name inside quotation marks', () => {
    const writeName = textWriterOf(rulesOf({ Rose: ['Master', '主人', '石頭'] }));

    it.each([
        ['「」', '石頭要她稱自己為「主人」，主人 很高興', 'Rose要她稱自己為「主人」，Rose 很高興'],
        ['『』', '石頭要她稱自己為『主人』', 'Rose要她稱自己為『主人』'],
        ['“”', 'She calls him “Master” now, and Master agrees', 'She calls him “Master” now, and Rose agrees'],
        ['""', 'She calls him "Master" now, and Master agrees', 'She calls him "Master" now, and Rose agrees'],
    ])('stays as the event wrote it, in %s', (_marks, stored, written) => {
        expect(writeName(stored)).toBe(written);
    });

    it('stays in a longer quotation, and between two of them it is written', () => {
        expect(writeName('"Good morning, Master," she said. Master said "Master who?"')).toBe('"Good morning, Master," she said. Rose said "Master who?"');
    });

    it('stays to the end of a quotation that holds others', () => {
        expect(writeName('「a『Master』b「Master」Master」 Master')).toBe('「a『Master』b「Master」Master」 Rose');
    });

    it('is written where a mark has no partner on its line', () => {
        expect(writeName('「unclosed Master\nRESULT: Master said 「Master」')).toBe('「unclosed Rose\nRESULT: Rose said 「Master」');
        expect(writeName('closed Master」 and "Master')).toBe('closed Rose」 and "Rose');
        expect(writeName('unclosed "Master\nRESULT: Master said "Master"')).toBe('unclosed "Rose\nRESULT: Rose said "Master"');
    });

    it('does not take a name that holds the marks itself for a quoted one', () => {
        expect(textWriterOf(rulesOf({ '「鐵」石頭': ['石頭'] }))('「鐵」石頭 又名 石頭')).toBe('「鐵」石頭 又名 「鐵」石頭');
        expect(textWriterOf(rulesOf({ Rose: ['「鐵」'] }))('「鐵」來了')).toBe('Rose來了');
    });

    it('is written in a player\'s message, which is mostly speech', () => {
        expect(writeName('"Where is Master?" I ask', { shouldWriteQuotedNames: true })).toBe('"Where is Rose?" I ask');
    });
});

describe('entityNamesLeftAlone', () => {
    it('names the longer names that stay their own', () => {
        const events = Array.from({ length: 3 }, () => ({ characters: ['大石頭', '石頭·霜', 'Tom'] }));
        expect(entityNamesLeftAlone(rulesOf({ 雪: ['石頭'] }), [...events, { characters: ['女神石頭'] }])).toEqual(['大石頭']);
    });

    it('names the kept names that hold an other name, a Latin one only as a whole word', () => {
        expect(entityNamesLeftAlone(rulesOf({ 'Rose Smith': ['Rosie'], Roseanne: ['Annie'], Ivy: ['rose'] }), [])).toEqual(['Rose Smith']);
        expect(entityNamesLeftAlone(rulesOf({ '石頭·霜': ['石頭'] }), [])).toEqual(['石頭·霜']);
    });
});

describe('withKeptEntityNames', () => {
    it('rewrites what a reader sees, thread names too, and leaves the stored events unchanged', () => {
        const stored = [{
            _hash: 1,
            event_id: 'Rosie-1',
            text: 'Rosie wins',
            cause: 'Rosie trains',
            characters: ['Rosie', 'Tom'],
            story_links: [{ event_id: 'x', type: 'continues', thread: 'Rosie trains' }],
        }];
        const [written] = withKeptEntityNames(stored, buildEntityNameWriter(rulesOf({ Rose: ['Rosie'] })));
        expect(written.text).toBe('Rose wins');
        expect(written.cause).toBe('Rose trains');
        expect(written.characters).toEqual(['Rose', 'Tom']);
        expect(written.story_links[0].thread).toBe('Rose trains');
        expect(written.event_id).toBe('Rosie-1');
        expect(stored[0].text).toBe('Rosie wins');
        expect(stored[0].story_links[0].thread).toBe('Rosie trains');
    });

    it('leaves what each field quotes as the event wrote it', () => {
        const [written] = withKeptEntityNames([{
            text: 'Rosie is called "Rosie"',
            summary: 'Rosie asks to be called "Rosie"',
            result: 'Tom calls Rosie "Rosie"',
            characters: ['Rosie'],
            story_links: [{ event_id: 'x', type: 'continues', thread: 'Why Rosie is "Rosie"' }],
        }], buildEntityNameWriter(rulesOf({ Rose: ['Rosie'] })));
        expect(written).toEqual({
            text: 'Rose is called "Rosie"',
            summary: 'Rose asks to be called "Rosie"',
            result: 'Tom calls Rose "Rosie"',
            characters: ['Rose'],
            story_links: [{ event_id: 'x', type: 'continues', thread: 'Why Rose is "Rosie"' }],
        });
    });
});

describe('entitySearchText', () => {
    const eventsHolding = (name, count) => Array.from({ length: count }, () => ({ text: `${name} acts` }));

    it('adds the other names of someone the question names', () => {
        const storedEvents = [...eventsHolding('Rose', 5), ...eventsHolding('Rosa', 5)];
        expect(entitySearchText({ queryText: 'How did Rose win?', subject: '', nameRules: rulesOf({ Rose: ['Rosa'] }), storedEvents })).toBe('How did Rose win? Rosa');
    });

    it('adds them when only the subject names the entity', () => {
        const storedEvents = [...eventsHolding('Rose', 5), ...eventsHolding('Rosa', 5)];
        expect(entitySearchText({ queryText: 'How did you win?', subject: 'rose', nameRules: rulesOf({ Rose: ['Rosa'] }), storedEvents })).toBe('How did you win? Rose Rosa');
    });

    it('leaves a rare name out of the search', () => {
        const storedEvents = [...eventsHolding('Rose', 95), ...eventsHolding('Rosie', 5), ...eventsHolding('Rosa', 20)];
        expect(entitySearchText({ queryText: 'How did Rose win?', subject: '', nameRules: rulesOf({ Rose: ['Rosie', 'Rosa'] }), storedEvents })).toBe('How did Rose win? Rosa');
    });

    it('adds the main name when the question uses the rare one', () => {
        const storedEvents = [...eventsHolding('Rose', 95), ...eventsHolding('Rosie', 5)];
        expect(entitySearchText({ queryText: 'How did Rosie win?', subject: '', nameRules: rulesOf({ Rose: ['Rosie'] }), storedEvents })).toBe('How did Rosie win? Rose');
    });

    it('changes nothing for a question about someone else', () => {
        const storedEvents = eventsHolding('Rose', 5);
        expect(entitySearchText({ queryText: 'How did Tom win?', subject: 'Tom', nameRules: rulesOf({ Rose: ['Rosa'] }), storedEvents })).toBe('How did Tom win?');
    });

    it('finds a name in the question in any case, and a Latin name only as a whole word', () => {
        const storedEvents = [...eventsHolding('Rose', 5), ...eventsHolding('Rosa', 5)];
        expect(entitySearchText({ queryText: 'How did rose win?', subject: '', nameRules: rulesOf({ Rose: ['Rosa'] }), storedEvents })).toBe('How did rose win? Rosa');
        expect(entitySearchText({ queryText: 'How did Rosalind win?', subject: '', nameRules: rulesOf({ Rose: ['Rosa'] }), storedEvents })).toBe('How did Rosalind win?');
    });

    it('finds a Chinese name in the question only where it stands as a word', () => {
        const storedEvents = [...eventsHolding('雪', 5), ...eventsHolding('家', 5)];
        expect(entitySearchText({ queryText: '家族的事情', subject: '', nameRules: rulesOf({ 雪: ['家'] }), storedEvents })).toBe('家族的事情');
        expect(entitySearchText({ queryText: '他回到家了', subject: '', nameRules: rulesOf({ 雪: ['家'] }), storedEvents })).toBe('他回到家了 雪');
    });
});

describe('entityNamesInMessage', () => {
    it('names the other names a message uses', () => {
        expect(entityNamesInMessage('Rosie and Tom', rulesOf({ Rose: ['Rosie', 'Rosa'] }))).toEqual([{ name: 'Rosie', keptName: 'Rose' }]);
    });

    it('names a Korean other name only where the message starts a word with it', () => {
        expect(entityNamesInMessage('앞바다에 갔다', rulesOf({ Sea: ['바다'] }))).toEqual([]);
        expect(entityNamesInMessage('바다에 갔다', rulesOf({ Sea: ['바다'] }))).toEqual([{ name: '바다', keptName: 'Sea' }]);
    });

    it('names an accented other name only where the message uses it as a whole word', () => {
        expect(entityNamesInMessage('Zoëy and Zoëlla met Renée', rulesOf({ Rose: ['Zoë', 'Renée'] }))).toEqual([{ name: 'Renée', keptName: 'Rose' }]);
    });

    it('names a Chinese other name only where the message uses it as a word', () => {
        expect(entityNamesInMessage('大家好，我們走吧', rulesOf({ 雪: ['家', '我'] }))).toEqual([]);
        expect(entityNamesInMessage('我說', rulesOf({ 雪: ['家', '我'] }))).toEqual([{ name: '我', keptName: '雪' }]);
    });
});

describe('listEntities', () => {
    const events = [
        { text: 'Rose', characters: ['Rose', 'Tom'], locations: ['Bay'] },
        { text: 'Rosa', characters: ['Rosa'] },
        { text: 'Rose and Rosa', characters: ['Rose', 'Rosa'] },
        { text: 'Tom', characters: ['Tom ', 'Tom'] },
    ];

    it('lists one category, most named first, counting a tag once per event', () => {
        expect(listEntities(events, rulesOf({}), 'people')).toEqual([personRow('Rosa', 2), personRow('Rose', 2), personRow('Tom', 2)]);
    });

    it('shows a merged entity once, counting each event naming it once', () => {
        expect(listEntities(events, rulesOf({ Rose: ['Rosa'] }), 'people')).toEqual([personRow('Rose', 3, ['Rosa']), personRow('Tom', 2)]);
    });

    it('counts a merged Chinese name only in events whose text uses it as a word', () => {
        const chineseEvents = [
            { text: '雪 走了', characters: ['雪'] },
            { text: '他回到家了', characters: ['家'] },
            { text: '家族 的 事', characters: ['Tom'] },
        ];
        expect(listEntities(chineseEvents, rulesOf({ 雪: ['家'] }), 'people')[0]).toEqual(personRow('雪', 2, ['家']));
    });

    it('keeps a merged entity no tag names, under people and All, so it can be split again', () => {
        const rules = rulesOf({ Harbour: ['Port'] });
        expect(listEntities(events, rules, 'people')[3]).toEqual(personRow('Harbour', 0, ['Port']));
        expect(listEntities(events, rules, ALL_ENTITY_CATEGORIES)).toContainEqual(personRow('Harbour', 0, ['Port']));
        expect(listEntities(events, rules, 'locations').map(row => row.name)).toEqual(['Bay']);
    });

    it('lists a name that is also a word every object knows', () => {
        const rows = listEntities([{ text: 'the constructor', characters: ['constructor'] }], rulesOf({}), 'people');
        expect(rows).toEqual([personRow('constructor', 1)]);
    });

    const casedEvents = [
        { text: 'Rose', characters: ['Rose'] },
        { text: 'Rose', characters: ['Rose', 'rose'] },
        { text: 'ROSE', characters: ['ROSE'] },
        { text: 'Rosie', characters: ['Rosie'] },
    ];

    it('lists a name\'s spellings that differ only in case as one row, in the spelling most events tag', () => {
        expect(listEntities(casedEvents, rulesOf({}), 'people')).toEqual([personRow('Rose', 3), personRow('Rosie', 1)]);
    });

    it('shows a merged entity by its kept name, whichever spelling the events tag', () => {
        expect(listEntities(casedEvents, rulesOf({ rose: ['Rosie'] }), 'people')).toEqual([personRow('rose', 4, ['Rosie'])]);
        expect(listEntities(casedEvents, rulesOf({ Tom: ['ROSE'] }), 'people')).toEqual([personRow('Tom', 3, ['ROSE']), personRow('Rosie', 1)]);
    });
});

describe('listEntities, by category', () => {
    const events = [
        { text: 'Mara rows to Vell Harbor', characters: ['Mara'], locations: ['Vell Harbor'], concepts: ['trust'], schema_version: 1.3 },
        { text: 'the Tidewatch meets at Vell Harbor', characters: [], locations: ['Vell Harbor', 'Tidewatch'], concepts: ['Tidewatch'], schema_version: 1.4 },
        { text: 'Mara joins the Tidewatch', characters: ['Mara'], locations: [], concepts: ['Tidewatch', 'Ember Accord'], schema_version: 1.4 },
        { text: 'Vell Harbor burns', characters: ['Vell Harbor'], locations: ['Vell Harbor'], schema_version: 1.4 },
    ];
    const namesAndCounts = (category, rules = rulesOf({})) => listEntities(events, rules, category).map(row => [row.name, row.eventCount]);
    const categoryInAll = (name, rules) => listEntities(events, rules, ALL_ENTITY_CATEGORIES).find(row => row.name === name).category;

    it('lists the names its own tag holds, a name tagged under two in both', () => {
        expect(namesAndCounts('people')).toEqual([['Mara', 2], ['Vell Harbor', 1]]);
        expect(namesAndCounts('locations')).toEqual([['Vell Harbor', 3], ['Tidewatch', 1]]);
        expect(namesAndCounts('concepts')).toEqual([['Tidewatch', 2], ['Ember Accord', 1]]);
    });

    it('lists every name once for All, counting an event once, by the category most of its events tag it under', () => {
        expect(listEntities(events, rulesOf({}), ALL_ENTITY_CATEGORIES)).toEqual([
            { name: 'Vell Harbor', otherNames: [], everydayWords: [], isEverydayWord: false, eventCount: 3, category: 'locations', isCategoryChosen: false },
            personRow('Mara', 2),
            { name: 'Tidewatch', otherNames: [], everydayWords: [], isEverydayWord: false, eventCount: 2, category: 'concepts', isCategoryChosen: false },
            { name: 'Ember Accord', otherNames: [], everydayWords: [], isEverydayWord: false, eventCount: 1, category: 'concepts', isCategoryChosen: false },
        ]);
    });

    it('takes people before locations before concepts where the events tie', () => {
        const tied = [{ text: 'Vell', characters: ['Vell'], locations: ['Vell'], concepts: ['Vell'], schema_version: 1.4 }];
        expect(listEntities(tied, rulesOf({}), ALL_ENTITY_CATEGORIES)[0].category).toBe('people');
        expect(listEntities([{ ...tied[0], characters: [] }], rulesOf({}), ALL_ENTITY_CATEGORIES)[0].category).toBe('locations');
    });

    it('leaves out the concepts of events before schema 1.4, which are themes, and names those events', () => {
        expect(namesAndCounts('concepts').map(([name]) => name)).not.toContain('trust');
        expect(namesAndCounts(ALL_ENTITY_CATEGORIES).map(([name]) => name)).not.toContain('trust');
        expect(eventsBeforeCategory(events, 'concepts')).toEqual([events[0]]);
        expect(eventsBeforeCategory([{ concepts: ['trust'] }, { concepts: [] }, {}], 'concepts')).toEqual([{ concepts: ['trust'] }]);
        for (const category of ['people', 'locations', ALL_ENTITY_CATEGORIES]) expect(eventsBeforeCategory(events, category)).toEqual([]);
    });

    it('shows a merged entity under the categories that tag one of its names, counting every event naming it', () => {
        const rules = rulesOf({ 'Vell Harbor': ['Tidewatch'] });
        for (const category of ['people', 'locations', 'concepts', ALL_ENTITY_CATEGORIES]) expect(namesAndCounts(category, rules)).toContainEqual(['Vell Harbor', 4]);
        expect(namesAndCounts('concepts', rulesOf({ Mara: ['Marigold'] })).map(([name]) => name)).not.toContain('Mara');
    });

    it('lists a name put in a category by hand there alone, with every event that tags it, whichever tag holds it', () => {
        const rules = rulesOf({}, { tidewatch: 'people' });
        expect(namesAndCounts('people', rules)).toContainEqual(['Tidewatch', 2]);
        expect(namesAndCounts('locations', rules).map(([name]) => name)).not.toContain('Tidewatch');
        expect(namesAndCounts('concepts', rules).map(([name]) => name)).not.toContain('Tidewatch');
        expect(listEntities(events, rules, 'people').find(row => row.name === 'Tidewatch')).toEqual({ ...personRow('Tidewatch', 2), isCategoryChosen: true });
        expect(categoryInAll('Tidewatch', rules)).toBe('people');
    });

    it('goes by the category of a merged entity\'s kept name, and back to the other name\'s own once split', () => {
        const categories = { tidewatch: 'people', 'vell harbor': 'concepts' };
        expect(categoryInAll('Vell Harbor', rulesOf({ 'Vell Harbor': ['Tidewatch'] }, categories))).toBe('concepts');
        expect(categoryInAll('Tidewatch', rulesOf({}, categories))).toBe('people');
    });

    it('puts a merged entity no tag names where the user put it', () => {
        const rules = rulesOf({ Harbour: ['Port'] }, { harbour: 'locations' });
        expect(namesAndCounts('locations', rules)).toContainEqual(['Harbour', 0]);
        expect(namesAndCounts('people', rules).map(([name]) => name)).not.toContain('Harbour');
    });

    it('goes by its tags for a name saved in a category there is not', () => {
        expect(categoryInAll('Tidewatch', rulesOf({}, { tidewatch: 'factions' }))).toBe('concepts');
        expect(categoryInAll('Tidewatch', rulesOf({}, { tidewatch: 'constructor' }))).toBe('concepts');
    });
});

/** The word kinds that make each of these words an everyday word. */
const everydayWords = (...words) => Object.fromEntries(words.map(word => [word.toLowerCase(), 'everyday_word']));

describe('an everyday word merged into a person', () => {
    const rules = rulesOf({ 'Rowan Vale': ['Rowan', 'Captain', '主人'] }, {}, { rowan: 'name', ...everydayWords('captain', '主人') });
    const events = [
        { text: 'Rowan rows out', characters: ['Rowan'] },
        { text: 'the Captain sleeps', characters: ['Captain'], keywords: ['Captain'] },
        { text: 'She now calls him "Captain"', characters: ['Mira'] },
        { text: 'Mira waits', characters: ['Mira'], concepts: ['Captain'], schema_version: 1.4 },
        { text: '她替主人開門', characters: ['主人'] },
        { text: 'Captains drill at dawn', characters: [] },
    ];

    it('is never written over in a text, while his names are', () => {
        const write = textWriterOf(rules, events);
        expect(write('Rowan said the Captain was out')).toBe('Rowan Vale said the Captain was out');
        expect(write('她替主人開門，Rowan 笑了')).toBe('她替主人開門，Rowan Vale 笑了');
        expect(write('"Where is the Captain, Rowan?"', { shouldWriteQuotedNames: true })).toBe('"Where is the Captain, Rowan Vale?"');
    });

    it('reads as his name where it is his tag alone, and as written everywhere else', () => {
        const read = withKeptEntityNames(events, buildEntityNameWriter(rules, events));
        expect(read.map(event => event.characters)).toEqual([['Rowan Vale'], ['Rowan Vale'], ['Mira'], ['Mira'], ['Rowan Vale'], []]);
        expect(read[1]).toMatchObject({ text: 'the Captain sleeps', keywords: ['Captain'] });
        expect(read[3].concepts).toEqual(['Captain']);
        expect(buildEntityNameWriter(rules, events).writeTag('the Captain of Rowan', 'people')).toBe('the Captain of Rowan Vale');
    });

    it('finds every event whose text holds it as a word, inside quotation marks too', () => {
        expect(eventsNamingEntity(events, rules, 'Rowan Vale', 'people')).toEqual([events[0], events[1], events[2], events[4]]);
        expect(eventsNamingEntity(events, rules, 'captain', 'people')).toHaveLength(4);
    });

    it('is found in no longer word of a script whose names keep to words', () => {
        // the hero of the story enters, holding the word for master, and then the master comes: in Chinese, in Korean
        const held = ['主人公登場', '주인공이 나온다', '主人來了', '주인이 왔다'].map(text => ({ text, characters: [] }));
        const masters = rulesOf({ 'Rowan Vale': ['主人', '주인'] }, {}, everydayWords('主人', '주인'));
        expect(eventsNamingEntity(held, masters, 'Rowan Vale', 'people')).toEqual(held.slice(2));
    });

    it('finds an event that tags it and does not hold it in its text', () => {
        const tagged = [...events, { text: 'He rows home', characters: ['Captain'] }];
        expect(eventsNamingEntity(tagged, rules, 'Rowan Vale', 'people')).toContain(tagged.at(-1));
    });

    it('is on his row apart from his names, and never a row of its own', () => {
        const [row, ...others] = listEntities(events, rules, 'people');
        expect(row).toEqual({ ...personRow('Rowan Vale', 4, ['Rowan']), everydayWords: ['Captain', '主人'] });
        expect(others).toEqual([personRow('Mira', 2)]);
        expect(listEntities(events, rules, 'concepts')).toEqual([]);
        expect(listEntities(events, rules, ALL_ENTITY_CATEGORIES).map(each => each.name)).toEqual(['Rowan Vale', 'Mira']);
    });

    it('is searched for with his names, and asks for them', () => {
        expect(entitySearchText({ queryText: 'Where is Rowan?', subject: '', nameRules: rules, storedEvents: events })).toBe('Where is Rowan? Captain 主人');
        expect(entitySearchText({ queryText: 'Where is the Captain?', subject: '', nameRules: rules, storedEvents: events })).toBe('Where is the Captain? Rowan 主人');
    });

    it('is no name the block says it writes otherwise', () => {
        expect(entityNamesInMessage('Captain Rowan', rules)).toEqual([{ name: 'Rowan', keptName: 'Rowan Vale' }]);
    });
});

describe('an everyday word merged into a person, in a script with no rule of its own for names', () => {
    const eventsWith = texts => texts.map(text => ({ text, characters: ['Mira'] }));
    const textsFound = (word, texts) => {
        const rules = rulesOf({ 'Rowan Vale': [word] }, {}, everydayWords(word.toLowerCase()));
        return eventsNamingEntity(eventsWith(texts), rules, 'Rowan Vale', 'people').map(event => event.text);
    };

    it.each([
        // the master came in | she calls the master | MASTER | without a master (one word)
        ['Russian', 'Хозяин', ['Хозяин вошёл', 'Она зовёт хозяина', 'ХОЗЯИН!'], ['бесхозяин', 'хозяйка вошла']],
        ['Russian, in small letters', 'хозяин', ['Хозяин вошёл', 'Хозяину пора'], ['бесхозяин']],
        // the thief runs | she says (вор stands inside говорит)
        ['Russian, inside other words', 'вор', ['Вор бежит', 'поймали вора'], ['она говорит', 'забор, двор']],
        ['Greek', 'ο αφέντης', ['Ο αφέντης μπήκε', 'Μπήκε ο αφέντης'], ['ο αφέντη']],
        // the master came | and the master | my master
        ['Arabic', 'السيد', ['وصل السيد', 'والسيد معه'], ['سيدي هنا']],
        ['Hebrew', 'אדון', ['אדון הגיע', 'האדון הגיע'], ['אדמה']],
        ['Hindi', 'स्वामी', ['स्वामी आए', 'महास्वामी आए'], ['स्वाद']],
    ])('is found in any case and with what its language joins to it: %s', (_script, word, held, notHeld) => {
        expect(textsFound(word, [...held, ...notHeld])).toEqual(held);
    });

    it.each([
        // I left, and I stayed | they wait for me, an apple, poison
        ['я', ['Я ушёл', 'а я остался', '你好я'], ['меня ждут', 'Яблоко', 'яд']],
        ['он', ['Он ушёл'], ['она ушла', 'звон', 'они']],
        ['هو', ['هو هنا'], ['هواء بارد', 'جمهور']],
        ['वह', ['वह आया'], ['वहाँ जाओ']],
    ])('counts only as a whole word when it is as short as a pronoun: %s', (word, held, notHeld) => {
        expect(textsFound(word, [...held, ...notHeld])).toEqual(held);
    });

    it('is told of, and asks for his names, by the same rule', () => {
        const people = [{ word: 'Хозяин', keptName: 'Rowan Vale' }, { word: 'я', keptName: 'Rowan Vale' }];
        expect(everydayWordNotes('Мира ждёт хозяина, меня ждут', people)).toEqual(['Хозяин usually means Rowan Vale here.']);
        const rules = rulesOf({ 'Rowan Vale': ['Хозяин', 'я'] }, {}, everydayWords('хозяин', 'я'));
        const events = eventsWith(['Rowan Vale спит', 'Хозяин спит', 'меня ждут']);
        expect(entitySearchText({ queryText: 'Кто ждёт хозяина?', subject: '', nameRules: rules, storedEvents: events })).toBe('Кто ждёт хозяина? Rowan Vale');
        expect(entitySearchText({ queryText: 'Кто ждёт меня?', subject: '', nameRules: rules, storedEvents: events })).toBe('Кто ждёт меня?');
    });
});

describe('an everyday word merged into a place or a concept', () => {
    const rules = rulesOf({ 'Fern Cottage': ['the Fern', 'home', '家'], 'Harbor Rowing Club': ['the club'] }, {}, everydayWords('home', '家', 'the club'));
    const events = [
        { text: 'Mira sails home', characters: ['Mira'], locations: ['home'] },
        { text: 'Tom walks home to his mother', characters: ['Tom'], locations: ['Old Mill'] },
        { text: 'the Fern burns', locations: ['Fern Cottage'] },
        { text: '離開 Ivy 家後', characters: ['Ivy'], locations: [] },
        { text: 'the club meets', locations: [], concepts: ['the club'], schema_version: 1.4 },
        { text: 'the club door opens', locations: ['the club'], concepts: ['trust'], schema_version: 1.3 },
        { text: 'Harbor Rowing Club wins', concepts: ['Harbor Rowing Club'], schema_version: 1.4 },
    ];

    it('finds only the events that tag it as the place or the concept, in any case', () => {
        expect(eventsNamingEntity(events, rules, 'Fern Cottage', 'locations')).toEqual([events[0], events[2]]);
        expect(eventsNamingEntity(events, rules, 'Harbor Rowing Club', 'concepts')).toEqual([events[4], events[6]]);
        const inCapitals = [...events, { text: 'Mira wakes', locations: ['HOME'] }];
        expect(eventsNamingEntity(inCapitals, rules, 'Fern Cottage', 'locations')).toEqual([events[0], events[2], inCapitals.at(-1)]);
    });

    it('is never written over in a text, and its tag reads as the kept name in its own category alone', () => {
        const read = withKeptEntityNames(events, buildEntityNameWriter(rules, events));
        expect(read.map(event => event.text)).toEqual(['Mira sails home', 'Tom walks home to his mother', 'Fern Cottage burns', '離開 Ivy 家後', 'the club meets', 'the club door opens', 'Harbor Rowing Club wins']);
        expect(read[0].locations).toEqual(['Fern Cottage']);
        expect(read[4].concepts).toEqual(['Harbor Rowing Club']);
        expect(read[5].locations).toEqual(['the club']);
    });

    it('stands for its entity under any tag once the user put the entity in a category', () => {
        const chosen = { ...rules, categories: { 'harbor rowing club': 'locations' } };
        expect(eventsNamingEntity(events, chosen, 'Harbor Rowing Club', 'locations')).toEqual([events[4], events[5], events[6]]);
        expect(withKeptEntityNames(events, buildEntityNameWriter(chosen, events))[5].locations).toEqual(['Harbor Rowing Club']);
    });

    it('neither asks for its place nor is searched for, unless it is the whole subject', () => {
        const search = (queryText, subject = '') => entitySearchText({ queryText, subject, nameRules: rules, storedEvents: events });
        expect(search('When did Tom get home?')).toBe('When did Tom get home?');
        expect(search('When did the Fern burn?')).toBe('When did the Fern burn?');
        expect(search('When did we first go there?', 'home')).toBe('When did we first go there? the Fern');
    });

    it('puts its entity in the category that tags it only when no event tags a name of it', () => {
        const categoryOf = (wordKinds, storedEvents) => listEntities(storedEvents, rulesOf({ Ember: ['the herald'] }, {}, wordKinds), ALL_ENTITY_CATEGORIES)[0].category;
        const named = [{ characters: ['Ember'] }, { concepts: ['the herald'], schema_version: 1.4 }, { concepts: ['the herald'], schema_version: 1.4 }];
        expect(categoryOf(everydayWords('the herald'), named)).toBe('people');
        expect(categoryOf({}, named)).toBe('concepts');
        expect(categoryOf(everydayWords('the herald'), named.slice(1))).toBe('concepts');
    });
});

describe('an entity kept under an everyday word', () => {
    const events = [
        { text: 'Mira walks to School_Yard', locations: ['School_Yard'] },
        { text: 'Mira waits in the yard', locations: ['the yard'] },
        { text: 'the yard of the mill', locations: ['Old Mill'] },
    ];
    const rules = rulesOf({ 'the yard': ['School_Yard'] }, {}, everydayWords('the yard'));

    it('finds events by its tag and its other names, which are written as it', () => {
        expect(eventsNamingEntity(events, rules, 'the yard', 'locations')).toEqual([events[0], events[1]]);
        expect(textWriterOf(rules, events)('Mira walks to School_Yard')).toBe('Mira walks to the yard');
        expect(listEntities(events, rules, 'locations')[0]).toEqual({ name: 'the yard', otherNames: ['School_Yard'], everydayWords: [], isEverydayWord: true, eventCount: 2, category: 'locations', isCategoryChosen: false });
    });

    it('has no other name once none of its words is one', () => {
        const noName = { ...rules, wordKinds: everydayWords('the yard', 'School_Yard') };
        expect(listEntities(events, noName, 'locations')[0]).toMatchObject({ name: 'the yard', otherNames: [], everydayWords: ['School_Yard'], isEverydayWord: true });
        expect(textWriterOf(noName, events)('Mira walks to School_Yard')).toBe('Mira walks to School_Yard');
    });
});

describe('an everyday word no merge holds', () => {
    it('stays a row that says so, counted by its tag', () => {
        const events = [{ text: 'the guard sleeps', characters: ['the guard'] }, { text: 'the guard', characters: ['The Guard', 'Mira'] }];
        expect(listEntities(events, rulesOf({}, {}, { ...everydayWords('the guard'), mira: 'name' }), 'people')).toEqual([
            { ...personRow('the guard', 2), isEverydayWord: true },
            personRow('Mira', 1),
        ]);
    });
});

describe('EntityNameWriter.writeSubject', () => {
    const { writeSubject } = buildEntityNameWriter(rulesOf({ 'Rowan Vale': ['Rowan', 'Captain'] }, {}, everydayWords('captain')));

    it('writes an everyday word alone as the kept name, and any other subject as a text', () => {
        expect(writeSubject('captain')).toBe('Rowan Vale');
        expect(writeSubject(' Captain ')).toBe('Rowan Vale');
        expect(writeSubject('Captain Rowan')).toBe('Captain Rowan Vale');
        expect(writeSubject('"Rowan"')).toBe('"Rowan Vale"');
        expect(writeSubject('')).toBe('');
    });
});

describe('everydayWordsOfPeople and everydayWordNotes', () => {
    const rules = rulesOf({ 'Rowan Vale': ['Rowan', 'Captain', 'I'], 'Fern Cottage': ['home'], Keeper: ['the guard', 'Ivy'] }, {}, everydayWords('captain', 'i', 'home', 'the guard', 'keeper'));
    const events = [{ characters: ['Rowan', 'Ivy'], locations: ['Fern Cottage'] }];
    const words = everydayWordsOfPeople(events, rules);

    it('name the person each word usually means, for people alone', () => {
        expect(words).toEqual([{ word: 'Captain', keptName: 'Rowan Vale' }, { word: 'I', keptName: 'Rowan Vale' }, { word: 'the guard', keptName: 'Keeper' }]);
    });

    it('say it once for each word the text holds', () => {
        expect(everydayWordNotes('- #1: the Captain wakes\n- #2: the Captain sleeps', words)).toEqual(['Captain usually means Rowan Vale here.']);
        expect(everydayWordNotes('Rowan Vale wakes', words)).toEqual([]);
    });

    it('say nothing of a word the text holds only inside quotation marks, where "I" is the speaker', () => {
        expect(everydayWordNotes('- #1: Ivy says "I love him" and “the Captain” 「I」', words)).toEqual([]);
        expect(everydayWordNotes('- #1: Ivy says "I love him", and I smile', words)).toEqual(['I usually means Rowan Vale here.']);
        expect(everydayWordNotes('- #1: Ivy says "I', words)).toEqual(['I usually means Rowan Vale here.']);
    });
});

describe('eventsNamingSubject', () => {
    const events = [
        { text: 'the Captain sleeps', characters: ['Captain'] },
        { text: 'She calls him "Rowan"', characters: ['Mira'] },
        { text: 'Mira waits', characters: ['Mira'] },
    ];
    const rules = rulesOf({ 'Rowan Vale': ['Rowan', 'Captain'], Mira: ['Mimi'] }, {}, everydayWords('captain'));

    it('gives the events of every merged entity whose kept name holds the subject, in any case', () => {
        expect(eventsNamingSubject(events, rules, 'Rowan Vale')).toEqual(new Set([events[0], events[1]]));
        expect(eventsNamingSubject(events, rules, 'rowan')).toEqual(new Set([events[0], events[1]]));
        expect(eventsNamingSubject(events, rules, 'Tobin')).toEqual(new Set());
    });

    it('gives none without a subject', () => {
        expect(eventsNamingSubject(events, rules, '')).toEqual(new Set());
    });
});

describe('the longer names a place, a concept and a person leave alone', () => {
    const thrice = tags => Array.from({ length: 3 }, () => tags);

    it('are those any category tags around a place or a concept, and only people around a person', () => {
        const events = [
            ...thrice({ characters: ['石頭王'], locations: ['石頭學園'], concepts: ['石頭協議'], schema_version: 1.4 }),
            { characters: [], locations: ['石頭國'] },
        ];
        expect(entityNamesLeftAlone(rulesOf({ 石頭國: ['石頭'] }, { 石頭國: 'locations' }), events)).toEqual(['石頭國', '石頭王', '石頭學園', '石頭協議']);
        expect(entityNamesLeftAlone(rulesOf({ 雪: ['石頭'] }, { 雪: 'people' }), events)).toEqual(['石頭王']);
        expect(textWriterOf(rulesOf({ 雪: ['石頭'] }, { 雪: 'people' }), events)('石頭 在 石頭學園')).toBe('雪 在 雪學園');
    });

    it('count a longer name once for an event that tags it under two categories', () => {
        const tagged = { characters: [], locations: ['石頭學園'], concepts: ['石頭學園'], schema_version: 1.4 };
        const rules = rulesOf({ 石頭國: ['石頭'] }, { 石頭國: 'locations' });
        expect(entityNamesLeftAlone(rules, [tagged, tagged])).toEqual(['石頭國']);
        expect(entityNamesLeftAlone(rules, [tagged, tagged, tagged])).toEqual(['石頭國', '石頭學園']);
    });

    it('are every everyday word that holds a name too, merged or not', () => {
        const rules = rulesOf({ 'Rowan Vale': ['Vale', 'Rowan'] }, {}, everydayWords('vale keeper', 'keeper'));
        expect(entityNamesLeftAlone(rules, [])).toEqual(['Rowan Vale', 'vale keeper']);
        expect(textWriterOf(rules)('the Vale Keeper met Vale')).toBe('the Vale Keeper met Rowan Vale');
    });
});

describe('wordsByKind', () => {
    it('tells words apart in any case, each list in the order given, and takes one with no answer for a name', () => {
        const rules = rulesOf({}, {}, { ...everydayWords('captain', 'i'), ro: 'name' });
        expect(wordsByKind(rules, ['Captain', 'Ro', 'I', 'Mira', 'constructor'])).toEqual({ names: ['Ro', 'Mira', 'constructor'], everydayWords: ['Captain', 'I'] });
        expect(wordsByKind(rules, [])).toEqual({ names: [], everydayWords: [] });
    });
});

describe('a list of events read with other rules', () => {
    it('reads by the rules of each ask', () => {
        const events = [{ text: 'the Captain sleeps', characters: ['Captain'] }, { text: 'Rowan', characters: ['Rowan'] }];
        const merges = { Rowan: ['Captain'] };
        expect(textWriterOf(rulesOf(merges), events)('the Captain')).toBe('the Rowan');
        expect(textWriterOf(rulesOf(merges, {}, everydayWords('captain')), events)('the Captain')).toBe('the Captain');
        expect(listEntities(events, rulesOf({}), 'people')).toHaveLength(2);
        expect(listEntities(events, rulesOf(merges), 'people')).toHaveLength(1);
    });
});

describe('withEntityCategory', () => {
    it('puts a name in a category, in place of the one it had in any case, and keeps the others', () => {
        expect(withEntityCategory({ vell: 'people', mara: 'people' }, 'Vell', 'locations')).toEqual({ mara: 'people', vell: 'locations' });
    });

    it('takes a name back to the category its events tag', () => {
        expect(withEntityCategory({ vell: 'people', mara: 'people' }, 'VELL', '')).toEqual({ mara: 'people' });
    });

    it('leaves the categories it was given unchanged', () => {
        const before = { vell: 'people' };
        withEntityCategory(before, 'Vell', 'concepts');
        expect(before).toEqual({ vell: 'people' });
    });
});

describe('listEntities, a person known only by a title', () => {
    const events = [
        { text: 'Aria bows to the Tide Queen.', characters: ['Aria', 'the Tide Queen'], sub_tags: { 'the Tide Queen': ['title'] } },
        { text: 'The Tide Queen sails at dawn.', characters: ['the Tide Queen'], sub_tags: { 'the Tide Queen': ['title'] } },
        { text: 'Lady Mira writes to Aria.', characters: ['Lady Mira', 'Aria'] },
        { text: 'Lady Mira waits.', characters: ['Lady Mira'], sub_tags: { 'Lady Mira': ['title'] } },
    ];

    it('leaves a name out of the people in each event that marks it "title"', () => {
        expect(listEntities(events, rulesOf({}), 'people')).toEqual([personRow('Aria', 2), personRow('Lady Mira', 1)]);
        expect(eventsNamingEntity(events, rulesOf({}), 'Lady Mira', 'people')).toEqual([events[2]]);
        expect(eventsNamingEntity(events, rulesOf({}), 'the Tide Queen', 'people')).toEqual([]);
    });

    it('still counts a title merged into a name, in every event naming either', () => {
        expect(listEntities(events, rulesOf({ Maris: ['the Tide Queen'] }), 'people'))
            .toContainEqual(personRow('Maris', 2, ['the Tide Queen']));
    });
});

describe('eventsNamingEntity', () => {
    it('finds a name of a script with no rule of its own inside a longer word, as it can carry an ending or a joined word', () => {
        // no whale, and the moon with it, China is far, no yak: a name of two letters too
        const events = ['нет Кита', 'وقمر معه', 'Китай далеко', 'нет Яка'].map(text => ({ text, characters: [] }));
        const rules = rulesOf({ Whale: ['Кит', 'قمر', 'Як'] });
        expect(eventsNamingEntity(events, rules, 'Whale', 'people')).toEqual(events);
        expect(withKeptEntityNames(events, buildEntityNameWriter(rules, events))).toEqual(events);
        expect(entitySearchText({ queryText: 'Кто видел Яка?', subject: '', nameRules: rules, storedEvents: [{ text: 'Whale' }] })).toBe('Кто видел Яка? Whale');
    });

    const events = [
        { text: 'Rose', characters: ['Rose', 'Tom'], locations: ['Bay'] },
        { text: 'Rosa', characters: ['Rosa'] },
        { text: 'Rose and Rosa', characters: ['Rose', 'Rosa'] },
        { text: 'Tom', characters: ['Tom ', 'Tom'] },
        { text: 'Rose', characters: ['ROSE', 'rose'] },
        { text: '他回到家了', characters: ['家'] },
        { text: '家族 的 事', characters: ['Tom'] },
        { text: 'Mira bows to the Tide Queen', characters: ['Mira', 'the Tide Queen'], sub_tags: { 'the Tide Queen': ['title'] } },
    ];
    const mergeSets = [{}, { Rose: ['Rosa'] }, { rose: ['Rosie'] }, { Tom: ['ROSE'] }, { 雪: ['家'] }, { Harbour: ['Bay'] }, { Maris: ['the Tide Queen'] }];
    const everyChoice = [ALL_ENTITY_CATEGORIES, ...Object.keys(ENTITY_CATEGORIES)];

    it.each(mergeSets)('gives every row of listEntities the events its count counts, in every category (merges %j)', (merges) => {
        for (const categories of [{}, { rose: 'locations', bay: 'people', tom: 'concepts' }]) {
            for (const wordKinds of [{}, everydayWords('rosa', 'tom', 'bay', '家')]) {
                const rules = rulesOf(merges, categories, wordKinds);
                for (const category of everyChoice) {
                    for (const row of listEntities(events, rules, category)) {
                        expect(eventsNamingEntity(events, rules, row.name, category), `${category} ${row.name}`).toHaveLength(row.eventCount);
                    }
                }
            }
        }
    });

    it('reads a merged entity by its text, from its kept name or an other name, in the stored order', () => {
        const merges = { Rose: ['Rosa'] };
        const expected = [events[0], events[1], events[2], events[4]];
        expect(eventsNamingEntity(events, rulesOf(merges), 'Rose', 'people')).toEqual(expected);
        expect(eventsNamingEntity(events, rulesOf(merges), 'rosa', 'people')).toEqual(expected);
    });

    it("reads any other name by its category's tag, in any case and once per event", () => {
        expect(eventsNamingEntity(events, rulesOf({}), 'rose', 'people')).toEqual([events[0], events[2], events[4]]);
        expect(eventsNamingEntity(events, rulesOf({}), 'Tom', 'people')).toEqual([events[0], events[3], events[6]]);
        expect(eventsNamingEntity(events, rulesOf({}), 'the Tide Queen', 'people')).toEqual([]);
        expect(eventsNamingEntity(events, rulesOf({}), 'Nobody', 'people')).toEqual([]);
    });
});

describe('filterEntities', () => {
    it('finds a row by any of its names, in any case', () => {
        const rows = [{ name: 'Rose', otherNames: ['Rosa'], everydayWords: ['Captain'] }, { name: 'Tom', otherNames: [], everydayWords: [] }];
        expect(filterEntities(rows, 'rosa').map(row => row.name)).toEqual(['Rose']);
        expect(filterEntities(rows, 'captain').map(row => row.name)).toEqual(['Rose']);
        expect(filterEntities(rows, 'TOM').map(row => row.name)).toEqual(['Tom']);
        expect(filterEntities(rows, '  ')).toEqual(rows);
    });
});

describe('mergeEntityNames', () => {
    it('makes the source an other name of the target', () => {
        const { isMerged, merges } = mergeEntityNames({}, 'Rosa', 'Rose');
        expect(isMerged).toBe(true);
        expect(merges).toEqual({ Rose: ['Rosa'] });
        expect(hasEntityMerges(merges)).toBe(true);
    });

    it('carries the source\'s own other names', () => {
        const { merges } = mergeEntityNames({ Rosa: ['Rosie'] }, 'Rosa', 'Rose');
        expect(merges).toEqual({ Rose: ['Rosa', 'Rosie'] });
    });

    it('resolves a target that is already an other name', () => {
        const { merges } = mergeEntityNames({ Rose: ['Rosie'] }, 'Rosa', 'rosie');
        expect(merges).toEqual({ Rose: ['Rosie', 'Rosa'] });
    });

    it('refuses a name already in the target\'s entity, in any case', () => {
        const before = { Rose: ['Rosie'] };
        for (const [sourceName, targetName] of [['Rosie', 'ROSE'], ['rose', 'ROSIE']]) {
            const result = mergeEntityNames(before, sourceName, targetName);
            expect(result.isMerged).toBe(false);
            expect(result.reason).toContain('already one entity');
            expect(result.merges).toBe(before);
        }
        expect(mergeEntityNames({}, 'rose', 'Rose').reason).toContain('already one entity');
    });

    it('resolves a kept name typed in another case to its entity', () => {
        expect(mergeEntityNames({ Rose: ['Rosie'] }, 'Rosa', 'rose')).toEqual({ isMerged: true, merges: { Rose: ['Rosie', 'Rosa'] }, keptName: 'Rose', mergedWords: ['Rosa'] });
    });

    it('tells every word the merge adds, the source\'s own other names included, and none the target had', () => {
        expect(mergeEntityNames({ Rose: ['Rosie'], Rosa: ['Rosalind', 'Ros'] }, 'ros', 'Rose').mergedWords).toEqual(['Rosa', 'Rosalind', 'Ros']);
    });

    it('refuses an empty target', () => {
        expect(mergeEntityNames({}, 'Rose', '  ').isMerged).toBe(false);
    });

    it('leaves the merges it was given unchanged', () => {
        const before = { Rose: ['Rosie'] };
        mergeEntityNames(before, 'Rosa', 'Rose');
        expect(before).toEqual({ Rose: ['Rosie'] });
    });

    it('merges a name that is also a word every object knows', () => {
        expect(mergeEntityNames({}, 'constructor', 'Rose').merges).toEqual({ Rose: ['constructor'] });
        expect(mergeEntityNames({}, 'Rose', 'constructor').merges).toEqual({ constructor: ['Rose'] });
    });
});

describe('mergeEntityNames, the kept name', () => {
    it('names the name the merged entity goes by, through an other name too', () => {
        expect(mergeEntityNames({}, 'Rosa', 'Rose').keptName).toBe('Rose');
        expect(mergeEntityNames({ Rose: ['Rosie'] }, 'Rosa', 'rosie').keptName).toBe('Rose');
    });
});

describe('separateEntityRows', () => {
    const [rose, waitress, tom] = ['Rose', 'Waitress', 'Tom'].map(name => personRow(name, 1));
    const captain = { ...personRow('the captain', 1), isEverydayWord: true };
    const namesOfLists = lists => Object.fromEntries(Object.entries(lists).map(([list, rows]) => [list, rows.map(row => row.name)]));

    it('splits the rows by their name in any case, in the order given', () => {
        expect(namesOfLists(separateEntityRows([rose, waitress, captain, tom], ['waitress'])))
            .toEqual({ shownRows: ['Rose', 'Tom'], everydayWordRows: ['the captain'], hiddenRows: ['Waitress'] });
    });

    it('shows every row with nothing hidden, and ignores a hidden name no row has', () => {
        expect(separateEntityRows([rose, tom], ['Nobody'])).toEqual({ shownRows: [rose, tom], everydayWordRows: [], hiddenRows: [] });
    });

    it('lists a hidden everyday word among the everyday words alone', () => {
        expect(namesOfLists(separateEntityRows([rose, captain], ['The Captain']))).toEqual({ shownRows: ['Rose'], everydayWordRows: ['the captain'], hiddenRows: [] });
    });

    it('takes an entity kept under an everyday word for a name while one of its words is one', () => {
        const withAName = { ...captain, otherNames: ['Rowan'] };
        const withoutOne = { ...captain, everydayWords: ['the boss'] };
        expect(separateEntityRows([withAName], [])).toEqual({ shownRows: [withAName], everydayWordRows: [], hiddenRows: [] });
        expect(separateEntityRows([withAName], ['the captain'])).toEqual({ shownRows: [], everydayWordRows: [], hiddenRows: [withAName] });
        expect(separateEntityRows([withoutOne], [])).toEqual({ shownRows: [], everydayWordRows: [withoutOne], hiddenRows: [] });
    });
});

describe('isHiddenEntityName and showEntityNameAgain', () => {
    it('find and show again a name hidden in any case', () => {
        const hiddenNames = ['Waitress', 'WAITRESS', 'Tom'];
        expect(isHiddenEntityName(hiddenNames, 'waitress')).toBe(true);
        expect(isHiddenEntityName(hiddenNames, 'Rose')).toBe(false);
        expect(showEntityNameAgain(hiddenNames, 'waitress')).toEqual(['Tom']);
        expect(hiddenNames).toEqual(['Waitress', 'WAITRESS', 'Tom']);
    });
});

describe('splitEntityName', () => {
    it('takes one name out and keeps the rest', () => {
        expect(splitEntityName({ Rose: ['Rosie', 'Rosa'] }, 'Rose', 'Rosie')).toEqual({ Rose: ['Rosa'] });
    });

    it('drops an entity left with no other names', () => {
        expect(splitEntityName({ Rose: ['Rosie'] }, 'Rose', 'Rosie')).toEqual({});
        expect(hasEntityMerges({})).toBe(false);
    });
});
