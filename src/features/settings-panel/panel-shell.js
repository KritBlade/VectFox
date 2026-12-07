/**
 * ============================================================================
 * SETTINGS PANEL SHELL
 * ============================================================================
 * The settings panel's GUI-DNA shell (mvu-helper/devdoc/gui-dna.md): the rail that
 * switches pages, the theme switch, the behaviours every page shares (a field's (?)
 * detail, collapsing a card, a slider following its number box), and the dialog the
 * panel opens in. Each page's content is painted by its own code; the tab table
 * (which pages exist and what runs as one shows or hides) is handed in through
 * wireSettingsPanel.
 *
 * THE DIALOG. The extensions drawer gives an extension about half the window, so the
 * drawer holds only a launcher and the panel opens in a near-fullscreen dialog. The
 * panel is MOVED into it, never cloned: listeners belong to the node, so every handler
 * bound at startup keeps working inside the dialog, and on close the panel moves back
 * to its hidden holder.
 *
 * THE VIEW AND THE THEME. The rail's foot holds two nav switches. The view switch
 * picks the Standard view (the default) or the Advanced view; the choice is
 * `panel_view`, written as data-vfx-view on <html>, where gui-dna.css hides every
 * element marked .is-advanced while it is "standard". The theme switch picks Night
 * Slate (dark, the default) or Soft Silver (light); the choice is `panel_theme`,
 * written as data-vfx-theme on <html>, which palette.css reads. One write on <html>
 * reaches the panel and every dialog VectFox opens.
 * ============================================================================
 */

import { openPanelPopup } from '../../sillytavern/popup.js';
import { extension_settings, saveSettingsDebounced } from '../../sillytavern/settings.js';
import { log } from '../../sillytavern/log.js';
import { panelThemeOf } from '../../shared/gui-dna/gui-dna-core.js';
import {
    bindGeneBehaviours,
    isHiddenByView,
    moveOffHiddenSubTabs,
    scrollPageToTop,
    syncSliders as syncSlidersUnder,
} from '../../shared/gui-dna/gene-behaviours.js';
import { FIRST_PANEL_TAB, panelPageId, panelTabId } from './panel-shell-markup.js';

const PANEL_ROOT_ID = 'VectFox_settings';
const PANEL_HOLDER_ID = 'VectFox_panel_holder';
const PANEL_LAUNCHER_ID = 'VectFox_open_panel';

/**
 * A page of the panel and what runs as it shows or hides. onOpen runs when the page shows
 * in the open panel, onClose when another page replaces it or the panel closes.
 *
 * @typedef {{name: string, onOpen?: () => unknown, onClose?: () => unknown}} PanelTab
 */

/** @type {PanelTab[]} */
let panelTabs = [];
let shownTabName = FIRST_PANEL_TAB;
let isPanelOpen = false;

/** Run one of a page's hooks. A hook that fails is logged, and the panel carries on. */
function runTabHook(name, hookName) {
    const tab = panelTabs.find(each => each.name === name);
    if (!tab?.[hookName]) return;
    try {
        Promise.resolve(tab[hookName]()).catch(error => log.error(`VectFox UI: the ${name} page's ${hookName} failed:`, error));
    } catch (error) {
        log.error(`VectFox UI: the ${name} page's ${hookName} failed:`, error);
    }
}

/**
 * Show one page and mark its nav item. A page that replaces another is shown from its top,
 * and in the open panel the page it replaces closes and the new one opens.
 *
 * @param {string} name - A page in the tab table
 */
export function showPanelTab(name) {
    const previousName = shownTabName;
    shownTabName = name;
    for (const tab of panelTabs) {
        const isShown = tab.name === name;
        $(`#${panelPageId(tab.name)}`).toggle(isShown);
        $(`#${panelTabId(tab.name)}`).toggleClass('is-active', isShown).attr('aria-current', isShown ? 'page' : null);
    }
    if (previousName !== name) scrollPageToTop(document.getElementById(panelPageId(name)));
    if (!isPanelOpen || previousName === name) return;
    runTabHook(previousName, 'onClose');
    runTabHook(name, 'onOpen');
}

/**
 * Open the panel in its dialog on a page, or show that page if the panel is open, and wait
 * until the dialog closes. Never throws.
 *
 * @param {string} [name] - The page to show; the last one shown when omitted
 * @returns {Promise<void>}
 */
