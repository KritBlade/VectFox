// extension-runtime.js — what SillyTavern gives a running extension: its debounce with its default delay, and its
// download of a file the extension builds.
// Re-exports only: the rest of VectFox imports these here, never from SillyTavern (tools/check-host-imports.mjs).
export { debounce, download } from '../../../../../utils.js';
export { debounce_timeout } from '../../../../../constants.js';
