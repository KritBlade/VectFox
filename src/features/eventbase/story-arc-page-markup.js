/**
 * ============================================================================
 * STORY ARC PAGE, STATIC MARKUP
 * ============================================================================
 * VectFox's first page on the GUI-DNA (mvu-helper/devdoc/gui-dna.md), one page on
 * the settings panel's rail. Every control the page's handlers look for is found by
 * its id or a data-* hook. Pure: builds a string.
 * ============================================================================
 */

import { button, detail, fieldLabel, grid, hint, iconButton, resultList, selectOption, select, field, subTabs } from '../../shared/gui-dna/gui-dna-core.js';
import { cardHeader, pageHeader, sliderNumber, switchRow } from '../../shared/gui-dna/panel-page-genes.js';
import { counted } from '../../shared/counted.js';
import { LINK_PARALLEL_CALLS_DEFAULT, LINK_PARALLEL_CALLS_MAX, STORY_LINK_STATE, USABLE_DECIDED_SHARE, describeStoryLinkCoverage, storyLinkState } from './story-arc-links-core.js';
import { chatProviderOptions, connectionProfileRows, testConnectionButton } from '../../shared/connection-profile-rows-markup.js';
import { STORY_ARC_MAX_TOKENS_MAX, STORY_ARC_MAX_TOKENS_MIN } from '../../shared/constants.js';
import { ALL_ENTITY_CATEGORIES, ENTITY_CATEGORIES } from './story-arc-entity-core.js';

/** The rail finds each page as VectFox_panel_<name> (settings-panel/panel-shell-markup.js). */
export const STORY_ARC_PAGE_ID = 'VectFox_panel_storyarc';

export const STORY_ARC_ELEMENT_ID = Object.freeze({
    webStatus: 'VectFox_story_arc_web_status',
    webCanvas: 'VectFox_story_arc_web',
    webQuery: 'VectFox_story_arc_web_query',
    webSelected: 'VectFox_story_arc_web_selected',
    webProblem: 'VectFox_story_arc_web_problem',
    entityProblem: 'VectFox_story_arc_entity_problem',
    entityCategory: 'VectFox_story_arc_entity_category',
    entitySearch: 'VectFox_story_arc_entity_search',
    entityList: 'VectFox_story_arc_entity_list',
    entityPager: 'VectFox_story_arc_entity_pager',
    entityHiddenToggle: 'VectFox_story_arc_entity_hidden_toggle',
});

const CHAT_CHIP = '<span class="vfx-chip"><i class="fa-solid fa-comments"></i><span>This chat</span></span>';

/** The page's Sub-tabs gene, by its id. */
const STORY_ARC_TABS_ID = 'VectFox_story_arc_tabs';

function legendLinkType(text, typeClass) {
    return `<span class="vfx-story-web-key"><span class="vfx-story-web-line ${typeClass}"></span>${text}</span>`;
}

function storyWebCard() {
    const { webStatus, webCanvas, webQuery, webSelected, webProblem } = STORY_ARC_ELEMENT_ID;
    return `<section class="vfx-card">
        ${cardHeader({
            icon: 'fa-diagram-project',
            title: 'Story web',
            description: 'Every event and its links. Searching here calls no LLM.',
            actions: `${CHAT_CHIP}${iconButton({ icon: 'fa-rotate', title: 'Reload events', data: { 'web-action': 'reload' } })}`,
        })}
        <div class="vfx-card-body vfx-stack">
            <div class="vfx-control-row">
                <input type="text" id="${webQuery}" class="vfx-input vfx-story-web-query" placeholder="Ask about the story's past" title="Question to find links for">
                ${button({ text: 'Find links', icon: 'fa-magnifying-glass', kind: 'primary', data: { 'web-action': 'find' } })}
                ${button({ text: 'Show all', icon: 'fa-circle-nodes', data: { 'web-action': 'clear' } })}
                ${button({ text: 'Go back', icon: 'fa-arrow-left', data: { 'web-action': 'back' } })}
                ${button({ text: 'Pause', icon: 'fa-pause', data: { 'web-action': 'pause' } })}
            </div>
            <div id="${webProblem}"></div>
            <div id="${webCanvas}" class="vfx-story-web"></div>
            <div class="vfx-story-web-legend">
                <span class="vfx-story-web-key"><span>Few links</span><span class="vfx-story-web-heat"></span><span>Many</span></span>
                ${legendLinkType('Continues', 'is-continues')}
                ${legendLinkType('Caused by', 'is-caused-by')}
                ${legendLinkType('Reveals', 'is-reveals')}
                <span class="vfx-story-web-key"><span class="vfx-story-web-ring"></span>Closest hit</span>
            </div>
            <p id="${webStatus}" class="vfx-hint"></p>
            <div id="${webSelected}"></div>
        </div>
    </section>`;
}