export async function openSettingsPanel(name = shownTabName) {
    const panel = document.getElementById(PANEL_ROOT_ID);
    const holder = document.getElementById(PANEL_HOLDER_ID);
    if (!panel || !holder) {
        log.error('VectFox UI: the settings panel or its holder is missing, so it cannot open');
        return;
    }
    if (isPanelOpen) {
        showPanelTab(name);
        return;
    }
    showPanelTab(name);
    isPanelOpen = true;
    // Opened first, so the page is in the dialog and has its size when its hook runs.
    const closed = openPanelPopup(panel);
    runTabHook(shownTabName, 'onOpen');
    try {
        await closed;   // logs its own failure and resolves; never throws
    } finally {
        // ALWAYS first: SillyTavern removes a closed dialog with everything in it, and a panel
        // left inside one would leave the launcher opening an empty dialog from then on.
        holder.appendChild(panel);
        isPanelOpen = false;
        runTabHook(shownTabName, 'onClose');
    }
}

/** The saved view, 'advanced' or 'standard': anything else, none saved included, is the Standard view. */
const panelViewOf = saved => (saved === 'advanced' ? 'advanced' : 'standard');

/** Mark one nav switch's chosen option on the rail. */
function markNavSwitch(hook, chosen) {
    $(`#${PANEL_ROOT_ID} [${hook}]`).each(function () {
        const isChosen = this.getAttribute(hook) === chosen;
        $(this).toggleClass('is-active', isChosen).attr('aria-pressed', String(isChosen));
    });
}

/**
 * Write the saved theme onto <html> and mark its option on the rail. Runs once the rail
 * exists, before any dialog opens, and on every pick.
 */
export function applyPanelTheme() {
    const theme = panelThemeOf(extension_settings.vectfox?.panel_theme);
    document.documentElement.dataset.vfxTheme = theme;
    markNavSwitch('data-vfx-theme-option', theme);
}

/**
 * Write the saved view onto <html> and mark its option on the rail; when the Standard view
 * hides the page or a sub-tab shown, show the first one it leaves. Runs once the rail
 * exists, before any dialog opens, and on every pick.
 */
function applyPanelView() {
    const view = panelViewOf(extension_settings.vectfox?.panel_view);
    document.documentElement.dataset.vfxView = view;
    markNavSwitch('data-vfx-view-option', view);
    if (isHiddenByView(document.getElementById(panelTabId(shownTabName)))) {
        const firstLeft = panelTabs.find(tab => !isHiddenByView(document.getElementById(panelTabId(tab.name))));
        if (firstLeft) showPanelTab(firstLeft.name);
    }
    moveOffHiddenSubTabs(document.getElementById(PANEL_ROOT_ID));
}

/** The rail's nav switches: each option's hook, the setting a pick saves, how a picked value reads, and what applies it. */
const NAV_SWITCHES = [
    { hook: 'data-vfx-view-option', setting: 'panel_view', valueOf: panelViewOf, apply: applyPanelView },
    { hook: 'data-vfx-theme-option', setting: 'panel_theme', valueOf: panelThemeOf, apply: applyPanelTheme },
];

/**
 * Bind the shell once, at startup. Each page's nav item and page are found by id, from
 * the tab table.
 *
 * @param {PanelTab[]} tabs
 * @param {object} settings - The settings object the panel's other handlers write
 */
export function wireSettingsPanel(tabs, settings) {
    panelTabs = tabs;
    for (const tab of panelTabs) {
        $(`#${panelTabId(tab.name)}`).on('click', () => showPanelTab(tab.name));
    }
    // SillyTavern's own look, so a div acting as a button: Enter and Space open it too.
    $(`#${PANEL_LAUNCHER_ID}`).on('click', () => void openSettingsPanel())
        .on('keydown', (event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            void openSettingsPanel();
        });
    for (const navSwitch of NAV_SWITCHES) {
        $(`#${PANEL_ROOT_ID} [${navSwitch.hook}]`).on('click', function () {
            settings[navSwitch.setting] = navSwitch.valueOf(this.getAttribute(navSwitch.hook));
            Object.assign(extension_settings.vectfox, settings);
            saveSettingsDebounced();
            navSwitch.apply();
        });
        navSwitch.apply();
    }

    // The shared behaviours keep each slider on its number box (gene-behaviours.js).
    bindGeneBehaviours(document.getElementById(PANEL_ROOT_ID));
    syncSliders();
}

/**
 * Move every slider to its number box, which owns the value. Setting a number with .val() fires no event, so code
 * that sets numbers after the panel is wired calls this.
 */
export function syncSliders() {
    syncSlidersUnder(document.getElementById(PANEL_ROOT_ID));
}
