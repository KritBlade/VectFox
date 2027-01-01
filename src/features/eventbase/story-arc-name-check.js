/**
 * ============================================================================
 * STORY ARC NAME CHECK
 * ============================================================================
 * Asks the link model which names of a chat's events are everyday words, and saves the
 * answers with the collection, so each name is asked about once. It runs in Regenerate
 * links, before any event is linked, or alone, and on the new names of an ingestion run's
 * events in a collection that has had one. A name with no answer reads as a name, so a
 * call that fails changes nothing, and the next check asks about its names again.
 * What is asked, and how an answer is read, is in story-arc-name-check-core.js.
 * ============================================================================
 */

import { log } from '../../sillytavern/log.js';
import { buildRegistryKey } from '../../shared/collection-ids.js';
import { progressTracker } from '../../shared/progress-tracker.js';
import { resolveStoryArcMaxTokens } from '../../shared/retrieval-budget.js';
import { startTimedRun } from '../../shared/timed-run.js';
import { linkModelAtLowEffort, resolveStoryLinkLlmConfig } from './agentic-retrieval.js';
import { hasCheckedNames, readEntityNameRules, readWordKindsByUser, saveCheckedWordKinds } from './story-arc-entities.js';
import { WORD_KINDS } from './story-arc-entity-core.js';
import { askLinkModel, showJobEnd, startRunWithin, tryTwice, workThroughItems } from './story-arc-jobs.js';
import { describeNameCheck, estimateNameCheck, nameCheckMessages, namesToCheck, newNamesToCheck, readNameCheck, splitIntoCalls } from './story-arc-name-check-core.js';
import { listStoryEvents } from './story-arc-retrieval.js';

/**
 * @typedef {object} NameCheckTally
 * @property {number} nameCount - The names asked about
 * @property {number} finishedCount - Those whose call has ended
 * @property {number} sortedCount - Those with an answer
 * @property {number} everydayWordCount - Those the answer calls an everyday word
 * @property {number} failedCount - Those whose call failed
 * @property {string[]} problems - For each call that failed, how many names it asked about, and why it failed
 * @property {string} stopReason - Why the check ended its run: an invalid model or a run of failures, else ''
 * @property {boolean} isModelInvalid - The provider has no such model, so nothing else can ask it either
 */

/**
 * The names a check of a whole collection asks about: those with no answer yet, or every name again but those the user
 * sorted.
 *
 * @param {string} collectionKey - Registry key
 * @param {object[]} storedEvents
 * @param {boolean} isAgain
 * @returns {import('./story-arc-name-check-core.js').NameToCheck[]}
 */
function _namesOfCollection(collectionKey, storedEvents, isAgain) {
    const nameRules = readEntityNameRules([collectionKey]);
    return namesToCheck(storedEvents, isAgain ? { ...nameRules, wordKinds: readWordKindsByUser(collectionKey) } : nameRules);
}

/**
 * Ask about names, a call for so many of them and several calls at once, each call's answers saved as it ends. A failed
 * call is tried once more, and then leaves its names as they were; an invalid model, which is reported, or a run of
 * failures ends the run.
 *
 * @param {object} params
 * @param {string} params.collectionKey - Registry key
 * @param {import('./story-arc-name-check-core.js').NameToCheck[]} params.names
 * @param {object} params.llmConnection - From resolveStoryLinkLlmConfig
 * @param {object} params.settings
 * @param {number} params.parallelCalls
 * @param {import('../../shared/timed-run.js').TimedRun} params.run - The job's run, with no time limit
 * @param {(problem: string, err: Error) => void} params.onCallFailed - The problem as the tally holds it
 * @param {(tally: NameCheckTally) => void} [params.onCallFinished]
 * @returns {Promise<NameCheckTally>}
 */
