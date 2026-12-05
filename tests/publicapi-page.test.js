/**
 * @vitest-environment jsdom
 *
 * The settings panel's PublicAPI page on GUI-DNA (src/features/settings-panel/publicapi-page-markup.js): last in the
 * rail, alone in the Development group after StoryArc; a note above the cards that the developer guide names settings
 * only the Advanced view shows; two switches, the one settings-panel.js wires to
 * `own_request_mark_enabled` and Suppress all warnings, which publicapi-writes-card.js wires, with the holder of that
 * card's list; the list itself (§2.2 of InternalProject/Vectfox/plans/executed/public-api-writes.md): an empty state, or each
 * extension that asked by the name its writes give, with a switch for each group it was answered for, on after Allow,
 * off after Deny, and on and held still while its question waits; the question Suppress all warnings asks before it
 * goes on, opening on Cancel; and the page drawn from GUI-DNA alone.
 */
/* global document -- this file runs under the jsdom environment */

import { beforeEach, describe, expect, it } from 'vitest';

const {
    PUBLIC_API_ELEMENT_ID, WRITE_ANSWER_DATA, publicApiPageMarkup, suppressAllWarningsQuestion, writeAnswersMarkup,
} = await import('../src/features/settings-panel/publicapi-page-markup.js');
const { PANEL_TABS, panelNavMarkup } = await import('../src/features/settings-panel/panel-shell-markup.js');

/** The page load's answers as listWriteAnswers gives them: two extensions, one of them with a name to escape. */
const HARBOR_ANSWERS = [
    { owner: 'Lore Organizer', groups: [
        { id: 'lorebase', label: 'LoreBase', changes: 'your LoreBase selections, pins, locks and keys', isAllowed: false },
        { id: 'eventbase', label: 'EventBase', changes: 'your EventBase events', isAllowed: true },
    ] },
    { owner: 'Tide <Sorter>', groups: [{ id: 'entitylore', label: 'Entity-Lore', changes: 'your Entity-Lore characters and their entries', isAllowed: true }] },
];

describe('PublicAPI page', () => {
    beforeEach(() => {
        document.body.innerHTML = `<div id="rail">${panelNavMarkup()}</div><div id="page">${publicApiPageMarkup()}</div>`;
    });

    it('sits last in the rail, alone in the Development group after StoryArc', () => {
        expect(PANEL_TABS.slice(-2).map(({ name, group }) => [name, group])).toEqual([['storyarc', 'Retrieval'], ['publicapi', 'Development']]);
        const rail = [...document.querySelectorAll('#rail .vfx-nav-group, #rail [id^="VectFox_tab_"]')]
            .map(element => element.id || element.textContent.trim());
        expect(rail.slice(-3)).toEqual(['VectFox_tab_storyarc', 'Development', 'VectFox_tab_publicapi']);
    });

    it('opens with a note, above the cards and in both views, that the developer guide names settings the Advanced view alone shows', () => {
        const first = document.getElementById('page').firstElementChild;
        expect(first.matches('.vfx-notice.is-info')).toBe(true);
        expect(first.textContent).toBe('Building on VectFox\'s public API? Pick the Advanced view: some settings its developer guide names show only there.');
        expect(document.querySelectorAll('#page .is-advanced')).toHaveLength(0);
    });

    it("holds two switches, the request mark settings-panel.js wires and Suppress all warnings, and the writes card's list holder", () => {
        const switches = [...document.querySelectorAll('#page input[type="checkbox"]')];
        expect(switches.map(element => element.id)).toEqual(['VectFox_own_request_mark_enabled', PUBLIC_API_ELEMENT_ID.suppressed]);
        expect(switches.map(element => element.getAttribute('role'))).toEqual(['switch', 'switch']);
        expect(switches.map(element => element.checked)).toEqual([false, false]);
        expect(document.getElementById(PUBLIC_API_ELEMENT_ID.answers).innerHTML).toBe('');
        expect(document.getElementById(PUBLIC_API_ELEMENT_ID.suppressed).closest('label').textContent)
            .toBe("Suppress all warningsOther extensions' writes go through with no question, deletes included.");
    });

    it('draws only GUI-DNA classes, with no inline style, the list included', () => {
        document.getElementById(PUBLIC_API_ELEMENT_ID.answers).innerHTML = writeAnswersMarkup(HARBOR_ANSWERS, () => false);
        const classes = [...document.querySelectorAll('#page [class]')].flatMap(element => [...element.classList]);
        expect(classes.filter(name => !name.startsWith('vfx-') && !name.startsWith('fa-') && !name.startsWith('is-'))).toEqual([]);
        expect(document.querySelectorAll('#page [style]')).toHaveLength(0);
    });
});

describe("the writes card's list", () => {
    const draw = (answers, isWaiting = () => false) => {
        document.body.innerHTML = `<div id="list">${writeAnswersMarkup(answers, isWaiting)}</div>`;
        return document.getElementById('list');
    };
    const switchesOf = list => [...list.querySelectorAll('input[type="checkbox"]')].map(element => ({
        owner: element.getAttribute(`data-${WRITE_ANSWER_DATA.owner}`),
        group: element.getAttribute(`data-${WRITE_ANSWER_DATA.group}`),
        words: element.closest('label').textContent,
        isChecked: element.checked,
        isDisabled: element.disabled,
    }));

    it('says no extension asked, while none did', () => {
        const list = draw([]);
        expect(list.textContent.trim()).toBe("No extension has asked to change VectFox's data since SillyTavern loaded.");
        expect(list.querySelectorAll('input')).toHaveLength(0);
    });

    it('names each extension as its writes do, with a switch for each group it was answered for, on after Allow and off after Deny', () => {
        const list = draw(HARBOR_ANSWERS);
        expect([...list.querySelectorAll('.vfx-record-name')].map(name => name.textContent)).toEqual(['Lore Organizer', 'Tide <Sorter>']);
        expect(list.querySelector('.vfx-group-title').textContent).toBe('Asked since SillyTavern loaded');
        expect(list.querySelector('.vfx-hint').textContent).toBe('On after Allow, off after Deny. Turn one off to deny it at once, or on to be asked again.');
        expect(switchesOf(list)).toEqual([
            { owner: 'Lore Organizer', group: 'lorebase', words: 'LoreBaseYour LoreBase selections, pins, locks and keys.', isChecked: false, isDisabled: false },
            { owner: 'Lore Organizer', group: 'eventbase', words: 'EventBaseYour EventBase events.', isChecked: true, isDisabled: false },
            { owner: 'Tide <Sorter>', group: 'entitylore', words: 'Entity-LoreYour Entity-Lore characters and their entries.', isChecked: true, isDisabled: false },
        ]);
    });

    it('draws a switch whose question waits on and held still', () => {
        const list = draw(HARBOR_ANSWERS, (owner, groupId) => owner === 'Lore Organizer' && groupId === 'lorebase');
        expect(switchesOf(list).map(({ group, isChecked, isDisabled }) => [group, isChecked, isDisabled])).toEqual([
            ['lorebase', true, true], ['eventbase', true, false], ['entitylore', true, false],
        ]);
    });
});

describe("Suppress all warnings' question", () => {
    it('says that every extension can then change and delete with no question, and opens on Cancel', () => {
        const { lines, ...options } = suppressAllWarningsQuestion();
        expect(lines).toEqual([
            { icon: 'fa-triangle-exclamation', text: 'Suppress all warnings?' },
            { text: "Every extension can then change and delete VectFox's data with no question, until you turn this off." },
        ]);
        expect(options).toEqual({ okButton: 'Turn on', cancelButton: 'Cancel', isDestructive: true });
    });
});
