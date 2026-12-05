/**
 * ============================================================================
 * VectFox TEXT CLEANING
 * ============================================================================
 * Text cleaning with regex patterns: strips HTML, metadata blocks and the tags the user lists from a message before
 * EventBase extracts it or searches with it, and before Agent Mode's planner, StoryArc's model calls and LoreBase's
 * scene read it. A tag no pattern matches stays, with its text.
 *
 * @author Kritblade
 * ============================================================================
 */

import { extension_settings, saveSettingsDebounced } from '../../sillytavern/settings.js';
import { uuidv4 } from '../../sillytavern/identifiers.js';
import { log } from '../../sillytavern/log.js';

// ============================================================================
// BUILT-IN PRESETS
// ============================================================================

// The narrator's thinking, by the names mvu-helper reads it: <think>, <thinking> and <thinking_*>.
const THINKING_TAG_NAMES = 'think|thinking(?:_[a-z0-9]+)*';
// A planning wrapper a model adds, any tag whose name holds "planning", such as <konatan_planning~>.
// A name can end in ~, which is not a word character, so this has no \b.
const PLANNING_WRAPPER_NAME = '[A-Za-z][\\w~-]*planning[\\w~-]*';

/**
 * A pattern for closed thinking blocks and planning wrappers. A block needs its closing tag, since only that
 * says where its thinking ends, and starts at the opener nearest that closer, so a tag never closed cannot
 * pair with a later block and take the story between them.
 *
 * @param {string} tagNames - The tag names, as a regex alternation
 * @returns {string} The regex source
 */
const closedThinkingPattern = tagNames => `<(${tagNames})(?:\\s[^<>]*)?>(?:(?!<\\1(?:\\s[^<>]*)?>)[\\s\\S])*?</\\1\\s*>`
    + `|<(${PLANNING_WRAPPER_NAME})[^>]*>(?:(?!<\\2[^>]*>)[\\s\\S])*?</\\2\\s*>`;

/**
 * Built-in cleaning patterns that users can enable
 */
