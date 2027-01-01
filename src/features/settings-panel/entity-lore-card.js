/**
 * The WorldInfo page's Entity-Lore card (InternalProject/Vectfox/plans/entity-lore.md §3), on the page's Entity-Lore
 * tab: Use Entity-Lore, which StoryArc mode and LoreBase not acting disable while it is off, and which asks Run now's
 * question as it is turned on; the notice naming what keeps Entity-Lore from running, with the button to where it is
 * fixed; Write at, Catch up every and Max tokens; the line naming the chat's book; Run now; the status line, the last
 * run's outcome in this chat or why a button did nothing, which a row's button says in a toast as well, as the rows sit
 * below the status line, often out of view; and the open chat's characters, each with its state and the buttons that state
 * offers, Lock among them, a toggle that locks and unlocks its character, and Disallow again, which asks first when it
 * deletes an entry, searched by name and paged, a cleared search showing again the page it was typed on. The switch and
 * the notice are drawn as the page opens, as LoreBase's switch changes and as the chat changes; the characters are read
 * only while the card is shown, again as its tab opens, as the chat changes, as either count is set, and as Entity-Lore
 * changes (onEntityLoreChange): a run's end, or its record changed by a row's button, StoryArc's Entity tab or the
 * public API.
 */
import { getCurrentChatId } from '../../sillytavern/chat.js';
import { log } from '../../sillytavern/log.js';
import { confirmPopup } from '../../sillytavern/popup.js';
import { extension_settings, saveSettingsDebounced } from '../../sillytavern/settings.js';
import { showSubTab } from '../../shared/gui-dna/gene-behaviours.js';
import { listViewAfterSearchWord } from '../../shared/list-view-on-search.js';
import {
    ENTITY_LORE_ACTION, ENTITY_LORE_FIX_AT, ENTITY_LORE_SETTING, allowEntityLoreAgain, anywayQuestionOf, catchUpEntityLoreEntryNow,
    catchUpEveryEventsOf, disallowEntityLoreAgain, disallowQuestionOf, entityLoreBlocker, entityLoreBookLine, entityLoreLastRunText,
    entityLoreListMarkup, entityLoreMaxTokensOf, entityLoreNoticeMarkup, entityLoreProblemMarkup, isEntityLoreOn, isSwitchGatedBy,
    lastEntityLoreRun, lockEntityLoreCharacter, onEntityLoreChange, onEntityLoreRunEnded, readEntityLoreCharacters, runEntityLoreNow,
    writeAtEventsOf, writeEntityLoreEntryNow,
} from '../entity-lore/index.js';
import { filterEntities } from '../eventbase/index.js';
import { editLoreBookEntry, onLoreBaseSwitchChange } from '../lorebase/index.js';
import { bindNumberSetting } from './number-setting.js';
import { showPanelTab } from './panel-shell.js';
import { ENTITY_LORE_ELEMENT_ID, WORLDINFO_TAB, WORLDINFO_TABS_ID } from './worldinfo-page-markup.js';

const LOG = '[VectFox-EntityLore]';
const TOAST_TITLE = 'VectFox Entity-Lore';
// The panel page that turns StoryArc mode on (panel-shell-markup.js).
const STORY_ARC_PAGE = 'storyarc';
// How long a count waits after its last change before the characters are read again, as dragging its slider changes it often.
const COUNT_READ_DELAY_MS = 600;

const card = {
    settings: null,
    // The open chat's characters as last read (readEntityLoreCharacters), or null before a reading.
    characters: null,
    // The reading under way, so an older one that ends later is not drawn.
    reading: null,
    word: '',
    pageIndex: 0,
    // The page the list was on when a search word was typed, shown again once it is cleared (list-view-on-search.js).
    pageIndexBeforeSearch: 0,
    // Why the last button did nothing, in the chat it was pressed in, until the next run ends.
    message: null,
    countTimer: null,
};

const elementOf = id => document.getElementById(id);
const isCardShown = () => Boolean(elementOf(ENTITY_LORE_ELEMENT_ID.card)?.getClientRects().length);

/** Draw the switch and the notice from the settings as they are now. */
function paintStanding() {
    const toggle = elementOf(ENTITY_LORE_ELEMENT_ID.enabled);
    const noticeHolder = elementOf(ENTITY_LORE_ELEMENT_ID.notice);
    if (!toggle || !noticeHolder) return;
    const isOn = isEntityLoreOn(card.settings);
    const blocker = entityLoreBlocker(card.settings);
    toggle.checked = isOn;
    toggle.disabled = !isOn && isSwitchGatedBy(blocker);
    noticeHolder.innerHTML = entityLoreNoticeMarkup({ blocker, isOn });
}

