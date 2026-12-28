/**
 * Every settings panel handler runs Object.assign(extension_settings.vectfox, settings).
 * That line must never undo what other code stored since the page loaded.
 *
 * These tests run VectFox's real start-up in src/index.js and hand the object it gives
 * the panel to that same line. They also check that start-up deletes the settings only
 * ChunkBase read, and every per-chunk metadata key, before the defaults go in; the
 * connection defaults it fills in: a new install's LLM consumers and embedding start on a
 * SillyTavern profile, none chosen, and an existing install keeps the provider it saved
 * (connection plan §1, §3); that start-up schedules the one-time notice on manual
 * OpenRouter and vLLM with the store itself, unshown on an install that never saw it (row N1);
 * that it hands the LLM calls the public API's marker for VectFox's own requests, its switch off on a new install
 * (U1); that Search memory on each reply starts on, for a new install and one that saved none, and the prompt blocks' Role on System (§3.6 of
 * InternalProject/Vectfox/plans/slash-commands.md); that LoreBase's Pick timeout starts at 30 s the same way; that it
 * hands LoreBase's notification of a changed book the public API's announcement (W4 of
 * InternalProject/Vectfox/plans/executed/public-api-writes.md); that it hands the panel's PublicAPI page the public API's
 * answers to other extensions' writes, with Suppress all warnings off on a new install (W7); that it hands story
 * order the public API's message sources (H4); and that it registers VectFox's slash commands once (C1 of
 * InternalProject/Vectfox/plans/slash-commands.md).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const { panel } = vi.hoisted(() => ({ panel: { settings: null, noticeSettings: null } }));

vi.mock('../src/sillytavern/settings.js', () => ({
    extension_settings: {},
    saveSettingsDebounced: vi.fn(),
    saveSettings: vi.fn(),
}));
vi.mock('../src/sillytavern/log.js', () => ({
    log: { lifecycle: vi.fn(), verbose: vi.fn(), trace: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../src/sillytavern/chat.js', () => ({
    getContext: vi.fn(() => ({})),
    getCurrentChatId: vi.fn(() => null),
    chat_metadata: {},
}));
vi.mock('../src/sillytavern/events.js', () => ({
    eventSource: { on: vi.fn() },
    event_types: {},
}));
vi.mock('../src/sillytavern/prompt-injection.js', () => ({
    extension_prompt_roles: { SYSTEM: 0 },
    extension_prompt_types: { IN_CHAT: 1 },
}));
vi.mock('../src/sillytavern/extension-runtime.js', () => ({
    debounce: callback => callback,
    debounce_timeout: { relaxed: 1 },
}));
vi.mock('../src/sillytavern/user.js', () => ({ accountPersonaNames: () => ['Wren'], getCurrentUserHandle: () => 'wren' }));
vi.mock('../src/features/collections/index.js', () => ({
    accountHandlesOf: () => new Set(['wren']),
    isCollectionOfAccount: () => true,
    followChatRenameOfCollections: vi.fn(),
    migrateOldEnabledKeys: () => ({ migrated: 0 }),
    cleanupCorruptedCollections: vi.fn(),
    registerCollection: vi.fn(),
    setDeletedOrImportedCollectionCleanup: vi.fn(),
    setEventBaseWindowsForExport: vi.fn(),
}));
vi.mock('../src/features/eventbase/index.js', () => ({
    clearCachesForDeletedOrImportedCollection: vi.fn(),
    followCollectionInUse: vi.fn(),
    refreshWorldInfoEntryDepthCache: vi.fn(),
    runEventBaseReplyStep: vi.fn(),
    runAutoSync: vi.fn(),
    setEventBaseListeners: vi.fn(),
    setMemoryCutWarning: vi.fn(),
    showNoCollectionInUse: vi.fn(),
    windowsReadForExport: vi.fn(),
}));
vi.mock('../src/features/vector-backend/index.js', () => ({
    noticeQdrantFailure: vi.fn(),
    setInsertedCollectionRegistrar: vi.fn(),
    setPurgedCollectionListener: vi.fn(),
}));
vi.mock('../src/features/llm-provider/index.js', () => ({
    setLlmCallFinishedListener: vi.fn(),
    setOwnRequestMarker: vi.fn(),
}));
vi.mock('../src/shared/api-keys.js', () => ({
    migrateLegacyApiKeys: vi.fn(),
}));
vi.mock('../src/app/network-startup.js', () => ({
    runNetworkStartup: vi.fn(),
}));
vi.mock('../src/features/settings-panel/index.js', () => ({
    mountSettingsPanel: (_containerId, settings, callbacks) => { panel.settings = settings; panel.callbacks = callbacks; },
    mountWandMenu: vi.fn(),
    refreshAutoSyncCheckbox: vi.fn(),
    scheduleManualConnectionNotice: (settings) => { panel.noticeSettings = settings; },
}));
vi.mock('../src/features/reply-lore/index.js', () => ({
    initializeReplyLore: vi.fn(),
}));
vi.mock('../src/features/slash-commands/index.js', () => ({
    registerSlashCommands: vi.fn(),
}));
vi.mock('../src/features/public-api/index.js', () => ({
    announceCollectionInUseChanged: vi.fn(),
    announceEntityLoreChanged: vi.fn(),
    announceEventBaseEventsRemoved: vi.fn(),
    announceEventBaseRunEnded: vi.fn(),
    announceLlmCallFinished: vi.fn(),
    announceLoreBookChanged: vi.fn(),
    announcePublicApiReady: vi.fn(async () => {}),
    announcePurgedCollection: vi.fn(),
    areWriteQuestionsSuppressed: vi.fn(),
    askMessageSources: vi.fn(),
    askWriteGroupQuestion: vi.fn(),
    denyWriteGroup: vi.fn(),
    listWriteAnswers: vi.fn(),
    markOwnRequestWhenSwitchedOn: vi.fn(),
    onWriteAnswersChange: vi.fn(),
    publishPublicApi: vi.fn(),
}));
vi.mock('../src/shared/chat-messages.js', async importOriginal => ({ ...(await importOriginal()), setMessageSource: vi.fn() }));
vi.mock('../src/features/database-browser/index.js', () => ({
    initializeDatabaseBrowser: vi.fn(),
}));
vi.mock('../src/features/lorebase/index.js', () => ({
    KEY_CALLS_AT_ONCE_DEFAULT: 6,
    LORE_BUDGET_DEFAULT: 4000,
    PICK_LIMIT_DEFAULT: 6,
    PICK_TIMEOUT_SECONDS_DEFAULT: 30,
    initializeLoreBase: vi.fn(),
    onLoreBookChange: vi.fn(),
    prepareLoreBesideRetrieval: vi.fn(async () => {}),
}));
vi.mock('../src/features/entity-lore/index.js', () => ({
    ENTITY_LORE_SETTING: {
        enabled: 'entity_lore_enabled', writeAtEvents: 'entity_lore_write_at_events', catchUpEveryEvents: 'entity_lore_catch_up_every_events',
        maxTokens: 'entity_lore_max_tokens',
    },
    CATCH_UP_EVERY_EVENTS: { default: 30 },
    ENTITY_LORE_MAX_TOKENS: { default: 14000 },
    WRITE_AT_EVENTS: { default: 10 },
    onEntityLoreChange: vi.fn(),
    onEntityNameSplit: vi.fn(),
    onEntityNamesMerged: vi.fn(),
    onEventBaseRunEnded: vi.fn(),
}));
vi.mock('../src/features/keyword-search/index.js', () => ({
    CJK_TOKENIZER_MODES: { intl: 'intl', jieba: 'jieba', jieba_tw: 'jieba_tw' },
    setCjkTokenizerMode: vi.fn(),
    ensureJiebaTokenizerLoaded: vi.fn(async () => true),
    ensureJiebaTwLoaded: vi.fn(async () => true),
}));

const LIVE_COLLECTION = 'qdrant:vf_eventbase_qdrant_persona_story_chat-uuid';
const NEW_COLLECTION = 'qdrant:vf_eventbase_qdrant_persona_other-story_other-uuid';
const ORPHAN_COLLECTION = 'qdrant:vf_lorebook_qdrant_persona_story_1';
const THIS_CHAT = 'Story - this chat';
const EARLIER_CHAT = 'Story - earlier chat';

/** Loads the page: the store as it came from settings.json, then VectFox's real start-up. */
async function loadPage(storedSettings) {
    vi.resetModules();
    panel.settings = null;
    panel.noticeSettings = null;

    let runStartUp = null;
    vi.stubGlobal('window', {});
    vi.stubGlobal('jQuery', (callback) => { runStartUp = callback; });

    const { extension_settings } = await import('../src/sillytavern/settings.js');
    extension_settings.vectfox = storedSettings;

    await import('../src/index.js');
    await runStartUp();

    const metadata = await import('../src/features/collections/collection-metadata.js');
    const changeAnySetting = () => Object.assign(extension_settings.vectfox, panel.settings);
    return { extension_settings, metadata, changeAnySetting };
}

