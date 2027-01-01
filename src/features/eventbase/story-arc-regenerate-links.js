/**
 * ============================================================================
 * STORY ARC REGENERATE LINKS
 * ============================================================================
 * The StoryArc page's Regenerate links button: it says what a link pass and a name check
 * would send and cost, and runs the one the user picks (story-arc-links.js and
 * story-arc-name-check.js). Nothing goes to a model before the user picks.
 * ============================================================================
 */

import { showNoCollectionInUse } from './eventbase-chat-collections.js';
import { linkParallelCallsOf } from './story-arc-links-core.js';
import { describeStoryLinkPass, runStoryLinkPass } from './story-arc-links.js';
import { runNameCheck } from './story-arc-name-check.js';
import { linkPassQuestionOf } from './story-arc-page-markup.js';
import { showSortedNames } from './story-arc-page.js';

/**
 * Ask which links or names to regenerate in the chat's collection in use, and do it. The page shows the names as sorted
 * before any event is linked.
 *
 * @param {object} settings
 * @param {string} eventsAtOnce - As the page's Events at once holds it: how many calls run at once
 * @returns {Promise<void>}
 */
export async function regenerateStoryLinks(settings, eventsAtOnce) {
    const parallelCalls = linkParallelCallsOf(eventsAtOnce);
    const pass = await describeStoryLinkPass(settings, parallelCalls);
    if (pass.noneInUse) {
        showNoCollectionInUse(pass.noneInUse, 'Regenerate links sent nothing');
        return;
    }
    if (pass.problem) {
        toastr.warning(pass.problem, 'VectFox StoryArc');
        return;
    }
    const { collectionId } = pass;
    const { lines, choices } = linkPassQuestionOf(pass);
    const { choicePopup } = await import('../../sillytavern/popup.js');
    const choice = await choicePopup(lines, { choices });
    if (!choice) return;
    if (choice === 'names' || choice === 'names-again') {
        await runNameCheck({ collectionId, settings, parallelCalls, isAgain: choice === 'names-again' });
        showSortedNames();
        return;
    }
    await runStoryLinkPass({ collectionId, settings, shouldRelinkDecided: choice === 'all', parallelCalls, onNamesSorted: showSortedNames });
}
