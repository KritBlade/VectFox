/**
 * VectFox's slash commands (src/features/slash-commands/slash-commands.js, InternalProject/Vectfox/plans/
 * slash-commands.md): each registered once with its help; /vf-browser opening the Database Browser as the Action page's
 * button does, a failed open logged in red; /vf-status reading the open chat as the AutoSync page does, the backend
 * asked only while VectFox is on, its value given back as return= asks, in a toast by default; /vf-enable turning
 * VectFox on, off or the other way through the master switch's own function, or only saying whether it is on, and
 * stopping a script on any other word; /vf-search giving the text a reply would inject, from EventBase's search as a
 * reply, or its events by their public names, saying in a toast why it gave nothing and stopping a script on a failed
 * search; /vf-sync running the Action page's Sync chat and answering how it went; /vf-vectorize reading the stretch its
 * message IDs name, stopping a script on IDs it cannot read or another again=, and saying in a toast that it has
 * nothing to read with no chat open.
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
    chatId: 'harbor-chat',
    searchEventBaseAsReply: vi.fn(),
    toastInfo: vi.fn(),
    syncOpenChat: vi.fn(),
    vectorizeOpenChatStretch: vi.fn(),
    chat: [],
}));

vi.mock('../src/sillytavern/slash-commands.js', () => ({
    registerVectFoxCommand: command => host.commands.set(command.name, command),
    commandReturnOf: host.commandReturnOf,
}));
vi.mock('../src/sillytavern/settings.js', () => ({ extension_settings: host.settings }));
vi.mock('../src/sillytavern/log.js', () => ({ log: { error: host.logError, warn: () => {}, lifecycle: () => {} } }));
vi.mock('../src/features/database-browser/index.js', () => ({ openDatabaseBrowser: host.openDatabaseBrowser }));
vi.mock('../src/sillytavern/chat.js', () => ({ getCurrentChatId: () => host.chatId }));
vi.mock('../src/features/eventbase/index.js', async () => ({
    READ_OUTCOME: (await vi.importActual('../src/features/eventbase/content-vectorizer-core.js')).READ_OUTCOME,
    getChatAutoSyncStatus: host.getChatAutoSyncStatus,
    searchEventBaseAsReply: host.searchEventBaseAsReply,
    syncOpenChat: host.syncOpenChat,
    vectorizeOpenChatStretch: host.vectorizeOpenChatStretch,
}));
vi.mock('../src/shared/chat-messages.js', () => ({ chatMessages: () => host.chat }));
vi.mock('../src/features/settings-panel/index.js', () => ({ setVectFoxEnabled: host.setVectFoxEnabled }));

const { registerSlashCommands } = await import('../src/features/slash-commands/index.js');

/** An event as EventBase's search gives it, with the feed's fields. */
const PIER_EVENT = Object.freeze({
    event_id: 'eb-pier', summary: 'Mara finds a brass key under the pier', cause: 'A storm broke the pier lamps', result: 'Tobin keeps the key',
    characters: ['Mara', 'Tobin'], locations: ['Saltmarsh harbor'], importance: 6, DateTime: null, scene_time: 'the night the lighthouse went dark',
    source_window_start: 4, source_window_end: 5, change_number: 7,
});

/** What EventBase's search as a reply finds: the block, holding that event. */
const FOUND = Object.freeze({
    injectionText: '<VectFoxMemory>\nMara finds a brass key under the pier\n</VectFoxMemory>', events: [PIER_EVENT], searchedCollectionCount: 1, failureMessage: '',
});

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
    host.chatId = 'harbor-chat';
    host.searchEventBaseAsReply.mockReset().mockResolvedValue(FOUND);
    host.toastInfo.mockReset();
    host.syncOpenChat.mockReset().mockResolvedValue('read');
    host.vectorizeOpenChatStretch.mockReset().mockResolvedValue('read');
    host.chat = Array.from({ length: 12 }, (_, id) => ({ mes: `Line ${id}.` }));
    vi.stubGlobal('toastr', { info: host.toastInfo });
    registerSlashCommands();
});