export const BUILTIN_PATTERNS = {
    strip_font_tags: {
        id: 'strip_font_tags',
        name: 'Strip Font Tags (keep text)',
        pattern: '<font[^>]*>(.*?)</font>',
        replacement: '$1',
        flags: 'gi',
        builtin: true,
    },
    strip_color_spans: {
        id: 'strip_color_spans',
        name: 'Strip Color Spans (keep text)',
        pattern: '<span[^>]*style="[^"]*color[^"]*"[^>]*>(.*?)</span>',
        replacement: '$1',
        flags: 'gi',
        builtin: true,
    },
    strip_bold_italic: {
        id: 'strip_bold_italic',
        name: 'Strip Bold/Italic Tags (keep text)',
        pattern: '</?(?:b|i|u|em|strong)>',
        replacement: '',
        flags: 'gi',
        builtin: true,
    },
    strip_hidden_divs: {
        id: 'strip_hidden_divs',
        name: 'Strip Hidden Divs',
        pattern: '<div[^>]*style="[^"]*display:\\s*none[^"]*"[^>]*>[\\s\\S]*?</div>',
        replacement: '',
        flags: 'gi',
        builtin: true,
    },
    strip_details_blocks: {
        id: 'strip_details_blocks',
        name: 'Strip Details/Summary Blocks',
        pattern: '<details>[\\s\\S]*?</details>',
        replacement: '',
        flags: 'gi',
        builtin: true,
    },
    strip_thinking_tags: {
        id: 'strip_thinking_tags',
        name: 'Strip Closed Thinking Blocks (<think>, <thinking>, <thinking_*>, planning)',
        pattern: closedThinkingPattern(THINKING_TAG_NAMES),
        replacement: '',
        flags: 'gi',
        builtin: true,
    },
    strip_tucao_tags: {
        id: 'strip_tucao_tags',
        name: 'Strip <tucao> Tags',
        pattern: '<tucao>[\\s\\S]*?</tucao>',
        replacement: '',
        flags: 'gi',
        builtin: true,
    },
    strip_all_html: {
        id: 'strip_all_html',
        name: 'Strip ALL HTML Tags (keep text)',
        pattern: '<[^>]+>',
        replacement: '',
        flags: 'g',
        builtin: true,
    },
    strip_mvu_update_variable: {
        id: 'strip_mvu_update_variable',
        name: 'Strip <UpdateVariable> Tags (MVU)',
        pattern: '<UpdateVariable>[\\s\\S]*?</UpdateVariable>',
        replacement: '',
        flags: 'gm',
        builtin: true,
    },
    strip_mvu_combat_calculation: {
        id: 'strip_mvu_combat_calculation',
        name: 'Strip <combat_calculation> Tags (MVU)',
        pattern: '<combat_calculation>[\\s\\S]*?</combat_calculation>',
        replacement: '',
        flags: 'gm',
        builtin: true,
    },
    strip_mvu_story_analysis: {
        id: 'strip_mvu_story_analysis',
        name: 'Strip <StoryAnalysis> Tags (MVU)',
        pattern: '<StoryAnalysis>[\\s\\S]*?</StoryAnalysis>',
        replacement: '',
        flags: 'gm',
        builtin: true,
    },
    strip_mvu_combat_log: {
        id: 'strip_mvu_combat_log',
        name: 'Strip <combat_log> Tags (MVU)',
        pattern: '<combat_log>[\\s\\S]*?</combat_log>',
        replacement: '',
        flags: 'gm',
        builtin: true,
    },
    strip_mvu_game_system_tags: {
        id: 'strip_mvu_game_system_tags',
        name: 'Strip Game-System Guide/Protocol Tags (MVU)',
        pattern: '<(COT_Guide|JSONPatch_Format|CURRENT_VARIABLE_DATA|Reply_Request|Schema_Syntax|Update_Analysis_Detail|Social_Check_System|encounter_guide|Story_Analysis_Detail|Economic_System|Stat_System|Initiative_System|Trait_Behavior|World_Advancement_Protocol|DC_Determine_Guide|World_Building_Logic|Cognitive_Isolation|Character_Mind_Simulation_Protocol|Conflict_System|Personality_Guide|Intimacy_System|CharacterGenerationProtocol|battle_system_text_rpg|character_attributes_system|combat_calculation_detail|core-points-guide|monster_guide|familiar_system|progression_system|equipment_guide|MoneySystem|Ranking_System|Skill_and_Spell_System|Journey|Healing_System|World Simulation Operations|World_Info|world_faction_distribution|Erotic_Guide|combat_log_detail|Political_Ecosystem|Darkness_mode|Location_Generation_Protocol|Weather_System|Anti_Dramatization|map_coordinate|world_map)\\b[^>]*>[\\s\\S]*?</\\1\\s*>',
        replacement: '',
        flags: 'gi',
        builtin: true,
    },
    // Engine state-variable blocks (<RES_Variable>, <POSTUpdateVariable>, …) and
    // UI scaffolding (<reply_cast>, <choices>, the Scene Stats <styled> panel).
    // <background scene="…" /> is self-closing, so the tail accepts either "/>"
    // or a matched "</tag>" closer.
    strip_mvu_engine_tags: {
        id: 'strip_mvu_engine_tags',
        name: 'Strip Engine State & UI Tags (MVU)',
        pattern: '<(background|reply_cast|POSTUpdateVariable|RES_Variable|RES_POST_Variable|choices|classmate_trait_check|styled)\\b[^>]*?(?:/>|>[\\s\\S]*?</\\1\\s*>)',
        replacement: '',
        flags: 'gi',
        builtin: true,
    },
    // Pictures and the image prompts they carry. mvu-helper stores a drawn picture
    // as an auto-img-wrap span: data-rawtag holds the original <pic> tag (escaped,
    // prompt included) and the <img> title holds the full image prompt. The wrap is
    // matched only through the elements mvu-helper puts in it (image, escaped tag
    // line, regenerate or trace span), so a wrap of any other shape is left alone
    // instead of swallowing the prose after it. Bare <img> tags and undrawn <pic>
    // tags go too; a quoted <pic> value may contain ">".
    strip_mvu_pictures: {
        id: 'strip_mvu_pictures',
        name: 'Strip Pictures & Image Prompts (<img>, <pic>)',
        pattern: '<span\\b[^>]*\\bauto-img-wrap\\b[^>]*>(?:\\s*(?:<img\\b[^>]*>|<code\\b[^>]*>[^<]*</code>|<span\\b[^>]*>\\s*</span>))*\\s*</span>|<pic\\b(?:"[^"]*"|[^"<>])*>|<img\\b[^>]*>',
        replacement: '',
        flags: 'gi',
        builtin: true,
    },
    // mvu-helper's reply-cast records: one self-contained <cast name="…"> tag per
    // line, no closing tag, inside a <reply_cast> block or outside it. This is the
    // CAST_RECORD_PATTERN mvu-helper publishes for memory tools; it cannot cross a
    // line or a ">", so a malformed record never swallows prose.
    strip_mvu_cast_records: {
        id: 'strip_mvu_cast_records',
        name: 'Strip <cast> Records (MVU)',
        pattern: '<cast\\b[^>\\n]*>',
        replacement: '',
        flags: 'gi',
        builtin: true,
    },
    // The patterns from here on start at the opener nearest the closer. Reasoning can quote a tag's name
    // ("next I will print <current_event>"), and a plain lazy match would start at that quote and eat the story
    // up to the real closer.
    // <progress> is not listed: the event extractor reads this preset's output, and that tag is where it
    // finds a scene's clock time, and at times its date, on a story whose narrative does not state them.
    strip_mvu_status_tags: {
        id: 'strip_mvu_status_tags',
        name: 'Strip Status & Side-Chat Tags (<current_event>, <Analysis>, <konatan_chat>)',
        pattern: '<(current_event|Analysis|konatan_chat)\\b[^>]*>(?:(?!<\\1\\b)[\\s\\S])*?</\\1\\s*>\\n*',
        replacement: '',
        flags: 'g',
        builtin: true,
    },
    // The same regex as the School pack's PromptDeTagBlocks, which hides these from the reply model.
    strip_mvu_world_blocks: {
        id: 'strip_mvu_world_blocks',
        name: 'Strip <Blocks>, <World_State>, <Bonds> Tags (MVU)',
        pattern: '<Blocks>(?:(?!<Blocks>)[\\s\\S])*?</Blocks>\\n*|<(World_State|Bonds)>(?:(?!<\\1>)[\\s\\S])*?</\\1>\\n*',
        replacement: '',
        flags: 'g',
        builtin: true,
    },
    // The same regex as the School pack's PromptDeTagInternalStates.
    strip_mvu_internal_states: {
        id: 'strip_mvu_internal_states',
        name: 'Strip Status Graphics & <internal_states> (MVU)',
        pattern: '<!-- GFX_START -->(?:(?!<!-- GFX_START -->)[\\s\\S])*?<!-- GFX_END -->\\n*|<internal_states>(?:(?!<internal_states>)[\\s\\S])*?</internal_states>\\n*',
        replacement: '',
        flags: 'g',
        builtin: true,
    },
    // mvu-helper's [PRE] block: the answer of its extra model call named PRE, which it puts before the user's message
    // in the prompt alone, never in the saved message. So it reaches only the text a reply searches with and the
    // player's words its model calls read.
    strip_mvu_pre_blocks: {
        id: 'strip_mvu_pre_blocks',
        name: 'Strip [PRE] Blocks (MVU)',
        pattern: '\\[PRE\\](?:(?!\\[PRE\\])[\\s\\S])*?\\[/PRE\\]\\n*',
        replacement: '',
        flags: 'g',
        builtin: true,
    },
};

