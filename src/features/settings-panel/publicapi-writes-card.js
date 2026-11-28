/**
 * The PublicAPI page's card of other extensions' writes (§2.2 and §2.3 of InternalProject/Vectfox/plans/executed/public-api-writes.md).
 * Suppress all warnings asks before it goes on, as it lets every extension change and delete VectFox's data with no
 * question, and goes off with no question; it is a setting, so it holds across reloads. Under it, each extension that
 * asked this page load, with a switch for each group it was answered for, on after Allow and off after Deny, read from
 * the page load's answers (listWriteAnswers), which are never settings: turning one off denies it at once, and turning
 * one on asks the group's question again, the switch held still until it is answered. The card is drawn as the page
 * opens and as each answer is kept, given to an extension's question or by a switch here. The answers and the reader
 * of Suppress all warnings are the public API's, which src/index.js hands the panel, as no feature imports it.
 */
import { log } from '../../sillytavern/log.js';
import { confirmPopup } from '../../sillytavern/popup.js';
import { extension_settings, saveSettingsDebounced } from '../../sillytavern/settings.js';
import { PUBLIC_API_ELEMENT_ID, WRITE_ANSWER_DATA, suppressAllWarningsQuestion, writeAnswersMarkup } from './publicapi-page-markup.js';

const LOG = 'VectFox PublicAPI page:';
// The setting Suppress all warnings saves, which the write questions read (areWriteQuestionsSuppressed).
const SUPPRESSED_SETTING = 'public_api_write_questions_suppressed';

// The settings the card was bound with: SillyTavern's own store of VectFox's settings, which every page writes.
let cardSettings = null;

// The public API's answers to other extensions' writes and its reader of Suppress all warnings (bindPublicApiWritesCard).
let cardWrites = null;

// The switches whose group question waits, by owner and group, each held still until its question is answered.
const waitingSwitches = new Set();
const switchKey = (owner, groupId) => JSON.stringify([owner, groupId]);
const isSwitchWaiting = (owner, groupId) => waitingSwitches.has(switchKey(owner, groupId));

/** Draw Suppress all warnings from the settings, and the list from the page load's answers, as they are now. */
export function refreshPublicApiWritesCard() {
    if (!cardWrites) return;
    const suppressed = document.getElementById(PUBLIC_API_ELEMENT_ID.suppressed);
    if (suppressed && !suppressed.disabled) suppressed.checked = cardWrites.areWriteQuestionsSuppressed(cardSettings);
    const list = document.getElementById(PUBLIC_API_ELEMENT_ID.answers);
    if (list) list.innerHTML = writeAnswersMarkup(cardWrites.listWriteAnswers(), isSwitchWaiting);
}

function saveSuppressed(isOn) {
    cardSettings[SUPPRESSED_SETTING] = isOn;
    Object.assign(extension_settings.vectfox, cardSettings);
    saveSettingsDebounced();
}

/**
 * Suppress all warnings turned on asks first, held still while its question is open, and is saved on only once the
 * user says so; turned off, it is saved off with no question.
 */
async function onSuppressedChange(event) {
    const toggle = event.target;
    if (!toggle.checked) {
        saveSuppressed(false);
        return;
    }
    toggle.disabled = true;
    try {
        const { lines, ...options } = suppressAllWarningsQuestion();
        if (await confirmPopup(lines, options)) saveSuppressed(true);
    } catch (error) {
        log.error(`${LOG} the question before Suppress all warnings failed, so it stays off:`, error);
    } finally {
        toggle.disabled = false;
        refreshPublicApiWritesCard();
    }
}

/** A group's switch turned off denies it at once; turned on, it asks the group's question again. */
async function onAnswerSwitchChange(event) {
    const toggle = event.target;
    const owner = toggle.getAttribute(`data-${WRITE_ANSWER_DATA.owner}`);
    const groupId = toggle.getAttribute(`data-${WRITE_ANSWER_DATA.group}`);
    if (owner === null || groupId === null) return;
    if (!toggle.checked) {
        cardWrites.denyWriteGroup(owner, groupId);
        return;
    }
    waitingSwitches.add(switchKey(owner, groupId));
    refreshPublicApiWritesCard();
    try {
        await cardWrites.askWriteGroupQuestion(owner, groupId);
    } catch (error) {
        log.error(`${LOG} the ${groupId} question for ${owner} failed, so its answer stays as it was:`, error);
    } finally {
        waitingSwitches.delete(switchKey(owner, groupId));
        refreshPublicApiWritesCard();
    }
}

/**
 * Wire Suppress all warnings and the list's switches, and draw the card again as each answer is kept. Called once, as
 * the panel is mounted.
 * @param {object} settings - VectFox settings
 * @param {{listWriteAnswers: Function, denyWriteGroup: Function, askWriteGroupQuestion: Function,
 *   onWriteAnswersChange: Function, areWriteQuestionsSuppressed: Function}} writes - The public API's, as
 *   features/public-api/public-api.js and public-api-core.js document them
 */
export function bindPublicApiWritesCard(settings, writes) {
    cardSettings = settings;
    cardWrites = writes;
    document.getElementById(PUBLIC_API_ELEMENT_ID.suppressed)?.addEventListener('change', onSuppressedChange);
    document.getElementById(PUBLIC_API_ELEMENT_ID.answers)?.addEventListener('change', onAnswerSwitchChange);
    writes.onWriteAnswersChange(refreshPublicApiWritesCard);
    refreshPublicApiWritesCard();
}
