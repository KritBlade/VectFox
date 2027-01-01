/**
 * ============================================================================
 * STORY ARC PAGE
 * ============================================================================
 * Runs the StoryArc page on the settings panel's rail, and its three tabs: Main, with
 * the mode and its settings, LinkGraph, with the story web, and Entity, with the merged
 * names and the names it hides. The tabs are GUI-DNA's Sub-tabs gene, which the
 * panel's gene behaviours switch; the page hears each switch. The page reads the
 * chat's events each time it shows, and again when asked. The web is drawn when the
 * LinkGraph tab shows, and stops while that tab or the page is hidden.
 * ============================================================================
 */

import { log } from '../../sillytavern/log.js';
import { notice } from '../../shared/gui-dna/gui-dna-core.js';
import { listViewAfterSearchWord } from '../../shared/list-view-on-search.js';
import { announceEntityNameSplit, announceEntityNamesMerged } from './eventbase-announcements.js';
import { readEntityMerges, readHiddenEntityNames, saveEntityMerges, saveHiddenEntityNames } from './story-arc-entities.js';
import { buildEntityNameWriter, entityNamesLeftAlone, filterEntities, isHiddenEntityName, listEntities, mergeEntityNames, separateHiddenEntities, showEntityNameAgain, splitEntityName, withKeptEntityNames } from './story-arc-entity-core.js';
import { ENTITY_MERGE_TARGET_ID, ENTITY_SPLIT_NAME_ID, entityListMarkup, hiddenNamesButton } from './story-arc-entity-ui.js';
import { readChatStoryEvents } from './story-arc-links.js';
import { ENTITY_KIND_SELECT_ID, STORY_ARC_ELEMENT_ID, STORY_ARC_PAGE_ID } from './story-arc-page-markup.js';
import { findStoryWebEvents } from './story-arc-retrieval.js';
import { drawStoryWeb } from './story-arc-web.js';
import { buildStoryWeb, linksOfNode, selectedEventMarkup } from './story-arc-web-core.js';

const TOAST_TITLE = 'VectFox StoryArc';
/** The tab the story web is on. */
const WEB_TAB = 'linkgraph';

const page = {
    isOpen: false,
    settings: null,
    collectionKey: '',
    collectionName: '',
    events: [],
    merges: {},
    hiddenNames: [],
    isShowingHidden: false,
    web: null,
    webData: null,
    isWebDue: false, // the events are read and no web is drawn for them yet
    webViewStatus: '',
    isWebFloating: null,
    openTab: 'main',
    entityKind: 'people',
    entityWord: '',
    entityPageIndex: 0,
    entityPageIndexBeforeSearch: 0, // the page the list was on when a search word was typed, shown again once it is cleared (list-view-on-search.js)
    mergingName: null,
    splittingName: null,
};

const elementOf = id => document.getElementById(id);

/** Events as the page shows them, with kept names. */
const readableEvents = () => withKeptEntityNames(page.events, buildEntityNameWriter(page.merges, page.events));

function showProblem(id, problem) {
    elementOf(id).innerHTML = problem ? notice({ status: 'warning', name: problem }) : '';
}

// ---------------------------------------------------------------------------- Entity tab

function paintEntityTab() {
    const { shownRows, hiddenRows } = separateHiddenEntities(listEntities(page.events, page.merges, page.entityKind), page.hiddenNames);
    // The hidden list closes once this kind hides no name, as when its last one is shown again.
    if (!hiddenRows.length) page.isShowingHidden = false;
    const { list, pagerMarkup, pageIndex } = entityListMarkup({
        rows: filterEntities(page.isShowingHidden ? hiddenRows : shownRows, page.entityWord),
        kind: page.entityKind,
        pageIndex: page.entityPageIndex,
        mergingName: page.mergingName,
        splittingName: page.splittingName,
        nameChoices: shownRows.map(row => row.name),
        isShowingHidden: page.isShowingHidden,
    });
    page.entityPageIndex = pageIndex;
    elementOf(STORY_ARC_ELEMENT_ID.entityList).innerHTML = list;
    elementOf(STORY_ARC_ELEMENT_ID.entityPager).innerHTML = pagerMarkup;
    elementOf(STORY_ARC_ELEMENT_ID.entityHiddenToggle).innerHTML = hiddenNamesButton({ isShowingHidden: page.isShowingHidden, hasHiddenNames: hiddenRows.length > 0 });
}

