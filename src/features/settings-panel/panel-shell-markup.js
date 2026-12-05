/**
 * ============================================================================
 * SETTINGS PANEL SHELL, STATIC MARKUP
 * ============================================================================
 * The GUI-DNA shell the settings panel sits in (mvu-helper/devdoc/gui-dna.md §4): the
 * rail with its groups, one nav item per page and the view and theme switches, each page's header,
 * and the notice a page shows while VectFox is switched off. A nav item is
 * `VectFox_tab_<name>` and its page `VectFox_panel_<name>`, which panel-shell.js finds by
 * id. Pure: builds strings.
 * ============================================================================
 */

import { button, notice } from '../../shared/gui-dna/gui-dna-core.js';
import { navBrand, navItem, pageHeader } from '../../shared/gui-dna/panel-page-genes.js';

/**
 * The panel's pages, in rail order, each under its group. StoryArc's page draws its own header
 * (eventbase/story-arc-page-markup.js), so it has no subtitle here.
 */
export const PANEL_TABS = Object.freeze([
    { name: 'action', group: 'General', icon: 'fa-bolt', title: 'Action', subtitle: 'Run vectorization, browse the database and run diagnostics.' },
    { name: 'core', group: 'General', icon: 'fa-gear', title: 'Core', subtitle: 'Embedding, vector backend, retrieval and the model that writes events.' },
    { name: 'chathistory', group: 'Memory', icon: 'fa-database', title: 'ChatHistory', subtitle: 'Events EventBase extracts from this chat and from archived chats.' },
    { name: 'autosync', group: 'Memory', icon: 'fa-comments', title: 'AutoSync', subtitle: 'Keeps the open chat and its collection in step as messages arrive.' },
    { name: 'worldinfo', group: 'Memory', icon: 'fa-globe', title: 'WorldInfo', subtitle: 'Lorebook entries LoreBase picks and trims for each reply.' },
    { name: 'rag', group: 'Retrieval', icon: 'fa-quote-left', title: 'RAG', subtitle: 'How retrieved memory is wrapped in the prompt.' },
    { name: 'agentmode', group: 'Retrieval', icon: 'fa-robot', title: 'AgentMode', subtitle: 'An LLM planner that adds searches beside the normal one.' },
    { name: 'storyarc', group: 'Retrieval', icon: 'fa-timeline', title: 'StoryArc' },
    { name: 'publicapi', group: 'Development', icon: 'fa-code', title: 'PublicAPI', subtitle: 'For other extensions that read VectFox, such as a usage tracker.' },
]);

/** The page the panel opens on. */
export const FIRST_PANEL_TAB = PANEL_TABS[0].name;

/** The page that holds the master switch, which shows no notice that VectFox is off. */
const MASTER_SWITCH_PAGE = 'action';

/** The hooks of the notice a page shows while VectFox is off, and of its Turn on button (action-page.js). */
export const VECTFOX_OFF_NOTICE_HOOK = 'data-vectfox-off-notice';
export const VECTFOX_TURN_ON_HOOK = 'data-vectfox-turn-on';

export const panelTabId = name => `VectFox_tab_${name}`;
export const panelPageId = name => `VectFox_panel_${name}`;

/**
 * The rail's nav switches (mvu-helper/devdoc/gui-dna.md §5, Nav switch), the view's over the theme's. Each option's
 * hook is `data-vfx-<name>-option`, which panel-shell.js binds. The view's options are words alone: two words with
 * icons overflow the rail.
 */
const NAV_SWITCHES = [
    { name: 'view', title: 'View', options: [{ value: 'standard', text: 'Standard' }, { value: 'advanced', text: 'Advanced' }] },
    { name: 'theme', title: 'Theme', options: [{ value: 'dark', icon: 'fa-moon', text: 'Dark' }, { value: 'light', icon: 'fa-sun', text: 'Light' }] },
];

function navSwitch({ name, title, options }) {
    const option = ({ value, icon, text }) => `<button type="button" class="vfx-nav-option" data-vfx-${name}-option="${value}" aria-pressed="false">`
        + `${icon ? `<i class="fa-solid ${icon}"></i>` : ''}<span>${text}</span></button>`;
    return `<div class="vfx-nav-switch" role="group" title="${title}">${options.map(option).join('')}</div>`;
}

/**
 * The rail: the brand, then each group's label and its pages, then the view and theme switches at its foot.
 *
 * @returns {string}
 */
export function panelNavMarkup() {
    const items = [];
    let group = '';
    for (const tab of PANEL_TABS) {
        if (tab.group !== group) {
            group = tab.group;
            items.push(`<div class="vfx-nav-group">${group}</div>`);
        }
        items.push(navItem({ id: panelTabId(tab.name), icon: tab.icon, title: tab.title, isActive: tab.name === FIRST_PANEL_TAB }));
    }
    return `<nav class="vfx-nav">
            <div class="vfx-nav-inner">
                ${navBrand('VectFox')}
                ${items.join('\n                ')}
                <div class="vfx-nav-footer">
                    ${NAV_SWITCHES.map(navSwitch).join('\n                    ')}
                </div>
            </div>
        </nav>`;
}

/**
 * One page's header: its icon, "<group> / <title>", the title and the one-line subtitle, then its pills.
 *
 * @param {string} name - A name in PANEL_TABS
 * @param {{status?: string}} [options] - status: the page's pills, as markup
 * @returns {string}
 */
export function pageHeaderMarkup(name, { status = '' } = {}) {
    const tab = PANEL_TABS.find(each => each.name === name);
    if (!tab) throw new Error(`No panel page is named "${name}"`);
    return pageHeader({ icon: tab.icon, eyebrow: `${tab.group} / ${tab.title}`, title: tab.title, subtitle: tab.subtitle, status });
}

/**
 * The notice a page shows while VectFox is switched off, with the button that turns it on. Hidden until
 * action-page.js shows it.
 *
 * @returns {string}
 */
export function vectfoxOffNoticeMarkup() {
    const turnOn = button({ text: 'Turn on', icon: 'fa-power-off', kind: 'primary', data: { 'vectfox-turn-on': '' } });
    return `<div ${VECTFOX_OFF_NOTICE_HOOK} style="display:none;">${notice({ status: 'warning', icon: 'fa-power-off', text: 'VectFox is off, so nothing reaches the prompt and auto-sync is paused.', action: turnOn })}</div>`;
}

/**
 * A page of the panel around its content, hidden unless it is the first page. Every page but the master switch's
 * carries the notice that VectFox is off.
 *
 * @param {string} name - A name in PANEL_TABS
 * @param {string} content - The page's markup after its header
 * @param {{status?: string}} [options] - status: the page header's pills, as markup
 * @returns {string}
 */
export function panelPageMarkup(name, content, { status = '' } = {}) {
    const hidden = name === FIRST_PANEL_TAB ? '' : ' style="display:none;"';
    return `<div id="${panelPageId(name)}" class="vfx-page"${hidden}>
            ${pageHeaderMarkup(name, { status })}
            ${name === MASTER_SWITCH_PAGE ? '' : vectfoxOffNoticeMarkup()}
            ${content}
        </div>`;
}