function modeCard() {
    return `<section class="vfx-card">
        ${cardHeader({ icon: 'fa-link', title: 'StoryArc mode', description: 'The switch, and the links it follows.' })}
        <div class="vfx-card-body vfx-stack">
            ${switchRow({ id: 'VectFox_story_arc_mode_enabled', title: 'Enable StoryArc mode', description: 'Adds one small LLM call per message, on the link model. Needs Qdrant.' })}
            ${field([
                fieldLabel({ text: 'Events at once', forId: 'VectFox_story_arc_link_parallel_calls' }),
                sliderNumber({ id: 'VectFox_story_arc_link_parallel_calls', min: 1, max: LINK_PARALLEL_CALLS_MAX, step: 1, title: 'Events', value: LINK_PARALLEL_CALLS_DEFAULT }),
                hint({ text: 'How many events Regenerate links decides at once. More is faster but risks rate limits.' }),
            ])}
            <div class="vfx-control-row">
                <button type="button" id="VectFox_story_arc_regenerate_links" class="vfx-btn vfx-btn-primary"><i class="fa-solid fa-link"></i><span>Regenerate links</span></button>
            </div>
            <div id="VectFox_story_arc_link_status"></div>
            ${hint({ text: 'The Database Browser saves each chat\'s links to a file and puts them back.' })}
        </div>
    </section>`;
}

/** The colour of each STORY_LINK_STATE, on the links line and the pill: green, yellow, red. */
const LINK_STATE_STATUS = Object.freeze({
    [STORY_LINK_STATE.LINKED]: 'success',
    [STORY_LINK_STATE.PARTLY_LINKED]: 'warning',
    [STORY_LINK_STATE.UNLINKED]: 'danger',
});

/**
 * Why StoryArc does or does not walk a collection's links, once some events are decided: it walks them from
 * USABLE_DECIDED_SHARE decided with one link or more; at that share with none, no event builds on an earlier one.
 * @param {{linkedCount: number, isMostlyDecided: boolean, hasUsableLinks: boolean}} coverage
 * @returns {string}
 */
function linkUseText({ linkedCount, isMostlyDecided, hasUsableLinks }) {
    if (hasUsableLinks) return 'StoryArc follows threads through these links.';
    if (isMostlyDecided && linkedCount === 0) return 'No event links to an earlier one yet, so StoryArc searches without links.';
    return `StoryArc searches without links until ${Math.round(USABLE_DECIDED_SHARE * 100)}% of events are decided.`;
}

/**
 * The links line under Regenerate links: how far the collection in use is linked, in the words of its Database Browser
 * row (describeStoryLinkCoverage), coloured by storyLinkState, green with every event decided, yellow with some, red
 * with none, and what Regenerate links does about it; or, with no collection to read, why (readStoryLinkCoverage's
 * problem), uncoloured.
 * @param {{problem?: string, collectionName?: string, totalCount?: number, decidedCount?: number, linkedCount?: number,
 *   isMostlyDecided?: boolean, hasUsableLinks?: boolean}} coverage - readStoryLinkCoverage's answer
 * @returns {string}
 */
