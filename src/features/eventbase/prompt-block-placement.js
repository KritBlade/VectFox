// prompt-block-placement.js — Puts VectFox's prompt blocks, the memory block and the Summarizer Injection block, where
// the Core page's Injection card says: its Position, and for In chat its Depth and Role.

import { extension_prompt_roles, extension_prompt_types, setExtensionPrompt } from '../../sillytavern/prompt-injection.js';

/**
 * Set one block for the next prompt, or empty it. The Role counts In chat alone: a block before or after the main
 * prompt is always System, as SillyTavern ends Claude's and Google's system prompt at the first message of another
 * role, and the character card after it would become part of the chat.
 * @param {string} tag - The block's slot: EVENTBASE_PROMPT_TAG or SUMMARIZER_PROMPT_TAG
 * @param {string} text - The block, '' to empty the slot
 * @param {{position: number, depth: number, injection_role: number}} settings - VectFox settings
 */
export function placePromptBlock(tag, text, settings) {
    const role = settings.position === extension_prompt_types.IN_CHAT ? settings.injection_role : extension_prompt_roles.SYSTEM;
    setExtensionPrompt(tag, text, settings.position, settings.depth, false, role);
}
