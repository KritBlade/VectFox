/**
 * The warning when SillyTavern leaves VectFox's blocks out of a prompt (src/features/eventbase/memory-cut-warning.js and
 * its core): a block counts as sent when its start, middle or end is in the prompt; an empty block never warns; the
 * warning names the blocks, says In chat travels in the chat history, gives Context Size, Response length and the room
 * left in tokens for the API in use, says what Ghosting took out, and tells the user to save the preset; a generation
 * warns once although SillyTavern hands its prompt over twice, and a dry run never warns.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({
    listeners: {},
    prompts: {},
    mainApi: 'openai',
    oaiSettings: { openai_max_context: 150000, openai_max_tokens: 65535 },
    maxContext: 8192,
    amountGen: 512,
}));

vi.mock('../src/sillytavern/events.js', () => ({
    eventSource: { on: vi.fn((event, listener) => { (host.listeners[event] ??= []).push(listener); }) },
    event_types: {
        GENERATION_STARTED: 'generation_started',
        CHAT_COMPLETION_PROMPT_READY: 'chat_completion_prompt_ready',
        GENERATE_AFTER_COMBINE_PROMPTS: 'generate_after_combine_prompts',
    },
}));
vi.mock('../src/sillytavern/log.js', () => ({ log: { warn: vi.fn() } }));
vi.mock('../src/sillytavern/prompt-injection.js', () => ({
    extension_prompt_types: { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 },
    get extension_prompts() { return host.prompts; },
}));
vi.mock('../src/sillytavern/connection-settings.js', () => ({
    get main_api() { return host.mainApi; },
    get oai_settings() { return host.oaiSettings; },
    get max_context() { return host.maxContext; },
    get amount_gen() { return host.amountGen; },
}));
vi.mock('../src/features/eventbase/summarizer-injection.js', () => ({
    isGhostingOn: settings => Boolean(settings?.eventbase_ghost_enabled && settings?.summarizer_injection_enabled),
}));

const { blocksLeftOut, describeBlocksLeftOut, promptTextOf } = await import('../src/features/eventbase/memory-cut-warning-core.js');
const { setMemoryCutWarning } = await import('../src/features/eventbase/memory-cut-warning.js');

const MEMORY = `<VectFoxMemory>\n${'Sora lent Critblade her umbrella at the station. '.repeat(20)}\n</VectFoxMemory>`;
const RECAP = `<VectFoxSummarizer>\n${'The class voted on the festival stall after lunch. '.repeat(20)}\n</VectFoxSummarizer>`;
const settings = { eventbase_ghost_enabled: true, summarizer_injection_enabled: true };

const emit = (event, ...args) => host.listeners[event]?.forEach(listener => listener(...args));
const startGeneration = (isDryRun = false) => emit('generation_started', 'normal', {}, isDryRun);
const chatReady = (chat, dryRun = false) => emit('chat_completion_prompt_ready', { chat, dryRun });
const textReady = (prompt, dryRun = false) => emit('generate_after_combine_prompts', { prompt, dryRun });
const setBlocks = ({ memory = MEMORY, recap = RECAP, position = 1, depth = 2 } = {}) => {
    host.prompts['3_vectfox_eventbase'] = { value: memory, position, depth, role: 0, scan: false };
    host.prompts['3_vectfox_summarizer'] = { value: recap, position, depth, role: 0, scan: false };
};
const toastText = () => toastr.warning.mock.calls.at(-1)?.[0];

setMemoryCutWarning(settings);

beforeEach(() => {
    globalThis.toastr = { warning: vi.fn() };
    host.prompts = {};
    host.mainApi = 'openai';
    setBlocks();
    startGeneration();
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
    it('names the blocks, the chat history, the tokens, ghosting and the preset', () => {
        expect(describeBlocksLeftOut({
            leftOut: ['the memory block', 'the Summarizer Injection block'], isInChat: true, depth: 2,
            contextTokens: 150000, responseTokens: 65535, isGhostingOn: true,
        })).toBe('SillyTavern left the memory block and the Summarizer Injection block out of this prompt, so the AI did not see them.'
            + ' VectFox\'s blocks go in the chat history (In chat, at depth 2), which SillyTavern fills from the newest message back and stops where the next part does not fit.'
            + ' Context Size 150,000 tokens minus Response length 65,535 tokens leaves 84,465 tokens for the whole prompt.'
            + ' Ghosting took the older messages out too, so this prompt holds only the latest messages of the story.'
            + ' Raise Context Size or lower Response length, then save your preset, as a connection profile loads the preset\'s saved values.');
    });

    it('leaves out the chat history and ghosting sentences when they do not apply', () => {
        const text = describeBlocksLeftOut({
            leftOut: ['the memory block'], isInChat: false, depth: 2, contextTokens: 8192, responseTokens: 512, isGhostingOn: false,
        });
        expect(text).toContain('so the AI did not see it.');
        expect(text).not.toContain('chat history');
        expect(text).not.toContain('Ghosting');
        expect(text).toContain('leaves 7,680 tokens');
    });
});

describe('the warning on a generation', () => {
    it('stays quiet when the prompt holds both blocks', () => {
        chatReady([{ role: 'system', content: `${MEMORY}\n${RECAP}` }, { role: 'user', content: 'hi' }]);
        expect(toastr.warning).not.toHaveBeenCalled();
    });

    it('warns once in yellow with the Chat Completion numbers, though SillyTavern hands the prompt over twice', () => {
        const chat = [{ role: 'assistant', content: 'last reply' }, { role: 'user', content: 'hi' }];
        chatReady(chat);
        chatReady(chat);
        expect(toastr.warning).toHaveBeenCalledTimes(1);
        expect(toastText()).toContain('the memory block and the Summarizer Injection block');
        expect(toastText()).toContain('(In chat, at depth 2)');
        expect(toastText()).toContain('Context Size 150,000 tokens minus Response length 65,535 tokens leaves 84,465 tokens');
        expect(toastText()).toContain('Ghosting took the older messages out too');
    });

    it('warns again on the next generation', () => {
        chatReady([{ role: 'user', content: 'hi' }]);
        startGeneration();
        chatReady([{ role: 'user', content: 'hi again' }]);
        expect(toastr.warning).toHaveBeenCalledTimes(2);
    });

    it('never warns on a dry run, and a dry run does not start a new generation', () => {
        chatReady([{ role: 'user', content: 'hi' }], true);
        expect(toastr.warning).not.toHaveBeenCalled();
        chatReady([{ role: 'user', content: 'hi' }]);
        startGeneration(true);
        chatReady([{ role: 'user', content: 'hi' }]);
        expect(toastr.warning).toHaveBeenCalledTimes(1);
    });

    it('stays quiet when VectFox set no block, as on a quiet prompt', () => {
        setBlocks({ memory: '', recap: '' });
        chatReady([{ role: 'user', content: 'hi' }]);
        expect(toastr.warning).not.toHaveBeenCalled();
    });

    it('checks a Text Completion prompt with its own Context Size and Response length', () => {
        host.mainApi = 'textgenerationwebui';
        setBlocks({ recap: '', position: 0 });
        textReady(`story\n${RECAP}\nchat`);
        expect(toastText()).toContain('SillyTavern left the memory block out of this prompt, so the AI did not see it.');
        expect(toastText()).not.toContain('chat history');
        expect(toastText()).toContain('Context Size 8,192 tokens minus Response length 512 tokens leaves 7,680 tokens');
    });
});
