/**
 * ============================================================================
 * STORY ARC ENTITIES
 * ============================================================================
 * An entity, such as a person, can go by several names in a chat's stored events.
 * An entity merge records which names are one entity and which name is kept, as
 * { kept name: [other names] }. It applies when StoryArc reads: stored events and
 * their vectors never change, so a merge costs nothing and can be split again.
 * Spellings that differ only in case are one name, as an LLM writes a name in more
 * than one case. A name is found only where it stands as a word: a Latin-script name,
 * accented or not, where no Latin letter touches it, a Chinese, Japanese, Thai, Lao,
 * Khmer or Burmese name where the runtime's word splitter starts and ends a word, and a
 * Korean name where it starts a word with only particles after it, so a merged 家 is
 * never found inside 家族, a merged Zoë inside Zoëlla, nor a merged 바다 inside 앞바다.
 * A name inside quotation marks stays as the event wrote it: it is what someone said, or
 * the word itself, as in: she now calls him "Master".
 *
 * A merged everyday word, such as Master, I or home, can mean someone or somewhere else in
 * any sentence, so it finds its entity's events and is never written over in their text:
 * only a tag that is the word alone reads as the kept name. A person's is found wherever a
 * text holds it, a place's or a concept's only where an event tags it, as every story says
 * "home" of many places.
 *
 * Pure: no host imports.
 * ============================================================================
 */

/**
 * @typedef {object} EntityNameRules - How a collection's names read, as its Entity tab saved it (readEntityNameRules)
 * @property {Record<string, string[]>} merges - { kept name: [other names] }
 * @property {Record<string, string>} categories - { name in lower case: category }, of the names the user put in one
 * @property {Record<string, 'name'|'everyday_word'>} wordKinds - { name in lower case: whether it is a name or an everyday
 *   word }, of those told apart so far; any other counts as a name
 */

/**
 * The categories of entity StoryArc lists, each read from one stored tag, with the name and icon the Entity tab shows it
 * by. The first is the one of an entity no event tags. A name its event marks in `sub_tags` with one of the category's
 * left-out marks (SUB_TAG_MARKS) does not count for that event: a person known only by a title of rank is not listed
 * among the people. A tag counts on events of `firstSchemaVersion` on: before 1.4 `concepts` held themes, such as
 * trust, and not the story's own terms. Entity-Lore reads the people.
 */
export const ENTITY_CATEGORIES = Object.freeze({
    people: Object.freeze({ tag: 'characters', leftOutMarks: Object.freeze(['title']), firstSchemaVersion: 0, name: 'People', icon: 'fa-user' }),
    locations: Object.freeze({ tag: 'locations', leftOutMarks: Object.freeze([]), firstSchemaVersion: 0, name: 'Locations', icon: 'fa-location-dot' }),
    concepts: Object.freeze({ tag: 'concepts', leftOutMarks: Object.freeze([]), firstSchemaVersion: 1.4, name: 'Concepts', icon: 'fa-lightbulb' }),
});
/** The choice of category that lists the names of them all. */
export const ALL_ENTITY_CATEGORIES = 'all';
/** The category whose everyday words are found in a text, and not by its tag alone. */
const PEOPLE = 'people';
/** The category each tag is read for. */
const CATEGORY_BY_TAG = new Map(Object.entries(ENTITY_CATEGORIES).map(([category, { tag }]) => [tag, category]));

/** What a word is, in EntityNameRules. */
export const WORD_KINDS = Object.freeze({ name: 'name', everydayWord: 'everyday_word' });

/** Whether the rules call a word an everyday word, in any case. */
const isEverydayWord = ({ wordKinds }, word) => wordKinds[word.toLowerCase()] === WORD_KINDS.everydayWord;

/**
 * Words told apart by what the rules call each.
 *
 * @param {EntityNameRules} nameRules
 * @param {string[]} words
 * @returns {{names: string[], everydayWords: string[]}}
 */
export function wordsByKind(nameRules, words) {
    const isEveryday = word => isEverydayWord(nameRules, word);
    return { names: words.filter(word => !isEveryday(word)), everydayWords: words.filter(isEveryday) };
}

/** The event fields that can hold a name, which a reader or an LLM sees. */
const NAME_FIELDS = ['text', 'summary', 'cause', 'result', 'characters', 'locations', 'items', 'concepts', 'keywords', 'open_threads'];

/**
 * A name holding less than this share of its entity's events stays out of the
 * search: a rare spelling is a rare word, which pulls the search toward itself.
 */
const SEARCHED_NAME_SHARE = 0.1;

/**
 * A longer name holding an other name is a different person only when this many events
 * tag it. Fewer are a one-off spelling, such as the name with a title on it.
 */
const OWN_ENTITY_MIN_EVENTS = 3;

/** What separates the parts of a full name, such as a given name and a family name. */
const NAME_PART_SEPARATORS = /[·・．.\s]+/;

/** A name in Latin script, accented letters such as ë and é included, with any digits, punctuation and spaces. */
const isLatinName = (name) => /^[\p{Script=Latin}\p{M}\p{N}\p{P}\p{S}\p{Zs}]+$/u.test(name);
/** A Latin name matches only where no Latin letter or accent mark touches it, so Zoë is not found in Zoëlla, but is in Zoë的劍. */
const asPattern = (name) => {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return isLatinName(name) ? `(?<![\\p{Script=Latin}\\p{M}])${escaped}(?![\\p{Script=Latin}\\p{M}])` : escaped;
};
const isSameName = (a, b) => a.toLowerCase() === b.toLowerCase();

