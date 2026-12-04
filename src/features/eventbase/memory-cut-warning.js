// memory-cut-warning.js — A yellow toast when SillyTavern left VectFox's memory block or Summarizer Injection block out
// of the prompt it built. A block placed In chat travels in the chat history, and SillyTavern drops the chat history
// that does not fit the context without a word, so the AI would answer without the memory, and with Ghosting on
// without the older messages too. Checked on every generation that sends a prompt, never on a dry run (a token count).

import { EVENTBASE_PROMPT_TAG, SUMMARIZER_PROMPT_TAG } from '../../shared/constants.js';
import { amount_gen, main_api, max_context, oai_settings } from '../../sillytavern/connection-settings.js';
import { eventSource, event_types } from '../../sillytavern/events.js';
import { log } from '../../sillytavern/log.js';
import { extension_prompt_types, extension_prompts } from '../../sillytavern/prompt-injection.js';
import { blocksLeftOut, describeBlocksLeftOut, promptTextOf } from './memory-cut-warning-core.js';
import { isGhostingOn } from './summarizer-injection.js';

const BLOCKS = [
    { tag: EVENTBASE_PROMPT_TAG, name: 'the memory block' },
    { tag: SUMMARIZER_PROMPT_TAG, name: 'the Summarizer Injection block' },
];

// SillyTavern hands over one generation's prompt twice, once built and once before it goes out, so a generation warns
// once.
let hasWarnedThisGeneration = false;

/** SillyTavern's Context Size and Response length for the API in use. */
function contextOfApiInUse() {
    return main_api === 'openai'
        ? { contextTokens: Number(oai_settings.openai_max_context), responseTokens: Number(oai_settings.openai_max_tokens) }
        : { contextTokens: Number(max_context), responseTokens: Number(amount_gen) };
}

/**
 * Warn when the prompt holds none of a block VectFox set for this generation. A quiet prompt and a turn VectFox skips
 * leave the blocks empty (clearInterceptorPrompts), so they never warn.
 */
function warnOfBlocksLeftOut(prompt, isDryRun, settings) {
    if (isDryRun || hasWarnedThisGeneration) return;
    const slots = BLOCKS.map(block => ({ ...block, slot: extension_prompts[block.tag] }));
    const leftOut = blocksLeftOut(slots.map(({ name, slot }) => ({ name, text: String(slot?.value ?? '') })), promptTextOf(prompt));
    if (!leftOut.length) return;
    hasWarnedThisGeneration = true;
    const { slot } = slots.find(({ name }) => name === leftOut[0]);
    const text = describeBlocksLeftOut({
        leftOut,
        isInChat: slot.position === extension_prompt_types.IN_CHAT,
        depth: slot.depth,
        ...contextOfApiInUse(),
        isGhostingOn: isGhostingOn(settings),
    });
    log.warn(`VectFox: ${text}`);
    toastr.warning(text, 'VectFox: memory left out', { timeOut: 20000, extendedTimeOut: 10000 });
}

/**
 * Listen for the prompts SillyTavern builds: Chat Completion's list of messages and Text Completion's string.
 *
 * @param {object} settings - extension_settings.vectfox
 */
export function setMemoryCutWarning(settings) {
    eventSource.on(event_types.GENERATION_STARTED, (type, options, isDryRun) => {
        if (!isDryRun) hasWarnedThisGeneration = false;
    });
    eventSource.on(event_types.CHAT_COMPLETION_PROMPT_READY, data => warnOfBlocksLeftOut(data?.chat, data?.dryRun, settings));
    eventSource.on(event_types.GENERATE_AFTER_COMBINE_PROMPTS, data => warnOfBlocksLeftOut(data?.prompt, data?.dryRun, settings));
}