describe('settings panel write-back', () => {
    beforeEach(() => {
        vi.unstubAllGlobals();
    });

    it('keeps a lock set after the page loaded when a setting changes', async () => {
        const { metadata, changeAnySetting } = await loadPage({
            collections: { [LIVE_COLLECTION]: { lockedToChatIds: [EARLIER_CHAT] } },
        });

        metadata.setCollectionLock(LIVE_COLLECTION, THIS_CHAT);
        expect(metadata.isCollectionLockedToChat(LIVE_COLLECTION, THIS_CHAT)).toBe(true);

        changeAnySetting();

        expect(metadata.isCollectionLockedToChat(LIVE_COLLECTION, THIS_CHAT)).toBe(true);
        expect(metadata.isCollectionLockedToChat(LIVE_COLLECTION, EARLIER_CHAT)).toBe(true);
    });

    it('keeps metadata created and removed after the page loaded when a setting changes', async () => {
        const { extension_settings, metadata, changeAnySetting } = await loadPage({
            collections: { [LIVE_COLLECTION]: {}, [ORPHAN_COLLECTION]: {} },
        });

        metadata.ensureCollectionMeta(NEW_COLLECTION);
        metadata.cleanupOrphanedMeta([LIVE_COLLECTION, NEW_COLLECTION]);

        changeAnySetting();

        const collections = extension_settings.vectfox.collections;
        expect(collections[NEW_COLLECTION]).toBeDefined();
        expect(collections[ORPHAN_COLLECTION]).toBeUndefined();
    });

    it('keeps a lock set after a setting changed, then a second change', async () => {
        const { metadata, changeAnySetting } = await loadPage({
            collections: { [LIVE_COLLECTION]: {} },
        });

        changeAnySetting();
        metadata.setCollectionLock(LIVE_COLLECTION, THIS_CHAT);
        changeAnySetting();

        expect(metadata.isCollectionLockedToChat(LIVE_COLLECTION, THIS_CHAT)).toBe(true);
    });

    it('keeps a lock when the store held no collections at page load', async () => {
        const { metadata, changeAnySetting } = await loadPage({});

        metadata.setCollectionLock(LIVE_COLLECTION, THIS_CHAT);
        changeAnySetting();

        expect(metadata.isCollectionLockedToChat(LIVE_COLLECTION, THIS_CHAT)).toBe(true);
    });

    it('keeps a value other code wrote straight to the store when a setting changes', async () => {
        const { extension_settings, changeAnySetting } = await loadPage({ eventbase_window_size: 2 });

        extension_settings.vectfox.eventbase_window_size = 6;
        changeAnySetting();

        expect(extension_settings.vectfox.eventbase_window_size).toBe(6);
    });

    it('keeps a collection registry that discovery replaced when a setting changes', async () => {
        const { extension_settings, changeAnySetting } = await loadPage({
            vectfox_collection_registry: [LIVE_COLLECTION],
        });

        extension_settings.vectfox.vectfox_collection_registry = [LIVE_COLLECTION, NEW_COLLECTION];
        changeAnySetting();

        expect(extension_settings.vectfox.vectfox_collection_registry).toContain(NEW_COLLECTION);
    });

    it('gives a stored value priority over its default, and a missing one the default', async () => {
        await loadPage({ query: 4 });

        expect(panel.settings.query).toBe(4);
        expect(panel.settings.depth).toBe(2);
    });

    it('lets a migration read a saved key before the defaults go in', async () => {
        const { extension_settings } = await loadPage({ source: 'cohere' });

        expect(extension_settings.vectfox.embedding_provider).toBe('cohere');
        expect(extension_settings.vectfox.source).toBeUndefined();
    });

    it('deletes the settings only ChunkBase read, and each per-chunk metadata key, keeping the rest', async () => {
        const { extension_settings } = await loadPage({
            top_k: 25, score_threshold: 0.25, reformat_provider: 'openrouter', custom_stopwords: 'the, a',
            vectfox_chunk_meta_1042: { keywords: ['gate'] }, query: 4,
        });

        for (const key of ['top_k', 'score_threshold', 'reformat_provider', 'custom_stopwords', 'vectfox_chunk_meta_1042']) {
            expect(extension_settings.vectfox, key).not.toHaveProperty(key);
        }
        expect(extension_settings.vectfox.query).toBe(4);
    });
});

