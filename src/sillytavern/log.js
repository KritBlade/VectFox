/**
 * ============================================================================
 * VectFox CENTRAL LOG HELPER
 * ============================================================================
 * One verbosity dimension + orthogonal per-domain deep-dives.
 *
 * Spec: InternalProject/Vectfox/plans/executed/logging-levels-and-classification.md
 *
 * A gated line's level is chosen by WHAT IT HOLDS:
 *   error / warn          — always on, never gated
 *   lifecycle             — that an operation ran, with a few stats       (verbosity >= 1)
 *   verbose               — every other short fact: steps, timings, counts (verbosity >= 2)
 *   trace                 — the content: text sent and received            (verbosity >= 3)
 *   domain(name, level)   — subsystem deep-dive, independent of verbosity
 * A line holding a fact and content is split: the fact at verbose, the content at trace.
 *
 * Defaults are static, and the per-feature debug flags in the settings (`eventbase_debug_logging`,
 * `debug_vectorizing_log`, ...) are not read here. Use the Diagnostics UI (verbosity dropdown + domain
 * checkboxes) instead.
 * ============================================================================
 */

import { extension_settings } from '../../../../../extensions.js';

const VERBOSITY_LEVELS = { off: 0, lifecycle: 1, verbose: 2, trace: 3 };

function getVerbosity() {
    const setting = extension_settings?.vectfox?.debug_verbosity;
    return VERBOSITY_LEVELS[setting] ?? VERBOSITY_LEVELS.off;
}

function getDomain(name) {
    return extension_settings?.vectfox?.debug_domain?.[name] === true;
}

export const log = {
    /**
     * Predicate for guarding EXPENSIVE log-argument construction (loops, big
     * JSON.stringify, preview building). For a plain one-liner just call the
     * level method directly — it self-gates. Example:
     *   if (log.enabled('trace')) { for (...) log.trace(buildPreview(...)); }
     * @param {('lifecycle'|'verbose'|'trace')} level
     */
    enabled: (level) => getVerbosity() >= (VERBOSITY_LEVELS[level] ?? Infinity),
    /** True when the given domain deep-dive toggle is on. */
    domainEnabled: (name) => getDomain(name),
    /** Exceptions, data-integrity violations, blocking config. Always on. */
    error: (...args) => console.error(...args),
    /** Recovered-from anomaly (hedge fired, retry succeeded, fallback used). Always on. */
    warn: (...args) => console.warn(...args),
    /** That an operation ran, with a few stats: one line an operation. Gated: verbosity >= lifecycle. */
    lifecycle: (...args) => { if (getVerbosity() >= VERBOSITY_LEVELS.lifecycle) console.log(...args); },
    /** Every other short fact: steps, timings, counts, rules. Never long text. Gated: verbosity >= verbose. */
    verbose: (...args) => { if (getVerbosity() >= VERBOSITY_LEVELS.verbose) console.log(...args); },
    /** The content: the text sent or received, previews, full lists of values. Gated: verbosity >= trace. */
    trace: (...args) => { if (getVerbosity() >= VERBOSITY_LEVELS.trace) console.log(...args); },
    /**
     * Subsystem deep-dive. Fires only when the matching `debug_domain.<name>`
     * toggle is on, regardless of the verbosity dropdown.
     * @param {string} name  a key of the `debug_domain` setting (defaults in index.js)
     * @param {string} level internal level — metadata for future sub-gating; ignored for now
     */
    domain: (name, level, ...args) => {
        if (!getDomain(name)) return;
        console.log(...args);
    },
};
