/**
 * The toast for the lore a reply goes on without, the same for every cause: a failed pick, selected entries that are not
 * ready (lorebase-reply.js), and picks SillyTavern's World Info budget had no room for (lorebase-delivery.js).
 */

/**
 * @param {string} message - What was left out and what the user can do
 */
export function showLeftOutLoreToast(message) {
    // toastr is SillyTavern's page global, absent where no page is loaded.
    globalThis.toastr?.warning(message, 'VectFox — LoreBase left lore out', { timeOut: 30000, extendedTimeOut: 10000 });
}