/** Save which names the Entity tab hides. Only this tab reads them, so nothing else repaints. */
function applyHiddenNames(hiddenNames) {
    page.hiddenNames = hiddenNames;
    saveHiddenEntityNames(page.collectionKey, hiddenNames);
}

/** Save a change to the merges, and show it wherever names are shown. */
function applyMerges(merges) {
    page.merges = merges;
    saveEntityMerges(page.collectionKey, merges);
    page.mergingName = null;
    page.splittingName = null;
    paintEntityTab();
    if (page.web) {
        const { nodes } = buildStoryWeb(readableEvents());
        page.web.setLines(new Map(nodes.map(node => [node.id, node.line])));
    }
}

async function confirmMerge(sourceName) {
    const targetName = elementOf(ENTITY_MERGE_TARGET_ID)?.value ?? '';
    const { isMerged, merges, reason, keptName } = mergeEntityNames(page.merges, sourceName, targetName);
    if (!isMerged) {
        toastr.warning(reason, TOAST_TITLE);
        return;
    }
    const mergedNames = [keptName, ...merges[keptName]];
    const leftAlone = entityNamesLeftAlone(merges, page.events).filter(name => name.includes(sourceName) && !mergedNames.includes(name));
    const { confirmPopup } = await import('../../sillytavern/popup.js');
    const isConfirmed = await confirmPopup([
        { text: 'Merge these names?' },
        { text: 'Kept:', name: keptName },
        { text: 'Reads as the kept name:', name: sourceName },
        ...(leftAlone.length ? [{ text: 'Stays its own entity, unless you merge it too:', name: leftAlone.join(' · ') }] : []),
        { text: 'StoryArc then sees one entity. Stored events stay as they are, and Split undoes this.' },
    ], { okButton: 'Merge' });
    if (!isConfirmed) return;
    // A name typed as the one to keep may be hidden; merging into it shows it again, so the merged row stays in view.
    if (isHiddenEntityName(page.hiddenNames, keptName)) applyHiddenNames(showEntityNameAgain(page.hiddenNames, keptName));
    applyMerges(merges);
    announceEntityNamesMerged({ collectionKey: page.collectionKey, keptName, otherNames: merges[keptName] ?? [] });
}

async function runEntityAction(action, name) {
    if (action === 'merge') {
        page.mergingName = page.mergingName === name ? null : name;
        page.splittingName = null;
    } else if (action === 'split') {
        page.splittingName = page.splittingName === name ? null : name;
        page.mergingName = null;
    } else if (action === 'close-panel') {
        page.mergingName = null;
        page.splittingName = null;
    } else if (action === 'hide') {
        if (!isHiddenEntityName(page.hiddenNames, name)) applyHiddenNames([...page.hiddenNames, name]);
    } else if (action === 'unhide') {
        applyHiddenNames(showEntityNameAgain(page.hiddenNames, name));
    } else if (action === 'toggle-hidden') {
        page.isShowingHidden = !page.isShowingHidden;
        page.entityPageIndex = 0;
        page.entityPageIndexBeforeSearch = 0;
        page.mergingName = null;
        page.splittingName = null;
    } else if (action === 'page-previous') {
        page.entityPageIndex = Math.max(page.entityPageIndex - 1, 0);
    } else if (action === 'page-next') {
        page.entityPageIndex += 1;
    } else if (action === 'merge-confirm') {
        await confirmMerge(name);
        return;
    } else if (action === 'split-confirm') {
        const splitName = elementOf(ENTITY_SPLIT_NAME_ID).value;
        applyMerges(splitEntityName(page.merges, name, splitName));
        announceEntityNameSplit({ collectionKey: page.collectionKey, keptName: name, splitName });
        return;
    }
    paintEntityTab();
}

// ---------------------------------------------------------------------------- Story web

function setWebStatus(text) {
    elementOf(STORY_ARC_ELEMENT_ID.webStatus).textContent = text;
}

function describeWholeWeb() {
    const { nodes, links } = page.webData;
    return `"${page.collectionName}": ${nodes.length} events, ${links.length} links. Hover near a dot to stop the web and light what connects to it, and click to go into it.`;
}

