/**
 * VectFox's slash commands (InternalProject/Vectfox/plans/slash-commands.md), for a Quick Reply or an STscript: each
 * calls the route its button calls. /vf-browser opens the Database Browser, as the Action page's button does;
 * /vf-status gives where the open chat stands, as the AutoSync page reads it; /vf-enable turns VectFox on or off, as
 * the Action page's master switch does; /vf-search gives the text a reply would inject from EventBase, from the
 * reply's own retrieval, as the public API's eventBase.search() does.
 */
import { commandReturnOf, registerVectFoxCommand } from '../../sillytavern/slash-commands.js';
import { getCurrentChatId } from '../../sillytavern/chat.js';
import { extension_settings } from '../../sillytavern/settings.js';
import { log } from '../../sillytavern/log.js';
import { isVectFoxEnabled } from '../../shared/feature-gate.js';
import { publicEventOf } from '../../shared/public-event-fields.js';
import { openDatabaseBrowser } from '../database-browser/index.js';
import { getChatAutoSyncStatus, searchEventBaseAsReply } from '../eventbase/index.js';
import { setVectFoxEnabled } from '../settings-panel/index.js';
import { chatStatusOf, chatStatusText, enabledText, enableRequestOf, isEnabledAfter } from './slash-commands-core.js';

/** /vf-enable's words, offered as it is typed; true and false are read as on and off too. */
const ENABLE_CHOICES = Object.freeze([
    { value: 'on', description: 'Turn VectFox on' },
    { value: 'off', description: 'Turn VectFox off' },
    { value: 'toggle', description: 'Turn VectFox the other way' },
]);

/** /vf-status: the open chat's status, read as the AutoSync page reads it, the backend asked only while VectFox is on. */
async function readChatStatus() {
    const settings = extension_settings.vectfox;
    const isVectFoxOn = isVectFoxEnabled(settings);
    const status = await getChatAutoSyncStatus(settings, { shouldProbeBackend: isVectFoxOn });
    return chatStatusOf({ isVectFoxOn, status });
}

/**
 * A command that did nothing says why in a toast, as its button does, and gives the pipe nothing.
 * @param {string} why
 * @returns {string}
 */
function nothingDone(why) {
    toastr.info(why, 'VectFox');
    return '';
}

/** Add VectFox's slash commands to SillyTavern's, once at start-up. */
export function registerSlashCommands() {
    registerVectFoxCommand({
        name: 'vf-browser',
        helpString: "Opens VectFox's Database Browser.",
        returns: 'nothing',
        callback: () => {
            openDatabaseBrowser().catch(error => log.error('VectFox: the Database Browser failed to open:', error));
            return '';
        },
    });
    registerVectFoxCommand({
        name: 'vf-status',
        helpString: 'Where the open chat stands in VectFox, as its AutoSync page shows it: whether VectFox is on, the '
            + 'collection in use and its auto-sync, the chat\'s messages, how many EventBase has read and not read, and the '
            + 'windows that failed. Shown as one line in a toast; return=object gives it to a script as JSON. Its counts '
            + 'are null with no collection in use or before EventBase is known to have read anything, so a script checks '
            + 'a count is not null before comparing it with a number.',
        returns: 'the status as JSON with return=object, or as one line with return=pipe',
        returnArgument: { defaultValue: 'toast-text', isObjectAllowed: true },
        callback: async named => commandReturnOf(String(named.return), await readChatStatus(), chatStatusText),
    });
    registerVectFoxCommand({
        name: 'vf-enable',
        helpString: 'Turns VectFox on or off, as the master switch on its Action page does: off takes every VectFox '
            + 'block out of the prompt at once and stops auto-sync, on does again the work skipped while off. With no '
            + 'argument it only says whether VectFox is on. Shown in a toast; return=object gives a script true or '
            + 'false, which /vf-enable takes back as on and off.',
        returns: 'whether VectFox is on: true or false with return=object',
        unnamedArgument: { description: 'on, off or toggle; nothing to only ask', type: 'string', choices: ENABLE_CHOICES },
        returnArgument: { defaultValue: 'toast-text', isObjectAllowed: true },
        callback: async (named, unnamed) => {
            const request = enableRequestOf(unnamed);
            if (request === null) throw new Error(`/vf-enable takes on, off or toggle, not "${unnamed.trim()}".`);
            const isEnabled = await setVectFoxEnabled(isEnabledAfter(request, isVectFoxEnabled(extension_settings.vectfox)));
            return commandReturnOf(String(named.return), isEnabled, enabledText);
        },
    });
    registerVectFoxCommand({
        name: 'vf-search',
        helpString: 'The text VectFox would inject from EventBase for the text given, searched as a reply searches: the '
            + 'collection in use, the re-rank, StoryArc and Agent Mode as set, with the model calls they make on a reply: '
            + 'StoryArc\'s router, or with StoryArc off, Agent Mode\'s planner. With no text it searches with what a reply '
            + 'would. Nothing found gives an empty text, and a search that fails stops the script. The text goes to the '
            + 'pipe, for /setvar or /setinput; return=object gives the events instead, as JSON.',
        returns: 'the text VectFox would inject, or the events as JSON with return=object',
        unnamedArgument: { description: 'the text to search with; nothing to search with what a reply would', type: 'string' },
        returnArgument: { defaultValue: 'pipe', isObjectAllowed: true },
        callback: async (named, unnamed) => {
            if (!getCurrentChatId()) return nothingDone('No chat is open, so /vf-search has nothing to search.');
            const found = await searchEventBaseAsReply(extension_settings.vectfox, { text: unnamed });
            if (found.failureMessage) throw new Error(`/vf-search: a search failed, so it gives nothing: ${found.failureMessage}`);
            if (found.searchedCollectionCount === 0) return nothingDone('This chat has no EventBase collection to search, so /vf-search gives nothing.');
            return commandReturnOf(String(named.return), found.events.map(publicEventOf), () => found.injectionText);
        },
    });
}