async function _checkNames({ collectionKey, names, llmConnection, settings, parallelCalls, run, onCallFailed, onCallFinished = () => {} }) {
    const tally = { nameCount: names.length, finishedCount: 0, sortedCount: 0, everydayWordCount: 0, failedCount: 0, problems: [], stopReason: '', isModelInvalid: false };
    const sortNames = async (asked) => {
        const wordKinds = await tryTwice(async () => readNameCheck(await askLinkModel({
            ...nameCheckMessages(asked),
            contextLabel: 'StoryArc name check',
            llmConnection: linkModelAtLowEffort(llmConnection),
            settings,
            signal: run.signal,
        }), asked), `The check of ${asked.length} names`);
        saveCheckedWordKinds(collectionKey, wordKinds);
        const answers = Object.values(wordKinds);
        tally.finishedCount += asked.length;
        tally.sortedCount += answers.length;
        tally.everydayWordCount += answers.filter(wordKind => wordKind === WORD_KINDS.everydayWord).length;
    };
    const { stopReason, isModelInvalid } = await workThroughItems({
        items: splitIntoCalls(names, resolveStoryArcMaxTokens(settings)),
        itemsName: 'name checks',
        itemsAtOnce: parallelCalls,
        run,
        work: sortNames,
        onItemFailed: (asked, err) => {
            tally.finishedCount += asked.length;
            tally.failedCount += asked.length;
            tally.problems.push(`${asked.length} names not sorted: ${err?.message || err}`);
            onCallFailed(tally.problems.at(-1), err);
        },
        onItemFinished: () => onCallFinished(tally),
    });
    Object.assign(tally, { stopReason, isModelInvalid });
    if (names.length) log.lifecycle(`[VectFox-StoryArc] Name check on ${collectionKey}: ${describeNameCheck(tally)}${stopReason ? `. Stopped: ${stopReason}` : ''}`);
    return tally;
}

/** _checkNames on the progress panel, which shows the names done and whose Stop calls `onStop`; the caller gives the verdict. */
function _checkNamesOnPanel({ names, onStop, ...check }) {
    progressTracker.show('Sorting names', names.length, 'Names', { unitLabel: 'Names' });
    progressTracker.setCancelHandler(onStop);
    return _checkNames({
        ...check,
        names,
        onCallFailed: problem => progressTracker.addError(problem),
        onCallFinished: (tally) => {
            // Status goes last, since the count before it replaces it.
            progressTracker.updateEmbeddingProgress(tally.finishedCount, tally.nameCount);
            progressTracker.updateProgress(tally.finishedCount, describeNameCheck(tally));
        },
    });
}

/**
 * What a check of a whole collection would ask about and likely cost, for Regenerate links to show first.
 *
 * @param {object} params
 * @param {string} params.collectionKey - Registry key
 * @param {object[]} params.storedEvents
 * @param {{input: number, output: number}|null} params.pricePerToken - Null when the price is unknown
 * @param {object} params.settings
 * @param {number} params.parallelCalls
 * @returns {{isAgain: boolean, estimate: ReturnType<typeof estimateNameCheck>}|null} the names with no answer yet, or
 *   with every name answered, each of them again but those the user sorted (isAgain); null with none to ask about
 */
export function planNameCheck({ collectionKey, storedEvents, pricePerToken, settings, parallelCalls }) {
    const unsortedCount = _namesOfCollection(collectionKey, storedEvents, false).length;
    const nameCount = unsortedCount || _namesOfCollection(collectionKey, storedEvents, true).length;
    if (!nameCount) return null;
    return {
        isAgain: !unsortedCount,
        estimate: estimateNameCheck(nameCount, pricePerToken, { maxTokens: resolveStoryArcMaxTokens(settings), parallelCalls }),
    };
}

/**
 * Sort the names of a collection that have no answer yet, as the first step of its link pass, on the progress panel. A
 * run of failures ends this step alone, as a model that cannot sort names may link well. An invalid model, which can do
 * neither, ends the pass.
 *
 * @param {object} params
 * @param {string} params.collectionId
 * @param {object[]} params.storedEvents
 * @param {object} params.llmConnection - From resolveStoryLinkLlmConfig
 * @param {object} params.settings
 * @param {number} params.parallelCalls
 * @param {import('../../shared/timed-run.js').TimedRun} params.run - The link pass's
 * @returns {Promise<NameCheckTally|null>} null with no name to ask about, which shows nothing
 */
