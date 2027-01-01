/**
 * ============================================================================
 * STORY ARC PAGE
 * ============================================================================
 * Runs the StoryArc page on the settings panel's rail, and its three tabs: Main, with
 * the mode and its settings, LinkGraph, with the story web, and Entity, with the story's
 * names by category, which it merges, hides, puts in another category and tells from
 * everyday words. The tabs are GUI-DNA's Sub-tabs gene, which the panel's gene behaviours
 * switch; the page hears each switch. The page reads the chat's events each time it shows,
 * and again when asked. The web is drawn when the LinkGraph tab shows, and stops while that
 * tab or the page is hidden.
 * ============================================================================
 */

import { log } from '../../sillytavern/log.js';
import { notice } from '../../shared/gui-dna/gui-dna-core.js';
import { listViewAfterSearchWord } from '../../shared/list-view-on-search.js';
import { announceEntityNameSplit, announceEntityNamesMerged } from './eventbase-announcements.js';
import {
    hasCheckedNames, readEntityNameRules, readHiddenEntityNames, saveEntityCategories, saveEntityMerges, saveHiddenEntityNames, saveWordKindByUser,
} from './story-arc-entities.js';
import {
    ALL_ENTITY_CATEGORIES, WORD_KINDS, buildEntityNameWriter, entityNamesLeftAlone, eventsBeforeCategory, filterEntities, isHiddenEntityName, listEntities,
    mergeEntityNames, separateEntityRows, showEntityNameAgain, splitEntityName, withEntityCategory, withKeptEntityNames, wordsByKind,
} from './story-arc-entity-core.js';
import { ENTITY_CHOSEN_CATEGORY_ID, ENTITY_LIST, ENTITY_MERGE_TARGET_ID, entityListButtons, entityListMarkup } from './story-arc-entity-ui.js';
import { readChatStoryEvents } from './story-arc-links.js';
import { STORY_ARC_ELEMENT_ID, STORY_ARC_PAGE_ID } from './story-arc-page-markup.js';
import { findStoryWebEvents } from './story-arc-retrieval.js';
import { drawStoryWeb } from './story-arc-web.js';
import { buildStoryWeb, linksOfNode, selectedEventMarkup } from './story-arc-web-core.js';

const TOAST_TITLE = 'VectFox StoryArc';
/** The tab the story web is on. */
const WEB_TAB = 'linkgraph';
/** How names read while the page has no events. */
const NO_NAME_RULES = Object.freeze({ merges: {}, categories: {}, wordKinds: {} });

const page = {
    isOpen: false,
    settings: null,
    collectionKey: '',
    collectionName: '',
    events: [],
    nameRules: NO_NAME_RULES,
    hiddenNames: [],
    web: null,
    webData: null,
    isWebDue: false, // the events are read and no web is drawn for them yet
    webViewStatus: '',
    isWebFloating: null,
    openTab: 'main',
    entityCategory: ALL_ENTITY_CATEGORIES,
    entityList: ENTITY_LIST.names, // the list shown
    listedEntities: null, // the rows of the category shown, and what they were listed from (entitiesShown)
    entityWord: '',
    entityPageIndex: 0,
    entityPageIndexBeforeSearch: 0, // the page the list was on when a search word was typed, shown again once it is cleared (list-view-on-search.js)
    openPanel: null, // {panel, name}: the panel open under a row, by the action that opens it, and the row's name
};

const elementOf = id => document.getElementById(id);

/** Events as the page shows them, with kept names. */
const readableEvents = () => withKeptEntityNames(page.events, buildEntityNameWriter(page.nameRules, page.events));

function showProblem(id, problem) {
    elementOf(id).innerHTML = problem ? notice({ status: 'warning', name: problem }) : '';
}

// ---------------------------------------------------------------------------- Entity tab

/**
 * The entities of the category shown. They are listed again only when the events, the name rules or the category changed:
 * a long chat's take a moment, and every key of a search paints the tab.
 */
function entitiesShown() {
    const { events, nameRules, entityCategory, listedEntities } = page;
    const isListed = listedEntities?.events === events && listedEntities.nameRules === nameRules && listedEntities.entityCategory === entityCategory;
    if (!isListed) page.listedEntities = { events, nameRules, entityCategory, rows: listEntities(events, nameRules, entityCategory) };
    return page.listedEntities.rows;
}

