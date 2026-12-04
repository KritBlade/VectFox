// connection-settings.js — SillyTavern's API connection settings: Chat Completion and Text Completion, the API in use,
// and Text Completion's Context Size and Response length.
// Re-exports only: the rest of VectFox imports these here, never from SillyTavern (tools/check-host-imports.mjs).
export { amount_gen, main_api, max_context } from '../../../../../../script.js';
export { oai_settings } from '../../../../../openai.js';
export { textgen_types, textgenerationwebui_settings } from '../../../../../textgen-settings.js';