export function storyLinkStatusMarkup(coverage) {
    if (coverage.problem) return resultList({ lines: [{ name: coverage.problem }] });
    const state = storyLinkState(coverage);
    const counts = `"${coverage.collectionName}": ${describeStoryLinkCoverage(coverage)}.`;
    let next;
    if (state === STORY_LINK_STATE.UNLINKED) {
        next = 'StoryArc searches without links until Regenerate links links them, after showing the cost.';
    } else {
        next = linkUseText(coverage);
        if (state === STORY_LINK_STATE.PARTLY_LINKED) next += ' Regenerate links catches up the events not decided.';
    }
    return resultList({ lines: [{ status: LINK_STATE_STATUS[state], name: `${counts} ${next}` }] });
}

/**
 * The StoryArc page's links pill for a collection with events: its decided events, coloured as the links line is.
 * @param {{totalCount: number, decidedCount: number}} coverage
 * @returns {{status: string, text: string}} status: success, warning or danger, the pill's is- class
 */
export function storyLinkPill(coverage) {
    return { status: LINK_STATE_STATUS[storyLinkState(coverage)], text: `${coverage.decidedCount} of ${counted(coverage.totalCount, 'event')} decided` };
}

/** A token count as an estimate shows it: from 950 in thousands, as "27k", and below that to the hundred, as "300", a few as "100". */
export const tokenCountText = count => (count >= 950 ? `${Math.round(count / 1000)}k` : String(Math.max(1, Math.round(count / 100)) * 100));

/** A cost to the cent, and one that rounds to none as under a cent. */
function priceText(costUsd) {
    if (costUsd === null) return 'price unknown';
    return costUsd < 0.005 ? 'under $0.01' : `about $${costUsd.toFixed(2)}`;
}

/** What a job on the link model would likely cost, after what it asks about. */
function estimateText(asked, { inputTokens, outputTokens, minutes, costUsd }) {
    return `${asked}: ${priceText(costUsd)}, about ${counted(minutes, 'minute')}, `
        + `about ${tokenCountText(inputTokens)} input and ${tokenCountText(outputTokens)} output tokens`;
}

/**
 * One line of what a link pass would likely cost.
 * @param {{eventCount: number, inputTokens: number, outputTokens: number, minutes: number, costUsd: number|null}} estimate
 *   - estimateStoryLinkPass's answer
 * @returns {string}
 */
export const linkEstimateText = estimate => estimateText(counted(estimate.eventCount, 'event'), estimate);

/** The names' choice of Regenerate links, by whether they have their answers already: what its button says, and what runs. */
const NAME_CHOICE = Object.freeze({
    first: Object.freeze({ text: 'Sort names only', value: 'names' }),
    again: Object.freeze({ text: 'Sort names again', value: 'names-again' }),
});

/**
 * Regenerate links' choices. Links go by how far the collection is linked: Link with none decided, Catch up for the
 * events not decided beside Relink all with some, Relink all with every one. Names go after them, but for names waiting
 * in a collection with every event decided, where the small job is offered before the large one.
 */
function linkPassChoices({ coverage, undecidedEstimate, allEstimate, nameCheck }) {
    const undecidedCount = undecidedEstimate.eventCount;
    const isSomeDecided = coverage.decidedCount > 0;
    const linkChoices = [
        ...(undecidedCount > 0 ? [{ text: `${isSomeDecided ? 'Catch up' : 'Link'} ${counted(undecidedCount, 'event')}`, value: 'undecided' }] : []),
        ...(isSomeDecided || undecidedCount === 0 ? [{ text: `Relink all ${counted(allEstimate.eventCount, 'event')}`, value: 'all' }] : []),
    ];
    if (!nameCheck) return linkChoices;
    if (nameCheck.isAgain) return [...linkChoices, NAME_CHOICE.again];
    return undecidedCount > 0 ? [...linkChoices, NAME_CHOICE.first] : [NAME_CHOICE.first, ...linkChoices];
}