describe('connection defaults at start-up', () => {
    beforeEach(() => {
        vi.unstubAllGlobals();
    });

    it('starts a new install\'s EventBase model, StoryArc and embedding on a SillyTavern profile, none chosen, and Agent Mode on the EventBase model', async () => {
        const { extension_settings } = await loadPage({});
        expect(extension_settings.vectfox).toMatchObject({
            chat_provider: 'connection_profile', chat_connection_profile_id: '',
            story_arc_link_provider: 'connection_profile', story_arc_link_connection_profile_id: '',
            agent_provider: '', agent_connection_profile_id: '',
            embedding_provider: 'custom', embedding_connection_profile_id: '',
        });
        // No consumer reads an Auto-Reformat connection, so a new install has none.
        expect(Object.keys(extension_settings.vectfox).filter(key => key.startsWith('reformat_'))).toEqual([]);
    });

    it('schedules the notice on manual OpenRouter and vLLM with the store itself, unshown on an install that never saw it', async () => {
        const { extension_settings } = await loadPage({ chat_provider: 'openrouter' });
        expect(panel.noticeSettings).toBe(extension_settings.vectfox);
        expect(extension_settings.vectfox.has_shown_manual_connection_retirement_notice).toBe(false);
    });

    it('keeps the providers an existing install saved', async () => {
        const saved = { chat_provider: 'openrouter', story_arc_link_provider: 'vllm', embedding_provider: 'transformers' };
        const { extension_settings } = await loadPage(saved);
        expect(extension_settings.vectfox).toMatchObject(saved);
    });
});

