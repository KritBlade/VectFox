// memory-cut-warning-core.js — Which of VectFox's blocks a prompt SillyTavern built left out, and the warning that says
// why and what to change. Pure: memory-cut-warning.js reads the blocks and the prompt, and shows the warning.

const PROBE_LENGTH = 40;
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
 * The warning: which blocks SillyTavern left out, why, and what to change.
 *
 * @param {object} facts
 * @param {string[]} facts.leftOut - The blocks' names, from blocksLeftOut
 * @param {boolean} facts.isInChat - Whether the blocks go in the chat history (Position: In chat, at a depth)
 * @param {number} facts.depth - Their depth there
 * @param {number} facts.contextTokens - SillyTavern's Context Size
 * @param {number} facts.responseTokens - SillyTavern's Response length
 * @param {boolean} facts.isGhostingOn - Whether Ghosting took older messages out of this prompt
 * @returns {string}
 */
export function describeBlocksLeftOut({ leftOut, isInChat, depth, contextTokens, responseTokens, isGhostingOn }) {
    const names = new Intl.ListFormat('en', { type: 'conjunction' }).format(leftOut);
    const them = leftOut.length > 1 ? 'them' : 'it';
    const lines = [`SillyTavern left ${names} out of this prompt, so the AI did not see ${them}.`];
    if (isInChat) {
        lines.push(`VectFox's blocks go in the chat history (In chat, at depth ${depth}), which SillyTavern fills from the newest message back and stops where the next part does not fit.`);
    }
    const room = contextTokens - responseTokens;
    lines.push(`Context Size ${tokens.format(contextTokens)} tokens minus Response length ${tokens.format(responseTokens)} tokens leaves ${tokens.format(room)} tokens for the whole prompt.`);
    if (isGhostingOn) lines.push('Ghosting took the older messages out too, so this prompt holds only the latest messages of the story.');
    lines.push('Raise Context Size or lower Response length, then save your preset, as a connection profile loads the preset\'s saved values.');
    return lines.join(' ');
}