/**
 * What Regenerate links asks before it sends anything: the collection, what goes to which model, what each choice would
 * likely cost, and what it replaces.
 *
 * @param {object} pass - describeStoryLinkPass's answer
 * @returns {{lines: object[], choices: {text: string, value: 'undecided'|'all'|'names'|'names-again'}[]}} for
 *   choicePopup: 'undecided' links the events not decided and 'all' every one, both after the names with no answer yet
 *   are sorted; 'names' sorts those alone, and 'names-again' every name but those the user sorted
 */
export function linkPassQuestionOf(pass) {
    const { collectionName, coverage, allEstimate, undecidedEstimate, nameCheck, model } = pass;
    const nameCost = nameCheck ? estimateText(counted(nameCheck.estimate.nameCount, 'name'), nameCheck.estimate) : '';
    return {
        lines: [
            { icon: 'fa-diagram-project', text: 'Regenerate StoryArc links?' },
            { text: 'Collection:', name: collectionName },
            { parts: [{ text: "Each event's text goes to " }, { name: model }, { text: ' once, along with up to 13 earlier events.' }] },
            ...(undecidedEstimate.eventCount > 0 ? [{ text: 'Events with no decision yet:', name: linkEstimateText(undecidedEstimate) }] : []),
            ...(coverage.decidedCount > 0 ? [{ text: 'All events, replacing their links:', name: linkEstimateText(allEstimate) }] : []),
            ...(nameCheck ? [
                { text: nameCheck.isAgain ? 'Every name sorted again, replacing the answers it has but keeping yours:' : 'Names to sort first, whichever you press:', name: nameCost },
                { text: 'Sorting tells a name, like Rose, from a word anyone or any place can be called by, like Master or kitchen. Each name goes to the model once, with part of one event.' },
            ] : []),
            { text: 'Estimated from one chat on GPT-6 Luna, and a model that thinks more costs more. You can stop at any time, and what is finished is kept.' },
        ],
        choices: linkPassChoices(pass),
    };
}

function blockSizeCard() {
    const limits = 'min="0.4" max="1.0" step="0.05"';
    return `<section class="vfx-card">
        ${cardHeader({ icon: 'fa-sliders', title: 'Block size', description: 'How much of the story a question about the past reads.' })}
        <div class="vfx-card-body vfx-stack">
            ${field([
                fieldLabel({ text: 'Block size', forId: 'VectFox_story_arc_block_scale', hasHelp: true }),
                `<div class="vfx-slider">
                    <input type="range" class="vfx-range" data-vfx-slider-for="VectFox_story_arc_block_scale" ${limits} title="Block size">
                    <input type="number" id="VectFox_story_arc_block_scale" class="vfx-input" ${limits}>
                </div>`,
                hint({ text: 'Higher reads more of the story\'s past, at more tokens per question.' }),
                detail({ text: 'The cut reads chat windows and keeps lines, both growing with the square root of the story\'s events: at 1,800 events, 0.5 keeps 28 lines from 53 windows, 0.7 keeps 40 from 75 and 1.0 keeps 40 from 100. A short story keeps at least 10 lines from 40 windows. More windows also cost the cut more.' }),
            ])}
        </div>
    </section>`;
}

function maxTokensCard() {
    return `<section class="vfx-card">
        ${cardHeader({ icon: 'fa-coins', title: 'Max tokens', description: 'The most each call on the link model may write, its thinking included.' })}
        <div class="vfx-card-body vfx-stack">
            ${field([
                fieldLabel({ text: 'Max tokens', forId: 'VectFox_story_arc_max_tokens', hasHelp: true }),
                sliderNumber({ id: 'VectFox_story_arc_max_tokens', min: STORY_ARC_MAX_TOKENS_MIN, max: STORY_ARC_MAX_TOKENS_MAX, step: 500, title: 'Tokens' }),
                hint({ text: 'Raise it when a thinking model runs out of tokens before its answer.' }),
                detail({ text: 'Links, the router, the thread pick and the block cut each get this many tokens, thinking included. A reply that runs out is cut at the token limit and gives no answer, which the console logs. A model bills only the tokens it writes, so a higher limit costs nothing by itself. A link call still stops after 180 seconds, and a server may reject a limit above what its model can write.' }),
            ])}
        </div>
    </section>`;
}