function webActionButton(action) {
    return elementOf(STORY_ARC_ELEMENT_ID.webCanvas).closest('.vfx-card').querySelector(`[data-web-action="${action}"]`);
}

/** What the page says about the view the web now shows: a sub graph's centre, or null for the whole web. */
function showWebView(centre, shownNodes) {
    webActionButton('back').style.display = centre ? '' : 'none';
    if (!centre) {
        elementOf(STORY_ARC_ELEMENT_ID.webSelected).innerHTML = '';
        setWebStatus(page.webViewStatus);
        return;
    }
    const nodeById = new Map(page.webData.nodes.map(node => [node.id, node]));
    elementOf(STORY_ARC_ELEMENT_ID.webSelected).innerHTML = selectedEventMarkup(centre, linksOfNode(centre.id, page.webData.links, nodeById));
    const connectedCount = shownNodes.length - 1;
    setWebStatus(connectedCount
        ? `#${centre.message} and the ${connectedCount} ${connectedCount === 1 ? 'event' : 'events'} linked to it. Click one to go on from there.`
        : `#${centre.message} has no links.`);
}

function showFloatingButton() {
    const button = webActionButton('pause');
    button.querySelector('span').textContent = page.isWebFloating ? 'Pause' : 'Resume';
    button.querySelector('i').className = `fa-solid ${page.isWebFloating ? 'fa-pause' : 'fa-play'}`;
}

function toggleFloating() {
    page.isWebFloating = !page.isWebFloating;
    showFloatingButton();
    page.web?.setFloating(page.isWebFloating);
}

function closeWeb() {
    page.web?.destroy();
    page.web = null;
    page.webData = null;
    elementOf(STORY_ARC_ELEMENT_ID.webSelected).innerHTML = '';
    webActionButton('back').style.display = 'none';
}

async function drawWeb() {
    closeWeb();
    page.webData = buildStoryWeb(readableEvents());
    setWebStatus(`Drawing ${page.webData.nodes.length} events...`);
    showFloatingButton();
    try {
        const web = await drawStoryWeb(elementOf(STORY_ARC_ELEMENT_ID.webCanvas), page.webData, {
            onViewChange: showWebView,
            isFloating: page.isWebFloating,
        });
        if (!page.isOpen) {
            web.destroy();
            return;
        }
        page.web = web;
        page.webViewStatus = describeWholeWeb();
        showWebView(null, []);
    } catch (error) {
        log.error('[VectFox-StoryArc] The story web could not be drawn:', error);
        toastr.error(`The story web could not be drawn: ${error.message}`, TOAST_TITLE);
        setWebStatus('');
    }
}

/**
 * Draw the web for the events read once its tab shows: drawn in a hidden tab, it would lay out at no size. A tab left
 * while it draws pauses it, so it lays out when its tab shows again.
 */
async function drawWebOnItsTab() {
    if (!page.isOpen || page.openTab !== WEB_TAB || !page.isWebDue) return;
    page.isWebDue = false;
    await drawWeb();
    page.web?.setPaused(page.openTab !== WEB_TAB);
}

async function findLinks() {
    const question = elementOf(STORY_ARC_ELEMENT_ID.webQuery).value.trim();
    if (!question || !page.web) return;
    setWebStatus('Searching...');
    const found = await findStoryWebEvents({
        question,
        collectionKey: page.collectionKey,
        storedEvents: page.events,
        merges: page.merges,
        settings: page.settings,
    });
    if (!found.reachedHashes.length) {
        setWebStatus('The search found nothing for that.');
        return;
    }
    page.webViewStatus = `${found.closestHashes.length} closest events, and ${found.reachedHashes.length} events along their links. No LLM was called.`;
    page.web.showFound(found);
    setWebStatus(page.webViewStatus);
}

function clearFound() {
    elementOf(STORY_ARC_ELEMENT_ID.webQuery).value = '';
    if (!page.web) return;
    page.webViewStatus = describeWholeWeb();
    page.web.clearFound();
    setWebStatus(page.webViewStatus);
}