/**
 * Scripts written with no spaces between words, whose words the runtime's word splitter
 * knows from its dictionaries: Chinese, Japanese, Thai, Lao, Khmer and Burmese.
 */
const UNSPACED_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
const wordSegmenter = new Intl.Segmenter(undefined, { granularity: 'word' });
/** The word edges of texts already split, as a turn reads one text for several names. Emptied when full. */
const wordEdgesByText = new Map();
const WORD_EDGE_TEXT_LIMIT = 5000;

/** Where the words of a text start and end, by the runtime's word splitter, which knows the words of the unspaced scripts. */
function wordEdgesOf(text) {
    const known = wordEdgesByText.get(text);
    if (known) return known;
    const edges = new Set([text.length]);
    for (const { index } of wordSegmenter.segment(text)) edges.add(index);
    if (wordEdgesByText.size >= WORD_EDGE_TEXT_LIMIT) wordEdgesByText.clear();
    wordEdgesByText.set(text, edges);
    return edges;
}

/** Korean, which writes spaces between words but joins particles to the end of a name. */
const HANGUL = /\p{Script=Hangul}/u;
const HANGUL_RUN = /^\p{Script=Hangul}*/u;
/**
 * What can follow a Korean name inside its word, alone or one after another as in 바다에서는:
 * case, topic and other particles, the vocative, the honorifics 님 and 씨, the plural 들, and
 * the copula's common forms. Anything else joined to the name makes it part of another word.
 */
const KOREAN_PARTICLES = [
    '이', '가', '께서', '은', '는', '을', '를', '의',
    '에', '에서', '에게', '에게서', '한테', '한테서', '께', '로', '으로', '로서', '으로서', '로써', '으로써',
    '와', '과', '랑', '이랑', '하고',
    '도', '만', '까지', '부터', '조차', '마저', '밖에', '뿐', '처럼', '보다', '같이', '만큼', '대로',
    '나', '이나', '든', '이든', '든지', '이든지',
    '아', '야', '여', '이여', '님', '씨', '들',
    '이다', '다', '이야', '예요', '이에요', '입니다', '였다', '이었다',
];
const KOREAN_PARTICLES_ONLY = new RegExp(`^(?:${[...KOREAN_PARTICLES].sort((a, b) => b.length - a.length).join('|')})*$`, 'u');

/**
 * Whether a name found at `start` stands as a word. A name in an unspaced script, such
 * as Chinese or Thai, must start and end a word, so 家 inside 家族 does not count. A
 * Korean name must start a word, with only particles after it in that word, so 바다가
 * counts and 앞바다 and 바다표범 do not; a one-syllable name can still be read inside a
 * word that looks like it with a particle, as 나 in 나이. A Latin name's pattern already
 * keeps to whole words, and a name in another script counts wherever it is found: Arabic
 * and Hebrew join articles and conjunctions to the front of a word, and Greek and Russian
 * change a name's ending. The writer is stricter with such a name (asWrittenPattern).
 */
function standsAsWord(text, start, name) {
    if (UNSPACED_SCRIPT.test(name)) {
        const edges = wordEdgesOf(text);
        return edges.has(start) && edges.has(start + name.length);
    }
    if (HANGUL.test(name)) {
        const isWordStart = !HANGUL.test(text[start - 1] ?? '');
        const restOfWord = text.slice(start + name.length).match(HANGUL_RUN)[0];
        return isWordStart && KOREAN_PARTICLES_ONLY.test(restOfWord);
    }
    return true;
}

/** Whether a name is in a script standsAsWord has no rule for, such as Russian, Greek, Arabic, Hebrew or Hindi. */
const isOfOtherScript = name => !isLatinName(name) && !UNSPACED_SCRIPT.test(name) && !HANGUL.test(name);
/**
 * A letter or accent mark that makes a word of such a script longer. One of an unspaced script or of Korean does not,
 * as in Ян的剑 or Ян이.
 */
const LETTER_OF_THE_WORD = `(?!${UNSPACED_SCRIPT.source}|${HANGUL.source})[\\p{L}\\p{M}]`;
/**
 * A name as the writer finds it: as asPattern does, but one of such a script only as a whole word, since a longer word
 * that holds it can be another: Ян is in Янтарь, and in Яна, which is his name in another case or hers.
 */
const asWrittenPattern = name => (isOfOtherScript(name) ? `(?<!${LETTER_OF_THE_WORD})${asPattern(name)}(?!${LETTER_OF_THE_WORD})` : asPattern(name));

/**
 * Where a text first holds a name as a word (standsAsWord): a Latin name only as a whole word, in any case.
 *
 * @param {string} text
 * @param {string} name
 * @returns {number} -1 when it holds none
 */
export function placeOfName(text, name) {
    if (isLatinName(name)) return text.search(new RegExp(asPattern(name), 'iu'));
    for (let start = text.indexOf(name); start >= 0; start = text.indexOf(name, start + 1)) {
        if (standsAsWord(text, start, name)) return start;
    }
    return -1;
}

/**
 * Whether a text holds a name as a word (placeOfName).
 *
 * @param {string} text
 * @param {string} name
 * @returns {boolean}
 */
export const holdsName = (text, name) => placeOfName(text, name) >= 0;

/** An everyday word of another script this long or shorter is a pronoun more often than a noun. */
const SHORT_WORD_LENGTH = 2;