/**
 * Preset groups for quick selection
 */
export const CLEANING_PRESETS = {
    none: {
        id: 'none',
        name: 'None',
        description: 'No cleaning applied',
        patterns: [],
    },
    html_formatting: {
        id: 'html_formatting',
        name: 'Strip HTML Formatting',
        description: 'Removes font, color, bold/italic tags but keeps the text',
        patterns: ['strip_font_tags', 'strip_color_spans', 'strip_bold_italic'],
    },
    metadata_blocks: {
        id: 'metadata_blocks',
        name: 'Strip Metadata Blocks',
        description: 'Removes hidden divs, details/summary sections',
        patterns: ['strip_hidden_divs', 'strip_details_blocks'],
    },
    ai_reasoning: {
        id: 'ai_reasoning',
        name: 'Strip AI Reasoning Tags',
        description: 'Removes thinking, tucao, and similar tags',
        patterns: ['strip_thinking_tags', 'strip_tucao_tags'],
    },
    comprehensive: {
        id: 'comprehensive',
        name: 'Comprehensive Clean',
        description: 'All formatting, metadata, and reasoning tags',
        patterns: ['strip_font_tags', 'strip_color_spans', 'strip_bold_italic', 'strip_hidden_divs', 'strip_details_blocks', 'strip_thinking_tags', 'strip_tucao_tags'],
    },
    nuclear: {
        id: 'nuclear',
        name: 'Strip All HTML',
        description: 'Removes ALL HTML tags - plain text only',
        patterns: ['strip_all_html'],
    },
    // VectFox owns this list: it lives in code, never in saved settings, so every
    // MVU builtin added in an update reaches everyone on the preset. The id stays
    // mvu_game_maker because saved settings and exported templates store it.
    mvu_game_maker: {
        id: 'mvu_game_maker',
        name: 'MVU',
        description: 'Strips MVU tags (state updates, combat logs, game-system guides, status panels, cast/stats/choices scaffolding, pictures with their image prompts, mvu-helper [PRE] blocks) plus standard HTML formatting and AI reasoning tags. VectFox updates add new MVU tags to it.',
        patterns: [
            'strip_font_tags',
            'strip_color_spans',
            'strip_bold_italic',
            'strip_hidden_divs',
            'strip_details_blocks',
            'strip_thinking_tags',
            'strip_tucao_tags',
            'strip_mvu_update_variable',
            'strip_mvu_combat_calculation',
            'strip_mvu_story_analysis',
            'strip_mvu_combat_log',
            'strip_mvu_game_system_tags',
            'strip_mvu_engine_tags',
            'strip_mvu_pictures',
            'strip_mvu_cast_records',
            'strip_mvu_status_tags',
            'strip_mvu_world_blocks',
            'strip_mvu_internal_states',
            'strip_mvu_pre_blocks',
        ],
    },
};

