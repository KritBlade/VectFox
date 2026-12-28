/**
 * The warning when SillyTavern leaves VectFox's blocks out of a prompt (src/features/eventbase/memory-cut-warning.js and
 * its core): a block counts as sent when its start, middle or end is in the prompt; an empty block never warns; the
 * warning gives the Context Size to set, the prompt SillyTavern counted plus the blocks left out plus Response length,
 * with 10,000 tokens of headroom rounded up to 10,000, and the setting that shrinks each block left out, Block size for a
 * StoryArc block, or says the context had room; every setting it names is a label of the page it names; a Chat Completion
 * prompt is counted by the prompt manager's count and a Text Completion prompt by its text; only the data a generation
 * sends is checked, never the prompt-ready events another extension's generateRaw call sends too, and a dry run never warns.
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({
    listeners: {},
    prompts: {},
    oaiSettings: { openai_max_context: 150000, openai_max_tokens: 65535 },
    promptManager: { tokenUsage: 77139 },
    maxContext: 8192,
    amountGen: 512,
}));

vi.mock('../src/sillytavern/events.js', () => ({
    eventSource: { on: vi.fn((event, listener) => { (host.listeners[event] ??= []).push(listener); }) },
    event_types: {
        GENERATE_AFTER_DATA: 'generate_after_data',
        CHAT_COMPLETION_PROMPT_READY: 'chat_completion_prompt_ready',
        GENERATE_AFTER_COMBINE_PROMPTS: 'generate_after_combine_prompts',
    },
}));
vi.mock('../src/sillytavern/log.js', () => ({ log: { warn: vi.fn() } }));
vi.mock('../src/sillytavern/prompt-injection.js', () => ({
    get extension_prompts() { return host.prompts; },
}));
vi.mock('../src/sillytavern/connection-settings.js', () => ({
    get oai_settings() { return host.oaiSettings; },
    get max_context() { return host.maxContext; },
    get amount_gen() { return host.amountGen; },
}));
vi.mock('../src/sillytavern/tokenizers.js', () => ({
    get promptManager() { return host.promptManager; },
    // One token a character keeps the sums in the tests easy to follow.
    countTokensOpenAIAsync: vi.fn(async message => message.content.length),
    getTokenCountAsync: vi.fn(async text => text.length),
}));

const { log } = await import('../src/sillytavern/log.js');
const { blocksLeftOut, describeBlocksLeftOut, promptTextOf } = await import('../src/features/eventbase/memory-cut-warning-core.js');
const { setMemoryCutWarning } = await import('../src/features/eventbase/memory-cut-warning.js');
const { formatEventsForInjectionDetailed, formatStoryArcForInjection } = await import('../src/features/eventbase/eventbase-injection.js');

const MEMORY = `<VectFoxMemory>\n${'Sora lent Critblade her umbrella at the station. '.repeat(20)}\n</VectFoxMemory>`;
const RECAP = `<VectFoxSummarizer>\n${'The class voted on the festival stall after lunch. '.repeat(20)}\n</VectFoxSummarizer>`;

const emit = (event, ...args) => host.listeners[event]?.forEach(listener => listener(...args));
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const send = async (data, isDryRun = false) => { emit('generate_after_data', data, isDryRun); await settle(); };
const sendChat = (chat, isDryRun = false) => send({ prompt: chat }, isDryRun);
const setBlocks = ({ memory = MEMORY, recap = RECAP } = {}) => {
    host.prompts['3_vectfox_eventbase'] = { value: memory, position: 1, depth: 2, role: 0, scan: false };
    host.prompts['3_vectfox_summarizer'] = { value: recap, position: 1, depth: 2, role: 0, scan: false };
};
const toastText = () => globalThis.toastr.warning.mock.calls.at(-1)?.[0];

const LOWER_EVENTS_PER_REPLY = 'lower Events per reply (Advanced view) on the ChatHistory page';
const LOWER_BLOCK_SIZE = 'lower Block size or turn off StoryArc mode on the StoryArc page';
const LOWER_MAX_SIZE = 'lower Max size (Advanced view) on the AutoSync page';

setMemoryCutWarning();

beforeEach(() => {
    globalThis.toastr = { warning: vi.fn() };
    log.warn.mockClear();
    host.prompts = {};
    host.promptManager = { tokenUsage: 77139 };
    setBlocks();
});

describe('blocksLeftOut', () => {
    const blocks = [{ name: 'memory', text: MEMORY }, { name: 'recap', text: RECAP }];

    it('counts a block whose text is in the prompt as sent', () => {
        expect(blocksLeftOut(blocks, `before\n${MEMORY.trim()}\n${RECAP.trim()}\nafter`)).toEqual([]);
    });

    it('counts a block as sent when only its middle was changed', () => {
        const middle = Math.floor(MEMORY.length / 2);
        const changed = `${MEMORY.slice(0, middle - 30)}{{macro}}${MEMORY.slice(middle + 30)}`;
        expect(blocksLeftOut([{ name: 'memory', text: MEMORY }], changed)).toEqual([]);
    });

    it('names each block the prompt holds none of, in order', () => {
        expect(blocksLeftOut(blocks, 'only the chat')).toEqual(['memory', 'recap']);
        expect(blocksLeftOut(blocks, RECAP)).toEqual(['memory']);
    });

    it('never names an empty block', () => {
        expect(blocksLeftOut([{ name: 'memory', text: '  \n ' }], 'only the chat')).toEqual([]);
    });

    it('checks a short block whole', () => {
        expect(blocksLeftOut([{ name: 'memory', text: ' <m>short</m> ' }], 'x <m>short</m> y')).toEqual([]);
        expect(blocksLeftOut([{ name: 'memory', text: '<m>short</m>' }], 'x <m>shor</m> y')).toEqual(['memory']);
    });
});

describe('promptTextOf', () => {
    it('reads a Text Completion string, and a Chat Completion message list with text parts', () => {
        expect(promptTextOf('whole prompt')).toBe('whole prompt');
        expect(promptTextOf([
            { role: 'system', content: 'one' },
            { role: 'user', content: [{ type: 'text', text: 'two' }, { type: 'image_url', image_url: { url: 'x' } }] },
            { role: 'assistant', tool_calls: [] },
        ])).toBe('one\ntwo\n\n');
        expect(promptTextOf(undefined)).toBe('');
    });
});

describe('describeBlocksLeftOut', () => {
    it('gives the Context Size to set: what this turn needed, 10,000 tokens more, rounded up to 10,000', () => {
        // 77,139 + 10,145 + 65,535 = 152,819 needed; 162,819 with the headroom.
        expect(describeBlocksLeftOut({ contextTokens: 150000, responseTokens: 65535, promptTokens: 77139, leftOutTokens: 10145 }, ['lower A']))
            .toBe('Context Size 150,000 tokens is not enough for VectFox\'s memory. Set Context Size to 170,000 tokens, or if your model can\'t take that, lower A. Then regenerate.');
        expect(describeBlocksLeftOut({ contextTokens: 8192, responseTokens: 512, promptTokens: 7000, leftOutTokens: 2000 }, ['lower A', 'lower B']))
            .toBe('Context Size 8,192 tokens is not enough for VectFox\'s memory. Set Context Size to 20,000 tokens, or if your model can\'t take that, lower A, and lower B. Then regenerate.');
    });

    it('says the context had room, with nothing to lower, when this turn needed no more than Context Size', () => {
        expect(describeBlocksLeftOut({ contextTokens: 150000, responseTokens: 65535, promptTokens: 40000, leftOutTokens: 10000 }, ['lower A']))
            .toBe('VectFox\'s memory was left out of this prompt, though Context Size 150,000 tokens had room for it. Another extension or a regex may have taken it out.');
    });

    it('asks to raise Context Size when the prompt\'s count is unknown', () => {
        expect(describeBlocksLeftOut({ contextTokens: 150000, responseTokens: 65535, promptTokens: NaN, leftOutTokens: 10145 }, ['lower A']))
            .toBe('Context Size 150,000 tokens is not enough for VectFox\'s memory. Raise Context Size, or if your model can\'t take that, lower A. Then regenerate.');
    });
});

describe('the warning on a generation', () => {
    it('stays quiet when the prompt holds both blocks', async () => {
        await sendChat([{ role: 'system', content: `${MEMORY}\n${RECAP}` }, { role: 'user', content: 'hi' }]);
        expect(globalThis.toastr.warning).not.toHaveBeenCalled();
    });

    it('warns in yellow, by the prompt manager\'s count', async () => {
        host.promptManager = { tokenUsage: 150000 - 65535 };
        await sendChat([{ role: 'assistant', content: 'last reply' }, { role: 'user', content: 'hi' }]);
        expect(globalThis.toastr.warning).toHaveBeenCalledTimes(1);
        expect(globalThis.toastr.warning.mock.calls[0][1]).toBe('VectFox: memory left out');
        // The prompt filled the room, so what is needed is the blocks' characters above 150,000, plus 10,000.
        const blocksLength = `${MEMORY.trim()}\n${RECAP.trim()}`.length;
        const toSet = Math.ceil((150000 + blocksLength + 10000) / 10000) * 10000;
        expect(toastText()).toBe(`Context Size 150,000 tokens is not enough for VectFox's memory. Set Context Size to ${toSet.toLocaleString('en')} tokens, or if your model can't take that, ${LOWER_EVENTS_PER_REPLY}, and ${LOWER_MAX_SIZE}. Then regenerate.`);
        expect(log.warn.mock.calls[0][0]).toContain('left the memory block and the Summarizer Injection block out of this prompt');
    });

    it('names only the setting of the block left out', async () => {
        host.promptManager = { tokenUsage: 150000 - 65535 };
        await sendChat([{ role: 'system', content: RECAP }, { role: 'user', content: 'hi' }]);
        expect(toastText()).toContain(LOWER_EVENTS_PER_REPLY);
        expect(toastText()).not.toContain('Max size');
        await sendChat([{ role: 'system', content: MEMORY }, { role: 'user', content: 'hi' }]);
        expect(toastText()).toContain(LOWER_MAX_SIZE);
        expect(toastText()).not.toContain('Events per reply');
    });

    it('names Block size for a StoryArc block of any shape, inside the user\'s own context prompt and tag, and Events per reply for a plain one of any format', async () => {
        host.promptManager = { tokenUsage: 150000 - 65535 };
        const events = [{ text: '[promise] Kai agreed to walk Yuki to the harbor before dawn.', characters: ['Kai', 'Yuki'], source_window_end: 12 }];
        const leaveOut = async (blockText) => {
            setBlocks({ memory: `<memories>\nWhat happened before.\n\n${blockText}\n</memories>`, recap: '' });
            await sendChat([{ role: 'user', content: 'hi' }]);
            return toastText();
        };
        for (const shape of ['scene', 'first_time', 'last_time', 'chain', 'why', 'bigger_plot', 'current']) {
            const text = await leaveOut(formatStoryArcForInjection(events, shape).text);
            expect(text, shape).toContain(LOWER_BLOCK_SIZE);
            expect(text, shape).not.toContain('Events per reply');
        }
        for (const format of ['densetext', 'jsonarray', 'summaryonly']) {
            const text = await leaveOut(formatEventsForInjectionDetailed(events, { eventbase_injection_format: format }).text);
            expect(text, format).toContain(LOWER_EVENTS_PER_REPLY);
            expect(text, format).not.toContain('Block size');
        }
    });

    it('names settings by the labels their pages show', () => {
        const markupOf = path => readFileSync(new URL(`../src/features/${path}`, import.meta.url), 'utf8');
        expect(markupOf('settings-panel/chathistory-page-markup.js')).toContain('text: \'Events per reply\'');
        expect(markupOf('settings-panel/autosync-page-markup.js')).toContain('text: \'Max size (chars)\'');
        expect(markupOf('eventbase/story-arc-page-markup.js')).toContain('text: \'Block size\'');
        expect(markupOf('eventbase/story-arc-page-markup.js')).toContain('Enable StoryArc mode');
    });

    it('warns on each generation that leaves the blocks out', async () => {
        await sendChat([{ role: 'user', content: 'hi' }]);
        await sendChat([{ role: 'user', content: 'hi again' }]);
        expect(globalThis.toastr.warning).toHaveBeenCalledTimes(2);
    });

    it('never warns on a dry run', async () => {
        await sendChat([{ role: 'user', content: 'hi' }], true);
        expect(globalThis.toastr.warning).not.toHaveBeenCalled();
    });

    it('never reads the prompt-ready events, which another extension\'s generateRaw call sends with its own prompt', async () => {
        expect(Object.keys(host.listeners)).toEqual(['generate_after_data']);
        emit('chat_completion_prompt_ready', { chat: [{ role: 'user', content: 'pick a reply option' }], dryRun: false });
        emit('generate_after_combine_prompts', { prompt: 'pick a reply option', dryRun: false });
        await settle();
        expect(globalThis.toastr.warning).not.toHaveBeenCalled();
    });

    it('stays quiet when VectFox set no block, as on a quiet prompt', async () => {
        setBlocks({ memory: '', recap: '' });
        await sendChat([{ role: 'user', content: 'hi' }]);
        expect(globalThis.toastr.warning).not.toHaveBeenCalled();
    });

    it('counts a Text Completion prompt by its text, with its own Context Size and Response length', async () => {
        setBlocks({ recap: '' });
        await send({ prompt: 'x'.repeat(7680) });
        // 7,680 + the memory block's characters + 512, plus 10,000, rounded up.
        const toSet = Math.ceil((7680 + MEMORY.trim().length + 512 + 10000) / 10000) * 10000;
        expect(toastText()).toBe(`Context Size 8,192 tokens is not enough for VectFox's memory. Set Context Size to ${toSet.toLocaleString('en')} tokens, or if your model can't take that, ${LOWER_EVENTS_PER_REPLY}. Then regenerate.`);
    });

    it('reads NovelAI\'s prompt, which it sends as input', async () => {
        await send({ input: `story\n${MEMORY}\n${RECAP}\nchat` });
        expect(globalThis.toastr.warning).not.toHaveBeenCalled();
        await send({ input: 'story\nchat' });
        expect(globalThis.toastr.warning).toHaveBeenCalledTimes(1);
    });
});
