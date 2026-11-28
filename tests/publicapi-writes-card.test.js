/**
 * @vitest-environment jsdom
 *
 * The PublicAPI page's card of other extensions' writes (src/features/settings-panel/publicapi-writes-card.js, §2.2 and
 * §2.3 of InternalProject/Vectfox/plans/executed/public-api-writes.md): Suppress all warnings drawn from its setting, asking
 * before it goes on, opening on Cancel, held still while its question is open and saved on only after Turn on, and
 * saved off with no question; each extension's switches drawn from the page load's answers as the card is bound, as
 * the page opens and as each answer is kept; a switch turned off denying its group at once, and one turned on asking
 * the group's question again, on and held still until it is answered, then drawn from the answer. The public API's
 * answers, which src/index.js hands the card, are stand-ins.
 */
/* global document -- this file runs under the jsdom environment */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({
    answers: [],
    // The page's listener to the answers (onWriteAnswersChange), and each question asked again, held open until answered.
    answersListener: null,
    asks: [],
    popups: [],
}));

vi.mock('../src/sillytavern/log.js', () => ({ log: { warn: vi.fn(), error: vi.fn() } }));
vi.mock('../src/sillytavern/popup.js', () => ({
    confirmPopup: vi.fn((lines, options) => new Promise((resolve, reject) => { host.popups.push({ lines, options, resolve, reject }); })),
}));
vi.mock('../src/sillytavern/settings.js', () => ({ extension_settings: { vectfox: {} }, saveSettingsDebounced: vi.fn() }));

const { log } = await import('../src/sillytavern/log.js');
const { confirmPopup } = await import('../src/sillytavern/popup.js');
const { saveSettingsDebounced } = await import('../src/sillytavern/settings.js');
const { areWriteQuestionsSuppressed } = await import('../src/features/public-api/public-api-core.js');
const { PUBLIC_API_ELEMENT_ID, WRITE_ANSWER_DATA, publicApiPageMarkup } = await import('../src/features/settings-panel/publicapi-page-markup.js');
const { bindPublicApiWritesCard, refreshPublicApiWritesCard } = await import('../src/features/settings-panel/publicapi-writes-card.js');

/** The public API's answers as src/index.js hands them to the card, with the API's own reader of the setting. */
const writes = {
    listWriteAnswers: () => host.answers,
    denyWriteGroup: vi.fn(),
    askWriteGroupQuestion: vi.fn(() => new Promise((resolve) => { host.asks.push(resolve); })),
    onWriteAnswersChange: (listener) => { host.answersListener = listener; return () => {}; },
    areWriteQuestionsSuppressed,
};
const { askWriteGroupQuestion, denyWriteGroup } = writes;

const EVENTBASE = { id: 'eventbase', label: 'EventBase', changes: 'your EventBase events' };
const LOREBASE = { id: 'lorebase', label: 'LoreBase', changes: 'your LoreBase selections, pins, locks and keys' };

const suppressedSwitch = () => document.getElementById(PUBLIC_API_ELEMENT_ID.suppressed);
const answerSwitch = (owner, groupId) => [...document.querySelectorAll(`#${PUBLIC_API_ELEMENT_ID.answers} input`)]
    .find(element => element.getAttribute(`data-${WRITE_ANSWER_DATA.owner}`) === owner && element.getAttribute(`data-${WRITE_ANSWER_DATA.group}`) === groupId) ?? null;
const switchState = element => (element ? [element.checked, element.disabled] : null);
const namesShown = () => [...document.querySelectorAll('.vfx-record-name')].map(name => name.textContent);

