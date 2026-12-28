// memory-cut-warning-core.js — Which of VectFox's blocks a prompt SillyTavern built left out, and the warning that gives
// the Context Size to set and the settings to lower. Pure: memory-cut-warning.js reads the blocks, the prompt and the
// token counts, and shows it.

const PROBE_LENGTH = 40;
// The memory changes size from turn to turn, so the Context Size to set leaves this much room above what this turn
// needed, rounded up to a round number.
const HEADROOM_TOKENS = 10000;
const ROUND_TO_TOKENS = 10000;
const tokens = new Intl.NumberFormat('en');

/** Three stretches of a block's text, its start, middle and end, or the whole text when it is short. */
function probesOf(text) {
    const trimmed = text.trim();
    if (trimmed.length <= PROBE_LENGTH * 3) return [trimmed];
    const middle = Math.floor((trimmed.length - PROBE_LENGTH) / 2);
    return [trimmed.slice(0, PROBE_LENGTH), trimmed.slice(middle, middle + PROBE_LENGTH), trimmed.slice(-PROBE_LENGTH)];
}

/**
 * The text of a prompt as SillyTavern hands it over: a Text Completion prompt is a string, a Chat Completion prompt a
 * list of messages, each holding a string or a list of parts.
 *
 * @param {string|object[]} prompt
 * @returns {string}
 */
export function promptTextOf(prompt) {
    if (typeof prompt === 'string') return prompt;
    if (!Array.isArray(prompt)) return '';
    return prompt.map((message) => {
        const content = message?.content;
        if (typeof content === 'string') return content;
        if (Array.isArray(content)) return content.map(part => (typeof part?.text === 'string' ? part.text : '')).join('\n');
        return '';
    }).join('\n');
}

/**
 * The blocks with text that the prompt holds none of. A block counts as sent when its start, middle or end is in the
 * prompt, so a macro or a regex that changes one part of it does not count it as left out.
 *
 * @param {{name: string, text: string}[]} blocks
 * @param {string} promptText
 * @returns {string[]} The names of the blocks left out, in the order given
 */
export function blocksLeftOut(blocks, promptText) {
    return blocks
        .filter(block => block.text.trim() && !probesOf(block.text).some(probe => promptText.includes(probe)))
        .map(block => block.name);
}

/**
 * The warning, with the Context Size to set, and what to lower for a model that cannot take a bigger one. SillyTavern's
 * room for the prompt is Context Size minus Response length, so the prompt it built, the blocks it left out and the
 * Response length together are the Context Size this turn needed.
 *
 * @param {object} counts - In tokens
 * @param {number} counts.contextTokens - SillyTavern's Context Size
 * @param {number} counts.responseTokens - SillyTavern's Response length
 * @param {number} counts.promptTokens - The prompt SillyTavern built, as SillyTavern counted it; NaN when unknown
 * @param {number} counts.leftOutTokens - The blocks it left out
 * @param {string[]} waysToShrink - What makes each block left out smaller, as an instruction: "lower <setting> on the <page> page"
 * @returns {string}
 */
export function describeBlocksLeftOut({ contextTokens, responseTokens, promptTokens, leftOutTokens }, waysToShrink) {
    const contextSize = `Context Size ${tokens.format(contextTokens)} tokens`;
    const neededTokens = promptTokens + leftOutTokens + responseTokens;
    if (neededTokens <= contextTokens) {
        return `VectFox's memory was left out of this prompt, though ${contextSize} had room for it. Another extension or a regex may have taken it out.`;
    }
    const toSet = Math.ceil((neededTokens + HEADROOM_TOKENS) / ROUND_TO_TOKENS) * ROUND_TO_TOKENS;
    const raise = Number.isFinite(toSet) ? `Set Context Size to ${tokens.format(toSet)} tokens` : 'Raise Context Size';
    return `${contextSize} is not enough for VectFox's memory. ${raise}, or if your model can't take that, ${waysToShrink.join(', and ')}. Then regenerate.`;
}
