/**
 * LoreBase's delivery through SillyTavern's World Info scan (plan §5.7, §6.6 and §6.8 of InternalProject/Vectfox/plans/
 * executed/lorebook-semantic-overhaul-passage-index.md). The generation interceptor holds a reply's picks for the scan that
 * follows it; at WORLDINFO_ENTRIES_LOADED, before SillyTavern scans, every entry LoreBase decides loses its keys in
 * the scan's copy, and each held pick becomes an entry the scan sends without keys, judged after SillyTavern's own
 * (lorebase-delivery-core.js), so a selected entry goes in only when LoreBase picks it, Jev or Luna (D14, D16).
 * A scan with nothing held, such as a quiet generation's or a dry run's, sends no selected entry. While LoreBase does
 * not act (lorebase-switch.js), every scan is left to SillyTavern.
 *
 * SillyTavern gives a scan no identity, so the picks go to the next scan in the same chat, whichever it is (§6.8).
 * The listener runs after every other one, so it reads the books as other extensions leave them, such as
 * ST-Prompt-Template, which drops, disables or renders entries at the same event: it is made SillyTavern's last once
 * the app is ready, and again each time the interceptor holds, as a listener added later, such as a TavernHelper
 * script's when its chat loads, would otherwise run after it and could give a selected entry its keys back.
 *
 * SillyTavern's World Info budget pays for its own entries first, those recursion wakes too, then for the picks, most
 * needed first, and the most needed one goes in whatever is left: the picks get their turn once that scan is through with
 * SillyTavern's own (startPicksTurn), and are settled at the end of the loop that judges them (settleScannedPicks). A
 * reply whose other picks it cut says so, as a toast once per chat and again when the budget changes (tellCutPicks), and
 * the tester says what kept each of its picks out of the prompt (pickOutcomeOf). Each armed scan keeps its picks until
 * the next, so the reply lore list (the wand menu's Last reply's lore) tells them from SillyTavern's own entries among
 * those the scan activated, with Jev's chance of yes on each pick of a Jev choice, and the parts sent of one in part.
 *
 * The tester (§5.10) scans as SillyTavern alone, dry, to learn what SillyTavern's keys would send: that scan is left
 * alone, and what is held stays held. It runs only while no generation's scan is due, from an interceptor run to the
 * scan that follows it, and counts only when no interceptor ran meanwhile; any scan after one is armed as ever.
 *
 * Before any scan is armed, the books added to the chat through LoreBase's Add to this chat go into it as chat lore
 * (loadAddedChatBooks, L1 of InternalProject/Vectfox/plans/entity-lore.md), every scan's, the tester's included, but
 * only while LoreBase acts: with LoreBase off, nothing set up in LoreBase reaches the prompt (D12), and SillyTavern's
 * own places load as SillyTavern makes them, LoreBase on or off (D10).
 */
import { getCurrentChatId, substituteParams } from '../../sillytavern/chat.js';
import { eventSource, event_types } from '../../sillytavern/events.js';
import { log } from '../../sillytavern/log.js';
import { loadWorldInfo, loreListReadLast, scanLoopLimit, scan_state, worldInfoBudget, world_names } from '../../sillytavern/world-info.js';
import { counted } from '../../shared/counted.js';
import { addedChatBookNames, selectionInUseHere } from './lorebase-chat-books.js';
import {
    addedBooksToLoad, armScan, chatLoreEntriesOf, cutPicksMessage, givePicksTheirTurn, isLoopOfPicksScan, pickOutcomeIn, scanDeliveries, scanKey,
    settlePicksScan, unsettledPicksScan,
} from './lorebase-delivery-core.js';
import { showLeftOutLoreToast } from './lorebase-left-out-toast.js';
import { selectedUidsOf } from './lorebase-selections-core.js';
import { isLoreBaseActive } from './lorebase-switch.js';

// The picks of the last reply's interceptor, until a scan takes them: {chatId, lore, deliveries}, or null.
let heldLore = null;
// The last armed scan (PicksScan in lorebase-delivery-core.js), or null when it took no picks.
let lastPicksScan = null;
// The scan that took the last reply's picks, with the reply's lore, {picksScan, lore}, until its picks are settled; or null.
let unsettledScan = null;
// The scan that took each reply's picks, by the reply's lore.
const picksScanOfLore = new WeakMap();
// The World Info budget, in tokens, that each chat's last toast about picks it cut was shown at, by chat.
const toastedBudgetOfChat = new Map();
// Whether scans are armed: from the moment the app is ready, when the listeners are first made the last.
let isArmingScans = false;
// Interceptor runs so far: each holds a reply's picks or none, and a World Info scan follows it.
let holdCount = 0;
// Whether an interceptor has held since the last scan, so a generation's scan is due.
let isScanDue = false;
// While the tester scans as SillyTavern alone: the hold count when it began; null otherwise.
let scanAloneAtHold = null;
// The books added to a chat that SillyTavern no longer has, each said once in the console this session.
const missingAddedBooksSaid = new Set();