function connectionCard() {
    const provider = select({
        id: 'VectFox_story_arc_link_provider',
        title: 'Link provider',
        options: chatProviderOptions(),
    });
    const model = '<input type="text" id="VectFox_story_arc_link_model" class="vfx-input" placeholder="openai/gpt-6-luna">';
    return `<section class="vfx-card">
        ${cardHeader({ icon: 'fa-plug', title: 'API connection', description: 'The model that writes links, routes each message, picks threads and cuts blocks.' })}
        <div class="vfx-card-body">
            ${grid([
                field([fieldLabel({ text: 'Link provider', forId: 'VectFox_story_arc_link_provider' }), provider]),
                field([fieldLabel({ text: 'Link model', forId: 'VectFox_story_arc_link_model' }), model, hint({ text: 'Use a model that thinks: a cheap one links too loosely to help.' })]),
                connectionProfileRows('VectFox_story_arc_link', { hintText: 'Use a profile whose model thinks. Its model, URL and key are used.' }),
                testConnectionButton('VectFox_story_arc_link', { hintText: 'Sends one short fixed message, never your chat, and shows the reply.' }),
            ])}
        </div>
    </section>`;
}

/** The choice of which category's names the list shows, opening on all of them. */
function entityCategorySelect() {
    return select({
        id: STORY_ARC_ELEMENT_ID.entityCategory,
        title: 'Category',
        options: [
            selectOption({ value: ALL_ENTITY_CATEGORIES, text: 'All', isSelected: true }),
            ...Object.entries(ENTITY_CATEGORIES).map(([category, { name }]) => selectOption({ value: category, text: name })),
        ],
    });
}

function entityCard() {
    const { entityProblem, entitySearch, entityList, entityPager, entityHiddenToggle } = STORY_ARC_ELEMENT_ID;
    return `<section class="vfx-card">
        ${cardHeader({
            icon: 'fa-users',
            title: 'Entities',
            description: 'Merge the names of one person, location or concept, or hide one. Nothing stored changes.',
            actions: CHAT_CHIP,
        })}
        <div class="vfx-card-body vfx-stack">
            <div class="vfx-control-row">
                ${entityCategorySelect()}
                <input type="text" id="${entitySearch}" class="vfx-input" placeholder="Search names" title="Search names">
                <span id="${entityHiddenToggle}" class="vfx-story-arc-hidden-toggle"></span>
            </div>
            <div id="${entityProblem}"></div>
            <div id="${entityList}" class="vfx-list"></div>
            <div id="${entityPager}"></div>
        </div>
    </section>`;
}

/**
 * The page, hidden until the rail shows it.
 *
 * @param {{notice?: string}} [options] - notice: the panel's notice that VectFox is off, as markup, shown under the header
 * @returns {string}
 */
export function storyArcPageMarkup({ notice = '' } = {}) {
    return `<div id="${STORY_ARC_PAGE_ID}" class="vfx-page" style="display:none;">
        ${pageHeader({
            icon: 'fa-timeline',
            eyebrow: 'Retrieval / StoryArc',
            title: 'StoryArc',
            subtitle: 'Follows story threads for questions about the past.',
            status: '<span class="vfx-chip"><i class="fa-solid fa-globe"></i><span>Global</span></span>'
                + '<span id="VectFox_story_arc_link_pill" class="vfx-pill is-accent" style="display:none;"></span>',
        })}
        ${notice}
        ${subTabs({
            id: STORY_ARC_TABS_ID,
            tabs: [
                { tab: 'main', icon: 'fa-sliders', text: 'Main', body: modeCard() + blockSizeCard() + maxTokensCard() + connectionCard() },
                { tab: 'linkgraph', icon: 'fa-diagram-project', text: 'LinkGraph', body: storyWebCard() },
                { tab: 'entity', icon: 'fa-users', text: 'Entity', body: entityCard() },
            ],
        })}
    </div>`;
}
