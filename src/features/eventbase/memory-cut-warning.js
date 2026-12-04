// memory-cut-warning.js — A yellow toast when SillyTavern left VectFox's memory block or Summarizer Injection block out
// of the prompt it built, giving the Context Size to set. A block placed In chat travels in the chat history, and
// SillyTavern drops the chat history that does not fit the context without a word, so the AI would answer without the
// memory, and with Ghosting on without the older messages too. Checked on every generation that sends a prompt, never
// on a dry run (a token count).

import { EVENTBASE_PROMPT_TAG, SUMMARIZER_PROMPT_TAG } from '../../shared/constants.js';
import { amount_gen, max_context, oai_settings } from '../../sillytavern/connection-settings.js';
import { eventSource, event_types } from '../../sillytavern/events.js';
import { log } from '../../sillytavern/log.js';
import { extension_prompts } from '../../sillytavern/prompt-injection.js';
import { countTokensOpenAIAsync, getTokenCountAsync, promptManager } from '../../sillytavern/tokenizers.js';
import { blocksLeftOut, describeBlocksLeftOut, promptTextOf } from './memory-cut-warning-core.js';

const BLOCKS = [
    { tag: EVENTBASE_PROMPT_TAG, name: 'the memory block' },
    { tag: SUMMARIZER_PROMPT_TAG, name: 'the Summarizer Injection block' },
];

// SillyTavern hands over one generation's prompt twice, once built and once before it goes out, so a generation warns
// once.
let hasWarnedThisGeneration = false;

/**
 * The token counts the warning needs. A Chat Completion prompt's count is the prompt manager's, the one SillyTavern
 * spent its budget by: another extension can change the prompt after that, so a count of the prompt handed over can
 * differ. It is read before any wait, as the next build replaces it.
 */
function countsOf(prompt, leftOutText) {
    if (Array.isArray(prompt)) {
        const promptTokens = Number(promptManager?.tokenUsage ?? NaN);
        return {
            contextTokens: Number(oai_settings.openai_max_context),
            responseTokens: Number(oai_settings.openai_max_tokens),
            promptTokens: Promise.resolve(promptTokens),
            leftOutTokens: countTokensOpenAIAsync({ role: 'system', content: leftOutText }, true),
        };
    }
    return {
        contextTokens: Number(max_context),
        responseTokens: Number(amount_gen),
        promptTokens: getTokenCountAsync(prompt),
        leftOutTokens: getTokenCountAsync(leftOutText),
    };
}

/**
 * Warn when the prompt holds none of a block VectFox set for this generation. A quiet prompt and a turn VectFox skips
 * leave the blocks empty (clearInterceptorPrompts), so they never warn.
 */
async function warnOfBlocksLeftOut(prompt, isDryRun) {
    if (isDryRun || hasWarnedThisGeneration) return;
    const blocks = BLOCKS.map(block => ({ name: block.name, text: String(extension_prompts[block.tag]?.value ?? '') }));
    const leftOut = blocksLeftOut(blocks, promptTextOf(prompt));
    if (!leftOut.length) return;
    hasWarnedThisGeneration = true;
    const leftOutText = blocks.filter(block => leftOut.includes(block.name)).map(block => block.text.trim()).join('\n');
    const counts = countsOf(prompt, leftOutText);
    const [promptTokens, leftOutTokens] = await Promise.all([counts.promptTokens, counts.leftOutTokens]);
    const text = describeBlocksLeftOut({ ...counts, promptTokens, leftOutTokens });
    log.warn(`VectFox: SillyTavern left ${leftOut.join(' and ')} out of this prompt (${leftOutTokens} tokens). It counted the prompt it built at ${promptTokens} tokens, `
        + `with Context Size ${counts.contextTokens} and Response length ${counts.responseTokens} tokens. ${text}`);
    toastr.warning(text, 'VectFox: memory left out', { timeOut: 20000, extendedTimeOut: 10000 });
}

/** The check, run beside the generation: the counts can take a server call, and the generation never waits for them. */
function checkPrompt(prompt, isDryRun) {
    warnOfBlocksLeftOut(prompt, isDryRun).catch(error => log.warn('VectFox: checking whether the prompt holds the memory failed:', error));
}

/** Listen for the prompts SillyTavern builds: Chat Completion's list of messages and Text Completion's string. */
export function setMemoryCutWarning() {
    eventSource.on(event_types.GENERATION_STARTED, (type, options, isDryRun) => {
        if (!isDryRun) hasWarnedThisGeneration = false;
    });
    eventSource.on(event_types.CHAT_COMPLETION_PROMPT_READY, data => checkPrompt(data?.chat, data?.dryRun));
    eventSource.on(event_types.GENERATE_AFTER_COMBINE_PROMPTS, data => checkPrompt(data?.prompt, data?.dryRun));
}
