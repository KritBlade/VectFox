/**
 * Cuts a lorebook entry into passages (plan §5.3 of InternalProject/Vectfox/plans/executed/
 * lorebook-semantic-overhaul-passage-index.md): LoreBase writes a vector for each, and adds up their sizes for an entry's
 * tokens against the lore budget. The author's own markers come first, then 300-token windows at line and sentence ends,
 * only inside a section that is still too long. A passage never crosses a section. A <tag> wrapper around the whole entry
 * is its frame, kept apart, so the entry goes into LoreBase's block inside its own tags.
 *
 * A port of the benchmark's splitter (InternalProject/Vectfox/tools/lorebase-benchmark/lore_passages.py), which the
 * live tests measured: it cuts the same passages from a text in Latin and CJK script, the only two the benchmark's size
 * counts. Its line-and-sentence cutter and packer are shared with the embedding feature's search pieces
 * (shared/text-windows.js). Pure: no SillyTavern, no network.
 */
import { cjkAndLatinTokens, lineAndSentenceParts, matchCount, packWindows } from '../../shared/text-windows.js';

// Section heading kinds, strongest first. Date A Live's '---' / '[NAME]' / '---' triple is matched apart. An entry's
// strongest kind present makes its sections; weaker kinds only open units inside them, so an all-capitals 'PHASE 3'
// line inside Date A Live's [BEHAVIOR] block stays in BEHAVIOR.
const HEADING_KINDS = ['triple', 'bracket', 'markdown', 'capitals'];
const HEADING_PATTERNS = {
    bracket: /^\[[^[\]\n]{1,60}\]$|^【[^】\n]{1,30}】$/u,
    markdown: /^#{1,6}\s+\S.{0,100}$/u,
    capitals: /^(?=.*[A-Z]{2})[A-Z0-9][A-Z0-9 &/'’\-—:().,!?]{3,100}$/u,
};
// Lines that open a unit inside a section: beat lines, heading-only 'Name:' lines and bare title-case headings.
const UNIT_STARTS = [
    /^[◆◈■□●○▶▷★☆※]\s*\S/u,
    /^[^\s:：]{1,24}[:：]$/u,
    /^[A-Z][A-Za-z]+(?: [A-Za-z]+){0,3}$/u,
];
const TRIPLE_RULE = /^-{3,}$/;
const TRIPLE_NAME = /^\[[^\]\n]{1,60}\]$/u;
const WRAPPER_OPEN = /^<([^\s<>/]{1,40})>$/u;
const WRAPPER_CLOSE = /^<\/([^\s<>/]{1,40})>$/u;
// Lines that say nothing of what an entry holds: a SillyTavern decorator and a code fence.
const DECORATOR_OR_FENCE = /^(?:@@|```)/u;
const LETTER = /\p{L}/u;
const LIST_NUMBER = /^\d+(?:[.)](?!\d)|[、．])\s*/u;
const OPENING_WORDS_CHARACTERS = 60;
// The word a cut may have broken; a longer run without a space is a script that writes none between its words.
const LAST_WORD = /\s+\S{0,20}$/u;
const CATEGORY_PREFIX = /^\s*(\[[^\]]*\]|【[^】]*】|[^:：\s[]{1,12}[:：])\s*/u;

// The section name of an entry's text before its first heading.
export const INTRO_SECTION = '(intro)';
// A section up to this multiple of the window stays one passage.
const WHOLE_SECTION_SLACK = 1.5;
// A line longer than this is cut at sentence ends before windows are packed.
const LONG_LINE_TOKENS = 120;
export const DEFAULT_WINDOW_TOKENS = 300;

// The characters of the scripts that are neither Latin nor CJK, by Unicode block, vowel signs, digits and punctuation
// among them, and the tokens each counts, measured on SillyTavern's tokenizers for today's chat models (plan §5.3).
const CYRILLIC_CHARACTER = /[\u0400-\u052f]/g;
const TOKENS_PER_CYRILLIC_CHARACTER = 0.4;
// Greek; Armenian, Hebrew, Arabic, the scripts of India, Thai, Georgian, Ethiopic, Khmer and on; accented Greek. Left out
// between them: Cyrillic, counted above, and accented Latin, which counts nothing.
const OTHER_SCRIPT_CHARACTER = /[\u0370-\u03ff\u0530-\u1cff\u1f00-\u1fff]/g;
const TOKENS_PER_OTHER_SCRIPT_CHARACTER = 0.5;

/** Round half to even, as Python's round does, so sizes match the benchmark's. */
export function roundHalfEven(value) {
    const floor = Math.floor(value);
    const fraction = value - floor;
    if (fraction > 0.5) return floor + 1;
    if (fraction < 0.5) return floor;
    return floor % 2 === 0 ? floor : floor + 1;
}

/**
 * About how many tokens a chat model reads a text as: 1 per CJK character, 1.3 per Latin word, 0.4 per Cyrillic
 * character and 0.5 per character of any other script. Plan §5.3 says how near that comes in each language.
 * @param {string} text
 * @returns {number}
 */
export function estimatedTokens(text) {
    return roundHalfEven(cjkAndLatinTokens(text)
        + matchCount(text, CYRILLIC_CHARACTER) * TOKENS_PER_CYRILLIC_CHARACTER
        + matchCount(text, OTHER_SCRIPT_CHARACTER) * TOKENS_PER_OTHER_SCRIPT_CHARACTER);
}

/**
 * The entry's title: its comment without a category prefix such as "[DAL Spirits]" or "角色:".
 * @param {{comment?: string, uid?: number}} entry
 * @returns {string}
 */
export function entryTitle(entry) {
    const comment = entry.comment || '';
    return comment.replace(CATEGORY_PREFIX, '').trim() || comment.trim() || `entry ${entry.uid}`;
}

/**
 * The words an entry's text opens with, at most 60 characters of its first line that says something, cut between words,
 * without a list number. A decorator, a lone <tag>, a code fence and a line with no letter say nothing.
 * @param {{content?: string}} entry
 * @returns {string} '' when no line says anything
 */
export function openingWords(entry) {
    const line = String(entry.content ?? '').split('\n').map(text => text.trim().replace(LIST_NUMBER, ''))
        .find(text => LETTER.test(text) && !DECORATOR_OR_FENCE.test(text) && !WRAPPER_OPEN.test(text)) ?? '';
    const characters = Array.from(line);
    if (characters.length <= OPENING_WORDS_CHARACTERS) return line;
    return characters.slice(0, OPENING_WORDS_CHARACTERS).join('').replace(LAST_WORD, '');
}

/**
 * The entry's category: the prefix of its comment, such as "[DAL Spirits]" or "角色:", or ''.
 * @param {{comment?: string}} entry
 * @returns {string}
 */
export function entryCategory(entry) {
    const match = CATEGORY_PREFIX.exec(entry.comment || '');
    return match ? match[1].trim() : '';
}

const stripNewlines = text => text.replace(/^\n+|\n+$/g, '');

function isTripleAt(lines, index) {
    return index + 2 < lines.length
        && TRIPLE_RULE.test(lines[index].trim())
        && TRIPLE_NAME.test(lines[index + 1].trim())
        && TRIPLE_RULE.test(lines[index + 2].trim());
}

function strongestHeadingKind(lines) {
    if (lines.some((_, index) => isTripleAt(lines, index))) return 'triple';
    for (const kind of HEADING_KINDS.slice(1)) {
        if (lines.some(line => line.trim() && HEADING_PATTERNS[kind].test(line.trim()))) return kind;
    }
    return null;
}

/** Heading patterns weaker than the entry's section kind: they open units, not sections. */
function weakerPatterns(kind) {
    if (kind === null) return [];
    return HEADING_KINDS.slice(HEADING_KINDS.indexOf(kind) + 1).map(weaker => HEADING_PATTERNS[weaker]);
}

const headingName = line => line.trim().replace(/^[[\]【】#]+|[[\]【】#]+$/gu, '').trim();

/** Splits off a <tag> ... </tag> wrapper around the whole entry: [frame or null, the lines inside]. */
function frameAndBody(lines) {
    const filled = lines.map((line, index) => (line.trim() ? index : -1)).filter(index => index >= 0);
    if (filled.length < 2) return [null, lines];
    const first = filled[0];
    const last = filled[filled.length - 1];
    const opened = WRAPPER_OPEN.exec(lines[first].trim());
    const closed = WRAPPER_CLOSE.exec(lines[last].trim());
    if (opened && closed && opened[1] === closed[1]) {
        return [{ open: lines[first].trim(), close: lines[last].trim() }, lines.slice(first + 1, last)];
    }
    return [null, lines];
}

/** [name, headingLineCount, lines] per section, at the entry's strongest heading kind; text before the first is the intro. */
function sections(lines, kind) {
    const found = [];
    let name = INTRO_SECTION;
    let headingLineCount = 0;
    let current = [];
    let index = 0;
    while (index < lines.length) {
        const line = lines[index].trim();
        const startsSection = kind === 'triple'
            ? isTripleAt(lines, index)
            : Boolean(kind && line && HEADING_PATTERNS[kind].test(line));
        if (startsSection) {
            if (current.some(text => text.trim())) found.push([name, headingLineCount, current]);
            headingLineCount = kind === 'triple' ? 3 : 1;
            name = headingName(kind === 'triple' ? lines[index + 1] : line);
            current = lines.slice(index, index + headingLineCount);
            index += headingLineCount;
            continue;
        }
        current.push(lines[index]);
        index += 1;
    }
    if (current.some(text => text.trim())) found.push([name, headingLineCount, current]);
    return found;
}

/**
 * Groups a section's lines into units, each opened by a beat line, a heading-only line or a weaker heading. The
 * section's own heading lines stay with its first unit.
 */
function units(sectionLines, headingLineCount, extraStarts) {
    const starts = [...UNIT_STARTS, ...extraStarts];
    const grouped = [];
    let current = [];
    let hasContent = false;
    sectionLines.forEach((line, index) => {
        const text = line.trim();
        const isHeadingLine = index < headingLineCount;
        if (hasContent && text && starts.some(pattern => pattern.test(text))) {
            grouped.push(current);
            current = [];
            hasContent = false;
        }
        current.push(line);
        if (text && !isHeadingLine) hasContent = true;
    });
    if (current.length) grouped.push(current);
    return grouped;
}

/**
 * Cuts an entry's content into passages.
 * @param {string} content - The entry's content
 * @param {number} [windowTokens] - The window size, 300 tokens by default (D10)
 * @returns {{frame: {open: string, close: string}|null, passages: Array<{section: string, text: string}>}}
 */
export function splitEntry(content, windowTokens = DEFAULT_WINDOW_TOKENS) {
    const [frame, body] = frameAndBody(String(content || '').replace(/\r\n/g, '\n').split('\n'));
    const kind = strongestHeadingKind(body);
    const extraStarts = weakerPatterns(kind);
    const passages = [];
    for (const [name, headingLineCount, sectionLines] of sections(body, kind)) {
        const sectionText = stripNewlines(sectionLines.join('\n'));
        if (estimatedTokens(sectionText) <= windowTokens * WHOLE_SECTION_SLACK) {
            passages.push({ section: name, text: sectionText });
            continue;
        }
        for (const unit of units(sectionLines, headingLineCount, extraStarts)) {
            const unitText = stripNewlines(unit.join('\n'));
            if (!unitText.trim()) continue;
            if (estimatedTokens(unitText) <= windowTokens) {
                passages.push({ section: name, text: unitText });
            } else {
                const parts = lineAndSentenceParts(unitText, LONG_LINE_TOKENS, estimatedTokens);
                for (const window of packWindows(parts, windowTokens, '\n', estimatedTokens)) passages.push({ section: name, text: window });
            }
        }
    }
    const merged = [];
    for (const passage of passages) {
        // A unit smaller than a tenth of the window joins the passage before it in the same section.
        const previous = merged[merged.length - 1];
        if (previous && previous.section === passage.section && estimatedTokens(passage.text) < windowTokens / 10
            && estimatedTokens(previous.text) + estimatedTokens(passage.text) <= windowTokens) {
            previous.text += `\n${passage.text}`;
        } else {
            merged.push({ ...passage });
        }
    }
    return { frame, passages: merged };
}

/**
 * An entry's passages: each with its section, its place in the entry and its size (plan §5.3).
 * @param {{uid: number, comment?: string, content?: string}} entry
 * @param {number} [windowTokens]
 * @returns {{title: string, frame: object|null, passages: Array<{section: string, text: string, passageIndex: number, passageCount: number, tokens: number}>}}
 */
export function entryPassages(entry, windowTokens = DEFAULT_WINDOW_TOKENS) {
    const { frame, passages } = splitEntry(entry.content, windowTokens);
    return {
        title: entryTitle(entry),
        frame,
        passages: passages.map((passage, passageIndex) => {
            const text = passage.text.trim();
            return { section: passage.section, text, passageIndex, passageCount: passages.length, tokens: estimatedTokens(text) };
        }),
    };
}