/** The status line: why the last button did nothing in this chat, else this chat's last run. Hidden with neither. */
function paintStatus() {
    const status = elementOf(ENTITY_LORE_ELEMENT_ID.status);
    if (!status) return;
    const chatId = getCurrentChatId() ?? null;
    const run = lastEntityLoreRun();
    let text = '';
    if (card.message?.chatId === chatId) text = card.message.text;
    else if (run && run.chatId === chatId) text = entityLoreLastRunText(run);
    status.textContent = text;
    status.hidden = !text;
}

function showMessage(text) {
    card.message = text ? { chatId: getCurrentChatId() ?? null, text } : null;
    paintStatus();
}

/** Why a row's button did nothing: on the status line, and in a toast, as the rows sit below the status line, often out of view. */
function showRowMessage(text) {
    showMessage(text);
    if (text) toastr.warning(text, TOAST_TITLE);
}

/** Draw the book line and the page of characters from the last reading, after the search. */
function paintCharacters() {
    const book = elementOf(ENTITY_LORE_ELEMENT_ID.book);
    const list = elementOf(ENTITY_LORE_ELEMENT_ID.list);
    const pagerHolder = elementOf(ENTITY_LORE_ELEMENT_ID.pager);
    if (!book || !list || !pagerHolder) return;
    const { characters } = card;
    if (!characters || characters.problem) {
        book.hidden = true;
        list.innerHTML = characters ? entityLoreProblemMarkup(characters.problem) : '';
        pagerHolder.innerHTML = '';
        return;
    }
    book.textContent = entityLoreBookLine(characters);
    book.hidden = false;
    const rows = filterEntities(characters.states, card.word);
    const page = entityLoreListMarkup({ rows, pageIndex: card.pageIndex, isSearching: Boolean(card.word.trim()) });
    card.pageIndex = page.pageIndex;
    list.innerHTML = page.list;
    pagerHolder.innerHTML = page.pagerMarkup;
}

/** Read the open chat's characters, then draw them, unless a later reading started meanwhile. */
async function readCharacters() {
    const reading = {};
    card.reading = reading;
    let characters;
    try {
        characters = await readEntityLoreCharacters(card.settings);
    } catch (error) {
        log.warn(`${LOG} The card could not read this chat's characters:`, error);
        characters = { problem: "Could not read this chat's characters. See the console." };
    }
    if (card.reading !== reading) return;
    if (card.characters?.chatId !== characters.chatId) Object.assign(card, { pageIndex: 0, pageIndexBeforeSearch: 0 });
    card.characters = characters;
    paintCharacters();
}

/**
 * Draw the card for the open chat: the switch, the notice and the status line, and, while the card is shown, its
 * characters read again. Runs as the page opens, as the card's tab opens and as the chat changes.
 */
export function refreshEntityLoreCard() {
    if (!card.settings) return;
    paintStanding();
    paintStatus();
    if (isCardShown()) void readCharacters();
}

/** Run now: why nothing ran goes on the status line; a run's outcome reaches it as the run ends. */
async function runNow({ isTurningOn = false } = {}) {
    const { problem, isNothingDue } = await runEntityLoreNow();
    if (isTurningOn && isNothingDue) return;
    showMessage(problem);
}

async function turnEntityLore(isOn) {
    card.settings[ENTITY_LORE_SETTING.enabled] = isOn;
    Object.assign(extension_settings.vectfox, card.settings);
    saveSettingsDebounced();
    paintStanding();
    if (isOn) await runNow({ isTurningOn: true });
}

// The actions that write or rewrite a row's entry, and those that catch it up.
const WRITE_ACTIONS = new Set([ENTITY_LORE_ACTION.write, ENTITY_LORE_ACTION.rewrite, ENTITY_LORE_ACTION.rewriteAnyway]);
const CATCH_UP_ACTIONS = new Set([ENTITY_LORE_ACTION.catchUp, ENTITY_LORE_ACTION.catchUpAnyway]);

