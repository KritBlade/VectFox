/**
 * VectFox's slash commands (src/features/slash-commands/slash-commands.js, InternalProject/Vectfox/plans/
 * slash-commands.md): each registered once with its help; /vf-browser opening the Database Browser as the Action page's
 * button does, a failed open logged in red; /vf-status reading the open chat as the AutoSync page does, the backend
 * asked only while VectFox is on, its value given back as return= asks, in a toast by default; /vf-enable turning
 * VectFox on, off or the other way through the master switch's own function, or only saying whether it is on, and
 * stopping a script on any other word.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({
    commands: new Map(),
    settings: { vectfox: {} },
    openDatabaseBrowser: vi.fn(),
    getChatAutoSyncStatus: vi.fn(),
    commandReturnOf: vi.fn(),
    logError: vi.fn(),
    setVectFoxEnabled: vi.fn(),
}));

vi.mock('../src/sillytavern/slash-commands.js', () => ({
    registerVectFoxCommand: command => host.commands.set(command.name, command),
    commandReturnOf: host.commandReturnOf,
}));
vi.mock('../src/sillytavern/settings.js', () => ({ extension_settings: host.settings }));
vi.mock('../src/sillytavern/log.js', () => ({ log: { error: host.logError, warn: () => {}, lifecycle: () => {} } }));
vi.mock('../src/features/database-browser/index.js', () => ({ openDatabaseBrowser: host.openDatabaseBrowser }));
vi.mock('../src/features/eventbase/index.js', () => ({ getChatAutoSyncStatus: host.getChatAutoSyncStatus }));
vi.mock('../src/features/settings-panel/index.js', () => ({ setVectFoxEnabled: host.setVectFoxEnabled }));

const { registerSlashCommands } = await import('../src/features/slash-commands/index.js');

const BEHIND = Object.freeze({
    state: 'partial', collectionId: 'vf_eventbase_c1', registryKey: 'qdrant:vf_eventbase_c1', collectionName: 'Harbor chat',
    isAutoSyncOn: true, chatMessageCount: 40, commitBoundary: 38, unfinishedWindowCount: 0, vectorizationTip: 36, readMessageCount: 36,
});

beforeEach(() => {
    host.commands.clear();
    host.settings.vectfox = {};
    host.openDatabaseBrowser.mockReset().mockResolvedValue(undefined);
    host.getChatAutoSyncStatus.mockReset().mockResolvedValue(BEHIND);
    host.commandReturnOf.mockReset().mockImplementation(async (returnAs, value, toText) => (returnAs === 'object' ? JSON.stringify(value) : toText(value)));
    host.logError.mockReset();
    host.setVectFoxEnabled.mockReset().mockImplementation(async isEnabled => {
        host.settings.vectfox.enabled = isEnabled;
        return isEnabled;
    });
    registerSlashCommands();
});

describe('the commands registered', () => {
    it('are /vf-browser, /vf-status and /vf-enable, each with its help and what it returns', () => {
        expect([...host.commands.keys()]).toEqual(['vf-browser', 'vf-status', 'vf-enable']);
        for (const command of host.commands.values()) {
            expect(command.helpString, command.name).toMatch(/\S/);
            expect(command.returns, command.name).toMatch(/\S/);
        }
    });

    it('give /vf-status SillyTavern\'s return= argument, a toast when it is left out, JSON for a script', () => {
        expect(host.commands.get('vf-status').returnArgument).toEqual({ defaultValue: 'toast-text', isObjectAllowed: true });
        expect(host.commands.get('vf-browser').returnArgument).toBeUndefined();
    });
});

describe('/vf-browser', () => {
    it('opens the Database Browser and answers at once, without waiting for it to close', async () => {
        host.openDatabaseBrowser.mockReturnValue(new Promise(() => {}));
        expect(host.commands.get('vf-browser').callback({}, '')).toBe('');
        expect(host.openDatabaseBrowser).toHaveBeenCalledTimes(1);
    });

    it('logs a browser that could not open in red, as the Action page\'s button does', async () => {
        const failure = new Error('no panel');
        host.openDatabaseBrowser.mockRejectedValue(failure);
        host.commands.get('vf-browser').callback({}, '');
        await vi.waitFor(() => expect(host.logError).toHaveBeenCalledWith('VectFox: the Database Browser failed to open:', failure));
    });
});

describe('/vf-status', () => {
    it('gives the open chat\'s status as JSON with return=object, read as the AutoSync page reads it', async () => {
        const answer = await host.commands.get('vf-status').callback({ return: 'object' }, '');
        expect(host.getChatAutoSyncStatus).toHaveBeenCalledWith(host.settings.vectfox, { shouldProbeBackend: true });
        expect(JSON.parse(answer)).toEqual({
            isVectFoxOn: true, state: 'behind', collectionName: 'Harbor chat', isAutoSyncOn: true,
            messageCount: 40, readMessageCount: 36, unreadMessageCount: 4, failedWindowCount: 0,
        });
    });

    it('asks the backend nothing while VectFox is off, as the AutoSync page does', async () => {
        host.settings.vectfox = { enabled: false };
        const answer = await host.commands.get('vf-status').callback({ return: 'object' }, '');
        expect(host.getChatAutoSyncStatus).toHaveBeenCalledWith(host.settings.vectfox, { shouldProbeBackend: false });
        expect(JSON.parse(answer).isVectFoxOn).toBe(false);
    });

    it('gives it back as return= asks, as one line for a toast', async () => {
        const answer = await host.commands.get('vf-status').callback({ return: 'toast-text' }, '');
        expect(host.commandReturnOf).toHaveBeenCalledWith('toast-text', expect.objectContaining({ state: 'behind' }), expect.any(Function));
        expect(answer).toBe('VectFox is on. Collection in use: Harbor chat, auto-sync on. Chat: 40 messages, read: 36, not read: 4, failed windows: 0. Behind.');
    });
});

describe('/vf-enable', () => {
    const run = (word, returnAs = 'object') => host.commands.get('vf-enable').callback({ return: returnAs }, word);

    it('offers on, off and toggle as it is typed, and answers in a toast unless return= says otherwise', () => {
        const command = host.commands.get('vf-enable');
        expect(command.unnamedArgument.choices.map(choice => choice.value)).toEqual(['on', 'off', 'toggle']);
        expect(command.returnArgument).toEqual({ defaultValue: 'toast-text', isObjectAllowed: true });
    });

    it('with no argument only says whether VectFox is on, turning nothing', async () => {
        expect(await run('', 'toast-text')).toBe('VectFox is on.');
        host.settings.vectfox = { enabled: false };
        expect(await run('   ')).toBe('false');
        expect(host.settings.vectfox.enabled).toBe(false);
        expect(host.setVectFoxEnabled.mock.calls).toEqual([[true], [false]]);
    });

    it('turns VectFox off and on through the master switch\'s own function, answering the new state', async () => {
        expect(await run('off')).toBe('false');
        expect(host.setVectFoxEnabled).toHaveBeenLastCalledWith(false);
        expect(await run('on', 'toast-text')).toBe('VectFox is on.');
        expect(host.setVectFoxEnabled).toHaveBeenLastCalledWith(true);
    });

    it('turns it the other way with toggle', async () => {
        expect(await run('toggle')).toBe('false');
        expect(await run('toggle')).toBe('true');
    });

    it('takes the true and false return=object gives back as on and off', async () => {
        expect(await run('false')).toBe('false');
        expect(await run('true')).toBe('true');
    });

    it('stops a script on any other word, turning nothing', async () => {
        await expect(run('maybe')).rejects.toThrow('/vf-enable takes on, off or toggle, not "maybe".');
        expect(host.setVectFoxEnabled).not.toHaveBeenCalled();
    });
});
