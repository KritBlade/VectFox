/**
 * VectFox's slash commands (InternalProject/Vectfox/plans/slash-commands.md), for a Quick Reply or an STscript: each
 * calls the route its button calls. /vf-browser opens the Database Browser, as the Action page's button does;
 * /vf-status gives where the open chat stands, as the AutoSync page reads it; /vf-enable turns VectFox on or off, as
 * the Action page's master switch does.
 */
import { commandReturnOf, registerVectFoxCommand } from '../../sillytavern/slash-commands.js';
import { extension_settings } from '../../sillytavern/settings.js';
import { log } from '../../sillytavern/log.js';
import { isVectFoxEnabled } from '../../shared/feature-gate.js';
import { openDatabaseBrowser } from '../database-browser/index.js';
import { getChatAutoSyncStatus } from '../eventbase/index.js';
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
}
