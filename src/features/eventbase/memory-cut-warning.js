// memory-cut-warning.js — A yellow toast when SillyTavern left VectFox's memory block or Summarizer Injection block out
// of the prompt it built, giving the Context Size to set, and the setting that makes each block smaller for a model
// that cannot take a bigger context. A block placed In chat travels in the chat history, and SillyTavern drops the chat
// history that does not fit the context without a word, so the AI would answer without the memory, and with Ghosting on
// without the older messages too. Checked once on every generation that sends a prompt, by the data it sends
// (GENERATE_AFTER_DATA), never on a dry run (a token count). Not by the prompt-ready events: another extension's own
// call through generateRaw sends them too, with a prompt of its own that never holds the memory.

import { EVENTBASE_PROMPT_TAG, SUMMARIZER_PROMPT_TAG } from '../../shared/constants.js';
import { amount_gen, max_context, oai_settings } from '../../sillytavern/connection-settings.js';
import { eventSource, event_types } from '../../sillytavern/events.js';
import { log } from '../../sillytavern/log.js';
import { extension_prompts } from '../../sillytavern/prompt-injection.js';
import { countTokensOpenAIAsync, getTokenCountAsync, promptManager } from '../../sillytavern/tokenizers.js';
import { isStoryArcBlock } from './eventbase-injection.js';
import { blocksLeftOut, describeBlocksLeftOut, promptTextOf } from './memory-cut-warning-core.js';

// wayToShrink: the setting that makes the block smaller, by the block's text. The Summarizer's is Max size, not Events to
// inject: the default 15 events in full detail can already run over it, and then a few events fewer send the same block.
const BLOCKS = [
    {
        tag: EVENTBASE_PROMPT_TAG,
        name: 'the memory block',
        wayToShrink: text => (isStoryArcBlock(text)
            ? 'lower Block size or turn off StoryArc mode on the StoryArc page'
            : 'lower Events per reply (Advanced view) on the ChatHistory page'),
    },
    {
        tag: SUMMARIZER_PROMPT_TAG,
        name: 'the Summarizer Injection block',
        wayToShrink: () => 'lower Max size (Advanced view) on the AutoSync page',
    },
];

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
    if (isDryRun) return;
    const blocks = BLOCKS.map(block => ({ ...block, text: String(extension_prompts[block.tag]?.value ?? '') }));
    const leftOutNames = blocksLeftOut(blocks, promptTextOf(prompt));
    if (!leftOutNames.length) return;
    const leftOutBlocks = blocks.filter(block => leftOutNames.includes(block.name));
    const counts = countsOf(prompt, leftOutBlocks.map(block => block.text.trim()).join('\n'));
    const [promptTokens, leftOutTokens] = await Promise.all([counts.promptTokens, counts.leftOutTokens]);
    const text = describeBlocksLeftOut({ ...counts, promptTokens, leftOutTokens }, leftOutBlocks.map(block => block.wayToShrink(block.text)));
    log.warn(`VectFox: SillyTavern left ${leftOutNames.join(' and ')} out of this prompt (${leftOutTokens} tokens). It counted the prompt it built at ${promptTokens} tokens, `
        + `with Context Size ${counts.contextTokens} and Response length ${counts.responseTokens} tokens. ${text}`);
    toastr.warning(text, 'VectFox: memory left out', { timeOut: 20000, extendedTimeOut: 10000 });
}

/** The check, run beside the generation: the counts can take a server call, and the generation never waits for them. */
function checkPrompt(prompt, isDryRun) {
    warnOfBlocksLeftOut(prompt, isDryRun).catch(error => log.warn('VectFox: checking whether the prompt holds the memory failed:', error));
}

/**
 * Listen for the data each generation sends: its prompt is Chat Completion's list of messages or a Text Completion
 * string, under `prompt`, or under `input` for NovelAI.
 */
export function setMemoryCutWarning() {
    eventSource.on(event_types.GENERATE_AFTER_DATA, (data, isDryRun) => checkPrompt(data?.prompt ?? data?.input, isDryRun));
}