/**
 * Whether a text holds an everyday word as a word: as it holds a name, but for a script standsAsWord has no rule for.
 * There a word is found in any case, as it starts with a capital letter only where a sentence does. A short one counts
 * only as a whole word, since я is in меня and он in она. In a script with capital letters, such as Russian or Greek,
 * a longer one must start a word, as those change a word's ending and join nothing to its front, and вор is in говорит.
 *
 * @param {string} text
 * @param {string} word
 * @returns {boolean}
 */
function holdsEverydayWord(text, word) {
    if (!isOfOtherScript(word)) return holdsName(text, word);
    const isShort = word.length <= SHORT_WORD_LENGTH;
    const hasCapitals = word.toLowerCase() !== word.toUpperCase();
    const startOfWord = isShort || hasCapitals ? `(?<!${LETTER_OF_THE_WORD})` : '';
    const endOfWord = isShort ? `(?!${LETTER_OF_THE_WORD})` : '';
    return new RegExp(startOfWord + asPattern(word) + endOfWord, 'iu').test(text);
}

/** The quotation marks an event quotes speech or a word with: the closing mark of each opening mark. */
const CLOSING_MARK_BY_OPENING_MARK = new Map([['「', '」'], ['『', '』'], ['“', '”'], ['"', '"']]);

/**
 * Where the quotation mark at `start` is closed on its line, past the same marks nested in it.
 *
 * @param {string} text
 * @param {number} start
 * @returns {number} -1 when the character there opens no quotation, or nothing closes it
 */
function closingMarkPlace(text, start) {
    const openingMark = text[start];
    const closingMark = CLOSING_MARK_BY_OPENING_MARK.get(openingMark);
    if (!closingMark) return -1;
    let openCount = 1;
    for (let place = start + 1; place < text.length && text[place] !== '\n'; place += 1) {
        if (text[place] === closingMark) openCount -= 1;
        else if (text[place] === openingMark) openCount += 1;
        if (openCount === 0) return place;
    }
    return -1;
}

/** Where a text's quotations open and close, the outermost ones. A mark with no partner on its line quotes nothing. */
function quotationsOf(text) {
    const quotations = [];
    for (let start = 0; start < text.length; start += 1) {
        const end = closingMarkPlace(text, start);
        if (end < 0) continue;
        quotations.push({ start, end });
        start = end;
    }
    return quotations;
}

/** A text with what it quotes taken out, the marks left in place. */
function withoutQuotations(text) {
    const quotations = quotationsOf(text);
    const starts = [0, ...quotations.map(({ end }) => end)];
    const ends = [...quotations.map(({ start }) => start + 1), text.length];
    return starts.map((start, place) => text.slice(start, ends[place])).join('');
}

/** The other names merged into a kept name: none for a name no merge keeps, one such as "constructor" too. */
const otherNamesOf = (merges, keptName) => (Object.hasOwn(merges, keptName) ? merges[keptName] : []);

/** The kept name of every name a merge holds, the kept name itself included, keyed in lower case. */
function keptNameByName(merges) {
    const keptNames = Object.keys(merges).map(kept => [kept.toLowerCase(), kept]);
    const otherNames = Object.entries(merges).flatMap(([kept, others]) => others.map(other => [other.toLowerCase(), kept]));
    return new Map([...keptNames, ...otherNames]);
}

/** The marks an event's `sub_tags` put on a name as its tag writes it: none for a name it does not mark. */
function marksOf(event, name) {
    const subTags = event.sub_tags;
    const marks = subTags && typeof subTags === 'object' && Object.hasOwn(subTags, name) ? subTags[name] : null;
    return Array.isArray(marks) ? marks : [];
}

/** Whether an event is from before its tag of a category held what the category lists (firstSchemaVersion). */
const isBeforeCategory = (event, category) => (Number(event.schema_version) || 0) < ENTITY_CATEGORIES[category].firstSchemaVersion;

/**
 * The names an event tags under one category, trimmed, as it writes them: none that it marks with one of the category's
 * left-out marks.
 *
 * @param {object} event
 * @param {string} category - A category of ENTITY_CATEGORIES
 * @returns {string[]}
 */
export function taggedNames(event, category) {
    const { tag, leftOutMarks } = ENTITY_CATEGORIES[category];
    const tags = Array.isArray(event[tag]) && !isBeforeCategory(event, category) ? event[tag] : [];
    return tags
        .map(each => String(each).trim())
        .filter(name => name && !marksOf(event, name).some(mark => leftOutMarks.includes(mark)));
}

/**
 * What the rules say of a name, in any case: the name its entity goes by; the category the user put a kept name in,
 * null with none, as one saved that ENTITY_CATEGORIES does not have; and whether it is an everyday word, and one that a
 * merge holds.
 *
 * @param {EntityNameRules} nameRules
 */
function nameRulesLookup(nameRules) {
    const keptByName = keptNameByName(nameRules.merges);
    const chosenByName = new Map(Object.entries(nameRules.categories));
    return {
        isEverydayWord: name => isEverydayWord(nameRules, name),
        isMergedEverydayWord: name => isEverydayWord(nameRules, name) && keptByName.has(name.toLowerCase()),
        keptNameOf: name => keptByName.get(name.toLowerCase()) ?? name,
        chosenCategoryOf: (keptName) => {
            const category = chosenByName.get(keptName.toLowerCase());
            return category && Object.hasOwn(ENTITY_CATEGORIES, category) ? category : null;
        },
    };
}

/** The categories a choice of category reads: every one of them for All. */
const categoriesOf = category => (category === ALL_ENTITY_CATEGORIES ? Object.keys(ENTITY_CATEGORIES) : [category]);

