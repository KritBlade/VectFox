/**
 * ============================================================================
 * VECTORIZE CONTENT
 * ============================================================================
 * The dialog that runs EventBase over a chat: the open chat or an uploaded chat
 * file, read in windows of messages (content-vectorizer-markup.js draws it, and
 * content-vectorizer-core.js holds its rules). On a chat that has a collection,
 * Vectorize asks Catch up, Start over or New collection (§2.1 of
 * InternalProject/Vectfox/plans/executed/vectfox-multi-collection-per-chat.md), or,
 * with Read windows already read again on, reads the stretch from Start to End
 * again (eventbase-read-again.js). A run goes on with the dialog closed, and the
 * progress panel shows it. Sync chat, the auto-sync switch's question with its
 * catch-up, and /vf-vectorize's read of a stretch named by message IDs run here
 * too, without the dialog, the stretch read through the dialog's own Catch up and
 * Read again.
 * ============================================================================
 */

import { extension_settings, saveSettingsDebounced } from '../../sillytavern/settings.js';
import { getContext } from '../../sillytavern/chat.js';
import { choicePopup, closePanelPopup, confirmPopup, noticePopup, openPanelPopup } from '../../sillytavern/popup.js';
import { log } from '../../sillytavern/log.js';
import { validateLLMConfig } from '../llm-provider/index.js';
import { getSavedHashes } from '../vector-backend/index.js';
import { openChatStoryOrder, storyMessages } from '../../shared/chat-messages.js';
import { hasText } from '../../shared/chat-messages-core.js';
import { CONNECTION_PROFILE_PROVIDER } from '../../shared/constants.js';
import { getOpenRouterApiKey } from '../../shared/api-keys.js';
import { buildArchiveEventCollectionId, buildRegistryKey, getChatUUID, parseRegistryKey } from '../../shared/collection-ids.js';
import { chooseCleaningPreset, cleaningPresetChoices, getCleaningSettings, openTextCleaningDialog, presetDescription } from '../text-cleaning/index.js';
import { progressTracker } from '../../shared/progress-tracker.js';
import { isInvalidModelConfigError, notifyInvalidModel } from '../../shared/model-config-notifier.js';
import { pickFiles } from '../../shared/pick-files.js';
import { bindGeneBehaviours, syncSliders } from '../../shared/gui-dna/gene-behaviours.js';
import {
    CHAT_FILE_FORMATS,
    READ_OUTCOME,
    catchUpQuestionOf,
    chatCharacterName,
    endAtMessageOf,
    eventBaseRunEnding,
    extractCharNameFromArchiveFilename,
    fileExtension,
    messageIdOfStoryNumber,
    parseChatFile,
    readOutcomeOf,
    readQuestionOf,
    splitUnreadMessages,
    startFromMessageOf,
    stretchOfMessageIds,
    stretchWords,
    syncChoiceQuestionOf,
    syncQuestionOf,
    syncUpToDateLines,
} from './content-vectorizer-core.js';
import { CHAT_TYPE_ID, contentVectorizerMarkup, cvId, cvPageId, loadedSourceMarkup } from './content-vectorizer-markup.js';
import { runEventBaseOnOpenChat } from './eventbase-chat-sync.js';
import { sourceMessageHashes } from './eventbase-message-hash.js';
import { describeReadingAgain, finishReadingAgain } from './eventbase-read-again.js';
import { readAgainConfirmLines } from './eventbase-read-again-core.js';
import {
    NEW_COLLECTION, askWhichChatCollection, branchParentChatId, collectionInUse, resolveEventBaseRunTarget,
    startNewChatCollection,
} from './eventbase-chat-collections.js';
import {
    FAR_BEHIND_WINDOW_COUNT, autoSyncReadStart, countWindowsBehind, emptyEventBaseCollection, getCollectionWindowSize,
    getUnfinishedWindowFingerprints, getVectorizationTip, hasReadWindows, loadEventWindows, prepareForFreshExtraction,
    setCollectionWindowSize, shouldUseTipFallback, unreadMessagePositions,
} from './eventbase-store.js';
import { readHiddenEntityNames } from './story-arc-entities.js';
import { countWindowsHolding, stretchWindowsOf } from './eventbase-window-grid-core.js';
import { windowFingerprintsOf } from './eventbase-window-record-core.js';
import {
    EVENT_WINDOWS_UNREAD, countUnfinishedWindows, getAutoSyncWindowSize, getChatAutoSyncStatus, loadEventWindowsBeforeRead,
    notifyUnfinishedWindows, runEventBaseIngestion,
} from './eventbase-workflow.js';

/** How many windows EventBase reads at once when the dialog does not say. */
const DEFAULT_PARALLEL_WINDOWS = 3;

const formatCount = count => Number(count).toLocaleString('en-US');

/**
 * The open dialog: its root, the chat file it loaded, and whether it was opened on New collection, so its Vectorize
 * reads the open chat into a new collection. Null while closed.
 */
let session = null;

/** The run in progress, from the dialog or without it: its abort controller and origin. Null when none runs. */
let activeRun = null;

// ── Opening and closing ─────────────────────────────────────────────────────────────────────────────────

/** The open chat as the Chat page shows it, its messages counted as EventBase reads them, or null. */
function currentChatView() {
    const context = getContext();
    if (!context?.chatId) return null;
    return { messageCount: storyMessages().length, characterName: context.name2 || 'Unknown', chatId: getChatUUID() || 'unknown' };
}

/**
 * Open Vectorize Content. Resolves once the dialog is open; a run started in it goes on after it closes.
 * @param {{isOnNewCollection?: boolean}} [opening] - isOnNewCollection: opened on New collection, as the last choice of
 *   Collection in use here and the question's New collection open it; an open dialog turns to it
 */
export function openContentVectorizer({ isOnNewCollection = false } = {}) {
    if (session) {
        if (isOnNewCollection) showNewCollectionChosen(true);
        return;
    }
    const cleaningPreset = getCleaningSettings().selectedPreset || 'custom';
    const template = document.createElement('template');
    const cleaningPresets = cleaningPresetChoices();
    template.innerHTML = contentVectorizerMarkup({ view: { chat: currentChatView(), cleaningPresets, cleaningPreset, cleaningNote: presetDescription(cleaningPresets, cleaningPreset) } });
    const root = template.content.firstElementChild;
    session = { root, sourceData: null, isDialogOpen: true, isOnNewCollection: false };
    setStartingValues();
    bindGeneBehaviours(root);
    bindVectorizer(root);
    syncSliders(root);
    showRunState();
    showNewCollectionChosen(isOnNewCollection);

    const opened = session;
    void openPanelPopup(root).then(() => {
        opened.isDialogOpen = false;
        if (session === opened) session = null;
        announceClosedWhenIdle();
    });
}

/**
 * Close the dialog. A run goes on, shown by the progress panel; the close is announced once the run is over.
 */
async function closeContentVectorizer() {
    if (session?.isDialogOpen) await closePanelPopup(session.root);
}

/**
 * Announce that Vectorize Content closed, once its dialog is gone and no run is going. Callers that sent the user
 * here tell "finished" from "changed their mind" by it: the auto-sync checkbox sends a chat with no collection here
 * and must not enable itself if the user closed without running. A successful run's `vectfox:eventbase-synced`
 * comes first, so the resume wins on success. An open Database Browser redraws its collections on it.
 */
function announceClosedWhenIdle() {
    if (session || activeRun) return;
    document.dispatchEvent(new CustomEvent('vectfox:content-vectorizer-closed'));
}