// ============================================================================
// SETTINGS MANAGEMENT
// ============================================================================

/**
 * Gets the cleaning settings from extension_settings
 * @returns {object} Cleaning settings
 */
export function getCleaningSettings() {
    if (!extension_settings.vectfox) {
        extension_settings.vectfox = {};
    }
    if (!extension_settings.vectfox.cleaning) {
        // Default: the MVU preset. Custom mode starts from the same selection
        // (a copy, so toggling a builtin never edits the preset).
        extension_settings.vectfox.cleaning = {
            selectedPreset: 'mvu_game_maker',
            customPatterns: [],
            enabledBuiltins: [...CLEANING_PRESETS.mvu_game_maker.patterns],
        };
    }
    return extension_settings.vectfox.cleaning;
}

/**
 * Saves cleaning settings
 * @param {object} settings - Settings to save
 */
export function saveCleaningSettings(settings) {
    if (!extension_settings.vectfox) {
        extension_settings.vectfox = {};
    }
    extension_settings.vectfox.cleaning = settings;
}

/** The preset that cleans with the built-ins and custom patterns the user picks. */
export const CUSTOM_PRESET_ID = 'custom';

/** Whether this VectFox has a preset by this ID, Custom included. */
function isKnownPresetId(presetId) {
    return presetId === CUSTOM_PRESET_ID || Object.hasOwn(CLEANING_PRESETS, presetId);
}

const isBuiltinId = patternId => Object.hasOwn(BUILTIN_PATTERNS, patternId);

// The saved preset and built-in IDs this VectFox does not have, each reported once a page load, as cleaning runs on
// every message.
const reportedUnknownIds = new Set();