/**
 * The names an event tags under one category, or under any for All, each written as its kept name: how an unmerged name is
 * counted. A name the user put in a category counts under that one alone, whichever tag holds it. A merged everyday word
 * is left out, unless the merged everyday words alone are asked for: it says nothing of which category its entity is in
 * while an event tags one of the entity's names.
 */
function taggedKeptNames(event, category, { keptNameOf, chosenCategoryOf, isMergedEverydayWord }, { areMergedEverydayWords = false } = {}) {
    const wanted = categoriesOf(category);
    return Object.keys(ENTITY_CATEGORIES).flatMap(tagCategory => taggedNames(event, tagCategory)
        .filter(name => isMergedEverydayWord(name) === areMergedEverydayWords)
        .map(keptNameOf)
        .filter(keptName => wanted.includes(chosenCategoryOf(keptName) ?? tagCategory)));
}

/** How many events tag each name under a category, or under any for All, in all and in each spelling, keyed in lower case. */
function tagTallies(storedEvents, category, lookup, ofWords) {
    const tallyByLowerCaseName = new Map();
    for (const event of storedEvents) {
        const spellings = new Set(taggedKeptNames(event, category, lookup, ofWords));
        for (const lowerCaseName of new Set([...spellings].map(spelling => spelling.toLowerCase()))) {
            const tally = tallyByLowerCaseName.get(lowerCaseName) ?? { eventCount: 0, eventCountBySpelling: new Map() };
            tally.eventCount += 1;
            tallyByLowerCaseName.set(lowerCaseName, tally);
        }
        for (const spelling of spellings) {
            const { eventCountBySpelling } = tallyByLowerCaseName.get(spelling.toLowerCase());
            eventCountBySpelling.set(spelling, (eventCountBySpelling.get(spelling) ?? 0) + 1);
        }
    }
    return tallyByLowerCaseName;
}

/**
 * A function that says which category a name goes by: the one the user put it in, or else the one most events tag it
 * under, by the everyday words merged into it where no event tags one of its names, and the first of ENTITY_CATEGORIES
 * where two tie or none does.
 *
 * @returns {(keptName: string) => string}
 */
function categoryFinder(storedEvents, lookup) {
    const talliesOf = ofWords => Object.keys(ENTITY_CATEGORIES).map(category => ({ category, tallyByLowerCaseName: tagTallies(storedEvents, category, lookup, ofWords) }));
    const nameTallies = talliesOf();
    const everydayWordTallies = talliesOf({ areMergedEverydayWords: true });
    const mostTagged = (tallies, keptName) => {
        const counts = tallies.map(({ category, tallyByLowerCaseName }) => ({ category, eventCount: tallyByLowerCaseName.get(keptName.toLowerCase())?.eventCount ?? 0 }));
        const most = counts.reduce((a, b) => (b.eventCount > a.eventCount ? b : a));
        return most.eventCount > 0 ? most.category : null;
    };
    return keptName => lookup.chosenCategoryOf(keptName)
        ?? mostTagged(nameTallies, keptName)
        ?? mostTagged(everydayWordTallies, keptName)
        ?? Object.keys(ENTITY_CATEGORIES)[0];
}

/**
 * @typedef {object} MergedEntity - An entity of several names, by what each of its words does
 * @property {string} keptName
 * @property {string[]} names - Its words that are names, the kept one first when it is: found in a text, and written as the kept name
 * @property {string[]} everydayWords - Its words that are everyday words, the kept one among them when it is: they find events, and are not written over
 * @property {string} category - The one it goes by (categoryFinder)
 * @property {boolean} isCategoryChosen - Whether the user put it there
 */

/** How the events of a list read through its name rules, the last rules it was read with: a turn and a run ask several times over. */
const readingByEvents = new WeakMap();

/**
 * How events read through the name rules: what the rules say of a name, which category a name goes by, and the merged
 * entities. Neither the list nor the rules may change in place once read.
 *
 * @param {object[]} storedEvents
 * @param {EntityNameRules} nameRules
 * @returns {{nameRules: EntityNameRules, lookup: ReturnType<typeof nameRulesLookup>, categoryOf: (keptName: string) => string, mergedEntities: MergedEntity[]}}
 */
function readingOf(storedEvents, nameRules) {
    const known = readingByEvents.get(storedEvents);
    if (known?.nameRules === nameRules) return known;
    const lookup = nameRulesLookup(nameRules);
    const categoryOf = categoryFinder(storedEvents, lookup);
    const mergedEntities = Object.entries(nameRules.merges).map(([keptName, others]) => ({
        keptName,
        ...wordsByKind(nameRules, [keptName, ...others]),
        category: categoryOf(keptName),
        isCategoryChosen: lookup.chosenCategoryOf(keptName) !== null,
    }));
    const reading = { nameRules, lookup, categoryOf, mergedEntities };
    readingByEvents.set(storedEvents, reading);
    return reading;
}

/** Of an entity's names, or of its everyday words, those merged into its kept name. */
const mergedInto = ({ keptName }, words) => words.filter(word => word !== keptName);

/** Whether a tag of a category stands for an entity whose everyday word it is: one of the entity's own category, or any when the user put it there, as its events tag it otherwise. */
const isTagOfEntity = ({ category, isCategoryChosen }, tagCategory) => isCategoryChosen || category === tagCategory;

/**
 * A merged entity's events: those whose text holds one of its names as a word, or a person's everyday word, and those
 * that tag one of its everyday words as the entity (isTagOfEntity).
 */
