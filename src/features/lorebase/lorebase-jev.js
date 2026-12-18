/**
 * LoreBase's Fast and Cheap [Jev] choice, its connection (plan D16 and §5.6 of InternalProject/Vectfox/plans/
 * executed/lorebook-semantic-overhaul-passage-index.md): Jev runs on the SillyTavern profile chosen on its own row of the
 * WorldInfo page, an OpenRouter or Custom profile naming a decisions model: Jev, or Gemini Decision on a Custom profile
 * whose URL is on Google's API host. VectFox sends Similharity the profile's source, URL, model and key ID, never a key;
 * Similharity reads the key on SillyTavern's server and asks Jev at the URL's `/systemone`, or Google's Decisions API,
 * sending a key only where SillyTavern sends it.
 */
import { connectionProfileDecisionsFields, findConnectionProfile } from '../../sillytavern/connection-profiles.js';
import { getRequestHeaders } from '../../sillytavern/requests.js';
import { CONNECTION_PROFILE_PROVIDER } from '../../shared/constants.js';
import { readErrorBody } from '../../shared/server-error-text.js';
import {
    CONNECTION_TEST_TIMEOUT_MS, LLM_CALL_CONNECTIONS, LLM_CALL_FEATURES, LLM_CALL_OUTCOMES, outcomeOfFailedCall, ownRequestSignal,
    reportLlmCallFinished,
} from '../llm-provider/index.js';
import { connectionConsequence } from './lorebase-connection.js';
import { INPUT_FILTER_REFUSAL, inputFilterReasonOf } from './lorebase-jev-core.js';

const DECISIONS_ROUTE = '/api/plugins/similharity/lorebase/decisions';
/** The setting that holds Jev's profile ID. */
export const JEV_PROFILE_SETTING = 'lorebase_jev_connection_profile_id';
const WHERE_TO_FIX = 'Choose one in the Jev group of the LoreBase model card on the WorldInfo page.';
// A made-up state and question for Test connection, so a test never carries chat text.
const TEST_STATE = "The chat so far. The last message is the user's; the next reply answers it.\n\nWren: We sail for the harbor lighthouse at dawn.";
const TEST_QUESTIONS = { e1: { type: 'noul', instructions: 'Does the next reply need the lorebook entry "Harbor lighthouse" (about: lighthouse, harbor, keeper)?' } };

/**
 * Jev's connection on the profile chosen for it, or why it cannot run, ending on what that costs as LoreBase stands
 * now (connectionConsequence).
 * @param {object} settings - VectFox settings
 * @returns {{ok: true, fields: object, profileName: string, connection: {provider: string, connectionProfileId: string}}
 *   |{ok: false, problem: string}} fields: what Similharity is sent; profileName: the profile's name, which the report of
 *   each call names; connection: the profile as a model connection, whose queue a reply's call waits its turn in, with
 *   every other call on that profile (modelCallQueueOf)
 */
export function resolveJevConnection(settings) {
    const cannotRun = (...sentences) => ({ ok: false, problem: [...sentences, connectionConsequence(settings, { isJev: true })].filter(Boolean).join(' ') });
    const profileId = String(settings?.[JEV_PROFILE_SETTING] ?? '').trim();
    if (!profileId) return cannotRun('Fast and Cheap [Jev] has no profile for Jev.', WHERE_TO_FIX);
    const profile = findConnectionProfile(profileId);
    if (!profile) return cannotRun("Jev's profile is no longer in SillyTavern.", WHERE_TO_FIX);
    const fields = connectionProfileDecisionsFields(profile);
    if (!fields) return cannotRun(`Jev's profile "${profile.name}" is neither an OpenRouter nor a Custom profile.`, WHERE_TO_FIX);
    if (!fields.model) {
        return cannotRun(`Jev's profile "${profile.name}" names no model: set jev-latest, or gemini-decision-1 on Google's API.`);
    }
    if (fields.source === 'custom' && !fields.apiUrl) return cannotRun(`Jev's Custom profile "${profile.name}" names no URL.`);
    return { ok: true, fields, profileName: profile.name || null, connection: { provider: CONNECTION_PROFILE_PROVIDER, connectionProfileId: profileId } };
}