/** What one of the card's buttons does, from its data attributes. */
async function runAction({ entityLoreAction: action, name, uid, fixAt }) {
    if (action === ENTITY_LORE_ACTION.fix) {
        if (fixAt === ENTITY_LORE_FIX_AT.storyArcPage) showPanelTab(STORY_ARC_PAGE);
        if (fixAt === ENTITY_LORE_FIX_AT.worldInfoMain) showSubTab(document.querySelector(`[data-vfx-subtabs="${WORLDINFO_TABS_ID}"]`), WORLDINFO_TAB.main);
        return;
    }
    if (action === ENTITY_LORE_ACTION.previousPage || action === ENTITY_LORE_ACTION.nextPage) {
        card.pageIndex += action === ENTITY_LORE_ACTION.nextPage ? 1 : -1;
        paintCharacters();
        return;
    }
    if (action === ENTITY_LORE_ACTION.openEntry) {
        if (await editLoreBookEntry(card.characters.bookName, uid)) await readCharacters();
        return;
    }
    // Allow again, Disallow again and Lock read the characters again through Entity-Lore's change once the record is saved.
    if (action === ENTITY_LORE_ACTION.allowAgain) {
        showRowMessage((await allowEntityLoreAgain(name)).problem);
        return;
    }
    // Disallow again asks first, as a danger, when it deletes the name's entry (D24).
    if (action === ENTITY_LORE_ACTION.disallowAgain) {
        const row = card.characters?.states?.find(each => each.name === name) ?? { name, state: '' };
        const question = disallowQuestionOf(row);
        if (question && !await confirmPopup(question.lines, { okButton: question.okButton, isDestructive: true })) return;
        showRowMessage((await disallowEntityLoreAgain(name)).problem);
        return;
    }
    if (action === ENTITY_LORE_ACTION.lock || action === ENTITY_LORE_ACTION.unlock) {
        const row = card.characters?.states?.find(each => each.name === name) ?? { name, otherNames: [], everydayWords: [] };
        showRowMessage((await lockEntityLoreCharacter(row, action === ENTITY_LORE_ACTION.lock)).problem);
        return;
    }
    const anyway = anywayQuestionOf(action, name);
    if (anyway && !await confirmPopup(anyway.lines, { okButton: anyway.okButton })) return;
    if (WRITE_ACTIONS.has(action)) showRowMessage((await writeEntityLoreEntryNow(name)).problem);
    if (CATCH_UP_ACTIONS.has(action)) showRowMessage((await catchUpEntityLoreEntryNow(name)).problem);
}

/** Read the characters again once a count stops changing, as each state's Write at and Catch up every come from them. */
function readAfterCountChange() {
    clearTimeout(card.countTimer);
    card.countTimer = setTimeout(() => {
        if (isCardShown()) void readCharacters();
    }, COUNT_READ_DELAY_MS);
}

/**
 * Wire the card: its switch, its two counts, Max tokens, Run now, its buttons, the search, the opening of its tab,
 * LoreBase's switch, each run's end and each change of Entity-Lore. Called once, as the panel is mounted.
 * @param {object} settings - VectFox settings
 */
export function bindEntityLoreCard(settings) {
    clearTimeout(card.countTimer);
    Object.assign(card, { settings, characters: null, reading: null, word: '', pageIndex: 0, pageIndexBeforeSearch: 0, message: null, countTimer: null });
    const id = ENTITY_LORE_ELEMENT_ID;
    elementOf(id.enabled)?.addEventListener('change', (event) => {
        turnEntityLore(event.currentTarget.checked).catch(error => log.error(`${LOG} Use Entity-Lore could not be switched:`, error));
    });
    bindNumberSetting(settings, { id: id.writeAt, key: ENTITY_LORE_SETTING.writeAtEvents, initial: writeAtEventsOf(settings[ENTITY_LORE_SETTING.writeAtEvents]), isInteger: true });
    bindNumberSetting(settings, {
        id: id.catchUpEvery, key: ENTITY_LORE_SETTING.catchUpEveryEvents, initial: catchUpEveryEventsOf(settings[ENTITY_LORE_SETTING.catchUpEveryEvents]), isInteger: true,
    });
    bindNumberSetting(settings, {
        id: id.maxTokens, key: ENTITY_LORE_SETTING.maxTokens, initial: entityLoreMaxTokensOf(settings[ENTITY_LORE_SETTING.maxTokens]), isInteger: true,
    });
    for (const countId of [id.writeAt, id.catchUpEvery]) elementOf(countId)?.addEventListener('input', readAfterCountChange);
    elementOf(id.runNow)?.addEventListener('click', () => {
        runNow().catch(error => log.error(`${LOG} Run now failed:`, error));
    });
    // A search shows its first page, and clearing its word shows again the page the list was on when it was typed.
    elementOf(id.search)?.addEventListener('input', (event) => {
        const word = event.currentTarget.value;
        const { view, viewBeforeSearch } = listViewAfterSearchWord({
            previousWord: card.word, word, view: card.pageIndex, viewBeforeSearch: card.pageIndexBeforeSearch, startView: 0,
        });
        Object.assign(card, { word, pageIndex: view, pageIndexBeforeSearch: viewBeforeSearch });
        paintCharacters();
    });
    elementOf(id.card)?.addEventListener('click', (event) => {
        const control = event.target instanceof Element ? event.target.closest('[data-entity-lore-action]') : null;
        if (!control || control.disabled) return;
        runAction(control.dataset).catch(error => log.error(`${LOG} A button of the card failed:`, error));
    });
    document.querySelector(`[data-vfx-subtabs="${WORLDINFO_TABS_ID}"]`)?.addEventListener('vfx-subtab-change', (event) => {
        if (event.detail.tab === WORLDINFO_TAB.entityLore) refreshEntityLoreCard();
    });
    onLoreBaseSwitchChange(paintStanding);
    onEntityLoreRunEnded(() => {
        card.message = null;
        paintStatus();
    });
    onEntityLoreChange(() => {
        if (isCardShown()) void readCharacters();
    });
    paintStanding();
}