describe('the commands registered', () => {
    it('are /vf-browser, /vf-status, /vf-enable, /vf-search, /vf-sync and /vf-vectorize, each with its help and what it returns', () => {
        expect([...host.commands.keys()]).toEqual(['vf-browser', 'vf-status', 'vf-enable', 'vf-search', 'vf-sync', 'vf-vectorize']);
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

describe('/vf-search', () => {
    const run = (text, returnAs = 'pipe') => host.commands.get('vf-search').callback({ return: returnAs }, text);

    it('gives the pipe the text a reply would inject, searching with the text given, the pipe its default', async () => {
        expect(await run('who holds the key')).toBe(FOUND.injectionText);
        expect(host.searchEventBaseAsReply).toHaveBeenCalledWith(host.settings.vectfox, { text: 'who holds the key' });
        expect(host.commands.get('vf-search').returnArgument).toEqual({ defaultValue: 'pipe', isObjectAllowed: true });
        expect(host.toastInfo).not.toHaveBeenCalled();
    });

    it('gives the events instead with return=object, by the public names the API gives them', async () => {
        expect(JSON.parse(await run('', 'object'))).toEqual([{
            eventId: 'eb-pier', summary: PIER_EVENT.summary, cause: PIER_EVENT.cause, result: PIER_EVENT.result, characters: ['Mara', 'Tobin'],
            locations: ['Saltmarsh harbor'], importance: 6, storyTime: null, sceneTime: PIER_EVENT.scene_time, windowStart: 4, windowEnd: 5, cursor: 7,
        }]);
        expect(host.searchEventBaseAsReply).toHaveBeenCalledWith(host.settings.vectfox, { text: '' });
    });

    it('gives an empty text when nothing was found, or nothing was there to search with, saying nothing', async () => {
        host.searchEventBaseAsReply.mockResolvedValueOnce({ ...FOUND, injectionText: '', events: [] });
        expect(await run('who holds the key')).toBe('');
        host.searchEventBaseAsReply.mockResolvedValueOnce({ ...FOUND, injectionText: '', events: [], searchedCollectionCount: null });
        expect(await run('')).toBe('');
        expect(host.toastInfo).not.toHaveBeenCalled();
    });

    it('says in a toast why it gives nothing with no chat open, searching nothing, or on a chat with no collection to search', async () => {
        host.chatId = null;
        expect(await run('who holds the key', 'object')).toBe('');
        expect(host.searchEventBaseAsReply).not.toHaveBeenCalled();
        host.chatId = 'harbor-chat';
        host.searchEventBaseAsReply.mockResolvedValueOnce({ ...FOUND, injectionText: '', events: [], searchedCollectionCount: 0 });
        expect(await run('who holds the key')).toBe('');
        expect(host.toastInfo.mock.calls).toEqual([
            ['No chat is open, so /vf-search has nothing to search.', 'VectFox'],
            ['This chat has no EventBase collection to search, so /vf-search gives nothing.', 'VectFox'],
        ]);
    });

    it('stops a script when a search fails, giving it nothing', async () => {
        host.searchEventBaseAsReply.mockResolvedValueOnce({ ...FOUND, failureMessage: "Query embedding via 'openrouter' failed: 500" });
        await expect(run('who holds the key')).rejects.toThrow("/vf-search: a search failed, so it gives nothing: Query embedding via 'openrouter' failed: 500");
    });
});

describe('/vf-sync', () => {
    it("runs the Action page's Sync chat and answers how it went, once the run ends", async () => {
        host.syncOpenChat.mockResolvedValue('up-to-date');
        expect(await host.commands.get('vf-sync').callback({}, '')).toBe('up-to-date');
        expect(host.syncOpenChat).toHaveBeenCalledTimes(1);
    });

    it('lists every answer it can give, as /vf-vectorize does', () => {
        for (const word of ['read', 'up-to-date', 'cancelled', 'stopped', 'failed', 'busy', 'no-chat', 'no-collection', 'new-collection', 'no-model']) {
            expect(host.commands.get('vf-sync').returns).toContain(word);
            expect(host.commands.get('vf-vectorize').returns).toContain(word);
        }
    });
});

describe('/vf-vectorize', () => {
    const vectorize = named => host.commands.get('vf-vectorize').callback(named, '');

    it('takes start=, end= and again=, again left out as false', () => {
        const { namedArguments } = host.commands.get('vf-vectorize');
        expect(namedArguments.map(argument => [argument.name, argument.isRequired ?? false, argument.defaultValue ?? null])).toEqual([
            ['start', true, null], ['end', true, null], ['again', false, 'false'],
        ]);
        expect(namedArguments[2].choices.map(choice => choice.value)).toEqual(['false', 'true']);
    });

    it('reads the stretch its IDs name, the windows already read again with again=true, and answers how it went', async () => {
        host.vectorizeOpenChatStretch.mockResolvedValue('cancelled');
        expect(await vectorize({ start: '5', end: '9', again: 'false' })).toBe('cancelled');
        expect(host.vectorizeOpenChatStretch).toHaveBeenCalledWith({ startMessageId: 5, endMessageId: 9, isReadingAgain: false });
        await vectorize({ start: '0', end: '11', again: 'true' });
        expect(host.vectorizeOpenChatStretch).toHaveBeenLastCalledWith({ startMessageId: 0, endMessageId: 11, isReadingAgain: true });
    });

    it('stops the script on IDs it cannot read or another again=, reading nothing', async () => {
        await expect(vectorize({ end: '9', again: 'false' })).rejects.toThrow('/vf-vectorize: start= is left out; it takes the ID of the first message to read.');
        await expect(vectorize({ start: '5', end: '12', again: 'false' })).rejects.toThrow("/vf-vectorize: end=12 is past the chat's last message, #11.");
        await expect(vectorize({ start: '5', end: '9', again: 'yes' })).rejects.toThrow('/vf-vectorize: again= takes true or false, not "yes".');
        expect(host.vectorizeOpenChatStretch).not.toHaveBeenCalled();
    });

    it('says in a toast that it has nothing to read with no chat open', async () => {
        host.chatId = null;
        expect(await vectorize({ start: '5', end: '9', again: 'false' })).toBe('no-chat');
        expect(host.toastInfo).toHaveBeenCalledWith('No chat is open, so /vf-vectorize has nothing to read.', 'VectFox');
        expect(host.vectorizeOpenChatStretch).not.toHaveBeenCalled();
    });
});
