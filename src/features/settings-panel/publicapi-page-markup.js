/**
 * ============================================================================
 * PUBLICAPI PAGE, STATIC MARKUP
 * ============================================================================
 * The settings panel's PublicAPI page on GUI-DNA, in the Development group: a
 * note that the developer guide names settings only the Advanced view shows; the
 * switch that puts VectFox's mark on the signal of each request its LLM calls
 * send, for a usage tracker that reads it (Doc/developers/public-api.md, VectFox's own LLM
 * calls), which the public API writes while it is on (public-api.js); and the
 * card of other extensions' writes (§2.2 and §2.3 of InternalProject/Vectfox/
 * plans/executed/public-api-writes.md): Suppress all warnings, then each
 * extension that asked this page load, with a switch for each kind of change it
 * asked for, which publicapi-writes-card.js draws and wires, and the question
 * Suppress all warnings asks before it goes on. The page's controls keep the
 * ids settings-panel.js and that card find them by. Pure: builds strings.
 * ============================================================================
 */

import { emptyState, grid, groupTitle, hint, notice, recordCard } from '../../shared/gui-dna/gui-dna-core.js';
import { cardHeader, switchRow } from '../../shared/gui-dna/panel-page-genes.js';

/** The ids publicapi-writes-card.js finds the writes card's parts by. */
export const PUBLIC_API_ELEMENT_ID = Object.freeze({
    suppressed: 'VectFox_public_api_write_questions_suppressed',
    answers: 'VectFox_public_api_write_answers',
});

/** The data hooks on each switch of the list: the extension it answers, by its writes' `owner`, and the group. */
export const WRITE_ANSWER_DATA = Object.freeze({ owner: 'write-answer-owner', group: 'write-answer-group' });

function requestMarkCard() {
    return `<section class="vfx-card">
        ${cardHeader({ icon: 'fa-stamp', title: 'Request mark', description: 'Off by default. Turn it on when an extension you use asks for it.' })}
        <div class="vfx-card-body vfx-grid">
            ${switchRow({ id: 'VectFox_own_request_mark_enabled', title: 'Mark VectFox\'s LLM requests', description: 'Lets a usage tracker tell VectFox\'s calls from the story reply. Nothing sent changes.', isSpan: true })}
        </div>
    </section>`;
}

function writesCard() {
    return `<section class="vfx-card">
        ${cardHeader({ icon: 'fa-user-shield', title: 'Other extensions\' writes', description: 'Your answers to extensions that change VectFox\'s data. A reload forgets them.' })}
        <div class="vfx-card-body vfx-grid">
            ${switchRow({ id: PUBLIC_API_ELEMENT_ID.suppressed, title: 'Suppress all warnings', description: 'Other extensions\' writes go through with no question, deletes included.', isSpan: true })}
            <div id="${PUBLIC_API_ELEMENT_ID.answers}" class="vfx-span"></div>
        </div>
    </section>`;
}

/** What a group's switch covers, as its question says it, as a line of its own. */
const coveredBy = changes => `${changes.charAt(0).toUpperCase()}${changes.slice(1)}.`;

/**
 * The writes card's list: each extension that asked this page load, by the name its writes give, with a switch for
 * each group it was answered for, on after Allow and off after Deny; a switch whose question waits is drawn on and
 * held still until it is answered. An empty state while none asked.
 *
 * @param {Array<{owner: string, groups: Array<{id: string, label: string, changes: string, isAllowed: boolean}>}>} answers -
 *   The page load's answers (listWriteAnswers)
 * @param {(owner: string, groupId: string) => boolean} isWaiting - Whether a switch's question waits now
 * @returns {string}
 */
export function writeAnswersMarkup(answers, isWaiting) {
    if (!answers.length) return emptyState({ icon: 'fa-plug', text: 'No extension has asked to change VectFox\'s data since SillyTavern loaded.' });
    const owners = answers.map(({ owner, groups }) => recordCard({
        icon: 'fa-puzzle-piece',
        name: owner,
        body: grid(groups.map((group) => {
            const isGroupWaiting = isWaiting(owner, group.id);
            return switchRow({
                title: group.label,
                description: coveredBy(group.changes),
                isChecked: group.isAllowed || isGroupWaiting,
                isDisabled: isGroupWaiting,
                data: { [WRITE_ANSWER_DATA.owner]: owner, [WRITE_ANSWER_DATA.group]: group.id },
            });
        })),
    }));
    return groupTitle({ icon: 'fa-list-check', text: 'Asked since SillyTavern loaded' })
        + hint({ text: 'On after Allow, off after Deny. Turn one off to deny it at once, or on to be asked again.' })
        + owners.join('');
}

/**
 * The question before Suppress all warnings goes on (§2.3), as it lets every extension change and delete VectFox's data
 * with no question. It opens on Cancel. Turning it off asks nothing.
 *
 * @returns {{lines: object[], okButton: string, cancelButton: string, isDestructive: boolean}}
 */
export function suppressAllWarningsQuestion() {
    return {
        lines: [
            { icon: 'fa-triangle-exclamation', text: 'Suppress all warnings?' },
            { text: "Every extension can then change and delete VectFox's data with no question, until you turn this off." },
        ],
        okButton: 'Turn on',
        cancelButton: 'Cancel',
        isDestructive: true,
    };
}

/** The note above the cards: the developer guide names settings that only the Advanced view shows. */
function advancedViewNotice() {
    return notice({ status: 'info', icon: 'fa-sliders', text: 'Building on VectFox\'s public API? Pick the Advanced view: some settings its developer guide names show only there.' });
}

/**
 * The page's content under its header.
 *
 * @returns {string}
 */
export function publicApiPageMarkup() {
    return advancedViewNotice() + requestMarkCard() + writesCard();
}