// ── The page ────────────────────────────────────────────────────────────────────────────────────────────

const pageElement = () => session?.root.querySelector(`#${cvPageId(CHAT_TYPE_ID)}`) ?? null;
const controlOf = name => session?.root.querySelector(`#${cvId(CHAT_TYPE_ID, name)}`) ?? null;
const hintOf = name => pageElement()?.querySelector(`[data-cv-hint="${name}"]`) ?? null;

function showPart(name, isShown) {
    for (const part of pageElement()?.querySelectorAll(`[data-cv-part="${name}"]`) ?? []) part.hidden = !isShown;
}

function paintFile(markup) {
    const region = pageElement()?.querySelector('[data-cv-region="file"]');
    if (region) region.innerHTML = markup;
}

/**
 * Whether the dialog's Vectorize reads the open chat into a new collection; the run card's line says so while the
 * source is the open chat, as a chat file reads into its archive collection.
 */
function showNewCollectionChosen(isChosen) {
    if (!session) return;
    session.isOnNewCollection = isChosen;
    showPart('new-collection', isChosen && sourceChoice() === 'this');
}

/** The values the sliders start with: the windows at once, and the saved window size and overlap. */
function setStartingValues() {
    const settings = extension_settings.vectfox || {};
    const setValue = (name, value) => {
        const control = controlOf(name);
        if (control) control.value = String(value);
    };
    setValue('parallel_windows', DEFAULT_PARALLEL_WINDOWS);
    setValue('window_size', settings.eventbase_window_size ?? 2);
    setValue('window_overlap', settings.eventbase_window_overlap ?? 0);
}

// ── Source ──────────────────────────────────────────────────────────────────────────────────────────────

const sourceChoice = () => controlOf('source_choice')?.value ?? null;

/** Show the part of the Source card the choice names, and forget a chat file loaded before. */
function chooseSource() {
    const choice = sourceChoice();
    for (const name of ['this', 'file']) showPart(name, name === choice);
    // Only the open chat's collection in use is read again.
    showPart('read-again', choice === 'this');
    showNewCollectionChosen(session.isOnNewCollection);
    session.sourceData = null;
    paintFile('');
}

/** Read a picked or dropped chat file into the page's source. */
async function loadFile(file) {
    paintFile(loadedSourceMarkup({ state: 'busy', busyText: `Reading ${file.name}…` }));
    try {
        const text = await file.text();
        const { messages, metadata } = parseChatFile(text, fileExtension(file.name));
        if (!messages.length) throw new Error('It holds no messages.');
        const integrity = metadata?.chat_metadata?.integrity;
        if (!integrity) log.warn(`[VectFox] Archive "${file.name}" has no chat_metadata.integrity — using SHA-1 hash as UUID`);
        const characterName = chatCharacterName(messages, metadata);
        session.sourceData = {
            type: 'file',
            filename: file.name,
            messages,
            metadata,
            characterName,
            archiveUUID: integrity || await sha1Hex(text),
            filenameCharName: extractCharNameFromArchiveFilename(file.name) || metadata?.character_name || 'archive',
        };
        paintFile(loadedSourceMarkup({ state: 'done', lines: [
            { text: 'File', name: file.name },
            { text: 'Messages', name: formatCount(messages.length) },
            { text: 'Character', name: characterName },
            { text: 'Text', name: `${formatCount(messages.reduce((sum, message) => sum + (message.mes?.length || 0), 0))} characters` },
        ] }));
        log.lifecycle(`VectFox Vectorize Content: loaded ${file.name}`);
    } catch (error) {
        log.error(`VectFox Vectorize Content: ${file.name} could not be read:`, error);
        if (session) session.sourceData = null;
        paintFile(loadedSourceMarkup({ state: 'failed', reason: error.message }));
    }
}