/** Turn a switch as the user's click does: flip it, then the change event. */
function turn(element, isOn) {
    element.checked = isOn;
    element.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Let the handlers' awaits run. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

let settings;

beforeEach(() => {
    vi.clearAllMocks();
    host.answers = [];
    host.answersListener = null;
    host.asks = [];
    host.popups = [];
    settings = { public_api_write_questions_suppressed: false };
    document.body.innerHTML = `<div id="VectFox_settings">${publicApiPageMarkup()}</div>`;
});

describe("the writes card's list", () => {
    it('draws each extension from the answers as it is bound, again as the page opens and as each answer is kept', () => {
        bindPublicApiWritesCard(settings, writes);
        expect(document.getElementById(PUBLIC_API_ELEMENT_ID.answers).textContent.trim())
            .toBe("No extension has asked to change VectFox's data since SillyTavern loaded.");

        host.answers = [{ owner: 'Lore Organizer', groups: [{ ...EVENTBASE, isAllowed: true }] }];
        refreshPublicApiWritesCard();
        expect(namesShown()).toEqual(['Lore Organizer']);

        host.answers = [...host.answers, { owner: 'Tide Sorter', groups: [{ ...LOREBASE, isAllowed: false }] }];
        host.answersListener();
        expect(namesShown()).toEqual(['Lore Organizer', 'Tide Sorter']);
        expect([switchState(answerSwitch('Lore Organizer', 'eventbase')), switchState(answerSwitch('Tide Sorter', 'lorebase'))])
            .toEqual([[true, false], [false, false]]);
    });

    it('denies a group at once as its switch is turned off, asking nothing', () => {
        host.answers = [{ owner: 'Lore Organizer', groups: [{ ...EVENTBASE, isAllowed: true }] }];
        bindPublicApiWritesCard(settings, writes);

        turn(answerSwitch('Lore Organizer', 'eventbase'), false);

        expect(denyWriteGroup).toHaveBeenCalledWith('Lore Organizer', 'eventbase');
        expect(askWriteGroupQuestion).not.toHaveBeenCalled();
        expect(confirmPopup).not.toHaveBeenCalled();
    });

    it('asks the group\'s question again as its switch is turned on, on and held still until answered, then drawn from the answer', async () => {
        host.answers = [{ owner: 'Lore Organizer', groups: [{ ...LOREBASE, isAllowed: false }, { ...EVENTBASE, isAllowed: true }] }];
        bindPublicApiWritesCard(settings, writes);

        turn(answerSwitch('Lore Organizer', 'lorebase'), true);
        await settle();
        expect(askWriteGroupQuestion).toHaveBeenCalledWith('Lore Organizer', 'lorebase');
        expect(switchState(answerSwitch('Lore Organizer', 'lorebase'))).toEqual([true, true]);
        host.answersListener();
        expect(switchState(answerSwitch('Lore Organizer', 'lorebase'))).toEqual([true, true]);
        expect(switchState(answerSwitch('Lore Organizer', 'eventbase'))).toEqual([true, false]);

        host.asks[0](false);
        await settle();
        expect(switchState(answerSwitch('Lore Organizer', 'lorebase'))).toEqual([false, false]);

        turn(answerSwitch('Lore Organizer', 'lorebase'), true);
        host.answers = [{ owner: 'Lore Organizer', groups: [{ ...LOREBASE, isAllowed: true }, { ...EVENTBASE, isAllowed: true }] }];
        host.asks[1](true);
        await settle();
        expect(switchState(answerSwitch('Lore Organizer', 'lorebase'))).toEqual([true, false]);
        expect(denyWriteGroup).not.toHaveBeenCalled();
    });
});

describe('Suppress all warnings', () => {
    it('draws from its setting, as the card is bound and as the page opens', () => {
        settings.public_api_write_questions_suppressed = true;
        bindPublicApiWritesCard(settings, writes);
        expect(suppressedSwitch().checked).toBe(true);

        settings.public_api_write_questions_suppressed = 'true';
        refreshPublicApiWritesCard();
        expect(suppressedSwitch().checked).toBe(false);
    });

    it('asks before it goes on, opening on Cancel, held still while asked, and is saved on only after Turn on', async () => {
        bindPublicApiWritesCard(settings, writes);

        turn(suppressedSwitch(), true);
        await settle();
        expect(host.popups).toHaveLength(1);
        expect(host.popups[0].options).toEqual({ okButton: 'Turn on', cancelButton: 'Cancel', isDestructive: true });
        expect(host.popups[0].lines.map(line => line.text)).toEqual([
            'Suppress all warnings?',
            "Every extension can then change and delete VectFox's data with no question, until you turn this off.",
        ]);
        expect(switchState(suppressedSwitch())).toEqual([true, true]);
        host.answersListener();
        expect(switchState(suppressedSwitch())).toEqual([true, true]);
        expect(saveSettingsDebounced).not.toHaveBeenCalled();

        host.popups[0].resolve(true);
        await settle();
        expect(settings.public_api_write_questions_suppressed).toBe(true);
        expect(saveSettingsDebounced).toHaveBeenCalledTimes(1);
        expect(switchState(suppressedSwitch())).toEqual([true, false]);
    });

    it('stays off on Cancel, saving nothing', async () => {
        bindPublicApiWritesCard(settings, writes);

        turn(suppressedSwitch(), true);
        await settle();
        host.popups[0].resolve(false);
        await settle();

        expect(settings.public_api_write_questions_suppressed).toBe(false);
        expect(saveSettingsDebounced).not.toHaveBeenCalled();
        expect(switchState(suppressedSwitch())).toEqual([false, false]);
    });

    it('goes off with no question', () => {
        settings.public_api_write_questions_suppressed = true;
        bindPublicApiWritesCard(settings, writes);

        turn(suppressedSwitch(), false);

        expect(confirmPopup).not.toHaveBeenCalled();
        expect(settings.public_api_write_questions_suppressed).toBe(false);
        expect(saveSettingsDebounced).toHaveBeenCalledTimes(1);
    });

    it('stays off when its question fails, saying why in the console', async () => {
        bindPublicApiWritesCard(settings, writes);

        turn(suppressedSwitch(), true);
        await settle();
        const failure = new Error('the popup could not open');
        host.popups[0].reject(failure);
        await settle();

        expect(settings.public_api_write_questions_suppressed).toBe(false);
        expect(saveSettingsDebounced).not.toHaveBeenCalled();
        expect(switchState(suppressedSwitch())).toEqual([false, false]);
        expect(log.error).toHaveBeenCalledWith('VectFox PublicAPI page: the question before Suppress all warnings failed, so it stays off:', failure);
    });
});