function eventsOfEntity(storedEvents, entity) {
    const { names, everydayWords, category } = entity;
    const wordsInText = category === PEOPLE ? everydayWords : [];
    const holdsOne = text => names.some(name => holdsName(text, name)) || wordsInText.some(word => holdsEverydayWord(text, word));
    const tagCategories = everydayWords.length ? Object.keys(ENTITY_CATEGORIES).filter(each => isTagOfEntity(entity, each)) : [];
    const isTagged = event => tagCategories.some(each => taggedNames(event, each).some(tag => everydayWords.some(word => isSameName(word, tag))));
    return storedEvents.filter(event => holdsOne(String(event.text ?? '')) || isTagged(event));
}

/**
 * @param {Record<string, string[]>} merges
 * @returns {boolean}
 */
export function hasEntityMerges(merges) {
    return Object.keys(merges ?? {}).length > 0;
}

/** Whether a longer name or word holds an other name, in any case: a Latin one only as a whole word, as the writer finds it. */
function isHeldInLongerName(otherName, longerName) {
    if (isSameName(otherName, longerName)) return false;
    return isLatinName(otherName) ? holdsName(longerName, otherName) : longerName.toLowerCase().includes(otherName.toLowerCase());
}

/** The names several events tag under any of these categories that hold one of the other names, and not as a part of a full name. */
function ownEntitiesHolding(otherNames, storedEvents, categories) {
    const nonLatinOthers = otherNames.filter(name => !isLatinName(name));
    if (!nonLatinOthers.length) return [];
    const tagEventCount = new Map();
    for (const event of storedEvents) {
        const tags = categories.flatMap(category => event[ENTITY_CATEGORIES[category].tag] ?? []);
        for (const tag of new Set(tags.map(name => String(name).trim()))) tagEventCount.set(tag, (tagEventCount.get(tag) ?? 0) + 1);
    }
    return [...tagEventCount]
        .filter(([, count]) => count >= OWN_ENTITY_MIN_EVENTS)
        .map(([tag]) => tag)
        .filter(name => nonLatinOthers.some(other => name.length > other.length && name.includes(other) && !name.split(NAME_PART_SEPARATORS).includes(other)));
}

/**
 * Longer names that hold an other name, which the writer leaves alone. Every kept name
 * that holds one is among them, as Rose Smith with Rose merged into it: it already reads
 * as it should, and so is every everyday word, which is never written over, not in part
 * either. So is a name several events tag, as a different person's name can end in
 * a short name, but not a full name with the other name as one of its parts, which is
 * still that person, nor a spelling few events tag. Around a person's name only the tags
 * of people count, as a longer place or concept such as "Rose's room" is still named for
 * her; around a place's or a concept's the tags of every category do, as the king of Vell
 * and the Vell academy are not Vell.
 *
 * @param {EntityNameRules} nameRules
 * @param {object[]} storedEvents
 * @returns {string[]}
 */
export function entityNamesLeftAlone(nameRules, storedEvents) {
    const { lookup, mergedEntities } = readingOf(storedEvents, nameRules);
    const otherNamesOfEntities = entities => entities.flatMap(entity => mergedInto(entity, entity.names));
    const otherNames = otherNamesOfEntities(mergedEntities);
    const wordsKeptWhole = [...Object.keys(nameRules.merges), ...Object.keys(nameRules.wordKinds).filter(lookup.isEverydayWord)]
        .filter(word => otherNames.some(other => isHeldInLongerName(other, word)));
    const ownEntities = [
        ...ownEntitiesHolding(otherNamesOfEntities(mergedEntities.filter(({ category }) => category === PEOPLE)), storedEvents, [PEOPLE]),
        ...ownEntitiesHolding(otherNamesOfEntities(mergedEntities.filter(({ category }) => category !== PEOPLE)), storedEvents, Object.keys(ENTITY_CATEGORIES)),
    ];
    return [...new Set([...wordsKeptWhole, ...ownEntities])];
}

/** One pattern for every name given, each as `patternOf` has it, the longest first, so it wins where names overlap. */
function asAnyNamePattern(names, patternOf) {
    return new RegExp([...new Set(names)].sort((a, b) => b.length - a.length).map(patternOf).join('|'), 'giu');
}

/**
 * @typedef {object} EntityNameWriter - Writes kept names over what events and a player call an entity
 * @property {(text: string, options?: {shouldWriteQuotedNames?: boolean}) => string} writeText - Every other name of a
 *   text, and no everyday word
 * @property {(tag: string, category: string) => string} writeTag - A tag of a category: as writeText does, and a tag
 *   that is an everyday word alone as its entity's kept name, as it says who, where or what (isTagOfEntity)
 * @property {(subject: string) => string} writeSubject - What a question is about: as writeText does, quoted names too,
 *   and one that is an everyday word alone as its entity's kept name
 */

/**
 * A writer of every other name as its kept name, where the name stands as a
 * word (standsAsWord, asWrittenPattern). The longest name wins where names overlap. A kept name already in
 * the text stays whole, as does a name of entityNamesLeftAlone: with Rose and Lady Rose
 * merged into Rose Smith, neither is written inside Lady Rose Smith. Two that overlap both
 * stay whole, as Rose Smith and Smith Hall do in Rose Smith Hall. A name inside quotation
 * marks stays as written, unless `shouldWriteQuotedNames` is set, as for a player's message,
 * which is mostly speech. A name that holds the marks itself, such as 「鐵」石頭, is not inside
 * them.
 *
 * @param {EntityNameRules} nameRules
 * @param {object[]} [storedEvents] - Their tags say which longer names are someone or something else
 *   (entityNamesLeftAlone), and which category an entity is in
 * @returns {EntityNameWriter}
 */
