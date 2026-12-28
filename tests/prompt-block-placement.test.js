/**
 * Where VectFox's prompt blocks go (src/features/eventbase/prompt-block-placement.js): the Injection card's Position and
 * Depth always, its Role In chat alone, and no other VectFox file sets a prompt slot by a route of its own.
 */

import { readFileSync, readdirSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const SYSTEM = 0, USER = 1, ASSISTANT = 2;
const AFTER_MAIN = 0, IN_CHAT = 1, BEFORE_MAIN = 2;
const setExtensionPrompt = vi.hoisted(() => vi.fn());

vi.mock('../src/sillytavern/prompt-injection.js', () => ({
    extension_prompt_roles: { SYSTEM: 0, USER: 1, ASSISTANT: 2 },
    extension_prompt_types: { NONE: -1, IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2 },
    setExtensionPrompt,
}));

const { placePromptBlock } = await import('../src/features/eventbase/prompt-block-placement.js');

const SOURCE_FOLDER = new URL('../src/', import.meta.url);
const sourceFiles = () => readdirSync(SOURCE_FOLDER, { recursive: true })
    .map(file => String(file).replaceAll('\\', '/')).filter(file => file.endsWith('.js'));

describe('placePromptBlock', () => {
    beforeEach(() => setExtensionPrompt.mockReset());

    it.each([[SYSTEM], [USER], [ASSISTANT]])('sets a block in the chat at its depth, in role %i', role => {
        placePromptBlock('a_block', 'text', { position: IN_CHAT, depth: 4, injection_role: role });
        expect(setExtensionPrompt.mock.calls).toEqual([['a_block', 'text', IN_CHAT, 4, false, role]]);
    });

    it.each([[BEFORE_MAIN], [AFTER_MAIN]])('sets a block at position %i as System, whatever role was chosen for the chat', position => {
        for (const role of [USER, ASSISTANT]) placePromptBlock('a_block', 'text', { position, depth: 2, injection_role: role });
        expect(setExtensionPrompt.mock.calls).toEqual([
            ['a_block', 'text', position, 2, false, SYSTEM],
            ['a_block', 'text', position, 2, false, SYSTEM],
        ]);
    });

    it('is the one route: no other source file calls setExtensionPrompt', () => {
        const callers = sourceFiles().filter(file => /\bsetExtensionPrompt\s*\(/.test(readFileSync(new URL(file, SOURCE_FOLDER), 'utf8')));
        expect(callers).toEqual(['features/eventbase/prompt-block-placement.js']);
    });
});