describe('the mark on VectFox\'s own requests at start-up', () => {
    beforeEach(() => {
        vi.unstubAllGlobals();
    });

    it('hands the LLM calls the public API\'s marker, which marks only while the PublicAPI page\'s switch is on', async () => {
        await loadPage({});
        const { setOwnRequestMarker } = await import('../src/features/llm-provider/index.js');
        const { markOwnRequestWhenSwitchedOn } = await import('../src/features/public-api/index.js');
        expect(setOwnRequestMarker).toHaveBeenCalledWith(markOwnRequestWhenSwitchedOn);
    });

    it('starts the switch off on a new install, and keeps an install\'s saved switch', async () => {
        expect((await loadPage({})).extension_settings.vectfox.own_request_mark_enabled).toBe(false);
        expect((await loadPage({ own_request_mark_enabled: true })).extension_settings.vectfox.own_request_mark_enabled).toBe(true);
    });

    it('starts Search memory on each reply on for an install that saved none, and keeps an install\'s saved switch', async () => {
        expect((await loadPage({})).extension_settings.vectfox.should_search_eventbase_on_reply).toBe(true);
        expect((await loadPage({ should_search_eventbase_on_reply: false })).extension_settings.vectfox.should_search_eventbase_on_reply).toBe(false);
    });

    it("starts the blocks' Role on System on a new install and on one that chose its Position already, and keeps an install's saved role", async () => {
        expect((await loadPage({})).extension_settings.vectfox.injection_role).toBe(0);
        expect((await loadPage({ position: 1, depth: 4 })).extension_settings.vectfox.injection_role).toBe(0);
        expect((await loadPage({ injection_role: 1 })).extension_settings.vectfox.injection_role).toBe(1);
    });

    it("starts LoreBase's Pick timeout at 30 s on a new install and on one that saved other settings, and keeps an install's saved seconds", async () => {
        expect((await loadPage({})).extension_settings.vectfox.lorebase_pick_timeout_seconds).toBe(30);
        expect((await loadPage({ lorebase_enabled: true })).extension_settings.vectfox.lorebase_pick_timeout_seconds).toBe(30);
        expect((await loadPage({ lorebase_pick_timeout_seconds: 120 })).extension_settings.vectfox.lorebase_pick_timeout_seconds).toBe(120);
    });

    it("starts Entity-Lore's Max tokens at 14,000 on a new install and on one that uses Entity-Lore already, and keeps an install's saved tokens", async () => {
        expect((await loadPage({})).extension_settings.vectfox.entity_lore_max_tokens).toBe(14000);
        expect((await loadPage({ entity_lore_enabled: true, entity_lore_write_at_events: 5 })).extension_settings.vectfox.entity_lore_max_tokens).toBe(14000);
        expect((await loadPage({ entity_lore_max_tokens: 24000 })).extension_settings.vectfox.entity_lore_max_tokens).toBe(24000);
    });
});