export function buildEntityNameWriter(nameRules, storedEvents = []) {
    const { mergedEntities } = readingOf(storedEvents, nameRules);
    const keptByOther = new Map(mergedEntities.flatMap(entity => mergedInto(entity, entity.names).map(name => [name.toLowerCase(), entity.keptName])));
    const writeText = keptByOther.size
        ? otherNamesWriter(keptByOther, [...Object.keys(nameRules.merges), ...entityNamesLeftAlone(nameRules, storedEvents)])
        : text => text;
    const entityByEverydayWord = new Map(mergedEntities.flatMap(entity => entity.everydayWords.map(word => [word.toLowerCase(), entity])));
    const entityCalled = word => entityByEverydayWord.get(word.trim().toLowerCase());
    return {
        writeText,
        writeTag: (tag, category) => {
            const entity = entityCalled(tag);
            return entity && isTagOfEntity(entity, category) ? entity.keptName : writeText(tag);
        },
        writeSubject: subject => entityCalled(subject)?.keptName ?? writeText(subject, { shouldWriteQuotedNames: true }),
    };
}

/** The function that writes each other name of a text as its kept name, but inside one of the whole names (buildEntityNameWriter). */
function otherNamesWriter(keptByOther, wholeNameList) {
    const otherNamePattern = asAnyNamePattern([...keptByOther.keys()], asWrittenPattern);
    const anyWholeName = asAnyNamePattern(wholeNameList, asPattern);
    // Found by looking ahead, which takes up no text, so a whole name that overlaps the one before it is found too.
    const wholeNamePattern = new RegExp(`(?=(${anyWholeName.source}))`, anyWholeName.flags);
    return (text, { shouldWriteQuotedNames = false } = {}) => {
        let quotations = shouldWriteQuotedNames ? [] : null;
        const isQuoted = (place) => {
            quotations ??= quotationsOf(text);
            return quotations.some(({ start, end }) => place > start && place < end);
        };
        let wholeNames = null;
        // A match that holds all of such a name, as Rose Smith-san holds Rose Smith, is no part of it, so it is written.
        const isPartOfWholeName = (start, end) => {
            wholeNames ??= [...text.matchAll(wholeNamePattern)].map(({ index, 1: name }) => ({ start: index, end: index + name.length }));
            return wholeNames.some(whole => start < whole.end && end > whole.start && (start > whole.start || end < whole.end));
        };
        return text.replace(otherNamePattern, (match, start) => {
            const isWritten = standsAsWord(text, start, match) && !isPartOfWholeName(start, start + match.length) && !isQuoted(start);
            return isWritten ? keptByOther.get(match.toLowerCase()) ?? match : match;
        });
    };
}

/**
 * Events as StoryArc reads them, with kept names, but for what they quote. The events given stay as they are.
 *
 * @param {object[]} events
 * @param {EntityNameWriter} writer - From buildEntityNameWriter
 * @returns {object[]}
 */
export function withKeptEntityNames(events, writer) {
    return events.map((event) => {
        const written = { ...event };
        for (const field of NAME_FIELDS) {
            const value = event[field];
            const category = CATEGORY_BY_TAG.get(field);
            const writeEntry = entry => (category ? writer.writeTag(entry, category) : writer.writeText(entry));
            if (typeof value === 'string') written[field] = writer.writeText(value);
            else if (Array.isArray(value)) written[field] = value.map(entry => (typeof entry === 'string' ? writeEntry(entry) : entry));
        }
        if (Array.isArray(event.story_links)) {
            written.story_links = event.story_links.map(link => (link.thread ? { ...link, thread: writer.writeText(link.thread) } : link));
        }
        return written;
    });
}

/**
 * The text to search for a question: stored vectors keep the names they were built
 * from, so it also asks for the other names of anyone the question or its subject
 * names, in any case, except the rare ones. A person's everyday words are names to it,
 * as an event can call them nothing else. A place's or a concept's are not, as they stand
 * in questions and events about any other, unless one is the whole subject.
 *
 * @param {object} params
 * @param {string} params.queryText
 * @param {string} params.subject - The router's subject, or '' for none
 * @param {EntityNameRules} params.nameRules
 * @param {object[]} params.storedEvents
 * @returns {string}
 */
export function entitySearchText({ queryText, subject, nameRules, storedEvents }) {
    const holdsWord = (text, word) => (isEverydayWord(nameRules, word) ? holdsEverydayWord(text, word) : holdsName(text, word));
    const isInQuestion = word => holdsWord(queryText, word);
    const isSubject = name => Boolean(subject) && isSameName(subject, name);
    const addedNames = readingOf(storedEvents, nameRules).mergedEntities.flatMap(({ names, everydayWords, category }) => {
        const searchedWords = category === PEOPLE ? [...names, ...everydayWords] : names;
        if (!searchedWords.some(isInQuestion) && ![...names, ...everydayWords].some(isSubject)) return [];
        const counts = searchedWords.map(word => storedEvents.filter(event => holdsWord(String(event.text ?? ''), word)).length);
        const total = counts.reduce((sum, count) => sum + count, 0);
        return searchedWords.filter((word, place) => !isInQuestion(word) && counts[place] / Math.max(total, 1) >= SEARCHED_NAME_SHARE);
    });
    return addedNames.length ? `${queryText} ${addedNames.join(' ')}` : queryText;
}

/**
 * The other names a player's message uses, since the block below it reads with the
 * kept names. An everyday word is none of them, as the block keeps it.
 *
 * @param {string} message
 * @param {EntityNameRules} nameRules
 * @returns {{name: string, keptName: string}[]}
 */