/**
 * Make the listeners that arm a scan and that give its picks their turn SillyTavern's last at their events, after every
 * listener added before now.
 */
function makeScanListenersLast() {
    eventSource.makeLast(event_types.WORLDINFO_ENTRIES_LOADED, armLoadedScan);
    eventSource.makeLast(event_types.WORLDINFO_SCAN_DONE, startPicksTurn);
}

/**
 * Tell which of a reply's picks SillyTavern's World Info budget had no room for, those its scan cut and those too big
 * for the whole budget: in the console on every reply, and as a toast once per chat, and again when the budget the
 * settings give changes, as a generation may trim a little off it by itself.
 * @param {{sentPicks: object[], oversizedPicks: object[]}} lore - The reply's
 * @param {Set<string>} cutKeys - The picks its scan cut, by scan key
 * @param {number} budgetTokens - The scan's World Info budget
 */
function tellCutPicks({ sentPicks, oversizedPicks }, cutKeys, budgetTokens) {
    const cutPicks = [...sentPicks.filter(pick => cutKeys.has(scanKey(pick.bookName, pick.uid))), ...oversizedPicks];
    if (!cutPicks.length) return;
    const { tokens: tokensBySettings, setBy } = worldInfoBudget();
    const message = cutPicksMessage({ cutCount: cutPicks.length, pickCount: sentPicks.length + oversizedPicks.length, budgetTokens, setBy });
    log.verbose(`LoreBase: ${message} Left out: ${cutPicks.map(pick => `"${pick.title}"`).join(', ')}`);
    const chatId = getCurrentChatId() ?? null;
    if (toastedBudgetOfChat.get(chatId) === tokensBySettings) return;
    toastedBudgetOfChat.set(chatId, tokensBySettings);
    showLeftOutLoreToast(message);
}

/**
 * Hold a reply's picks for the scan that follows, or hold none. Each interceptor run replaces what the last one held,
 * and makes the scan listeners the last again, after any listener added since.
 * @param {{sentPicks: object[], oversizedPicks: object[]}|null} lore - From loreForReply or loreForReplyByJev, or null
 *   for a generation that gets no pick
 */
export function holdLoreForNextScan(lore) {
    const deliveries = lore ? scanDeliveries(lore.sentPicks) : null;
    heldLore = deliveries?.size ? { chatId: getCurrentChatId() ?? null, lore, deliveries } : null;
    // Picks that are all too big for the whole budget go to no scan, whose end would tell of them.
    if (lore && !heldLore) tellCutPicks(lore, new Set(), worldInfoBudget().tokens);
    holdCount += 1;
    isScanDue = true;
    if (isArmingScans) makeScanListenersLast();
}

/**
 * Run the tester's dry scan as SillyTavern alone: LoreBase leaves it unarmed, so every entry fires by its keys. Not
 * while a generation's scan is due, so that scan is never left unarmed.
 * @template T
 * @param {() => Promise<T>} scan - Runs the scan
 * @returns {Promise<T|null>} The scan's result, or null when it did not run alone: a generation's scan was due, or an
 *   interceptor ran during it, after which its scan may have been armed
 */
export async function scanLeftToSillyTavern(scan) {
    if (isScanDue || scanAloneAtHold !== null) return null;
    const startedAtHold = holdCount;
    scanAloneAtHold = startedAtHold;
    try {
        const result = await scan();
        return holdCount === startedAtHold ? result : null;
    } finally {
        scanAloneAtHold = null;
    }
}

/**
 * Each book's selected uids where it takes part in this scan: those of its selection in use here (selectionInUseHere),
 * locked to the chat or the character it loads the book through (D11).
 */
function takingPartLookup() {
    const lookups = new Map();
    return bookName => {
        if (!lookups.has(bookName)) {
            const selection = selectionInUseHere(bookName);
            const selectedUids = selectedUidsOf(selection);
            lookups.set(bookName, selectedUids.length ? new Set(selectedUids) : null);
        }
        return lookups.get(bookName);
    };
}

