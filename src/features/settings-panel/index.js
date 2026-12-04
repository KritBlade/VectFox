// features/settings-panel — VectFox's settings panel and its pages. Near the top of the feature order: only
// src/index.js and the slash commands, whose /vf-enable runs the master switch, import it.
//
// Re-exports only. Code outside this folder imports the feature here, never its files (.dependency-cruiser.cjs).
export {
    mountSettingsPanel,
    refreshAutoSyncCheckbox,
} from './settings-panel.js';
export { setVectFoxEnabled } from './action-page.js';
export { scheduleManualConnectionNotice } from './manual-connection-notice.js';
export { mountWandMenu } from './wand-menu.js';