export function entityNamesInMessage(message, nameRules) {
    return Object.entries(nameRules.merges).flatMap(([keptName, others]) => others
        .filter(name => !isEverydayWord(nameRules, name) && holdsName(message, name))
        .map(name => ({ name, keptName })));
}

/**
 * The everyday words merged into people, each with the kept name of the person it usually means.
 *
 * @param {object[]} storedEvents
 * @param {EntityNameRules} nameRules
 * @returns {{word: string, keptName: string}[]}
 */
export function everydayWordsOfPeople(storedEvents, nameRules) {
    return readingOf(storedEvents, nameRules).mergedEntities
        .filter(({ category }) => category === PEOPLE)
        .flatMap(entity => mergedInto(entity, entity.everydayWords).map(word => ({ word, keptName: entity.keptName })));
}

/**
 * What a model reading events is told of the everyday words they hold, one sentence for each word: the events keep the
 * word, and it says who they mean by it. A word they hold only inside quotation marks gets none, as there it is someone's
 * speech, where "I" is the speaker.
 *
 * @param {string} text - The events, as the model reads them
 * @param {{word: string, keptName: string}[]} everydayWords - From everydayWordsOfPeople
 * @returns {string[]}
 */
export function everydayWordNotes(text, everydayWords) {
    const unquotedText = withoutQuotations(text);
    return everydayWords
        .filter(({ word }) => holdsEverydayWord(unquotedText, word))
        .map(({ word, keptName }) => `${word} usually means ${keptName} here.`);
}

/**
 * The entities of one category, or of every one for All, most named first. A name's
 * spellings that differ only in case are one row, shown in the spelling most events tag.
 * A name tagged under two categories is a row of each, and one row of All, which counts an
 * event once. A merged entity goes by its kept name, counts every event naming it, and
 * shows under the category it goes by and under those that tag one of its names. One that no
 * tag names still shows, under the category the user put it in, or else people, so it can be
 * split again. A merged everyday word is never a row of its own.
 *
 * @param {object[]} storedEvents
 * @param {EntityNameRules} nameRules
 * @param {string} category - A category of ENTITY_CATEGORIES, or ALL_ENTITY_CATEGORIES
 * @returns {{name: string, otherNames: string[], everydayWords: string[], isEverydayWord: boolean, eventCount: number,
 *   category: string, isCategoryChosen: boolean}[]} otherNames: the names merged into it; everydayWords: the everyday
 *   words merged into it; isEverydayWord: the name it goes by is one; category: the one listed, and for All the one the
 *   name goes by (categoryFinder); isCategoryChosen: the user put the name in it
 */
export function listEntities(storedEvents, nameRules, category) {
    const { lookup, categoryOf, mergedEntities } = readingOf(storedEvents, nameRules);
    const tallyByLowerCaseName = tagTallies(storedEvents, category, lookup);
    const listedEntityByName = new Map();
    for (const entity of mergedEntities) {
        const { keptName } = entity;
        if (!tallyByLowerCaseName.has(keptName.toLowerCase()) && !categoriesOf(category).includes(entity.category)) continue;
        tallyByLowerCaseName.set(keptName.toLowerCase(), { eventCount: eventsOfEntity(storedEvents, entity).length, eventCountBySpelling: new Map([[keptName, 0]]) });
        listedEntityByName.set(keptName, entity);
    }
    return [...tallyByLowerCaseName.values()]
        .map(({ eventCount, eventCountBySpelling }) => {
            const [name] = [...eventCountBySpelling].reduce((most, spelling) => (spelling[1] > most[1] ? spelling : most));
            const entity = listedEntityByName.get(name);
            return {
                name,
                otherNames: entity ? mergedInto(entity, entity.names) : [],
                everydayWords: entity ? mergedInto(entity, entity.everydayWords) : [],
                isEverydayWord: lookup.isEverydayWord(name),
                eventCount,
                category: category === ALL_ENTITY_CATEGORIES ? categoryOf(name) : category,
                isCategoryChosen: lookup.chosenCategoryOf(name) !== null,
            };
        })
        .sort((a, b) => (b.eventCount - a.eventCount) || a.name.localeCompare(b.name));
}

/**
 * The events an entity's row in listEntities counts, in their stored order, so a reader of "42 events" reads those
 * 42: for a merged entity every event that names it (eventsOfEntity), for any other name every event that tags it
 * under the category, in any case.
 *
 * @param {object[]} storedEvents
 * @param {EntityNameRules} nameRules
 * @param {string} name - A row's name, or another name of its entity
 * @param {string} category - The one its row was listed for: a category of ENTITY_CATEGORIES, or ALL_ENTITY_CATEGORIES
 * @returns {object[]}
 */
export function eventsNamingEntity(storedEvents, nameRules, name, category) {
    const { lookup, mergedEntities } = readingOf(storedEvents, nameRules);
    const keptName = lookup.keptNameOf(name.trim());
    const mergedEntity = mergedEntities.find(each => isSameName(each.keptName, keptName));
    if (mergedEntity) return eventsOfEntity(storedEvents, mergedEntity);
    return storedEvents.filter(event => taggedKeptNames(event, category, lookup).some(tag => isSameName(tag, keptName)));
}

/**
 * The events of every merged entity whose kept name holds a subject. Their text may not hold the kept name, as one that
 * calls a person only by an everyday word, or names them only inside quotation marks, keeps what it wrote.
 *
 * @param {object[]} storedEvents - As stored
 * @param {EntityNameRules} nameRules
 * @param {string} subject - With kept names (EntityNameWriter.writeSubject), or '' for none, which no event names
 * @returns {Set<object>}
 */