function runWebAction(action) {
    if (action === 'find') return findLinks();
    if (action === 'clear') return clearFound();
    if (action === 'back') return page.web?.goBack();
    if (action === 'pause') return toggleFloating();
    return readAndPaintPage();
}

// ---------------------------------------------------------------------------- Page

/** A tab shows (the gene's vfx-subtab-change): the web runs on its own tab only, and is drawn there when due. */
function onTabShown(tab) {
    page.openTab = tab;
    page.web?.setPaused(tab !== WEB_TAB);
    drawWebOnItsTab().catch(error => log.error('[VectFox-StoryArc] The story web could not be drawn:', error));
}

/** Read the chat's events, then paint the Entity tab from them, and the web when its tab shows. */
async function readAndPaintPage() {
    closeWeb();
    page.isWebDue = false;
    const chat = await readChatStoryEvents(page.settings);
    if (!page.isOpen) return;
    showProblem(STORY_ARC_ELEMENT_ID.webProblem, chat.problem);
    showProblem(STORY_ARC_ELEMENT_ID.entityProblem, chat.problem);
    if (chat.problem) {
        page.events = [];
        page.merges = {};
        page.hiddenNames = [];
        page.collectionKey = '';
        page.collectionName = '';
        setWebStatus('');
        paintEntityTab();
        return;
    }
    page.events = chat.events;
    page.collectionKey = chat.registryKey;
    page.collectionName = chat.name;
    page.merges = readEntityMerges([chat.registryKey]);
    page.hiddenNames = readHiddenEntityNames(chat.registryKey);
    paintEntityTab();
    page.isWebDue = true;
    await drawWebOnItsTab();
}

/**
 * Bind the page's handlers once, at startup, on the page's own elements. Delegated, so
 * rows painted later behave the same.
 *
 * @param {object} settings
 */
export function wireStoryArcPage(settings) {
    page.settings = settings;
    const root = elementOf(STORY_ARC_PAGE_ID);
    if (!root) {
        log.error('[VectFox-StoryArc] The page markup is missing, so its handlers cannot be bound');
        return;
    }
    root.addEventListener('vfx-subtab-change', event => onTabShown(event.detail.tab));
    root.addEventListener('click', (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const entityButton = target?.closest('[data-entity-action]');
        if (entityButton && !entityButton.disabled) {
            runEntityAction(entityButton.dataset.entityAction, entityButton.dataset.name)
                .catch(error => log.error('[VectFox-StoryArc] An entity action failed:', error));
        }
        const webButton = target?.closest('[data-web-action]');
        if (webButton) {
            Promise.resolve(runWebAction(webButton.dataset.webAction))
                .catch(error => log.error('[VectFox-StoryArc] A story web action failed:', error));
        }
    });
    elementOf(STORY_ARC_ELEMENT_ID.webQuery).addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        findLinks().catch(error => log.error('[VectFox-StoryArc] A story web search failed:', error));
    });
    elementOf(ENTITY_KIND_SELECT_ID)?.addEventListener('change', (event) => {
        page.entityKind = event.target.value;
        page.entityPageIndex = 0;
        page.entityPageIndexBeforeSearch = 0;
        paintEntityTab();
    });
    // A search shows its first page, and clearing its word shows again the page the list was on when it was typed.
    elementOf(STORY_ARC_ELEMENT_ID.entitySearch).addEventListener('input', (event) => {
        const { view, viewBeforeSearch } = listViewAfterSearchWord({
            previousWord: page.entityWord, word: event.target.value,
            view: page.entityPageIndex, viewBeforeSearch: page.entityPageIndexBeforeSearch, startView: 0,
        });
        Object.assign(page, { entityWord: event.target.value, entityPageIndex: view, entityPageIndexBeforeSearch: viewBeforeSearch });
        paintEntityTab();
    });
}

/** Show the page: it reads this chat's events and draws its web. Runs when the rail shows it in the open panel. */
export function showStoryArcPage() {
    if (page.isOpen) return Promise.resolve();
    page.isOpen = true;
    page.isWebFloating ??= !matchMedia('(prefers-reduced-motion: reduce)').matches;
    return readAndPaintPage();
}

/** Stop the page's web while it is hidden: another page shows, or the panel closes. */
export function hideStoryArcPage() {
    page.isOpen = false;
    closeWeb();
}