/**
 * Add the books added to the open chat through LoreBase (addedChatBookNames) to the scan that fired
 * WORLDINFO_ENTRIES_LOADED, as SillyTavern adds a chat's Chat Lorebook: their entries go in its chat lore
 * (chatLoreEntriesOf), which SillyTavern then scans by its own rules, keys, scan depth, budget and recursion, and puts
 * first, with its Chat Lorebook's. Only while LoreBase acts (D12). A book a place of SillyTavern's loaded already is
 * skipped (addedBooksToLoad); a book SillyTavern no longer has is skipped, said once; a book that fails to load is
 * skipped for this scan, and the console says why. Added as a listener before the scan's arming, which is made the
 * last, so LoreBase decides their selected entries as in any book, and extensions that run after VectFox read them as
 * chat lore.
 * @param {{chatLore?: object[]}} loaded - WORLDINFO_ENTRIES_LOADED's data; its chat lore is added to in place
 */
async function loadAddedChatBooks(loaded) {
    if (!isLoreBaseActive() || !Array.isArray(loaded?.chatLore)) return;
    for (const bookName of addedBooksToLoad(addedChatBookNames(), loaded)) {
        if (!world_names.includes(bookName)) {
            if (!missingAddedBooksSaid.has(bookName)) {
                missingAddedBooksSaid.add(bookName);
                log.warn(`LoreBase: lorebook "${bookName}" was added to this chat, but SillyTavern no longer has it, so it sends nothing. Unlink it on the WorldInfo page.`);
            }
            continue;
        }
        try {
            loaded.chatLore.push(...chatLoreEntriesOf(bookName, await loadWorldInfo(bookName)));
        } catch (error) {
            log.warn(`LoreBase: lorebook "${bookName}", added to this chat, could not be loaded, so this scan sends none of it:`, error);
        }
    }
}

/**
 * Say in the console when the last scan that took a reply's picks gave them their turn and then ended without the loop
 * that judges them, so that reply went without them.
 */
function tellUnjudgedPicks() {
    if (!unsettledScan?.picksScan.sortedEntries || !unsettledScan.picksScan.isPicksTurn) return;
    log.warn("LoreBase: SillyTavern's World Info scan ended before it judged the last reply's picks, so that reply went without them. "
        + 'Another extension may have ended that scan, or this SillyTavern may no longer give a scan the loop VectFox asks for.');
}

/**
 * Say in the console which picks a scan sends whole though they chose parts of their entry, as it has changed since Jev
 * read them.
 * @param {Map<string, import('./lorebase-delivery-core.js').ScanPick>} picks - From armScan
 * @param {Map<string, import('./lorebase-delivery-core.js').PickDelivery>} deliveries - What it was given to send
 */
function tellPicksSentWhole(picks, deliveries) {
    const changed = [...picks].filter(([key, pick]) => deliveries.get(key).sentParts && !pick.sentParts).map(([, pick]) => `"${pick.title}"`);
    if (!changed.length) return;
    log.verbose(`LoreBase: ${counted(changed.length, 'entry', 'entries')} changed after Jev read the parts, so the scan sends the whole entry: ${changed.join(', ')}`);
}

/** Arm the scan that fired WORLDINFO_ENTRIES_LOADED, taking the picks held for it. */
function armLoadedScan(loaded) {
    // The tester's scan as SillyTavern alone, with no interceptor run since it began: left as SillyTavern loaded it.
    if (scanAloneAtHold !== null && scanAloneAtHold === holdCount) return;
    isScanDue = false;
    lastPicksScan = null;
    const held = heldLore;
    heldLore = null;
    if (!isLoreBaseActive()) return;
    // A chat changed since the picks were made loads another chat's books: the picks are not for it.
    const deliveries = held && held.chatId === (getCurrentChatId() ?? null) ? held.deliveries : null;
    let picksScan;
    try {
        // SillyTavern before 1.15.0 does not tell the end of a loop, so there the first one judges the picks.
        const loopLimit = event_types.WORLDINFO_SCAN_DONE ? scanLoopLimit() : 1;
        const picks = armScan(loaded, { takingPartUidsOf: takingPartLookup(), deliveries, listReadLast: loreListReadLast(), loopLimit });
        picksScan = unsettledPicksScan(picks, loopLimit);
    } catch (error) {
        log.error('LoreBase: arming the World Info scan failed, so this scan may send entries selected for LoreBase by their keys:', error);
        return;
    }
    if (!deliveries) return;
    tellUnjudgedPicks();
    lastPicksScan = picksScan;
    unsettledScan = { picksScan, lore: held.lore };
    picksScanOfLore.set(held.lore, picksScan);
    const { picks } = picksScan;
    if (picks.size < deliveries.size) {
        log.verbose(`LoreBase: ${deliveries.size - picks.size} of ${deliveries.size} picks are not in this scan's books, so they are not sent`);
    }
    if (picks.size) log.verbose(`LoreBase: this scan judges ${counted(picks.size, 'pick')} after SillyTavern's own entries`);
    tellPicksSentWhole(picks, deliveries);
}