export function eventsNamingSubject(storedEvents, nameRules, subject) {
    if (!subject) return new Set();
    return new Set(readingOf(storedEvents, nameRules).mergedEntities
        .filter(({ keptName }) => keptName.toLowerCase().includes(subject.toLowerCase()))
        .flatMap(entity => eventsOfEntity(storedEvents, entity)));
}

/**
 * The events that hold a tag of a category from before it held what the category lists, so their names of it are left
 * out: for concepts, those that tag themes.
 *
 * @param {object[]} storedEvents
 * @param {string} category - A category of ENTITY_CATEGORIES, or ALL_ENTITY_CATEGORIES, which has none
 * @returns {object[]}
 */
export function eventsBeforeCategory(storedEvents, category) {
    if (category === ALL_ENTITY_CATEGORIES) return [];
    return storedEvents.filter(event => event[ENTITY_CATEGORIES[category].tag]?.length > 0 && isBeforeCategory(event, category));
}

/**
 * Rows of which any word holds a search word: the name, its other names and its everyday words.
 *
 * @param {{name: string, otherNames: string[], everydayWords: string[]}[]} rows
 * @param {string} word
 * @returns {object[]}
 */
export function filterEntities(rows, word) {
    const wanted = word.trim().toLowerCase();
    if (!wanted) return rows;
    return rows.filter(row => [row.name, ...row.otherNames, ...row.everydayWords].some(name => name.toLowerCase().includes(wanted)));
}

/**
 * Whether the Entity tab hides a name. A name is hidden in any case, since its row
 * shows the spelling most events tag, which can change as events are added.
 *
 * @param {string[]} hiddenNames
 * @param {string} name
 * @returns {boolean}
 */
export function isHiddenEntityName(hiddenNames, name) {
    return hiddenNames.some(hidden => isSameName(hidden, name));
}

/**
 * The hidden names without a name, in every case it is hidden in.
 *
 * @param {string[]} hiddenNames
 * @param {string} name
 * @returns {string[]} a new array
 */
export function showEntityNameAgain(hiddenNames, name) {
    return hiddenNames.filter(hidden => !isSameName(hidden, name));
}

/**
 * Rows by the list of the Entity tab each is on. A row of everyday words alone stands for no one and nothing, whether
 * the user hid it or not. The rows shown are Entity-Lore's too (shownEntityRows). StoryArc reads the words of every row,
 * in the search, the router and the block.
 *
 * @param {{name: string, otherNames: string[], isEverydayWord: boolean}[]} rows - From listEntities, or rows that carry what its rows say
 * @param {string[]} hiddenNames - Kept names
 * @returns {{shownRows: object[], everydayWordRows: object[], hiddenRows: object[]}}
 */
export function separateEntityRows(rows, hiddenNames) {
    const isOfEverydayWords = row => row.isEverydayWord && !row.otherNames.length;
    const isHidden = row => !isOfEverydayWords(row) && isHiddenEntityName(hiddenNames, row.name);
    return {
        shownRows: rows.filter(row => !isOfEverydayWords(row) && !isHidden(row)),
        everydayWordRows: rows.filter(isOfEverydayWords),
        hiddenRows: rows.filter(isHidden),
    };
}

/**
 * The categories the user put names in, with one name put in another, or back to the one its events tag.
 *
 * @param {Record<string, string>} categories - Of EntityNameRules
 * @param {string} name - A row's name
 * @param {string} category - A category of ENTITY_CATEGORIES, or '' for the one its events tag
 * @returns {Record<string, string>} a new object
 */
export function withEntityCategory(categories, name, category) {
    const others = Object.entries(categories).filter(([each]) => !isSameName(each, name));
    return Object.fromEntries(category ? [...others, [name.toLowerCase(), category]] : others);
}

/**
 * Merge one name into another: the target stays the kept name, and the source's name
 * and its own other names become other names of it. A name already in an entity, as
 * its kept name or an other name and in any case, means that entity.
 *
 * @param {Record<string, string[]>} merges
 * @param {string} sourceName
 * @param {string} targetName
 * @returns {{isMerged: boolean, merges: Record<string, string[]>, keptName?: string, mergedWords?: string[], reason?: string}}
 *          merges is a new object, keptName the name the merged entity goes by, and mergedWords every word this merge adds to it
 */
export function mergeEntityNames(merges, sourceName, targetName) {
    const keptByName = keptNameByName(merges);
    const keptOf = name => keptByName.get(name.toLowerCase()) ?? name;
    const source = keptOf(sourceName.trim());
    const target = keptOf(targetName.trim());
    if (!source || !target) return { isMerged: false, merges, reason: 'Choose a name to merge into.' };
    if (isSameName(source, target)) return { isMerged: false, merges, reason: `"${sourceName.trim()}" and "${targetName.trim()}" are already one entity.` };
    const { [source]: _mergedAway, ...rest } = merges;
    const mergedWords = [source, ...otherNamesOf(merges, source)];
    return { isMerged: true, merges: { ...rest, [target]: [...otherNamesOf(merges, target), ...mergedWords] }, keptName: target, mergedWords };
}

/**
 * Take an other name back out of its entity.
 *
 * @param {Record<string, string[]>} merges
 * @param {string} keptName
 * @param {string} otherName
 * @returns {Record<string, string[]>} a new object
 */
export function splitEntityName(merges, keptName, otherName) {
    const { [keptName]: others = [], ...rest } = merges;
    const remaining = others.filter(name => name !== otherName);
    return remaining.length ? { ...rest, [keptName]: remaining } : rest;
}