function paintEntityTab() {
    const { shownRows, everydayWordRows, hiddenRows } = separateEntityRows(entitiesShown(), page.hiddenNames);
    const rowsByList = { [ENTITY_LIST.names]: shownRows, [ENTITY_LIST.everydayWords]: everydayWordRows, [ENTITY_LIST.hidden]: hiddenRows };
    // A list opened beside the names closes once this category has no row for it, as when its last name is shown again.
    if (!rowsByList[page.entityList].length) page.entityList = ENTITY_LIST.names;
    const { list, pagerMarkup, pageIndex } = entityListMarkup({
        rows: filterEntities(rowsByList[page.entityList], page.entityWord),
        pageIndex: page.entityPageIndex,
        openPanel: page.openPanel,
        nameChoices: shownRows.map(row => row.name),
        themeEvents: eventsBeforeCategory(page.events, page.entityCategory),
        areNamesSorted: hasCheckedNames(page.collectionKey),
        listShown: page.entityList,
    });
    page.entityPageIndex = pageIndex;
    elementOf(STORY_ARC_ELEMENT_ID.entityList).innerHTML = list;
    elementOf(STORY_ARC_ELEMENT_ID.entityPager).innerHTML = pagerMarkup;
    elementOf(STORY_ARC_ELEMENT_ID.entityListButtons).innerHTML = entityListButtons({
        listShown: page.entityList,
        hasEverydayWords: everydayWordRows.length > 0,
        hasHiddenNames: hiddenRows.length > 0,
    });
}

/** Save which names the Entity tab hides. Nothing else on this page reads them, so nothing else repaints. */
function applyHiddenNames(hiddenNames) {
    page.hiddenNames = hiddenNames;
    saveHiddenEntityNames(page.collectionKey, hiddenNames);
}

/** Show another category, or another list of it (ENTITY_LIST), from the first page, with no panel open. */
function showEntities({ category = page.entityCategory, list = page.entityList }) {
    Object.assign(page, { entityCategory: category, entityList: list, entityPageIndex: 0, entityPageIndexBeforeSearch: 0, openPanel: null });
}

/** Write the events' lines on the web again, as names read now. */
function paintWebLines() {
    if (!page.web) return;
    const { nodes } = buildStoryWeb(readableEvents());
    page.web.setLines(new Map(nodes.map(node => [node.id, node.line])));
}

/** Show a saved change to how names read wherever names are shown, with the panel that made it closed. */
function showNameRules(nameRules) {
    page.nameRules = nameRules;
    page.openPanel = null;
    paintEntityTab();
    paintWebLines();
}

/**
 * Show how names read after a name check, when the page is open. A panel open under a row stays, with what is typed in
 * it, and the list changes once it closes.
 */
export function showSortedNames() {
    if (!page.isOpen || !page.collectionKey) return;
    page.nameRules = readEntityNameRules([page.collectionKey]);
    if (!page.openPanel) paintEntityTab();
    paintWebLines();
}

/**
 * Save which kind of word the user says a name is, and show it on that kind's list, also when it was hidden. The panel
 * open stays, so more words of a merged row can be switched there.
 */
function applyWordKind(word, wordKind) {
    saveWordKindByUser(page.collectionKey, word, wordKind);
    if (isHiddenEntityName(page.hiddenNames, word)) applyHiddenNames(showEntityNameAgain(page.hiddenNames, word));
    page.nameRules = readEntityNameRules([page.collectionKey]);
    paintEntityTab();
    paintWebLines();
}

function applyMerges(merges) {
    saveEntityMerges(page.collectionKey, merges);
    showNameRules({ ...page.nameRules, merges });
}

function applyCategories(categories) {
    saveEntityCategories(page.collectionKey, categories);
    showNameRules({ ...page.nameRules, categories });
}