/** A hex SHA-1 of text: an archive's ID when its file carries no chat_metadata.integrity. */
async function sha1Hex(text) {
    const hash = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
    return [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * The page's source, or why there is none: the chat file it loaded, or the open chat.
 *
 * @returns {{source: object|null, problem: string}}
 */
function sourceOfPage() {
    if (session.sourceData) return { source: session.sourceData, problem: '' };
    if (sourceChoice() === 'file') return { source: null, problem: 'Choose a file first.' };
    const context = getContext();
    if (!context?.chatId || !storyMessages().length) return { source: null, problem: 'The open chat has no messages.' };
    return { source: { type: 'current', id: context.chatId, name: context.name2 || 'Chat' }, problem: '' };
}

// ── Runs ────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The run state on the open page: while a run goes on, its buttons are off and Stop shows; else the line under the
 * buttons says what the last attempt needs.
 *
 * @param {string} [message] - Why the last attempt did not start, or how the last run ended
 */
function showRunState(message = '') {
    if (!session) return;
    const isRunning = Boolean(activeRun);
    for (const name of ['resume', 'vectorize']) {
        for (const control of pageElement().querySelectorAll(`[data-cv-action="${name}"]`)) control.disabled = isRunning;
    }
    showPart('stop', isRunning);
    const line = hintOf('run-state');
    if (line) line.textContent = isRunning ? 'Vectorizing; the progress panel shows how far.' : message;
}

/** The EventBase model is set, or the user is told where to set it. */
function hasLlmConfig() {
    const settings = extension_settings.vectfox || {};
    const isOnProfile = settings.chat_provider === CONNECTION_PROFILE_PROVIDER;
    log.verbose('[VectFox] LLM config check (vectorize-content):', {
        provider: settings.chat_provider,
        model: settings.chat_model,
        connectionProfileId: isOnProfile ? settings.chat_connection_profile_id : '',
        hasOpenRouterKey: !!getOpenRouterApiKey(),
        hasVllmUrl: !!settings.chat_vllm_url,
    });
    const check = validateLLMConfig(settings);
    // A profile's reason already names where to fix it.
    const where = isOnProfile ? '' : ' Open VectFox → Core → EventBase model and fill in the required fields.';
    // Sticky, as every run fails the same way until the user fixes it.
    if (!check.ok) toastr.error(`${check.reason}${where}`, 'Configuration required', { timeOut: 0, extendedTimeOut: 0 });
    return check.ok;
}

const isTouchScreen = () => window.matchMedia('(hover: none) and (pointer: coarse)').matches;

/** On a touch screen the dialog covers the progress panel, so it closes while the run goes on. */
function closeForProgressOnTouch() {
    if (isTouchScreen()) void closeContentVectorizer();
}

function startRun() {
    activeRun = { abortController: new AbortController(), isFromDialog: Boolean(session) };
    progressTracker.setCancelHandler(() => stopRun());
    showRunState();
    return activeRun.abortController.signal;
}

/** @param {string} [message] - What the page says once the run ends, where nothing else has said it */
function endRun(message = '') {
    progressTracker.clearCancelHandler();
    const { isFromDialog } = activeRun;
    activeRun = null;
    showRunState(message);
    // A run without the dialog has no close to announce.
    if (isFromDialog) announceClosedWhenIdle();
}

/** The progress panel's Stop and the page's call it; the run ends once what was already sent comes back. */
function stopRun() {
    if (!activeRun || activeRun.abortController.signal.aborted) return;
    activeRun.abortController.abort('user-stop');
    const line = hintOf('run-state');
    if (line) line.textContent = 'Stopping: what was already sent finishes first.';
}

const isStoppedError = error => error?.name === 'AbortError' || String(error?.message || '').toLowerCase().includes('stopped by user');

/**
 * What a run of the open chat reads into: its first collection, which the run makes, while the chat has none of its
 * own ('first'); the one locked to it ('in-use'), asked for while none is (askWhichChatCollection); or a new one
 * ('new'), chosen there or by opening the dialog on New collection.
 * @param {{canMakeNew: boolean, isNewCollectionChosen?: boolean}} options - canMakeNew: the question offers New
 *   collection; isNewCollectionChosen: the dialog was opened on it
 * @returns {Promise<'first'|'in-use'|'new'|null>} Null on Cancel
 */
async function collectionOfRun({ canMakeNew, isNewCollectionChosen = false }) {
    const settings = extension_settings.vectfox || {};
    if (!collectionInUse(settings).collections.length) return 'first';
    if (isNewCollectionChosen) return 'new';
    const answer = await askWhichChatCollection(settings, { canMakeNew });
    if (answer === NEW_COLLECTION) return 'new';
    return answer ? 'in-use' : null;
}

/**
 * The page's source once a run on it may start, with what the run reads into: no run going, a source chosen, the
 * EventBase model set, and for the open chat its collection (collectionOfRun); a chat file reads into its archive
 * collection ('file'). Null once the page or a dialog has said why not.
 * @param {{canMakeNew: boolean, isNewCollectionChosen?: boolean}} options - As collectionOfRun takes them
 * @returns {Promise<{source: object, collection: 'file'|'first'|'in-use'|'new'}|null>}
 */
async function sourceReadyToRun(options) {
    if (activeRun) return null;
    const { source, problem } = sourceOfPage();
    if (!source) {
        showRunState(problem);
        return null;
    }
    if (!hasLlmConfig()) return null;
    if (source.type === 'file') return { source, collection: 'file' };
    const collection = await collectionOfRun(options);
    return collection ? { source, collection } : null;
}

/**
 * The run the page sets up: its source, the messages it starts from and ends at, how many windows it reads at once,
 * and whether it reads the open chat's windows already read again.
 */
const runOfPage = source => ({
    source,
    startFromMessage: startFromMessageOf(controlOf('start_from').value),
    endAtMessage: endAtMessageOf(controlOf('end_at')?.value),
    parallelWindows: parallelWindowsOfPage(),
    isReadingAgain: source.type === 'current' && Boolean(controlOf('read_again')?.checked),
});

/**
 * Vectorize: a chat's first read into its first collection; on a chat that has a collection, Catch up, Start over or
 * New collection (askVectorizeChoice), or with Read windows already read again on, the stretch read again
 * (readStretchAgain); New collection at once when the dialog was opened on it or the question chose it; a chat file
 * read afresh into its archive collection.
 */
async function startVectorization() {
    const ready = await sourceReadyToRun({ canMakeNew: true, isNewCollectionChosen: Boolean(session?.isOnNewCollection) });
    if (!ready) return;
    const run = runOfPage(ready.source);
    if (ready.collection === 'file') return vectorizeChatFile(run);
    if (ready.collection === 'first') return readFirstCollection(run, { resetCaches: true });
    if (ready.collection === 'new') return readIntoNewCollection(run);
    if (run.isReadingAgain) return readStretchAgain(run);
    const choice = await askVectorizeChoice(run);
    if (choice === 'catch-up') return catchUp(run);
    if (choice === 'start-over') return startOver(run);
    if (choice === 'new-collection') return readIntoNewCollection(run);
    return undefined;
}

/** Resume: Catch up, the dialog's one click; a chat with no collection yet is read into its first. */
async function resumeChat() {
    const ready = await sourceReadyToRun({ canMakeNew: true });
    if (!ready) return;
    const run = runOfPage(ready.source);
    if (ready.collection === 'first') return readFirstCollection(run, { resetCaches: false });
    if (ready.collection === 'new') return readIntoNewCollection(run);
    return catchUp(run);
}

/**
 * Vectorize's question on a chat whose collection is in use (§2.1 of
 * InternalProject/Vectfox/plans/executed/vectfox-multi-collection-per-chat.md).
 * @param {{startFromMessage: number, endAtMessage: number|null}} run
 * @returns {Promise<'catch-up'|'start-over'|'new-collection'|null>} Null on Cancel
 */
function askVectorizeChoice(run) {
    const { collection } = collectionInUse(extension_settings.vectfox || {});
    return choicePopup([
        { text: 'This chat reads into:', name: collection?.name ?? '' },
        { text: 'Catch up reads the messages it has not read.' },
        { text: `Start over empties it, then reads the chat again ${stretchWords(run)}.` },
        { text: `New collection reads the chat ${stretchWords(run)} into a new collection, and keeps this one.` },
    ], { choices: [
        { text: 'Catch up', value: 'catch-up' },
        { text: 'Start over', value: 'start-over' },
        { text: 'New collection', value: 'new-collection' },
    ] });
}

/** The dialog's Window size, which a chat's first read, New collection and Start over read with (§2.7). */
const dialogWindowSize = () => Math.max(2, (extension_settings.vectfox || {}).eventbase_window_size || 2);

/**
 * The window size a run reads a collection with: the one the collection keeps, else the dialog's.
 * @param {string|null} registryKey
 * @returns {number}
 */
function windowSizeReadBy(registryKey) {
    const kept = registryKey ? getCollectionWindowSize(registryKey) : undefined;
    return typeof kept === 'number' ? kept : dialogWindowSize();
}

/**
 * The window size a run reads a collection with (windowSizeReadBy), which a collection keeping none keeps from then on.
 * @param {string|null} registryKey
 * @returns {number}
 */
function windowSizeKeptBy(registryKey) {
    const windowSize = windowSizeReadBy(registryKey);
    if (registryKey && typeof getCollectionWindowSize(registryKey) !== 'number') setCollectionWindowSize(registryKey, windowSize);
    return windowSize;
}

/** Catch up: read the messages the collection in use has not read, at its window size. */
function catchUp(run) {
    const registryKey = registryKeyOfRun(run.source, extension_settings.vectfox || {});
    return runEventBaseBackfill({ ...run, resetCaches: false, windowSize: windowSizeKeptBy(registryKey) });
}

/**
 * A chat's first read into its first collection, at the dialog's window size, which the collection keeps. Vectorize
 * forgets what a collection of that ID left behind; Resume carries on from it. A branch or a checkpoint asks first
 * (isNewStoryReadConfirmed).
 * @param {object} run
 * @param {{resetCaches: boolean}} reading
 */
async function readFirstCollection(run, { resetCaches }) {
    if (!(await isNewStoryReadConfirmed(run))) return undefined;
    const registryKey = registryKeyOfRun(run.source, extension_settings.vectfox || {});
    const windowSize = dialogWindowSize();
    if (registryKey) setCollectionWindowSize(registryKey, windowSize);
    return runEventBaseBackfill({ ...run, resetCaches, windowSize });
}

/**
 * Whether a first read may start: at once for a chat that is no branch; for a branch or a checkpoint SillyTavern made
 * (branchParentChatId), once the user confirms reading it as a new story, into a collection of its own, as it never
 * writes to its parent's. The question opens on Cancel, as its yes pays for each window.
 * @param {object} run - runOfPage's
 * @returns {Promise<boolean>}
 */
async function isNewStoryReadConfirmed(run) {
    const parentChatId = branchParentChatId();
    if (!parentChatId) return true;
    return confirmPopup([
        { icon: 'fa-code-branch', text: 'This chat is a branch of:', name: parentChatId },
        { text: `VectFox reads a branch as a new story: EventBase reads it ${stretchWords(run)} into a new collection of its own, paying for each window.` },
        { text: "The parent chat's collection stays as it is, and this chat never writes to it." },
    ], { okButton: 'Read as a new story', isCostly: true });
}

/**
 * A chat file's Vectorize: read it again into its archive collection, asking first when EventBase has read it before,
 * at the dialog's window size, which the collection keeps.
 */
async function vectorizeChatFile(run) {
    const registryKey = registryKeyOfRun(run.source, extension_settings.vectfox || {});
    if (await hasPriorExtractionState(registryKey)) {
        const isConfirmed = await confirmPopup([
            { text: 'Read this chat again from the start?' },
            { text: 'From message:', name: String(run.startFromMessage) },
            ...(run.endAtMessage == null ? [] : [{ text: 'To message:', name: String(run.endAtMessage) }]),
            { text: 'Its progress resets, and EventBase reads it again, paying for each window.' },
            { text: 'Each window it reads again replaces the events it had, so they do not repeat.' },
            { text: 'Resume adds only the messages not read yet.' },
        ], { okButton: 'Read again', isDestructive: true });
        if (!isConfirmed) return;
    }
    const windowSize = dialogWindowSize();
    setCollectionWindowSize(registryKey, windowSize);
    await runEventBaseBackfill({ ...run, resetCaches: true, windowSize });
}

/**
 * Start over (§2.6): after a red confirm, empty the collection in use, its StoryArc links with its events, and show
 * again the names StoryArc's Entity tab hides (emptyEventBaseCollection), then read the chat again from the Start from
 * message at the dialog's window size. The confirm counts the events and the hidden names. A delete that fails leaves
 * the collection's progress and hidden names as they were, and says so.
 */
async function startOver(run) {
    const settings = extension_settings.vectfox || {};
    const { collection: inUse } = collectionInUse(settings);
    const registryKey = inUse?.registryKey;
    if (!registryKey) return;
    let eventCount = null;
    try {
        eventCount = (await getSavedHashes(parseRegistryKey(registryKey).collectionId, settings)).length;
    } catch (error) {
        log.warn('[EventBase] Start over could not count the events it would delete:', error);
    }
    const hiddenNameCount = readHiddenEntityNames(registryKey).length;
    const isConfirmed = await confirmPopup([
        { text: 'Start this collection over?', name: inUse?.name ?? '' },
        ...(eventCount === null ? [] : [{ text: 'Events it deletes, with their StoryArc links:', name: formatCount(eventCount) }]),
        ...(hiddenNameCount ? [{ text: "Names hidden on StoryArc's Entity tab, shown again:", name: formatCount(hiddenNameCount) }] : []),
        { text: `EventBase then reads the chat again ${stretchWords(run)}, paying for each window.` },
        { text: 'New collection keeps these events, and reads the chat into a new collection instead.' },
    ], { okButton: 'Start over', isDestructive: true });
    if (!isConfirmed) return;
    const windowSize = dialogWindowSize();
    try {
        await emptyEventBaseCollection(registryKey, settings, { windowSize });
    } catch (error) {
        log.error('[EventBase] Start over could not empty the collection:', error);
        toastr.error(`Start over stopped: the collection could not be emptied (${error.message}), so nothing was read again. Start over again to retry.`, 'EventBase');
        return;
    }
    await runEventBaseBackfill({ ...run, resetCaches: true, windowSize });
}

/**
 * New collection (§2.1, §2.5): read the open chat from the Start from message into a new collection of its own, at the
 * dialog's window size; its run puts it in use, the chat's others unlocked there. Says once it is in use that auto-sync
 * is off for it, as the collection it replaces may have had it on.
 */
async function readIntoNewCollection(run) {
    const settings = extension_settings.vectfox || {};
    const windowSize = dialogWindowSize();
    let made;
    try {
        made = startNewChatCollection(settings, { windowSize });
    } catch (error) {
        log.error('[EventBase] New collection could not be made:', error);
        toastr.error(`New collection could not be made: ${error.message}`, 'EventBase');
        return;
    }
    showNewCollectionChosen(false);
    await runEventBaseBackfill({ ...run, resetCaches: true, windowSize, collectionIdOverride: made.collectionId });
    const isInUse = collectionInUse(settings).collection?.registryKey === made.registryKey;
    if (isInUse) toastr.info(`"${made.name}" is in use in this chat now. Auto-sync is off for it: turn it on on the AutoSync page.`, 'EventBase', { timeOut: 12000 });
}

/**
 * Read windows already read again (eventbase-read-range-again.md): after a red confirm that shows what the stretch from
 * Start to End holds and what the run costs, read every window of it again into the collection in use at its window
 * size, each replacing its events; StoryArc then links the new events and decides again the events whose links went
 * into it, on the same progress panel. Nothing to read says why (sayWhyNothingRan). /vf-vectorize's again=true runs it
 * too, naming the stretch's messages by their IDs.
 * @param {object} run - runOfPage's, or /vf-vectorize's
 * @param {{messageLabel?: (storyNumber: number) => string}} [naming] - As readAgainConfirmLines takes it
 * @returns {Promise<string>} How it went (READ_OUTCOME)
 */
async function readStretchAgain(run, naming = {}) {
    const settings = extension_settings.vectfox || {};
    const windowSize = windowSizeKeptBy(registryKeyOfRun(run.source, settings));
    const plan = await describeReadingAgain({ settings, startFromMessage: run.startFromMessage, endAtMessage: run.endAtMessage, windowSize });
    if (plan.problem) {
        sayWhyNothingRan(plan.problem);
        return READ_OUTCOME.failed;
    }
    const isConfirmed = await confirmPopup(readAgainConfirmLines(plan, naming), { okButton: 'Read again', isDestructive: true });
    if (!isConfirmed) return READ_OUTCOME.cancelled;
    return readOutcomeOf(await runEventBaseBackfill({ ...run, resetCaches: false, windowSize, readAgainPlan: plan }));
}

/**
 * Why a read did not start: on the dialog's page while it is open, else in a toast, as no page is open to say it.
 * @param {string} message
 */
function sayWhyNothingRan(message) {
    if (session) showRunState(message);
    else toastr.info(message, 'VectFox');
}

const parallelWindowsOfPage = () => parseInt(controlOf('parallel_windows')?.value, 10) || DEFAULT_PARALLEL_WINDOWS;

/**
 * The registry key ("backend:id") of the collection a run on the source reads into: an uploaded chat's archive
 * collection, or the open chat's (resolveEventBaseRunTarget). Null when no chat is open, or none of its collections is
 * locked to it.
 *
 * @param {{type: string, archiveUUID?: string, filenameCharName?: string}} source
 * @param {object} settings - extension_settings.vectfox
 * @returns {string|null}
 */
function registryKeyOfRun(source, settings) {
    if (source.type === 'file') {
        const archiveCollectionId = buildArchiveEventCollectionId({ filenameCharName: source.filenameCharName, archiveUUID: source.archiveUUID, backend: settings.vector_backend });
        return buildRegistryKey(archiveCollectionId, settings);
    }
    const chatUUID = getChatUUID();
    return chatUUID ? resolveEventBaseRunTarget(settings, chatUUID)?.registryKey ?? null : null;
}

/**
 * Whether EventBase has read a chat file into its archive collection before: windows it remembers or its events show,
 * or a vectorization tip. A collection with none has nothing to reset, so the file's Vectorize does not ask.
 *
 * @param {string|null} registryKey - The collection's registry key ("backend:id")
 * @returns {Promise<boolean>}
 */
async function hasPriorExtractionState(registryKey) {
    if (!registryKey) return false;
    await loadEventWindows(registryKey, extension_settings.vectfox || {});
    return hasReadWindows(registryKey) || typeof getVectorizationTip(registryKey) === 'number';
}

/**
 * Run EventBase on the open chat or an uploaded chat file, from startFromMessage to endAtMessage. resetCaches (a first
 * read, Start over, New collection, a chat file's Vectorize) forgets what was read into the collection, so it reads
 * again from startFromMessage; without it (Catch up, Resume, Sync chat, the auto-sync catch-up) only the unread
 * messages go, unless a readAgainPlan reads the stretch again (readStretchAgain).
 *
 * @param {{source: object|null, startFromMessage: number, endAtMessage?: number|null, parallelWindows: number,
 *   resetCaches: boolean, windowSize?: number, collectionIdOverride?: string|null, readAgainPlan?: object|null}} run -
 *   source null or of type current: the open chat; of type file: an uploaded chat. windowSize: the collection's
 *   (windowSizeKeptBy, dialogWindowSize). collectionIdOverride: New collection's collection, else the chat's run
 *   target. readAgainPlan: describeReadingAgain's plan, which reads the open chat's stretch again
 * @returns {Promise<{shouldClose: boolean, message: string, hasReadNothing: boolean}|null>} How the run ended
 *   (eventBaseRunEnding); null when it did not start or failed, having said why
 */
async function runEventBaseBackfill({ source, startFromMessage, endAtMessage = null, parallelWindows, resetCaches, windowSize, collectionIdOverride = null, readAgainPlan = null }) {
    if (activeRun) return null;
    log.lifecycle(`[EventBase] runEventBaseBackfill: starting... (resetCaches=${resetCaches})`);
    const signal = startRun();
    // On a touch screen the panel shows at once and the dialog closes, so the quick exits below still leave the
    // Progress button a panel to open.
    const isPanelShownAtStart = isTouchScreen();
    if (isPanelShownAtStart) progressTracker.show('EventBase Extraction', 0, 'Windows', { unitLabel: 'Messages', foundLabel: 'Events' });
    closeForProgressOnTouch();
    let endMessage = '';
    let ending = null;

    try {
        const settings = extension_settings.vectfox || {};

        let result = null;
        if (source?.type === 'file') {
            const messages = (source.messages || []).filter(hasText);
            if (!messages.length) {
                toastr.warning('The chat file holds no messages EventBase can read.', 'EventBase');
                return null;
            }
            const chatUUID = source.archiveUUID;
            const archiveCollectionId = buildArchiveEventCollectionId({ filenameCharName: source.filenameCharName, archiveUUID: chatUUID, backend: settings.vector_backend });
            // As on the open chat: Vectorize forgets what was read, and skipTipFallback keeps the Qdrant tip from
            // fast-forwarding past it.
            if (resetCaches) await prepareForFreshExtraction(buildRegistryKey(archiveCollectionId, settings));
            log.verbose(`[EventBase] Archive upload route — collection: ${archiveCollectionId}, messages: ${messages.length}`);

            result = await runEventBaseIngestion({ messages, startFromMessage, endAtMessage, chatUUID, settings, abortSignal: signal, parallelWindows, collectionIdOverride: archiveCollectionId, skipTipFallback: resetCaches, windowSizeOverride: windowSize });
        } else {
            result = await runOpenChat(signal, { startFromMessage, endAtMessage, parallelWindows, resetCaches, windowSize, collectionIdOverride, readAgainPlan });
        }
        // No result: the run could not start, and said why.
        if (!result) return null;

        const unfinishedWindowCount = countUnfinishedWindows(result);
        ending = eventBaseRunEnding(result, { isStopped: signal.aborted, unfinishedWindowCount });
        // The workflow put its verdict on the progress panel; a stop gets the count saved, and windows left a sticky
        // notice, as they are the user's to send again. A stretch read again links its events next, and its verdict
        // ends the panel.
        if (readAgainPlan) {
            const verdict = await finishReadingAgain({ result, plan: readAgainPlan, settings, signal });
            ending = { ...ending, shouldClose: ending.shouldClose && verdict.isSuccess, message: verdict.message };
            if (unfinishedWindowCount > 0 && !signal.aborted) notifyUnfinishedWindows(result);
        } else if (signal.aborted) progressTracker.complete(false, `Stopped — saved ${result.eventsExtracted} events from ${result.windowsProcessed} windows so far`);
        else if (unfinishedWindowCount > 0) notifyUnfinishedWindows(result);
        else if (!ending.shouldClose && isPanelShownAtStart) progressTracker.complete(true, ending.message);
        log.lifecycle(`[EventBase] Run ended: ${result.eventsExtracted} events from ${result.windowsProcessed} windows, ${result.windowsSkipped ?? 0} skipped, ${unfinishedWindowCount} unfinished`);
        endMessage = ending.message;
        if (ending.shouldClose) await closeContentVectorizer();
    } catch (error) {
        if (isStoppedError(error)) {
            log.lifecycle('[EventBase] Ingestion stopped by user');
            ending = eventBaseRunEnding(null, { isStopped: true });
            endMessage = ending.message;
            return ending;
        }
        // Insert failures carry Qdrant's own words, too long for a toast; a dialog lets the user read and copy them.
        if (error?.code === 'insert_failed_max_retries') {
            log.error('[EventBase] Insert failed after 3 retries:', error);
            await noticePopup([
                { text: 'EventBase stopped: the database refused the events.' },
                { text: 'VectFox tried 3 times. Nothing was half written, and the next run starts where this one stopped.' },
                { text: 'The database said:', name: error.message },
            ], { isWide: true });
            return null;
        }
        // A record left to its collection's events, which could not be read: nothing was read, and the user tries again.
        if (error?.code === EVENT_WINDOWS_UNREAD) {
            progressTracker.complete(false, error.message);
            sayEventWindowsUnread(error);
            return null;
        }
        if (error?.code === 'insert_verification_failed') {
            log.error('[EventBase] Insert verification failed:', error);
            await noticePopup([
                { text: 'EventBase stopped: the database holds fewer events than VectFox wrote, with no error.' },
                { text: 'The collection is incomplete. The usual causes: two events sharing one ID, Similharity dropping a field, or Qdrant running out of room.' },
                { text: 'Details:', name: error.message },
                { text: 'Delete the collection and vectorize again once the cause is fixed. The console has more.' },
            ], { isWide: true });
            return null;
        }
        log.error('[EventBase] Backfill failed:', error);
        progressTracker.complete(false, `EventBase failed: ${error.message}`);
        // A configuration error, such as a model the provider does not offer, already says how to fix it.
        if (isInvalidModelConfigError(error)) notifyInvalidModel(error.message);
        else toastr.error(`EventBase failed: ${error.message}`, 'VectFox');
    } finally {
        endRun(endMessage);
    }
    return ending;
}

/**
 * Run EventBase over the open chat, into the collection given or the chat's run target, at the window size given. A
 * readAgainPlan reads the stretch's windows again and leaves the progress panel open for its link steps.
 *
 * @param {AbortSignal} signal - Stops the run
 * @param {{startFromMessage: number, endAtMessage: number|null, parallelWindows: number, resetCaches: boolean,
 *   windowSize?: number, collectionIdOverride?: string|null, readAgainPlan: object|null}} run
 * @returns {Promise<object|null>} The run's result, or null when it did not run, having said why
 */
async function runOpenChat(signal, { startFromMessage, endAtMessage, parallelWindows, resetCaches, windowSize, collectionIdOverride, readAgainPlan }) {
    const settings = extension_settings.vectfox || {};
    const messageCount = storyMessages().length;
    if (!messageCount) {
        toastr.warning('The open chat has no messages to read.', 'EventBase');
        return null;
    }
    // The collection the run reads into: its pointer says how far the chat was read.
    const registryKey = collectionIdOverride ? buildRegistryKey(collectionIdOverride, settings) : registryKeyOfRun({ type: 'current' }, settings);
    // A read from the start forgets what was read into the collection, so ingestion starts from startFromMessage instead
    // of fast-forwarding past a tip a deleted collection left; skipTipFallback below keeps the workflow from finding that
    // tip in Qdrant.
    if (resetCaches && registryKey) await prepareForFreshExtraction(registryKey);

    return runEventBaseOnOpenChat(settings, signal, {
        startFromMessage,
        endAtMessage,
        isReadingAgain: Boolean(readAgainPlan),
        shouldCompleteProgress: !readAgainPlan,
        progressTitle: readAgainPlan?.stepTitles.windows,
        parallelWindows,
        // The progress panel's message count: one per message with words, as the windows read them.
        progressPlan: { strategy: 'per_message', batchSize: 1, totalChunks: messageCount },
        skipTipFallback: resetCaches,
        collectionIdOverride,
        windowSizeOverride: windowSize,
    });
}

/**
 * Where auto-sync starts reading, for the switch about to turn it on: at the tip, after the last message read, as
 * auto-sync reads the new messages on its own once the next one comes, each window a paid call. So a chat far behind,
 * by FAR_BEHIND_WINDOW_COUNT of auto-sync's windows past the tip or more, asks first whether to read them now or skip
 * them. Older messages left unread before the tip never raise the question, as auto-sync skips them. It counts what its
 * answers read (unreadBeforeAutoSync), and the one chosen reads from its first unread message to the chat's end, one
 * window at a time, without the dialog, the progress panel showing it. While another run goes on none starts, and a
 * toast says so.
 *
 * In a chat shorter than what was read, as after messages are deleted, the tip cannot tell the new messages, so
 * auto-sync starts at the ones that have not settled and skips those before them. With nothing read, it starts at the
 * greeting.
 *
 * @param {object} status - getChatAutoSyncStatus's, with the chat's collection in use
 * @returns {Promise<{floor: 'chatLength'|number}|null>} The start, as stampAutoSyncMarker takes it: a message's place,
 *   or the chat's end with Keep up from here. Null leaves auto-sync off: on Cancel, and when what EventBase has read
 *   could not be told, which a toast has said
 */
export async function catchUpBeforeAutoSync(status) {
    const settings = extension_settings.vectfox;
    const { chatMessageCount: messageCount, commitBoundary, vectorizationTip: tip } = status;
    const atNewMessages = { floor: tip > messageCount ? commitBoundary : tip ?? 0 };
    if (countWindowsBehind(commitBoundary, tip ?? 0, getAutoSyncWindowSize(settings)) < FAR_BEHIND_WINDOW_COUNT) return atNewMessages;
    const unread = await unreadBeforeAutoSync({ status, messages: storyMessages(), settings });
    if (!unread) return null;
    const { older, newer, newerCallCount, everyCallCount } = unread;
    // Each message past the tip has the words of one read before, so auto-sync reads none of them either.
    if (!newer.length) return atNewMessages;
    const { lines, choices } = catchUpQuestionOf({ newerCount: newer.length, newerCallCount, olderCount: older.length, everyCallCount });
    const choice = await choicePopup(lines, { choices });
    if (!choice) return null;
    if (choice === 'keep-up') return { floor: 'chatLength' };
    if (activeRun) {
        toastr.info('A vectorization is already running', 'VectFox');
        return atNewMessages;
    }
    const startFromMessage = (choice === 'newer' ? newer : older)[0] + 1;
    await catchUp({ source: { type: 'current' }, startFromMessage, endAtMessage: null, parallelWindows: 1 });
    return atNewMessages;
}

/**
 * What EventBase has not read of the open chat, for the auto-sync switch's question: every new message, as auto-sync
 * reads those its catch-up finds no whole window for; the older ones the catch-up's windows hold; and about how many
 * extraction calls the new ones take, and both, each counting the catch-up's windows and the ones left to auto-sync.
 * @param {{status: object, messages: object[], settings: object}} chat - As unreadOfOpenChat takes it
 * @returns {Promise<{older: number[], newer: number[], newerCallCount: number, everyCallCount: number}|null>} The unread
 *   messages by their places in story order, from 0; null when they cannot be told, having said why
 */
async function unreadBeforeAutoSync({ status, messages, settings }) {
    const unread = await unreadOfOpenChat({ status, messages, settings });
    if (!unread) return null;
    const { newer, windows } = unread;
    const older = positionsInWindows(unread.older, windows);
    const catchUpEnd = Math.max(status.vectorizationTip ?? 0, windows.at(-1).end + 1);
    const autoSyncCallCount = countWindowsBehind(status.commitBoundary, catchUpEnd, getAutoSyncWindowSize(settings));
    return {
        older,
        newer,
        newerCallCount: countWindowsHolding(windows, newer) + autoSyncCallCount,
        everyCallCount: countWindowsHolding(windows, [...older, ...newer]) + autoSyncCallCount,
    };
}

/**
 * Whether a read of the open chat without the dialog may go ahead, as Sync chat checks it before it counts: no run
 * going, a chat open, and a collection in use, asked for while none of the chat's is locked to it. A chat with nothing
 * stored yet opens Vectorize Content instead, since a first read takes the dialog's choices, and the question's New
 * collection opens it on New collection.
 * @param {object} settings - extension_settings.vectfox
 * @returns {Promise<{status: object}|{outcome: string}>} The chat's status (getChatAutoSyncStatus), its collection in
 *   use, or how it went (READ_OUTCOME), having said why
 */
async function openChatStatusToRead(settings) {
    if (activeRun) {
        toastr.info('A vectorization is already running', 'VectFox');
        return { outcome: READ_OUTCOME.busy };
    }
    let status = await getChatAutoSyncStatus(settings);
    if (status.state === 'none-locked') {
        const answer = await askWhichChatCollection(settings, { canMakeNew: true });
        if (answer === NEW_COLLECTION) {
            openContentVectorizer({ isOnNewCollection: true });
            return { outcome: READ_OUTCOME.newCollection };
        }
        if (!answer) return { outcome: READ_OUTCOME.cancelled };
        status = await getChatAutoSyncStatus(settings);
    }
    if (status.state === 'no-chat') {
        toastr.info('Open a chat to sync it.', 'VectFox');
        return { outcome: READ_OUTCOME.noChat };
    }
    if (status.state === 'no-collection') {
        toastr.info('This chat has nothing stored yet, so Vectorize Content opens to read it the first time.', 'VectFox');
        openContentVectorizer();
        return { outcome: READ_OUTCOME.noCollection };
    }
    return { status };
}

/**
 * How a read without the dialog went (readOutcomeOf), a run that found nothing new said in a dialog, as no page of
 * Vectorize Content is open to say it.
 * @param {{message: string, hasReadNothing: boolean}|null} ending - runEventBaseBackfill's
 * @returns {Promise<string>}
 */
async function outcomeOfReadWithoutDialog(ending) {
    if (ending?.hasReadNothing) await noticePopup([{ icon: 'fa-circle-info', text: ending.message }]);
    return readOutcomeOf(ending);
}

/**
 * The Action page's Sync chat, and /vf-sync: once the user confirms, read what EventBase has not read of the open chat
 * into its collection in use, at the collection's window size, as Resume does with the dialog's defaults, without the
 * dialog, after the checks openChatStatusToRead makes. It counts what its run would read (unreadToSync), so the
 * question names every message the user pays for, and the run reads only the stretch agreed to (askWhatToSync). A chat
 * with nothing to read says so in a dialog, and so does a run that finds nothing new.
 *
 * @returns {Promise<string>} How it went (READ_OUTCOME), once the run ends
 */
export async function syncOpenChat() {
    const settings = extension_settings.vectfox;
    const ready = await openChatStatusToRead(settings);
    if (!ready.status) return ready.outcome;
    const messages = storyMessages();
    const unread = await unreadToSync({ status: ready.status, messages, settings });
    if (!unread) return READ_OUTCOME.failed;
    if (!unread.older.length && !unread.newer.length) {
        await noticePopup(syncUpToDateLines({ readCount: unread.readCount, messageCount: messages.length }));
        return READ_OUTCOME.upToDate;
    }
    if (!hasLlmConfig()) return READ_OUTCOME.noModel;
    const stretch = await askWhatToSync(unread);
    if (!stretch) return READ_OUTCOME.cancelled;
    return outcomeOfReadWithoutDialog(await catchUp({ source: { type: 'current' }, ...stretch, parallelWindows: DEFAULT_PARALLEL_WINDOWS }));
}

/**
 * Sync chat's question: the new messages, the older ones, or, with both unread, which to read.
 * @param {{older: number[], newer: number[], failedWindowCount: number}} unread - unreadToSync's
 * @returns {Promise<{startFromMessage: number, endAtMessage: number|null}|null>} The stretch to read, from the first
 *   message agreed to; to the last older one when only those are read, else to the chat's end; null on Cancel
 */
async function askWhatToSync({ older, newer, failedWindowCount }) {
    if (older.length && newer.length) {
        const { lines, choices } = syncChoiceQuestionOf({ newerCount: newer.length, olderCount: older.length, failedWindowCount });
        const choice = await choicePopup(lines, { choices });
        if (!choice) return null;
        return { startFromMessage: (choice === 'newer' ? newer : older)[0] + 1, endAtMessage: null };
    }
    const isOlder = older.length > 0;
    const unread = isOlder ? older : newer;
    const { lines, ...options } = syncQuestionOf({ unreadCount: unread.length, isOlder, failedWindowCount });
    if (!(await confirmPopup(lines, options))) return null;
    return { startFromMessage: unread[0] + 1, endAtMessage: isOlder ? unread.at(-1) + 1 : null };
}

/**
 * What EventBase has not read of the open chat: its unread messages, new and older (splitUnreadMessages), how many are
 * read, and the whole windows a catch-up of the whole chat goes by, at the collection's window size.
 * @param {{status: object, messages: object[], settings: object, autoSyncStart?: number}} chat - status:
 *   getChatAutoSyncStatus's; messages: the chat in story order; autoSyncStart: as newMessagesStartOf takes it
 * @returns {Promise<{older: number[], newer: number[], readCount: number, windowSize: number,
 *   windows: {start: number, end: number}[]}|null>} The unread messages by their places in story order, from 0; null
 *   when they cannot be told, having said why
 */
async function unreadOfOpenChat({ status, messages, settings, autoSyncStart }) {
    const { registryKey, commitBoundary, vectorizationTip: tip } = status;
    const windowSize = windowSizeReadBy(registryKey);
    const unreadPositions = await unreadPositionsOf({ registryKey, windowSize, messages, settings });
    if (!unreadPositions) return null;
    const messageCount = messages.length;
    return {
        ...splitUnreadMessages(unreadPositions, { messageCount, commitBoundary, tip, autoSyncStart }),
        readCount: messageCount - unreadPositions.length,
        windowSize,
        windows: stretchWindowsOf({ messageCount, windowSize, overlap: settings.eventbase_window_overlap }),
    };
}

/**
 * What EventBase has not read of the open chat, for Sync chat: the unread messages its whole windows hold, as its run
 * reads no others, those windows that failed before, and how many of the chat's messages are read. On a chat up to date
 * as the AutoSync page has it, its last full window read and none failed, the new ones wait for the chat to go on, so
 * none are given.
 * @param {{status: object, messages: object[], settings: object}} chat - As unreadOfOpenChat takes it
 * @returns {Promise<{older: number[], newer: number[], failedWindowCount: number, readCount: number}|null>} The unread
 *   messages by their places in story order, from 0; null when they cannot be told, having said why
 */
async function unreadToSync({ status, messages, settings }) {
    const { registryKey } = status;
    const unread = await unreadOfOpenChat({ status, messages, settings, autoSyncStart: autoSyncReadStart(registryKey) });
    if (!unread) return null;
    const { readCount, windowSize, windows } = unread;
    const older = positionsInWindows(unread.older, windows);
    const isNewestWaiting = status.state === 'fully-vectorized';
    const windowsToRead = isNewestWaiting ? windows.filter(window => window.start <= older.at(-1)) : windows;
    return {
        older,
        newer: isNewestWaiting ? [] : positionsInWindows(unread.newer, windows),
        failedWindowCount: failedWindowCountOf({ registryKey, windows: windowsToRead, windowSize, messages }),
        readCount,
    };
}

/**
 * The open chat's messages EventBase has not read into a collection, as a run that reads what is missing finds them:
 * read in no window of any size, by the collection's record or its events, which are loaded first. A collection with
 * neither, as one imported without its pointer, counts as read up to its tip, as the run takes it
 * (shouldUseTipFallback). Events that cannot be read leave the count unknown: a toast says so.
 * @param {{registryKey: string, windowSize: number, messages: object[], settings: object}} chat - messages: the chat in
 *   story order
 * @returns {Promise<number[]|null>} Their places in story order, from 0, in order
 */
async function unreadPositionsOf({ registryKey, windowSize, messages, settings }) {
    try {
        await loadEventWindowsBeforeRead(registryKey, settings);
    } catch (error) {
        if (error?.code !== EVENT_WINDOWS_UNREAD) throw error;
        sayEventWindowsUnread(error);
        return null;
    }
    const unreadPositions = unreadMessagePositions(messages.map(sourceMessageHashes), registryKey);
    const hasWindowRecord = hasReadWindows(registryKey) || getUnfinishedWindowFingerprints(registryKey, windowSize).size > 0;
    const tip = getVectorizationTip(registryKey);
    const isReadUpToTip = typeof tip === 'number' && tip <= messages.length
        && shouldUseTipFallback({ skipTipFallback: false, hasCollection: true, hasWindowRecord });
    return isReadUpToTip ? unreadPositions.filter(position => position >= tip) : unreadPositions;
}

/**
 * The messages, by their places in story order, that these windows hold: those from the first window's start to the
 * last one's end, as a stretch's windows leave no message between them out (stretchWindowsOf).
 */
function positionsInWindows(positions, windows) {
    if (!windows.length) return [];
    const [{ start }] = windows;
    const { end } = windows.at(-1);
    return positions.filter(position => start <= position && position <= end);
}

/** How many of these windows of the chat failed before, by the collection's unfinished record of their size. */
function failedWindowCountOf({ registryKey, windows, windowSize, messages }) {
    const unfinished = getUnfinishedWindowFingerprints(registryKey, windowSize);
    return windows.filter(({ start, end }) => windowFingerprintsOf(messages.slice(start, end + 1).map(sourceMessageHashes))
        .some(fingerprint => unfinished.has(fingerprint))).length;
}

/** Say that a collection's events, which say what EventBase has read, could not be read, so nothing was. */
function sayEventWindowsUnread(error) {
    log.warn(`[EventBase] Stopped before reading, the listing having met: ${error.problem}`, error);
    toastr.warning(error.message, 'VectFox', { timeOut: 10000 });
}

/**
 * /vf-vectorize (§3.5 of InternalProject/Vectfox/plans/slash-commands.md): read the open chat from one message to
 * another, named by the IDs SillyTavern gives its messages, into its collection in use at the collection's window
 * size, through Vectorize Content's own reads of a stretch: Catch up, its windows EventBase has not read, after Sync
 * chat's question with their count (D5); or with isReadingAgain, Read windows already read again, after its red
 * question with what it replaces and costs. It checks first what Sync chat checks (openChatStatusToRead), and a
 * stretch with nothing to read says so in a dialog.
 *
 * @param {{startMessageId: number, endMessageId: number, isReadingAgain: boolean}} stretch - The IDs from 0, within
 *   the chat, the end not before the start
 * @returns {Promise<string>} How it went (READ_OUTCOME), once the run ends
 */
export async function vectorizeOpenChatStretch({ startMessageId, endMessageId, isReadingAgain }) {
    const settings = extension_settings.vectfox;
    const ready = await openChatStatusToRead(settings);
    if (!ready.status) return ready.outcome;
    const { messages, places } = openChatStoryOrder();
    const named = `messages #${startMessageId} to #${endMessageId}`;
    const stretch = stretchOfMessageIds(places, { startMessageId, endMessageId });
    if (!stretch) {
        await noticePopup([{ icon: 'fa-circle-info', text: `None of ${named} holds words EventBase reads.` }]);
        return READ_OUTCOME.upToDate;
    }
    const { registryKey } = ready.status;
    const windowSize = windowSizeReadBy(registryKey);
    const windows = stretchWindowsOf({ messageCount: messages.length, windowSize, overlap: settings.eventbase_window_overlap, ...stretch });
    if (!windows.length) {
        await noticePopup([{ icon: 'fa-circle-info', text: `No whole window of ${windowSize} messages holds ${named} yet: EventBase reads a window once it is full.` }]);
        return READ_OUTCOME.upToDate;
    }
    const run = { source: { type: 'current' }, ...stretch, parallelWindows: DEFAULT_PARALLEL_WINDOWS };
    if (isReadingAgain) {
        if (!hasLlmConfig()) return READ_OUTCOME.noModel;
        return readStretchAgain(run, { messageLabel: storyNumber => `#${messageIdOfStoryNumber(places, storyNumber)}` });
    }
    const unreadPositions = await unreadPositionsOf({ registryKey, windowSize, messages, settings });
    if (!unreadPositions) return READ_OUTCOME.failed;
    const unreadMessageCount = positionsInWindows(unreadPositions, windows).length;
    const failedWindowCount = failedWindowCountOf({ registryKey, windows, windowSize, messages });
    if (unreadMessageCount === 0 && failedWindowCount === 0) {
        await noticePopup([
            { icon: 'fa-circle-check', text: `EventBase has read every message of the windows that hold ${named}.` },
            { text: 'again=true reads them again, each window replacing its events.' },
        ]);
        return READ_OUTCOME.upToDate;
    }
    if (!hasLlmConfig()) return READ_OUTCOME.noModel;
    const question = readQuestionOf({
        unreadLines: [{ icon: 'fa-rotate', text: `Messages EventBase has not read, in the windows that hold ${named}:`, name: String(unreadMessageCount) }],
        failedWindowCount,
        readName: 'Vectorize',
    });
    if (!(await confirmPopup(question.lines, { okButton: question.okButton }))) return READ_OUTCOME.cancelled;
    return outcomeOfReadWithoutDialog(await catchUp(run));
}

// ── Wiring ──────────────────────────────────────────────────────────────────────────────────────────────

async function chooseFile() {
    const [file] = await pickFiles({ accept: CHAT_FILE_FORMATS.join(',') });
    if (file) await loadFile(file);
}

function runAction(name) {
    switch (name) {
        case 'choose-file': return chooseFile();
        case 'manage-cleaning': return void openTextCleaningDialog().then(() => showCleaningPreset(getCleaningSettings().selectedPreset || 'custom'));
        case 'resume': return resumeChat();
        case 'vectorize': return startVectorization();
        // Through the panel first, so it says Stopping too; stopRun covers a run whose panel has not shown yet.
        case 'stop':
            progressTracker.requestCancel();
            return stopRun();
        default: return undefined;
    }
}

/** The cleaning preset is VectFox's one setting, so the select shows the one chosen, here or in Text Cleaning. */
function showCleaningPreset(presetId) {
    if (!session) return;
    const select = controlOf('cleaning_preset');
    if (select) select.value = presetId;
    const note = hintOf('cleaning-note');
    if (note) note.textContent = presetDescription(cleaningPresetChoices(), presetId);
}

/** Each control writes what it sets; the window size and overlap are VectFox's saved settings. */
function readControl(control) {
    switch (control.id.slice(cvId(CHAT_TYPE_ID, '').length)) {
        case 'source_choice': return chooseSource();
        case 'window_size':
            extension_settings.vectfox.eventbase_window_size = parseInt(control.value, 10) || 2;
            return saveSettingsDebounced();
        case 'window_overlap':
            extension_settings.vectfox.eventbase_window_overlap = parseInt(control.value, 10) || 0;
            return saveSettingsDebounced();
        case 'start_from': control.value = String(startFromMessageOf(control.value)); return undefined;
        case 'end_at': control.value = String(endAtMessageOf(control.value) ?? ''); return undefined;
        case 'cleaning_preset':
            chooseCleaningPreset(control.value);
            return showCleaningPreset(control.value);
        default: return undefined;
    }
}

function bindVectorizer(root) {
    root.addEventListener('click', (event) => {
        const button = event.target.closest('[data-cv-action]');
        if (!button || button.disabled) return;
        void runAction(button.dataset.cvAction);
    });
    root.addEventListener('change', (event) => {
        if (event.target.id) void readControl(event.target);
    });
    // A file dropped on the Source card loads as one picked there. Any file drag stops at the dialog: SillyTavern's own
    // drop on the page body imports a dropped PNG, JSON or YAML as a character.
    root.addEventListener('dragover', (event) => {
        if (!event.dataTransfer?.types?.includes('Files')) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = isOnSourceCard(event.target) ? 'copy' : 'none';
    });
    root.addEventListener('drop', (event) => {
        if (!event.dataTransfer?.types?.includes('Files')) return;
        event.preventDefault();
        event.stopPropagation();
        const file = event.dataTransfer.files?.[0];
        if (!isOnSourceCard(event.target) || !file) return;
        const control = controlOf('source_choice');
        if (control.value !== 'file') {
            control.value = 'file';
            chooseSource();
        }
        void loadFile(file);
    });
}

/** Whether an element sits in the Source card, which takes a dropped chat file. */
const isOnSourceCard = element => Boolean(element.closest?.(`#${cvId(CHAT_TYPE_ID, 'source_card')}`));