function reportUnknownId(text) {
    if (reportedUnknownIds.has(text)) return;
    reportedUnknownIds.add(text);
    log.warn(`VectFox Text Cleaning: ${text}`);
}

/** The presets a select offers: VectFox's, then Custom. */
export function cleaningPresetChoices() {
    return [...Object.values(CLEANING_PRESETS), { id: CUSTOM_PRESET_ID, name: 'Custom', description: 'Your own built-ins and custom patterns.' }];
}

/** Make a preset the one that cleans, saved at once. */
export function chooseCleaningPreset(presetId) {
    const settings = getCleaningSettings();
    settings.selectedPreset = presetId;
    saveCleaningSettings(settings);
    saveSettingsDebounced();
}

/**
 * Whether a pattern compiles. An invalid custom pattern stays as typed, flagged in the editor, and cleaning skips it.
 * @returns {string} '' when it compiles, else the reason it does not
 */
export function patternProblem(pattern, flags) {
    try {
        new RegExp(pattern, flags || 'g');
        return '';
    } catch (error) {
        // EXPECTED: a pattern half typed or mistyped; the editor shows the reason.
        return error.message;
    }
}

/**
 * Gets all active patterns (builtin + custom)
 * @returns {Array<object>} Array of active pattern objects
 */
export function getActivePatterns() {
    const settings = getCleaningSettings();
    const patterns = [];

    // A preset cleans with its own built-ins; a preset this VectFox does not have cleans nothing, and says so.
    if (settings.selectedPreset && settings.selectedPreset !== CUSTOM_PRESET_ID) {
        if (!isKnownPresetId(settings.selectedPreset)) {
            reportUnknownId(`the saved preset "${settings.selectedPreset}" is not in this VectFox, so nothing is cleaned. Pick a preset in Text Cleaning.`);
            return patterns;
        }
        for (const patternId of CLEANING_PRESETS[settings.selectedPreset].patterns) {
            patterns.push(BUILTIN_PATTERNS[patternId]);
        }
    } else {
        // Custom: the ticked built-ins, then the custom patterns.
        for (const patternId of (settings.enabledBuiltins || [])) {
            if (isBuiltinId(patternId)) patterns.push(BUILTIN_PATTERNS[patternId]);
            else reportUnknownId(`the saved built-in pattern "${patternId}" is not in this VectFox, so it cleans nothing`);
        }
        // A pattern that does not compile is flagged in the editor and left out here, so it warns once, not per text.
        for (const custom of (settings.customPatterns || [])) {
            if (custom.enabled !== false && custom.pattern && !patternProblem(custom.pattern, custom.flags)) {
                patterns.push(custom);
            }
        }
    }

    return patterns;
}

// ============================================================================
// TEXT CLEANING
// ============================================================================

/**
 * Applies a single pattern to text
 * @param {string} text - Text to clean
 * @param {object} pattern - Pattern object with pattern, replacement, flags
 * @returns {string} Cleaned text
 */
function applyPattern(text, pattern) {
    try {
        const regex = new RegExp(pattern.pattern, pattern.flags || 'g');
        return text.replace(regex, pattern.replacement || '');
    } catch (e) {
        log.warn(`VectFox: Invalid regex pattern "${pattern.name || pattern.pattern}":`, e.message);
        return text;
    }
}

/**
 * Cleans text using all active patterns
 * @param {string} text - Text to clean
 * @returns {string} Cleaned text
 */
export function cleanText(text) {
    if (!text || typeof text !== 'string') return text;

    const patterns = getActivePatterns();
    if (patterns.length === 0) return text;

    let result = text;
    for (const pattern of patterns) {
        result = applyPattern(result, pattern);
    }

    // Clean up extra whitespace left behind
    result = result.replace(/\n{3,}/g, '\n\n').trim();

    return result;
}