/**
 * Ask Jev the questions about the state, through Similharity, on the signal ownRequestSignal makes for LoreBase, joined
 * with the caller's. The call is reported once it ends, as LoreBase's, on Jev's profile, with the prompt tokens Jev
 * counted: `cancelled` when the caller's signal ended it. Similharity's route gives Jev's own request 30 s besides.
 * @param {{fields: object, profileName: string|null}} jev - From resolveJevConnection, ok
 * @param {string} state
 * @param {Record<string, {type: string, instructions: string}>} questions
 * @param {{timeoutMs: number|null, signal?: AbortSignal|null}} request - timeoutMs: the call's own time limit, or null
 *   when its signal carries it, as the step of a reply's pick does with the Pick timeout; signal: cancels the call, as
 *   a reply's pick does when its step's limit passes or its run ends
 * @returns {Promise<{yes: Record<string, number>, inputTokens: number|null, usd: number|null}>}
 * @throws {Error} What Similharity answered, of kind INPUT_FILTER_REFUSAL with the filterReason when Google's input
 *   filter blocked the request; a TimeoutError when it has not answered in its own time; or the caller's signal's reason
 */
export async function askJev(jev, state, questions, { timeoutMs, signal = null }) {
    // Made before the request's try, so a call with no end, which throws, is reported as no call sent.
    const requestSignal = ownRequestSignal(timeoutMs, LLM_CALL_FEATURES.loreBase, signal);
    const sentAt = performance.now();
    const report = (outcome, usage) => reportLlmCallFinished({
        feature: LLM_CALL_FEATURES.loreBase,
        connection: LLM_CALL_CONNECTIONS.profile,
        profileName: jev.profileName,
        provider: jev.fields.source,
        model: jev.fields.model || null,
        durationMs: Math.round(performance.now() - sentAt),
        outcome,
        usage,
    });
    let answer;
    try {
        const response = await fetch(DECISIONS_ROUTE, {
            method: 'POST',
            headers: getRequestHeaders(),
            body: JSON.stringify({ ...jev.fields, state, questions }),
            signal: requestSignal,
        });
        if (!response.ok) {
            const detail = await readErrorBody(response, response.statusText);
            const failure = new Error(`Jev could not answer through Similharity (HTTP ${response.status}): ${detail}`);
            const filterReason = inputFilterReasonOf(detail);
            throw filterReason ? Object.assign(failure, { kind: INPUT_FILTER_REFUSAL, filterReason }) : failure;
        }
        answer = await response.json();
    } catch (error) {
        report(outcomeOfFailedCall(error, signal), null);
        throw error;
    }
    const usage = Number.isFinite(answer?.inputTokens)
        ? { prompt_tokens: answer.inputTokens, completion_tokens: null, total_tokens: null, cached_tokens: null }
        : null;
    report(LLM_CALL_OUTCOMES.ok, usage);
    return answer;
}

/**
 * Jev's Test connection (WorldInfo page): one made-up question on Jev's profile, in the time every Test connection gets.
 * @param {object} settings - VectFox settings
 * @returns {Promise<{content: string, cutReason: null}>}
 * @throws {Error} Why Jev's connection cannot run, or what the call threw
 */
export async function testJevConnection(settings) {
    const connection = resolveJevConnection(settings);
    if (!connection.ok) throw new Error(connection.problem);
    const { yes, usd } = await askJev(connection, TEST_STATE, TEST_QUESTIONS, { timeoutMs: CONNECTION_TEST_TIMEOUT_MS });
    const cost = Number.isFinite(usd) ? `, for $${usd.toFixed(6)}` : '';
    return { content: `Jev rated a made-up entry at ${Number(yes.e1).toFixed(2)}${cost}.`, cutReason: null };
}
