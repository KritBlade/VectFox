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
 * Pure: no host imports.
 * ============================================================================
 */

/**
 * @typedef {object} EntityNameRules - How a collection's names read, as its Entity tab saved it (readEntityNameRules)
 * @property {Record<string, string[]>} merges - { kept name: [other names] }
 * @property {Record<string, string>} categories - { name in lower case: category }, of the names the user put in one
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
 * change a name's ending.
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

/**
 * Whether a text holds a name as a word (standsAsWord): a Latin name only as a whole word, in any case.
 *
 * @param {string} text
 * @param {string} name
 * @returns {boolean}
 */
export function holdsName(text, name) {
    if (isLatinName(name)) return new RegExp(asPattern(name), 'iu').test(text);
    for (let start = text.indexOf(name); start >= 0; start = text.indexOf(name, start + 1)) {
        if (standsAsWord(text, start, name)) return true;
    }
    return false;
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

/** The other names merged into a kept name: none for a name no merge keeps, one such as "constructor" too. */
const otherNamesOf = (merges, keptName) => (Object.hasOwn(merges, keptName) ? merges[keptName] : []);

/** The kept name of every other name, keyed in lower case. */
function keptNameByOtherName(merges) {
    return new Map(Object.entries(merges).flatMap(([kept, others]) => others.map(other => [other.toLowerCase(), kept])));
}

/** The kept name of every name a merge holds, the kept name itself included, keyed in lower case. */
function keptNameByName(merges) {
    return new Map([...Object.keys(merges).map(kept => [kept.toLowerCase(), kept]), ...keptNameByOtherName(merges)]);
}

/** The marks an event's `sub_tags` put on a name as its tag writes it: none for a name it does not mark. */
function marksOf(event, name) {
    const subTags = event.sub_tags;
    const marks = subTags && typeof subTags === 'object' && Object.hasOwn(subTags, name) ? subTags[name] : null;
    return Array.isArray(marks) ? marks : [];
}

/** Whether an event is from before its tag of a category held what the category lists (firstSchemaVersion). */
const isBeforeCategory = (event, category) => (Number(event.schema_version) || 0) < ENTITY_CATEGORIES[category].firstSchemaVersion;

/** The names an event tags under one category, trimmed, as it writes them: none that it marks with one of the category's left-out marks. */
function taggedNames(event, category) {
    const { tag, leftOutMarks } = ENTITY_CATEGORIES[category];
    const tags = Array.isArray(event[tag]) && !isBeforeCategory(event, category) ? event[tag] : [];
    return tags
        .map(each => String(each).trim())
        .filter(name => name && !marksOf(event, name).some(mark => leftOutMarks.includes(mark)));
}

/**
 * What the rules say of a name, in any case: the name its entity goes by, and the category the user put a kept name in,
 * null with none, as one saved that ENTITY_CATEGORIES does not have.
 *
 * @param {EntityNameRules} nameRules
 */
function nameRulesLookup({ merges, categories }) {
    const keptByName = keptNameByName(merges);
    const chosenByName = new Map(Object.entries(categories));
    return {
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
 * counted. A name the user put in a category counts under that one alone, whichever tag holds it.
 */
function taggedKeptNames(event, category, { keptNameOf, chosenCategoryOf }) {
    const wanted = categoriesOf(category);
    return Object.keys(ENTITY_CATEGORIES).flatMap(tagCategory => taggedNames(event, tagCategory)
        .map(keptNameOf)
        .filter(keptName => wanted.includes(chosenCategoryOf(keptName) ?? tagCategory)));
}

/** How many events tag each name under a category, or under any for All, in all and in each spelling, keyed in lower case. */
function tagTallies(storedEvents, category, lookup) {
    const tallyByLowerCaseName = new Map();
    for (const event of storedEvents) {
        const spellings = new Set(taggedKeptNames(event, category, lookup));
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
 * under, the first of ENTITY_CATEGORIES where two tie or none does.
 *
 * @returns {(keptName: string) => string}
 */
function categoryFinder(storedEvents, lookup) {
    const tallies = Object.keys(ENTITY_CATEGORIES).map(category => ({ category, tallyByLowerCaseName: tagTallies(storedEvents, category, lookup) }));
    return (keptName) => {
        const counts = tallies.map(({ category, tallyByLowerCaseName }) => ({ category, eventCount: tallyByLowerCaseName.get(keptName.toLowerCase())?.eventCount ?? 0 }));
        return lookup.chosenCategoryOf(keptName) ?? counts.reduce((most, each) => (each.eventCount > most.eventCount ? each : most)).category;
    };
}

/** The events whose text holds one of the names as a word: how a merged entity is counted. */
function eventsHoldingNames(storedEvents, names) {
    return storedEvents.filter(event => names.some(name => holdsName(String(event.text ?? ''), name)));
}

/**
 * @param {Record<string, string[]>} merges
 * @returns {boolean}
 */
export function hasEntityMerges(merges) {
    return Object.keys(merges ?? {}).length > 0;
}

/** Whether a kept name holds an other name, in any case: a Latin one only as a whole word, as the writer finds it. */
function isHeldInKeptName(otherName, keptName) {
    if (isSameName(otherName, keptName)) return false;
    return isLatinName(otherName) ? holdsName(keptName, otherName) : keptName.toLowerCase().includes(otherName.toLowerCase());
}

/**
 * Longer names that hold an other name, which the writer leaves alone. Every kept name
 * that holds one is among them, as Rose Smith with Rose merged into it: it already reads
 * as it should. So is a name several events tag, as a different person's name can end in
 * a short name, but not a full name with the other name as one of its parts, which is
 * still that person, nor a spelling few events tag.
 *
 * @param {EntityNameRules} nameRules
 * @param {object[]} storedEvents
 * @returns {string[]}
 */
export function entityNamesLeftAlone({ merges }, storedEvents) {
    const otherNames = Object.values(merges).flat();
    const keptNames = Object.keys(merges).filter(kept => otherNames.some(other => isHeldInKeptName(other, kept)));
    const tagEventCount = new Map();
    for (const event of storedEvents) {
        for (const tag of new Set((event.characters ?? []).map(name => String(name).trim()))) tagEventCount.set(tag, (tagEventCount.get(tag) ?? 0) + 1);
    }
    const nonLatinOthers = otherNames.filter(name => !isLatinName(name));
    const ownEntities = [...tagEventCount]
        .filter(([, count]) => count >= OWN_ENTITY_MIN_EVENTS)
        .map(([tag]) => tag)
        .filter(name => nonLatinOthers.some(other => name.length > other.length && name.includes(other) && !name.split(NAME_PART_SEPARATORS).includes(other)));
    return [...new Set([...keptNames, ...ownEntities])];
}

/** One pattern for every name given, the longest name first, so it wins where names overlap. */
function asAnyNamePattern(names) {
    return new RegExp([...new Set(names)].sort((a, b) => b.length - a.length).map(asPattern).join('|'), 'giu');
}

/**
 * A function that writes every other name as its kept name, where the name stands as a
 * word (standsAsWord). The longest name wins where names overlap. A kept name already in
 * the text stays whole, as does a name of entityNamesLeftAlone: with Rose and Lady Rose
 * merged into Rose Smith, neither is written inside Lady Rose Smith. A name inside quotation
 * marks stays as written, unless `shouldWriteQuotedNames` is set, as for a player's message,
 * which is mostly speech. A name that holds the marks itself, such as 「鐵」石頭, is not inside
 * them.
 *
 * @param {EntityNameRules} nameRules
 * @param {object[]} [storedEvents] - Their `characters` tags say which longer names are other people (entityNamesLeftAlone)
 * @returns {(text: string, options?: {shouldWriteQuotedNames?: boolean}) => string}
 */
export function buildEntityNameWriter(nameRules, storedEvents = []) {
    const { merges } = nameRules;
    if (!hasEntityMerges(merges)) return text => text;
    const keptByOther = keptNameByOtherName(merges);
    const otherNamePattern = asAnyNamePattern([...keptByOther.keys()]);
    const wholeNamePattern = asAnyNamePattern([...Object.keys(merges), ...entityNamesLeftAlone(nameRules, storedEvents)]);
    return (text, { shouldWriteQuotedNames = false } = {}) => {
        let quotations = shouldWriteQuotedNames ? [] : null;
        const isQuoted = (place) => {
            quotations ??= quotationsOf(text);
            return quotations.some(({ start, end }) => place > start && place < end);
        };
        let wholeNames = null;
        // A match that holds all of such a name, as Rose Smith-san holds Rose Smith, is no part of it, so it is written.
        const isPartOfWholeName = (start, end) => {
            wholeNames ??= [...text.matchAll(wholeNamePattern)].map(({ index, 0: name }) => ({ start: index, end: index + name.length }));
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
 * @param {(text: string) => string} writeName - From buildEntityNameWriter
 * @returns {object[]}
 */
export function withKeptEntityNames(events, writeName) {
    return events.map((event) => {
        const written = { ...event };
        for (const field of NAME_FIELDS) {
            const value = event[field];
            if (typeof value === 'string') written[field] = writeName(value);
            else if (Array.isArray(value)) written[field] = value.map(entry => (typeof entry === 'string' ? writeName(entry) : entry));
        }
        if (Array.isArray(event.story_links)) {
            written.story_links = event.story_links.map(link => (link.thread ? { ...link, thread: writeName(link.thread) } : link));
        }
        return written;
    });
}

/**
 * The text to search for a question: stored vectors keep the names they were built
 * from, so it also asks for the other names of anyone the question or its subject
 * names, in any case, except the rare ones.
 *
 * @param {object} params
 * @param {string} params.queryText
 * @param {string} params.subject - The router's subject, or '' for none
 * @param {EntityNameRules} params.nameRules
 * @param {object[]} params.storedEvents
 * @returns {string}
 */
export function entitySearchText({ queryText, subject, nameRules, storedEvents }) {
    const isInQuestion = name => holdsName(queryText, name);
    const isAsked = name => isInQuestion(name) || (subject && isSameName(subject, name));
    const addedNames = Object.entries(nameRules.merges)
        .map(([kept, others]) => [kept, ...others])
        .filter(names => names.some(isAsked))
        .flatMap((names) => {
            const counts = names.map(name => storedEvents.filter(event => holdsName(String(event.text ?? ''), name)).length);
            const total = counts.reduce((sum, count) => sum + count, 0);
            return names.filter((name, place) => !isInQuestion(name) && counts[place] / Math.max(total, 1) >= SEARCHED_NAME_SHARE);
        });
    return addedNames.length ? `${queryText} ${addedNames.join(' ')}` : queryText;
}

/**
 * The other names a player's message uses, since the block below it reads with the
 * kept names.
 *
 * @param {string} message
 * @param {EntityNameRules} nameRules
 * @returns {{name: string, keptName: string}[]}
 */
export function entityNamesInMessage(message, { merges }) {
    return Object.entries(merges).flatMap(([keptName, others]) => others
        .filter(name => holdsName(message, name))
        .map(name => ({ name, keptName })));
}

/**
 * The entities of one category, or of every one for All, most named first. A name's
 * spellings that differ only in case are one row, shown in the spelling most events tag.
 * A name tagged under two categories is a row of each, and one row of All, which counts an
 * event once. A merged entity goes by its kept name, counts every event naming it, and
 * shows under the categories that tag one of its names. One that no tag names still shows,
 * under the category the user put it in, or else people, so it can be split again.
 *
 * @param {object[]} storedEvents
 * @param {EntityNameRules} nameRules
 * @param {string} category - A category of ENTITY_CATEGORIES, or ALL_ENTITY_CATEGORIES
 * @returns {{name: string, otherNames: string[], eventCount: number, category: string, isCategoryChosen: boolean}[]} category:
 *   the one listed, and for All the one the name goes by (categoryFinder); isCategoryChosen: the user put the name in it
 */
export function listEntities(storedEvents, nameRules, category) {
    const lookup = nameRulesLookup(nameRules);
    const categoryOf = categoryFinder(storedEvents, lookup);
    const tallyByLowerCaseName = tagTallies(storedEvents, category, lookup);
    for (const [kept, others] of Object.entries(nameRules.merges)) {
        const isListed = tallyByLowerCaseName.has(kept.toLowerCase()) || categoriesOf(category).includes(categoryOf(kept));
        if (isListed) tallyByLowerCaseName.set(kept.toLowerCase(), { eventCount: eventsHoldingNames(storedEvents, [kept, ...others]).length, eventCountBySpelling: new Map([[kept, 0]]) });
    }
    return [...tallyByLowerCaseName.values()]
        .map(({ eventCount, eventCountBySpelling }) => {
            const [name] = [...eventCountBySpelling].reduce((most, spelling) => (spelling[1] > most[1] ? spelling : most));
            return {
                name,
                otherNames: otherNamesOf(nameRules.merges, name),
                eventCount,
                category: category === ALL_ENTITY_CATEGORIES ? categoryOf(name) : category,
                isCategoryChosen: lookup.chosenCategoryOf(name) !== null,
            };
        })
        .sort((a, b) => (b.eventCount - a.eventCount) || a.name.localeCompare(b.name));
}

/**
 * The events an entity's row in listEntities counts, in their stored order, so a reader of "42 events" reads those
 * 42: for a merged entity every event whose text holds one of its names, for any other name every event that tags it
 * under the category, in any case.
 *
 * @param {object[]} storedEvents
 * @param {EntityNameRules} nameRules
 * @param {string} name - A row's name, or another name of its entity
 * @param {string} category - The one its row was listed for: a category of ENTITY_CATEGORIES, or ALL_ENTITY_CATEGORIES
 * @returns {object[]}
 */
export function eventsNamingEntity(storedEvents, nameRules, name, category) {
    const lookup = nameRulesLookup(nameRules);
    const keptName = lookup.keptNameOf(name.trim());
    const mergedName = Object.keys(nameRules.merges).find(kept => isSameName(kept, keptName));
    if (mergedName) return eventsHoldingNames(storedEvents, [mergedName, ...nameRules.merges[mergedName]]);
    return storedEvents.filter(event => taggedKeptNames(event, category, lookup).some(tag => isSameName(tag, keptName)));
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
 * Rows whose name or other names hold a search word.
 *
 * @param {{name: string, otherNames: string[]}[]} rows
 * @param {string} word
 * @returns {object[]}
 */
export function filterEntities(rows, word) {
    const wanted = word.trim().toLowerCase();
    if (!wanted) return rows;
    return rows.filter(row => [row.name, ...row.otherNames].some(name => name.toLowerCase().includes(wanted)));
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
 * Rows split by whether the Entity tab hides their name. Hiding keeps a name off that
 * list and Entity-Lore's (shownEntityRows): StoryArc still reads every hidden name, in
 * the search, the router and the block.
 *
 * @param {{name: string}[]} rows
 * @param {string[]} hiddenNames - Kept names
 * @returns {{shownRows: object[], hiddenRows: object[]}}
 */
export function separateHiddenEntities(rows, hiddenNames) {
    const isHidden = row => isHiddenEntityName(hiddenNames, row.name);
    return {
        shownRows: rows.filter(row => !isHidden(row)),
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
 * @returns {{isMerged: boolean, merges: Record<string, string[]>, keptName?: string, reason?: string}} merges is a
 *          new object, and keptName the name the merged entity goes by
 */
export function mergeEntityNames(merges, sourceName, targetName) {
    const keptByName = keptNameByName(merges);
    const keptOf = name => keptByName.get(name.toLowerCase()) ?? name;
    const source = keptOf(sourceName.trim());
    const target = keptOf(targetName.trim());
    if (!source || !target) return { isMerged: false, merges, reason: 'Choose a name to merge into.' };
    if (isSameName(source, target)) return { isMerged: false, merges, reason: `"${sourceName.trim()}" and "${targetName.trim()}" are already one entity.` };
    const { [source]: _mergedAway, ...rest } = merges;
    return { isMerged: true, merges: { ...rest, [target]: [...otherNamesOf(merges, target), source, ...otherNamesOf(merges, source)] }, keptName: target };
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