/**
 * LoreBase's pick that an entry the last scan activated is; null for one of SillyTavern's own.
 * @param {{world: string, uid: number|string}} activatedEntry - One of WORLD_INFO_ACTIVATED's entries
 * @returns {import('./lorebase-delivery-core.js').ScanPick|null}
 */
export function loreBasePickOf(activatedEntry) {
    return lastPicksScan?.picks.get(scanKey(activatedEntry?.world, activatedEntry?.uid)) ?? null;
}

/**
 * At the end of the loop that judged the last reply's picks, settle them (settlePicksScan) and tell which of them the
 * World Info budget had no room for. A loop of any other scan, a dry one's, a quiet generation's or the tester's, is left
 * alone. Made the event's first listener, so it reads the loop as SillyTavern left it, and the scan's list holds
 * SillyTavern's own entries again for every other listener: MagVarUpdate finds its own marker in that list, and takes
 * entries out of the loop's.
 */
function settleScannedPicks(scanDone) {
    if (!unsettledScan || !isLoopOfPicksScan(unsettledScan.picksScan, scanDone) || !unsettledScan.picksScan.isPicksTurn) return;
    const { picksScan, lore } = unsettledScan;
    unsettledScan = null;
    settlePicksScan(picksScan, scanDone, substituteParams);
    tellCutPicks(lore, picksScan.cutKeys, scanDone.budget.current);
}

/**
 * At the end of a loop of the scan that took the last reply's picks, give them their turn once SillyTavern has none of
 * its own entries left to judge (givePicksTheirTurn). Made the event's last listener, so the picks come after what other
 * extensions do at that end: MagVarUpdate takes the entries out that the reply does not need, and sets the text SillyTavern
 * counts.
 */
function startPicksTurn(scanDone) {
    if (!unsettledScan || !isLoopOfPicksScan(unsettledScan.picksScan, scanDone)) return;
    const { picksScan } = unsettledScan;
    givePicksTheirTurn(picksScan, scanDone, scan_state);
    // Another extension took every pick out before their turn, so no loop follows to settle them at.
    if (!picksScan.picks.size) settleScannedPicks(scanDone);
}

/**
 * One of a reply's picks as the scan that took them sends it.
 * @param {object} lore - The reply's lore, as holdLoreForNextScan had it
 * @param {{bookName: string, uid: number|string}} pick - One of its picks that go in
 * @returns {import('./lorebase-delivery-core.js').ScanPick|null} Null when no scan took the reply's picks, or the one
 *   that did no longer held this one
 */
export function scannedPickOf(lore, { bookName, uid }) {
    return picksScanOfLore.get(lore)?.picks.get(scanKey(bookName, uid)) ?? null;
}

/**
 * What SillyTavern's World Info scan did with one of a reply's picks.
 * @param {object} lore - The reply's lore, as holdLoreForNextScan had it
 * @param {{bookName: string, uid: number|string}} pick - One of its picks that go in
 * @returns {import('./lorebase-delivery-core.js').PickOutcome|null} Null when no scan took the reply's picks, or the one
 *   that did never judged them
 */
export function pickOutcomeOf(lore, pick) {
    const picksScan = picksScanOfLore.get(lore);
    return picksScan ? pickOutcomeIn(picksScan, pick) : null;
}

/**
 * Add the chat's added books to every World Info scan from now on (loadAddedChatBooks), arm every scan once the app
 * is ready, after the listeners SillyTavern's extensions added as they loaded, so the books are in before it is armed,
 * and give the picks their turn and settle them in the scan that took them.
 */
export function initializeLoreBaseDelivery() {
    eventSource.on(event_types.WORLDINFO_ENTRIES_LOADED, loadAddedChatBooks);
    eventSource.makeFirst(event_types.WORLDINFO_SCAN_DONE, settleScannedPicks);
    eventSource.once(event_types.APP_READY, () => {
        isArmingScans = true;
        makeScanListenersLast();
    });
}