async function confirmMerge(sourceName) {
    const targetName = elementOf(ENTITY_MERGE_TARGET_ID)?.value ?? '';
    const { isMerged, merges, reason, keptName, mergedWords } = mergeEntityNames(page.nameRules.merges, sourceName, targetName);
    if (!isMerged) {
        toastr.warning(reason, TOAST_TITLE);
        return;
    }
    const { names, everydayWords } = wordsByKind(page.nameRules, mergedWords);
    const wordsOfEntity = [keptName, ...merges[keptName]];
    const longerWords = entityNamesLeftAlone({ ...page.nameRules, merges }, page.events)
        .filter(word => names.some(name => word.includes(name)) && !wordsOfEntity.includes(word));
    const { names: leftAlone } = wordsByKind(page.nameRules, longerWords);
    const { confirmPopup } = await import('../../sillytavern/popup.js');
    const isConfirmed = await confirmPopup([
        { text: 'Merge these names?' },
        { text: 'Kept:', name: keptName },
        ...(names.length ? [{ text: 'Reads as the kept name:', name: names.join(' · ') }] : []),
        ...(leftAlone.length ? [{ text: 'Stays its own entity, unless you merge it too:', name: leftAlone.join(' · ') }] : []),
        ...(everydayWords.length ? [
            { text: 'Everyday words:', name: everydayWords.join(' · ') },
            { text: "An everyday word's events count as the kept name's, and their text stays as written." },
        ] : []),
        { text: 'StoryArc then sees one entity. Stored events stay as they are, and Split undoes this.' },
    ], { okButton: 'Merge' });
    if (!isConfirmed) return;
    // A name typed as the one to keep may be hidden; merging into it shows it again, so the merged row stays in view.
    if (isHiddenEntityName(page.hiddenNames, keptName)) applyHiddenNames(showEntityNameAgain(page.hiddenNames, keptName));
    applyMerges(merges);
    const entityWords = wordsByKind(page.nameRules, merges[keptName]);
    announceEntityNamesMerged({ collectionKey: page.collectionKey, keptName, otherNames: entityWords.names, everydayWords: entityWords.everydayWords });
}

/** Open a row's panel in place of any other, or close it when it is the one open. */
function togglePanel(panel, name) {
    const isOpen = page.openPanel?.panel === panel && page.openPanel.name === name;
    page.openPanel = isOpen ? null : { panel, name };
}

/**
 * Do what a button of the tab says.
 *
 * @param {{entityAction: string, name?: string, word?: string, list?: string}} data - The button's: name is its row's, or
 *   the word it calls a name or an everyday word, word the merged word it splits off, and list the one it opens
 */
async function runEntityAction({ entityAction: action, name, word, list }) {
    if (action === 'merge' || action === 'split' || action === 'category') {
        togglePanel(action, name);
    } else if (action === 'close-panel') {
        page.openPanel = null;
    } else if (action === 'hide') {
        if (!isHiddenEntityName(page.hiddenNames, name)) applyHiddenNames([...page.hiddenNames, name]);
    } else if (action === 'unhide') {
        applyHiddenNames(showEntityNameAgain(page.hiddenNames, name));
    } else if (action === 'show-list') {
        showEntities({ list });
    } else if (action === 'page-previous') {
        page.entityPageIndex = Math.max(page.entityPageIndex - 1, 0);
    } else if (action === 'page-next') {
        page.entityPageIndex += 1;
    } else if (action === 'merge-confirm') {
        await confirmMerge(name);
        return;
    } else if (action === 'split-confirm') {
        applyMerges(splitEntityName(page.nameRules.merges, name, word));
        announceEntityNameSplit({ collectionKey: page.collectionKey, keptName: name, splitName: word });
        return;
    } else if (action === 'mark-name' || action === 'mark-everyday-word') {
        applyWordKind(name, action === 'mark-name' ? WORD_KINDS.name : WORD_KINDS.everydayWord);
        return;
    } else if (action === 'category-confirm') {
        applyCategories(withEntityCategory(page.nameRules.categories, name, elementOf(ENTITY_CHOSEN_CATEGORY_ID).value));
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
        nameRules: page.nameRules,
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
        page.nameRules = NO_NAME_RULES;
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
    page.nameRules = readEntityNameRules([chat.registryKey]);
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
            runEntityAction(entityButton.dataset)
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
    elementOf(STORY_ARC_ELEMENT_ID.entityCategory).addEventListener('change', (event) => {
        showEntities({ category: event.target.value });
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

/**
 * Show the page: it reads this chat's events and draws its web, and its Entity tab opens on the names of every category.
 * Runs when the rail shows it in the open panel.
 */
export function showStoryArcPage() {
    if (page.isOpen) return Promise.resolve();
    page.isOpen = true;
    showEntities({ category: ALL_ENTITY_CATEGORIES, list: ENTITY_LIST.names });
    elementOf(STORY_ARC_ELEMENT_ID.entityCategory).value = ALL_ENTITY_CATEGORIES;
    page.isWebFloating ??= !matchMedia('(prefers-reduced-motion: reduce)').matches;
    return readAndPaintPage();
}

/** Stop the page's web while it is hidden: another page shows, or the panel closes. */
export function hideStoryArcPage() {
    page.isOpen = false;
    closeWeb();
}