describe("the PublicAPI page's writes card at start-up", () => {
    beforeEach(() => {
        vi.unstubAllGlobals();
    });

    it("hands the settings panel the public API's answers to other extensions' writes and its reader of Suppress all warnings", async () => {
        await loadPage({});
        const publicApi = await import('../src/features/public-api/index.js');
        expect(panel.callbacks.publicApiWrites).toEqual({
            listWriteAnswers: publicApi.listWriteAnswers,
            denyWriteGroup: publicApi.denyWriteGroup,
            askWriteGroupQuestion: publicApi.askWriteGroupQuestion,
            onWriteAnswersChange: publicApi.onWriteAnswersChange,
            areWriteQuestionsSuppressed: publicApi.areWriteQuestionsSuppressed,
        });
    });

    it('starts Suppress all warnings off on a new install, and keeps an install\'s saved switch', async () => {
        expect((await loadPage({})).extension_settings.vectfox.public_api_write_questions_suppressed).toBe(false);
        expect((await loadPage({ public_api_write_questions_suppressed: true })).extension_settings.vectfox.public_api_write_questions_suppressed).toBe(true);
    });
});

describe("LoreBase's changed books at start-up", () => {
    beforeEach(() => {
        vi.unstubAllGlobals();
    });

    it("hands LoreBase's notification of a changed book the public API's announcement, which sends it on as vectfox_lorebase_book_changed", async () => {
        await loadPage({});
        const { onLoreBookChange } = await import('../src/features/lorebase/index.js');
        const { announceLoreBookChanged } = await import('../src/features/public-api/index.js');
        expect(onLoreBookChange).toHaveBeenCalledWith(announceLoreBookChanged);
    });
});

describe("Entity-Lore's changes at start-up", () => {
    beforeEach(() => {
        vi.unstubAllGlobals();
    });

    it("hands Entity-Lore's notification of a changed chat the public API's announcement, which sends it on as vectfox_entitylore_changed", async () => {
        await loadPage({});
        const { onEntityLoreChange } = await import('../src/features/entity-lore/index.js');
        const { announceEntityLoreChanged } = await import('../src/features/public-api/index.js');
        expect(onEntityLoreChange).toHaveBeenCalledWith(announceEntityLoreChanged);
    });
});

describe('the message sources at start-up', () => {
    beforeEach(() => {
        vi.unstubAllGlobals();
    });

    it('hands story order the public API\'s message sources, so a summary another extension answers for reads as its messages', async () => {
        await loadPage({});
        const { setMessageSource } = await import('../src/shared/chat-messages.js');
        const { askMessageSources } = await import('../src/features/public-api/index.js');
        expect(setMessageSource).toHaveBeenCalledWith(askMessageSources);
    });
});

describe('the slash commands at start-up', () => {
    beforeEach(() => {
        vi.unstubAllGlobals();
    });

    it('registers VectFox\'s slash commands once', async () => {
        const { registerSlashCommands } = await import('../src/features/slash-commands/index.js');
        registerSlashCommands.mockClear();
        await loadPage({});
        expect(registerSlashCommands).toHaveBeenCalledTimes(1);
    });
});