/**
 * Strip AI reasoning / planning blocks from a message so downstream consumers
 * (currently the agentic retrieval planner) read narrative, not the model's
 * chain-of-thought.
 *
 * Deliberately UNCONDITIONAL and independent of the user's vectorization
 * cleaning config (getActivePatterns): reasoning must never steer retrieval
 * planning, even when the user has cleaning set to "none" for vectorization.
 * It removes what the strip_thinking_tags builtin removes, plus <reasoning> blocks
 * and any such tag with no partner: a <think> never closed, common when the model
 * closes only the wrapper inside it, loses only the tag, since nothing says where
 * its thinking ends and removing to the end of the reply would delete the story.
 * Its callers need that tag gone, as it stops an LLM's JSON reply from parsing.
 *
 * @param {string} text
 * @returns {string} text with reasoning blocks removed
 */
export function stripReasoningBlocks(text) {
    if (!text || typeof text !== 'string') return text;
    const tagNames = `${THINKING_TAG_NAMES}|reasoning`;
    const stripped = text
        .replace(new RegExp(closedThinkingPattern(tagNames), 'gi'), '')
        .replace(new RegExp(`</?(?:${tagNames})(?:\\s[^<>]*)?>`, 'gi'), '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

    // Empty-guard / loosen: if stripping wiped EVERYTHING, the reasoning block
    // was malformed (e.g. an unterminated <think> with no inner close, wrapping
    // the whole reply). An empty turn is useless to the planner — it's strictly
    // better to hand back the raw reply than nothing. So fall back to the
    // original text with only the bare tags peeled off (content kept).
    if (stripped) return stripped;
    return text
        .replace(/<\/?[A-Za-z][\w~-]*[^>]*>/g, ' ')
        .replace(/[ \t]+/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

// Paired game-system blocks the model writes beside the narrative: MVU engine
// output and mvu-helper's <reply_cast> roster. <UpdateVariable> wraps
// <UpdateAnalysis> + <JSONPatch>; the inner two are also listed so a standalone
// (un-wrapped) occurrence is still caught. <combat_log> is empty most turns but
// pure noise to a retrieval planner. These overlap with BUILTIN_PATTERNS
// (strip_mvu_update_variable / strip_mvu_combat_log / strip_mvu_engine_tags) but
// those are config-gated for vectorization; the planner strip must be
// unconditional, and the builtins don't cover <UpdateAnalysis>/<JSONPatch> by name.
const PLANNER_NOISE_TAGS = ['UpdateVariable', 'UpdateAnalysis', 'JSONPatch', 'combat_log', 'reply_cast'];

// Unpaired machinery, removed with the builtins' own patterns whether or not the
// user enabled them: pictures (one image prompt alone can fill much of the
// planner's view of a turn) and cast records written outside <reply_cast>.
const PLANNER_NOISE_PATTERNS = [BUILTIN_PATTERNS.strip_mvu_pictures, BUILTIN_PATTERNS.strip_mvu_cast_records];

/**
 * Strip MVU game-system blocks (state-update JSON, combat logs, cast roster) and
 * pictures so the agentic planner reads only the narrative, never engine
 * bookkeeping or image prompts. Unconditional, like stripReasoningBlocks —
 * independent of the vectorization cleaning config.
 *
 * Compose with stripReasoningBlocks to clean a chat turn for the planner:
 *   stripGameSystemBlocks(stripReasoningBlocks(mes))
 *
 * @param {string} text
 * @returns {string} text with game-system blocks removed
 */
export function stripGameSystemBlocks(text) {
    if (!text || typeof text !== 'string') return text;
    let out = text;
    for (const tag of PLANNER_NOISE_TAGS) {
        // \b after the name tolerates attributes; [\s\S]*? is non-greedy so
        // sibling blocks of the same tag aren't swallowed together.
        out = out.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?</${tag}\\s*>`, 'gi'), '');
    }
    for (const { pattern, flags } of PLANNER_NOISE_PATTERNS) {
        out = out.replace(new RegExp(pattern, flags), '');
    }
    return out.replace(/\n{3,}/g, '\n\n').trim();
}

// ============================================================================
// CUSTOM PATTERN MANAGEMENT
// ============================================================================

/**
 * Adds a custom cleaning pattern
 * @param {object} pattern - Pattern to add
 * @returns {string} The ID of the added pattern
 */
export function addCustomPattern(pattern) {
    const settings = getCleaningSettings();
    const id = pattern.id || uuidv4();

    const newPattern = {
        id,
        name: pattern.name || 'Custom Pattern',
        pattern: pattern.pattern,
        replacement: pattern.replacement || '',
        flags: pattern.flags || 'g',
        enabled: true,
        builtin: false,
    };

    settings.customPatterns = settings.customPatterns || [];
    settings.customPatterns.push(newPattern);
    saveCleaningSettings(settings);

    return id;
}

/**
 * Updates a custom pattern
 * @param {string} id - Pattern ID
 * @param {object} updates - Fields to update
 */
export function updateCustomPattern(id, updates) {
    const settings = getCleaningSettings();
    if (!settings.customPatterns || !Array.isArray(settings.customPatterns)) {
        return false;
    }

    const index = settings.customPatterns.findIndex(p => p.id === id);

    if (index !== -1 && index !== undefined) {
        settings.customPatterns[index] = {
            ...settings.customPatterns[index],
            ...updates,
        };
        saveCleaningSettings(settings);
        return true;
    }
    return false;
}

/**
 * Removes a custom pattern
 * @param {string} id - Pattern ID to remove
 */
export function removeCustomPattern(id) {
    const settings = getCleaningSettings();
    settings.customPatterns = (settings.customPatterns || []).filter(p => p.id !== id);
    saveCleaningSettings(settings);
}

// ============================================================================
// IMPORT/EXPORT
// ============================================================================

/**
 * The whole cleaning setup as a file: the preset, the ticked built-ins and the custom patterns. importPatterns reads it,
 * and a file of custom patterns alone.
 *
 * @param {string} name - The setup's name, shown when it is imported
 * @returns {string} JSON
 */
export function cleaningSetupFile(name) {
    const settings = getCleaningSettings();
    return JSON.stringify({
        name,
        version: '1.0',
        createdAt: new Date().toISOString(),
        preset: settings.selectedPreset,
        enabledBuiltins: settings.enabledBuiltins || [],
        customPatterns: settings.customPatterns || [],
    }, null, 2);
}

/** Length cap on imported regex patterns. Legitimate patterns are well
 * under 200 chars; 300 leaves headroom without restricting normal use. */
const MAX_IMPORTED_PATTERN_LEN = 300;

/** Catastrophic-backtracking motifs commonly found in ReDoS payloads:
 *  - nested quantifier: (X+)+ or (X*)* — exponential on inputs that
 *    can be split multiple ways
 *  - quantified alternation with overlapping branches: (X|X)+ — same
 *    class of exponential ambiguity
 * These heuristics intentionally don't sweep up legitimate patterns
 * like `(foo)+` (single non-quantified group, then quantifier). */
const REDOS_MOTIF_RE = /\([^)]*[+*][^)]*\)\s*[+*]|\([^)]*\|[^)]*\)\s*[+*]/;

/**
 * Validate an imported pattern string for length + ReDoS shape before
 * it reaches `new RegExp(...)`. Returns { ok: true } if safe to import,
 * or { ok: false, reason: string } if it should be skipped.
 */
function _validateImportedPattern(pattern) {
    if (typeof pattern !== 'string') {
        return { ok: false, reason: 'pattern is not a string' };
    }
    if (pattern.length > MAX_IMPORTED_PATTERN_LEN) {
        return { ok: false, reason: `exceeds ${MAX_IMPORTED_PATTERN_LEN} char limit (got ${pattern.length})` };
    }
    if (REDOS_MOTIF_RE.test(pattern)) {
        return { ok: false, reason: 'matches a catastrophic-backtracking motif (nested quantifier or quantified alternation) — add manually if intended' };
    }
    return { ok: true };
}

/**
 * Imports patterns from JSON (supports both pattern arrays and full templates)
 * @param {string} json - JSON string of patterns or template
 * @returns {{success: boolean, count: number, isTemplate?: boolean, templateName?: string, error?: string, warnings?: string[]}}
 */
export function importPatterns(json) {
    try {
        const data = JSON.parse(json);
        const settings = getCleaningSettings();
        settings.customPatterns = settings.customPatterns || [];
        const warnings = [];

        // A whole setup (preset, ticked built-ins, custom patterns). A preset or built-in this VectFox does not have is
        // left out and named, so the setup never cleans less than the result says.
        if (data.customPatterns && !Array.isArray(data)) {
            if (data.preset) {
                if (isKnownPresetId(data.preset)) {
                    settings.selectedPreset = data.preset;
                } else {
                    const keptPresetId = settings.selectedPreset || CUSTOM_PRESET_ID;
                    const keptPreset = cleaningPresetChoices().find(preset => preset.id === keptPresetId)?.name ?? `"${keptPresetId}"`;
                    warnings.push(`Preset "${data.preset}" is not in this VectFox, so the preset stays ${keptPreset}`);
                }
            }
            if (Array.isArray(data.enabledBuiltins)) {
                const unknownBuiltins = data.enabledBuiltins.filter(patternId => !isBuiltinId(patternId));
                settings.enabledBuiltins = data.enabledBuiltins.filter(isBuiltinId);
                if (unknownBuiltins.length) {
                    warnings.push(`${unknownBuiltins.length} built-in ${unknownBuiltins.length === 1 ? 'pattern is' : 'patterns are'} not in this VectFox, so ${unknownBuiltins.length === 1 ? 'it was' : 'they were'} left out: ${unknownBuiltins.join(', ')}`);
                }
            }

            let count = 0;
            for (const pattern of (data.customPatterns || [])) {
                if (!pattern.pattern) continue;

                const validation = _validateImportedPattern(pattern.pattern);
                if (!validation.ok) {
                    warnings.push(`Pattern "${pattern.name || '(unnamed)'}" skipped: ${validation.reason}`);
                    continue;
                }

                const exists = settings.customPatterns.some(p => p.pattern === pattern.pattern);
                if (!exists) {
                    settings.customPatterns.push({
                        id: uuidv4(),
                        name: pattern.name || 'Imported Pattern',
                        pattern: pattern.pattern,
                        replacement: pattern.replacement || '',
                        flags: pattern.flags || 'g',
                        enabled: pattern.enabled !== false,
                        builtin: false,
                    });
                    count++;
                }
            }

            saveCleaningSettings(settings);
            return { success: true, count, warnings, isTemplate: true, templateName: data.name || 'Unnamed Template' };
        }

        // Array format (just patterns)
        if (!Array.isArray(data)) {
            return { success: false, count: 0, error: 'Invalid format - expected array or template object' };
        }

        let count = 0;
        for (const pattern of data) {
            if (!pattern.pattern) continue;

            const validation = _validateImportedPattern(pattern.pattern);
            if (!validation.ok) {
                warnings.push(`Pattern "${pattern.name || '(unnamed)'}" skipped: ${validation.reason}`);
                continue;
            }

            // Check for duplicates by pattern string
            const exists = settings.customPatterns.some(p => p.pattern === pattern.pattern);
            if (!exists) {
                settings.customPatterns.push({
                    id: uuidv4(),
                    name: pattern.name || 'Imported Pattern',
                    pattern: pattern.pattern,
                    replacement: pattern.replacement || '',
                    flags: pattern.flags || 'g',
                    enabled: true,
                    builtin: false,
                });
                count++;
            }
        }

        saveCleaningSettings(settings);
        return { success: true, count, warnings };

    } catch (e) {
        return { success: false, count: 0, error: e.message };
    }
}

/**
 * Tests a pattern against sample text
 * @param {string} pattern - Regex pattern
 * @param {string} flags - Regex flags
 * @param {string} replacement - Replacement string
 * @param {string} sampleText - Text to test against
 * @returns {{success: boolean, result?: string, error?: string}}
 */
export function testPattern(pattern, flags, replacement, sampleText) {
    try {
        const regex = new RegExp(pattern, flags || 'g');
        const result = sampleText.replace(regex, replacement || '');
        return { success: true, result };
    } catch (e) {
        return { success: false, error: e.message };
    }
}