export async function checkNamesBeforeLinks({ collectionId, storedEvents, run, ...check }) {
    const collectionKey = buildRegistryKey(collectionId, check.settings);
    const names = _namesOfCollection(collectionKey, storedEvents, false);
    if (!names.length) return null;
    const tally = await _checkNamesOnPanel({ ...check, collectionKey, names, run: startRunWithin(run.signal, 'StoryArc name check'), onStop: run.end });
    if (tally.isModelInvalid) run.end();
    return tally;
}

/**
 * Sort a collection's names and link nothing, from the StoryArc tab. Shows progress and a Stop button.
 *
 * @param {object} params
 * @param {string} params.collectionId - The collection whose cost was shown
 * @param {object} params.settings
 * @param {number} params.parallelCalls - From the tab's Events at once
 * @param {boolean} params.isAgain - Ask about every name again but those the user sorted, in place of those with no answer yet
 * @returns {Promise<NameCheckTally>}
 */
export async function runNameCheck({ collectionId, settings, parallelCalls, isAgain }) {
    const llmConnection = resolveStoryLinkLlmConfig(settings);
    if (!llmConnection.ok) throw new Error(llmConnection.problem ?? `StoryArc link model is not ready: ${llmConnection.reason}`);

    const run = startTimedRun({ name: 'StoryArc name check', timeLimitMs: null });
    progressTracker.show('Sorting names', 0, 'Names', { unitLabel: 'Names' });
    progressTracker.setCancelHandler(run.end);
    progressTracker.updateProgress(0, 'Reading stored events...');
    try {
        const storedEvents = await listStoryEvents(collectionId, settings);
        if (!storedEvents) throw new Error('Could not read this chat\'s events. See the console.');
        const collectionKey = buildRegistryKey(collectionId, settings);
        const names = _namesOfCollection(collectionKey, storedEvents, isAgain);
        const tally = await _checkNamesOnPanel({ collectionKey, names, llmConnection, settings, parallelCalls, run, onStop: run.end });
        const hintForTheRest = isAgain ? 'The rest keep the answer they had.' : 'Press the button again to sort the rest.';
        showJobEnd({
            outcome: describeNameCheck(tally) || 'Every name was sorted already',
            stopReason: tally.stopReason,
            isStopped: !run.isCurrent(),
            isWorkLeft: tally.sortedCount < tally.nameCount,
            hintWhenStopped: hintForTheRest,
            hintWhenFailed: hintForTheRest,
        });
        return tally;
    } catch (err) {
        progressTracker.addError(err?.message || String(err));
        progressTracker.complete(false, 'Sorting names failed');
        throw err;
    } finally {
        progressTracker.clearCancelHandler();
    }
}

/**
 * Sort the names that new events brought, in the background, in a collection that has had a check: any other waits for
 * Regenerate links, which shows the cost first. Names left without an answer wait for it too.
 *
 * @param {object} params
 * @param {string} params.collectionId
 * @param {object[]} params.newEvents
 * @param {object[]} params.storedEvents - Every event of the collection, the new ones included
 * @param {object} params.llmConnection - From resolveStoryLinkLlmConfig
 * @param {object} params.settings
 * @param {import('../../shared/timed-run.js').TimedRun} params.run - The run that links the new events: once it has ended, nothing is asked
 * @returns {Promise<void>}
 */
export async function checkNewNames({ collectionId, newEvents, storedEvents, llmConnection, settings, run }) {
    const collectionKey = buildRegistryKey(collectionId, settings);
    if (!run.isCurrent() || !hasCheckedNames(collectionKey)) return;
    await _checkNames({
        collectionKey,
        names: newNamesToCheck(newEvents, storedEvents, readEntityNameRules([collectionKey])),
        llmConnection,
        settings,
        parallelCalls: 1,
        run,
        onCallFailed: (problem, err) => log.warn(`[VectFox-StoryArc] After a sync, ${problem}. Regenerate links asks about them again.`, err),
    });
}
