/**
 * The public API's pure parts: its version, the events it emits, the groups it serves, the reasons, settings,
 * EventBase events, LoreBase books, entries and writes, and Entity-Lore characters and runs its calls answer with, the
 * changes an event's edit takes,
 * what a message source's answer says, the mark on VectFox's own requests, readiness and the shape of the `VectFox`
 * object (§4, §5.2, §5.3 and §5.4 of InternalProject/Vectfox/plans/executed/vectfox-public-api.md, and §3 to §6 of
 * InternalProject/Vectfox/plans/public-api-writes.md). No host imports: public-api.js publishes the object, answers its
 * calls, asks the message sources and emits the events.
 */

import { normalizeStringList } from '../../shared/string-list.js';

/**
 * The API's version, semver. A minor version only adds a method, event, field or reason; a removed, renamed or changed
 * name raises the major version at once, and no code keeps the old name working. A reader compares the major only.
 */
export const PUBLIC_API_VERSION = '1.5.0';

/** The events VectFox emits on SillyTavern's eventSource, by name. */
export const PUBLIC_EVENTS = Object.freeze({
    ready: 'vectfox_ready',
    eventBaseSynced: 'vectfox_eventbase_synced',
    eventBaseEventsDeleted: 'vectfox_eventbase_events_deleted',
    eventBaseCollectionChanged: 'vectfox_eventbase_collection_changed',
    llmCallFinished: 'vectfox_llm_call_finished',
    loreBaseBookChanged: 'vectfox_lorebase_book_changed',
    entityLoreChanged: 'vectfox_entitylore_changed',
});

/** The groups this build serves, so a consumer checks once instead of probing each method. */
export const PUBLIC_API_CAPABILITIES = Object.freeze([
    'events', 'chat', 'settings', 'eventbase.read', 'chat.messageSource', 'eventbase.collections', 'eventbase.write', 'lorebase.read',
    'lorebase.write', 'entitylore.read', 'entitylore.write',
]);

/**
 * Why a call answered no (§4.2, and §5 of the writes plan): VectFox has not finished starting up; no chat is open, or
 * not the one named; the chat uses no collection, or the one named is not the chat's; the backend keeps no change
 * numbers to read EventBase's feed by, or none of LoreBase's keys and vectors; the read did not reach the events or
 * the book; the user said no to this write, or to its group this page load; the collection holds no event of the ID
 * named; the write did not get through; SillyTavern has no lorebook of the name given; LoreBase is writing, or the
 * selection screen shows the book; the book has no selection of the ID given; the book has no entry of the uid given,
 * or that uid now holds an entry of another title; the selection is the book's last; Entity-Lore cannot do it now, as it
 * is off or blocked, writing already, or the character's state offers no such button; or the open chat's Entity-Lore
 * counts no character of the name given.
 */
export const PUBLIC_API_REASONS = Object.freeze({
    notReady: 'not-ready',
    noChat: 'no-chat',
    noCollection: 'no-collection',
    backendUnsupported: 'backend-unsupported',
    readFailed: 'read-failed',
    declined: 'declined',
    noEvent: 'no-event',
    writeFailed: 'write-failed',
    noBook: 'no-book',
    busy: 'busy',
    noSelection: 'no-selection',
    noEntry: 'no-entry',
    entryChanged: 'entry-changed',
    lastSelection: 'last-selection',
    entityLoreBlocked: 'entitylore-blocked',
    noCharacter: 'no-character',
});

/**
 * The fields of each event `eventBase.listEvents()` gives, each public name with the feed's field it reads
 * (features/eventbase/eventbase-feed.js). A public name stays when its field is renamed inside VectFox.
 */
export const PUBLIC_EVENT_FIELDS = Object.freeze({
    eventId: 'event_id',
    summary: 'summary',
    cause: 'cause',
    result: 'result',
    characters: 'characters',
    locations: 'locations',
    importance: 'importance',
    storyTime: 'DateTime',
    sceneTime: 'scene_time',
    windowStart: 'source_window_start',
    windowEnd: 'source_window_end',
    cursor: 'change_number',
});

/**
 * The fields `eventBase.updateEvent()` takes, by their public names (PUBLIC_EVENT_FIELDS): an event's story. Its ID,
 * its windows and its cursor are VectFox's, and StoryArc's links are not among them.
 */
export const PUBLIC_EDITABLE_EVENT_FIELDS = Object.freeze([
    'summary', 'cause', 'result', 'characters', 'locations', 'importance', 'storyTime', 'sceneTime',
]);

/**
 * The settings getSettingsSnapshot() reads by key, each public name with the setting it reads: ghosting, Summarizer
 * Injection and auto-sync's window. Beside them the snapshot gives `enabled`, VectFox's own switch, which is read
 * through its gate, `requestMarkEnabled`, the PublicAPI page's switch, read as the marker reads it
 * (isOwnRequestMarkOn), and `writeQuestionsSuppressed`, Suppress all warnings, read as the write questions read it
 * (areWriteQuestionsSuppressed). A public name stays when its setting is renamed inside VectFox, and none of them is a
 * key or key ID.
 */
export const PUBLIC_SETTINGS = Object.freeze({
    ghostingEnabled: 'eventbase_ghost_enabled',
    ghostingKeepRecent: 'eventbase_ghost_keep_recent',
    ghostingBatchSize: 'eventbase_ghost_batch_size',
    summarizerInjectionEnabled: 'summarizer_injection_enabled',
    summarizerInjectionCount: 'summarizer_injection_count',
    summarizerInjectionFullDetail: 'summarizer_injection_full_detail',
    summarizerInjectionMaxChars: 'summarizer_injection_max_chars',
    autoSyncWindowTurns: 'eventbase_autosync_window_turns',
    autoSyncSettleLag: 'eventbase_autosync_settle_lag',
});

/**
 * Whether VectFox emits an event of this name.
 * @param {string} name
 * @returns {boolean}
 */
export function isPublicEventName(name) {
    return Object.values(PUBLIC_EVENTS).includes(name);
}

/**
 * The payload of `vectfox_ready`, frozen so no listener changes what the next one reads.
 * @returns {Readonly<{apiVersion: string}>}
 */
export function readyPayload() {
    return Object.freeze({ apiVersion: PUBLIC_API_VERSION });
}

/**
 * The payload of `vectfox_eventbase_synced`: an EventBase run ended, finished, stopped or failed. Every payload below
 * takes its fields by name, so nothing else the caller holds reaches a listener, and is frozen.
 * @param {{chatId: string|null, collectionId: string, eventsAdded: number, windowsProcessed: number}} run - chatId:
 *   the chat the collection belongs to; eventsAdded: the events the run stored; windowsProcessed: the windows it read
 * @returns {Readonly<object>}
 */
export function eventBaseSyncedPayload({ chatId, collectionId, eventsAdded, windowsProcessed }) {
    return Object.freeze({ chatId: chatId ?? null, collectionId, eventsAdded, windowsProcessed });
}

/**
 * The payload of `vectfox_eventbase_events_deleted`: events removed from a collection.
 * @param {{chatId: string|null, collectionId: string, eventIds: string[]|null}} removal - eventIds: the removed
 *   events' IDs, null when the whole collection was emptied
 * @returns {Readonly<object>}
 */
export function eventBaseEventsDeletedPayload({ chatId, collectionId, eventIds }) {
    return Object.freeze({ chatId: chatId ?? null, collectionId, eventIds: eventIds === null ? null : Object.freeze([...eventIds]) });
}

/**
 * The payload of `vectfox_eventbase_collection_changed`: the collection the open chat uses changed, or another chat
 * opened.
 * @param {{chatId: string|null, collectionId: string|null}} inUse - chatId: the open chat, null with none open;
 *   collectionId: the collection it uses, null with none
 * @returns {Readonly<object>}
 */
export function eventBaseCollectionChangedPayload({ chatId, collectionId }) {
    return Object.freeze({ chatId: chatId ?? null, collectionId: collectionId ?? null });
}

/**
 * The payload of `vectfox_lorebase_book_changed`: a lorebook's LoreBase record or keys changed, and the changes
 * settled.
 * @param {{bookName: string}} change
 * @returns {Readonly<object>}
 */
export function loreBaseBookChangedPayload({ bookName }) {
    return Object.freeze({ bookName });
}

/**
 * The payload of `vectfox_entitylore_changed`: a chat's Entity-Lore changed, as a run ended or its record changed.
 * @param {{chatId: string|null}} change - chatId: the chat's UUID, null with no chat open
 * @returns {Readonly<object>}
 */
export function entityLoreChangedPayload({ chatId }) {
    return Object.freeze({ chatId: chatId ?? null });
}

/**
 * The payload of `vectfox_llm_call_finished`: one of VectFox's LLM calls ended. `usage` is there only when the reply
 * reported its tokens. No key or key ID: only the fields below are taken.
 * @param {object} call - As llm-provider reports it
 * @param {string} call.feature - 'eventbase', 'lorebase', 'storyarc' or 'agent'
 * @param {string} call.connection - 'profile' or 'manual'
 * @param {string|null} call.profileName
 * @param {string|null} call.provider
 * @param {string|null} call.model
 * @param {number} call.durationMs
 * @param {string} call.outcome - 'ok', 'timed-out' or 'failed'
 * @param {{prompt_tokens: number|null, completion_tokens: number|null, total_tokens: number|null,
 *   cached_tokens: number|null}|null} call.usage
 * @returns {Readonly<object>}
 */
export function llmCallFinishedPayload({ feature, connection, profileName, provider, model, durationMs, outcome, usage }) {
    return Object.freeze({
        feature,
        connection,
        profileName: profileName ?? null,
        provider: provider ?? null,
        model: model ?? null,
        durationMs,
        outcome,
        ...(usage ? {
            usage: Object.freeze({
                promptTokens: usage.prompt_tokens ?? null,
                completionTokens: usage.completion_tokens ?? null,
                totalTokens: usage.total_tokens ?? null,
                cachedTokens: usage.cached_tokens ?? null,
            }),
        } : {}),
    });
}

/**
 * The key of the mark VectFox writes on each of its own requests (D11, §4.3): a `Symbol.for` key, so a usage tracker
 * that watches fetch makes the same symbol and reads the mark with no import.
 */
const OWN_REQUEST_MARK = Symbol.for('vectfox.internal-request');

/**
 * Writes VectFox's mark on the signal one of its own requests is sent with, before it is sent:
 * `{ label: 'VectFox <feature>' }`, frozen, under OWN_REQUEST_MARK and not enumerable. The signal reaches fetch in its
 * init on every route, SillyTavern's fetch for a profile's request included, so a usage tracker reads the mark at
 * `init.signal`, and the request's body and headers stay as they are.
 * @param {AbortSignal} signal - The signal the request is sent with
 * @param {string} feature - The feature the call is made for, as `vectfox_llm_call_finished` names it
 */
export function markOwnRequest(signal, feature) {
    Object.defineProperty(signal, OWN_REQUEST_MARK, { value: Object.freeze({ label: `VectFox ${feature}` }) });
}

/**
 * Whether VectFox marks its LLM calls' requests: the PublicAPI page's switch, `own_request_mark_enabled`, on only when
 * set to true, so a store that never saved it reads off. The marker and the settings snapshot both ask here, so a
 * tracker reads what the marker does. Only the user changes the switch: the API has no call for it.
 * @param {object|null} settings - VectFox settings
 * @returns {boolean}
 */
export function isOwnRequestMarkOn(settings) {
    return settings?.own_request_mark_enabled === true;
}

/**
 * Whether other extensions' writes go through with no question: Suppress all warnings,
 * `public_api_write_questions_suppressed`, on only when set to true, so a store that never saved it reads off. The
 * write questions and the settings snapshot both ask here. Only the user changes it: the API has no call for it.
 * @param {object|null} settings - VectFox settings
 * @returns {boolean}
 */
export function areWriteQuestionsSuppressed(settings) {
    return settings?.public_api_write_questions_suppressed === true;
}

/**
 * A call's answer of no, frozen. A call never throws for a state it expects (§4.2).
 * @param {string} reason - One of PUBLIC_API_REASONS
 * @returns {Readonly<{ok: false, reason: string}>}
 */
export function refusal(reason) {
    return Object.freeze({ ok: false, reason });
}

/**
 * The answer of `chat.getChatId()`.
 * @param {string|null} chatId - The open chat's UUID, null with none open
 * @returns {Readonly<object>} `{ ok: true, chatId }`, or a refusal with `no-chat`
 */
export function chatIdAnswer(chatId) {
    return chatId ? Object.freeze({ ok: true, chatId }) : refusal(PUBLIC_API_REASONS.noChat);
}

/**
 * The answer of `chat.getCollectionInUse()`.
 * @param {{chatId: string|null, collectionId: string|null}} inUse - The open chat and the collection it uses
 * @returns {Readonly<object>} `{ ok: true, collectionId }`, or a refusal with `no-chat` or `no-collection`
 */
export function collectionInUseAnswer({ chatId, collectionId }) {
    if (!chatId) return refusal(PUBLIC_API_REASONS.noChat);
    if (!collectionId) return refusal(PUBLIC_API_REASONS.noCollection);
    return Object.freeze({ ok: true, collectionId });
}

/**
 * The answer of `getSettingsSnapshot()`: whether VectFox is switched on, the settings PUBLIC_SETTINGS lists, as they
 * are when asked, by their public names, whether VectFox marks its LLM calls' requests, and whether other extensions'
 * writes go through with no question, frozen. A setting VectFox does not hold reads as null. A copy: nothing written to
 * it reaches VectFox's settings.
 * @param {object} settings - VectFox settings
 * @param {{isEnabled: boolean}} gate - isEnabled: VectFox's switch, as its gate reads it
 * @returns {Readonly<{ok: true, settings: Readonly<object>}>}
 */
export function settingsSnapshotAnswer(settings, { isEnabled }) {
    const listed = Object.fromEntries(Object.entries(PUBLIC_SETTINGS).map(([name, key]) => [name, settings[key] ?? null]));
    return Object.freeze({
        ok: true,
        settings: Object.freeze({
            enabled: isEnabled, ...listed, requestMarkEnabled: isOwnRequestMarkOn(settings),
            writeQuestionsSuppressed: areWriteQuestionsSuppressed(settings),
        }),
    });
}

/**
 * What a message source's answer for one message says (§5.4): null for an ordinary message, else the messages a
 * summary stands for, none for a summary of messages still in the chat or of none. Anything else is no answer, and
 * `problem` says what it was, for the console. The messages are the source's own, so nothing here copies or freezes
 * them.
 * @param {unknown} answer - What originalsOf returned
 * @returns {{originals: object[]|null}|{problem: string}}
 */
export function messageSourceAnswerOf(answer) {
    if (answer === null) return { originals: null };
    if (typeof answer?.then === 'function') return { problem: 'answered a promise, where it must answer at once' };
    if (!Array.isArray(answer)) {
        const kind = answer === undefined ? 'undefined' : `${/^[aeiou]/.test(typeof answer) ? 'an' : 'a'} ${typeof answer}`;
        return { problem: `answered ${kind}, where null or a list of messages was expected` };
    }
    if (answer.some(original => !original || typeof original !== 'object' || Array.isArray(original))) {
        return { problem: 'answered a list holding something that is not a message' };
    }
    return { originals: answer };
}

/**
 * One event of the feed by its public names, frozen, its lists copied and frozen too.
 * @param {object} event - As the feed gives it (features/eventbase/eventbase-feed.js)
 * @returns {Readonly<object>}
 */
function publicEventOf(event) {
    return Object.freeze(Object.fromEntries(Object.entries(PUBLIC_EVENT_FIELDS).map(([name, field]) => {
        const value = event[field];
        return [name, Array.isArray(value) ? Object.freeze([...value]) : value];
    })));
}

/**
 * The answer of `eventBase.listEvents()`: what changed in one EventBase collection after a change number, or every
 * event it holds with no number, frozen throughout.
 * @param {object} feed - As the feed gives it, with the collection it read
 * @param {string} feed.collectionId
 * @param {number|string} feed.schemaVersion - EventBase's schema version
 * @param {object[]} feed.events
 * @param {string[]} feed.removedEventIds
 * @param {boolean} feed.emptied
 * @param {number} feed.cursor
 * @param {boolean} feed.hasMore
 * @returns {Readonly<object>} `{ ok: true, schemaVersion, collectionId, events, removedEventIds, emptied, cursor, hasMore }`
 */
export function eventFeedAnswer({ collectionId, schemaVersion, events, removedEventIds, emptied, cursor, hasMore }) {
    return Object.freeze({
        ok: true,
        schemaVersion: String(schemaVersion),
        collectionId,
        events: Object.freeze(events.map(publicEventOf)),
        removedEventIds: Object.freeze([...removedEventIds]),
        emptied,
        cursor,
        hasMore,
    });
}

/**
 * The answer of `eventBase.listCollections()`: the open chat's own EventBase collections, each by its ID and name, and
 * whether it is the one the chat uses, frozen throughout.
 * @param {{chatId: string, collections: Array<{collectionId: string, name: string, isInUse: boolean}>}} listing
 * @returns {Readonly<object>} `{ ok: true, chatId, collections }`
 */
export function collectionsAnswer({ chatId, collections }) {
    return Object.freeze({
        ok: true,
        chatId,
        collections: Object.freeze(collections.map(({ collectionId, name, isInUse }) => Object.freeze({ collectionId, name, isInUse }))),
    });
}

/**
 * The answer of a write that went through, frozen.
 * @returns {Readonly<{ok: true}>}
 */
export function writtenAnswer() {
    return Object.freeze({ ok: true });
}

/**
 * The answer of `loreBase.newSelection()`: the selection made, by its ID and name, frozen.
 * @param {{id: string, name: string}} selection - As LoreBase's record keeps it
 * @returns {Readonly<{ok: true, selectionId: string, name: string}>}
 */
export function newSelectionAnswer({ id, name }) {
    return Object.freeze({ ok: true, selectionId: id, name });
}

/**
 * The answer of `loreBase.setKeys()` and `loreBase.regenerateKeys()`: the entry's keys as stored, frozen.
 * @param {string[]} keys
 * @returns {Readonly<{ok: true, keys: ReadonlyArray<string>}>}
 */
export function storedKeysAnswer(keys) {
    return Object.freeze({ ok: true, keys: Object.freeze([...keys]) });
}

/**
 * The answer of `loreBase.writeMissing()`: how many entries' keys and vectors the run wrote, and how many failed or
 * were stopped, each entry counted once, frozen.
 * @param {{keysWritten: number, vectorsWritten: number, failed: number, stopped: number}} outcome - As the run gives it
 * @returns {Readonly<object>} `{ ok: true, keysWritten, vectorsWritten, failed, stopped }`
 */
export function writeMissingAnswer({ keysWritten, vectorsWritten, failed, stopped }) {
    return Object.freeze({ ok: true, keysWritten, vectorsWritten, failed, stopped });
}

/**
 * A call's request, which must be an object.
 * @param {unknown} request
 * @param {string} call - The call, as its TypeError names it
 * @param {string} shape - What it takes, as its TypeError names it
 * @returns {object}
 * @throws {TypeError}
 */
export function requestObjectOf(request, call, shape) {
    if (!request || typeof request !== 'object' || Array.isArray(request)) throw new TypeError(`${call}: pass an object, ${shape}`);
    return request;
}

/**
 * Where an entry's keys stand, each of LoreBase's states (keyStateOf in features/lorebase/lorebase-keys.js) by its
 * public name: stored, an empty list too when the model found nothing to key; being written; failed this page load; or
 * none stored. A public name stays when its state is renamed inside VectFox.
 */
export const PUBLIC_KEY_STATES = Object.freeze({ ready: 'ready', writing: 'writing', failed: 'failed', missing: 'missing' });

/**
 * Where an entry's vectors stand, each of LoreBase's states (vectorStateOf in features/lorebase/lorebase-vectors.js) by
 * its public name: every part stored by the embedding model set now; being written; failed this page load; stored by
 * another embedding model; none stored; or not known, when VectFox let go of its read of the book's vectors as it
 * answered, as an edit of the book right then makes it.
 */
export const PUBLIC_VECTOR_STATES = Object.freeze({
    ready: 'ready', writing: 'writing', failed: 'failed', 'other-model': 'other-model', missing: 'missing', unknown: 'unknown',
});

/**
 * Where a character of the open chat stands for Entity-Lore, each of its states (ENTITY_STATE in
 * features/entity-lore/entity-lore-core.js) by its public name: too few events yet; due its first entry; written; due to
 * catch up; due to be rewritten, as its names changed; edited by the user; deleted by the user; not a named character;
 * another name of another character; another name of an entry in another book; left out, as the chat's own character,
 * the persona, in a lorebook or in a character card; or locked. A public name stays when its state is renamed inside
 * VectFox.
 */
export const PUBLIC_ENTITY_STATES = Object.freeze({
    waiting: 'waiting', due: 'due', written: 'written', catch_up_due: 'catch-up-due', rewrite_due: 'rewrite-due',
    edited_by_user: 'edited-by-user', deleted_by_user: 'deleted-by-user', not_named: 'not-named', same_as: 'same-as',
    in_lorebook: 'in-lorebook', excluded: 'excluded', locked: 'locked',
});

/**
 * The public name of one of LoreBase's or Entity-Lore's states.
 * @param {Readonly<Record<string, string>>} states - PUBLIC_KEY_STATES, PUBLIC_VECTOR_STATES or PUBLIC_ENTITY_STATES
 * @param {string} status - The state as LoreBase or Entity-Lore gives it
 * @returns {string}
 * @throws {Error} For a state with no public name, a bug in VectFox
 */
function publicStateOf(states, status) {
    if (!Object.hasOwn(states, status)) throw new Error(`VectFox public API: the state '${status}' has no public name`);
    return states[status];
}

/**
 * The answer of `loreBase.listBooks()`: every lorebook with a LoreBase record, each with its selections by their
 * public names and whether each is the one the open chat uses, frozen throughout. A selection's entries are their uids
 * as numbers, as SillyTavern gives an entry's; its chats are SillyTavern's chat file names, and its characters their
 * avatar file names, as LoreBase locks them.
 * @param {Array<{bookName: string, selections: Array<{id: string, name: string, entryUids: string[],
 *   pinnedSections: string[], lockedToChatIds: string[], lockedToCharacterAvatars: string[], isInUse: boolean}>}>} books
 * @returns {Readonly<object>} `{ ok: true, books }`
 */
export function loreBooksAnswer(books) {
    return Object.freeze({
        ok: true,
        books: Object.freeze(books.map(({ bookName, selections }) => Object.freeze({
            bookName,
            selections: Object.freeze(selections.map(selection => Object.freeze({
                selectionId: selection.id,
                name: selection.name,
                entryUids: Object.freeze(selection.entryUids.map(Number)),
                pinnedSections: Object.freeze([...selection.pinnedSections]),
                lockedToChatFileNames: Object.freeze([...selection.lockedToChatIds]),
                lockedToCharacterAvatars: Object.freeze([...selection.lockedToCharacterAvatars]),
                isInUse: selection.isInUse,
            }))),
        }))),
    });
}

/**
 * The answer of `loreBase.readBook()`: each entry of the book, with its uid, its title, whether LoreBase decides it,
 * its keys, where its keys and its vectors stand by their public names, and whether it is ready, frozen throughout.
 * @param {{bookName: string, entries: Array<{uid: number, title: string, isDecided: boolean, keys: string[],
 *   keyStatus: string, vectorStatus: string, isReady: boolean}>}} book
 * @returns {Readonly<object>} `{ ok: true, bookName, entries }`
 * @throws {Error} For a state with no public name, a bug in VectFox
 */
export function loreBookAnswer({ bookName, entries }) {
    return Object.freeze({
        ok: true,
        bookName,
        entries: Object.freeze(entries.map(entry => Object.freeze({
            uid: entry.uid,
            title: entry.title,
            isDecided: entry.isDecided,
            keys: Object.freeze([...entry.keys]),
            keyState: publicStateOf(PUBLIC_KEY_STATES, entry.keyStatus),
            vectorState: publicStateOf(PUBLIC_VECTOR_STATES, entry.vectorStatus),
            isReady: entry.isReady,
        }))),
    });
}

/**
 * The answer of `entityLore.listCharacters()`: the open chat's characters as the Entity-Lore card reads them, each with
 * its names, how many events name it, its state by its public name, whether it is locked, and its entry by its book
 * and uid, frozen throughout.
 * @param {{chatId: string, bookName: string, isBookMade: boolean, characters: Array<{name: string, otherNames: string[],
 *   eventCount: number, state: string, entry: {bookName: string, uid: number}|null}>}} reading - chatId: the chat's UUID;
 *   bookName: the chat's own book, the one its first entry makes while isBookMade is false
 * @returns {Readonly<object>} `{ ok: true, chatId, bookName, isBookMade, characters }`
 * @throws {Error} For a state with no public name, a bug in VectFox
 */
export function entityLoreCharactersAnswer({ chatId, bookName, isBookMade, characters }) {
    return Object.freeze({
        ok: true,
        chatId,
        bookName,
        isBookMade,
        characters: Object.freeze(characters.map((character) => {
            const state = publicStateOf(PUBLIC_ENTITY_STATES, character.state);
            return Object.freeze({
                name: character.name,
                otherNames: Object.freeze([...character.otherNames]),
                eventCount: character.eventCount,
                state,
                isLocked: state === PUBLIC_ENTITY_STATES.locked,
                entry: character.entry ? Object.freeze({ bookName: character.entry.bookName, uid: character.entry.uid }) : null,
            });
        })),
    });
}

/**
 * The answer of `entityLore.writeNow()`, `catchUp()` and `runNow()` once their run ends: how many entries it wrote new,
 * caught up and rewrote, and how many failed, frozen.
 * @param {{written: number, caughtUp: number, rewritten: number, failed: number}} outcome - As the run counts them
 * @returns {Readonly<object>} `{ ok: true, written, caughtUp, rewritten, failed }`
 */
export function entityLoreRunAnswer({ written, caughtUp, rewritten, failed }) {
    return Object.freeze({ ok: true, written, caughtUp, rewritten, failed });
}

/** How many characters an event's scene time holds, as EventBase stores it (validateEvent). */
const SCENE_TIME_MAX_LENGTH = 100;

/** The fields of an event's text that hold a line each, so a value of theirs must be one line. */
const ONE_LINE_FIELDS = new Set(['summary', 'cause', 'result', 'sceneTime']);

/**
 * One changed field's value as EventBase stores it, read from what `eventBase.updateEvent()` was given.
 * @param {string} name - A public name of PUBLIC_EDITABLE_EVENT_FIELDS
 * @param {unknown} value
 * @returns {unknown}
 * @throws {TypeError} When the value cannot be the field's
 */
function storedEventValueOf(name, value) {
    const call = 'VectFox.eventBase.updateEvent()';
    if (name === 'importance') {
        if (!Number.isInteger(value) || value < 1 || value > 10) throw new TypeError(`${call}: importance must be a whole number from 1 to 10`);
        return value;
    }
    if (name === 'characters' || name === 'locations') {
        if (!Array.isArray(value) || value.some(member => typeof member !== 'string' || /[\r\n]/.test(member))) {
            throw new TypeError(`${call}: ${name} must be a list of names, each a string on one line`);
        }
        return normalizeStringList(value);
    }
    if (name === 'storyTime') {
        if (value === null || value === '') return null;
        const time = typeof value === 'string' ? Date.parse(value) : Number.NaN;
        if (Number.isNaN(time)) throw new TypeError(`${call}: storyTime must be an ISO 8601 date and time, or null to clear it`);
        return new Date(time).toISOString();
    }
    if (typeof value !== 'string') throw new TypeError(`${call}: ${name} must be a string`);
    if (ONE_LINE_FIELDS.has(name) && /[\r\n]/.test(value)) {
        throw new TypeError(`${call}: ${name} must be one line, as each field is a line of the event's stored text`);
    }
    const text = value.trim();
    if (name === 'summary' && !text) throw new TypeError(`${call}: summary must not be empty`);
    if (name === 'sceneTime' && Array.from(text).length > SCENE_TIME_MAX_LENGTH) {
        throw new TypeError(`${call}: sceneTime must be at most ${SCENE_TIME_MAX_LENGTH} characters`);
    }
    return text;
}

/**
 * The changes `eventBase.updateEvent()` was given, by their stored names (PUBLIC_EVENT_FIELDS), each as EventBase
 * stores it: strings trimmed, name lists without blanks or repeats, a story time as ISO 8601.
 * @param {unknown} changes - Some of PUBLIC_EDITABLE_EVENT_FIELDS, by their public names
 * @returns {object}
 * @throws {TypeError} When the changes cannot be right, a bug in the calling code: not an object, no field, a field
 *   it does not take (StoryArc's links among them), or a value the field cannot hold
 */
export function eventChangesOf(changes) {
    const call = 'VectFox.eventBase.updateEvent()';
    if (!changes || typeof changes !== 'object' || Array.isArray(changes)) {
        throw new TypeError(`${call}: changes must be an object of the fields to change, by their names in listEvents`);
    }
    const names = Object.keys(changes);
    if (!names.length) throw new TypeError(`${call}: changes holds no field to change`);
    const fields = {};
    for (const name of names) {
        if (!PUBLIC_EDITABLE_EVENT_FIELDS.includes(name)) {
            throw new TypeError(`${call}: '${name}' is not a field it changes. It takes ${PUBLIC_EDITABLE_EVENT_FIELDS.join(', ')}; StoryArc's links are not written through it`);
        }
        fields[PUBLIC_EVENT_FIELDS[name]] = storedEventValueOf(name, changes[name]);
    }
    return fields;
}

/**
 * Readiness: false until VectFox's initialization ends, then true for good. `whenReady()` gives one promise, which
 * resolves then; `markReady()` says whether this call made VectFox ready, so it is announced once.
 * @returns {{isReady: () => boolean, whenReady: () => Promise<void>, markReady: () => boolean}}
 */
export function createReadiness() {
    let isReadyNow = false;
    let resolveReady;
    const readyPromise = new Promise((resolve) => { resolveReady = resolve; });
    return {
        isReady: () => isReadyNow,
        whenReady: () => readyPromise,
        markReady: () => {
            if (isReadyNow) return false;
            isReadyNow = true;
            resolveReady();
            return true;
        },
    };
}

/**
 * The frozen `VectFox` object (§4.1, §5.2, §5.3, §5.4, and §3.1 to §3.3 and §4.1 to §4.3 of the writes plan). `extensionVersion`
 * is read when asked: the manifest's version once start-up has read it, null before then or when it could not be read.
 * @param {object} parts
 * @param {ReturnType<typeof createReadiness>} parts.readiness
 * @param {() => (string|null)} parts.readExtensionVersion
 * @param {(name: string, handler: Function) => (() => void)} parts.on - Subscribes; returns its own unsubscribe
 * @param {(name: string, handler: Function) => void} parts.off
 * @param {{getChatId: () => object, getCollectionInUse: () => object,
 *   registerMessageSource: (source: object) => (() => void)}} parts.chat - The `chat` group's calls
 * @param {() => object} parts.getSettingsSnapshot
 * @param {{listEvents: (request?: object) => Promise<object>, listCollections: (request?: object) => object,
 *   updateEvent: (request: object) => Promise<object>, deleteEvents: (request: object) => Promise<object>}} parts.eventBase -
 *   The `eventBase` group's calls
 * @param {{listBooks: () => object, readBook: (request: object) => Promise<object>, setSelection: Function,
 *   setPins: Function, setLock: Function, newSelection: Function, renameSelection: Function, deleteSelection: Function,
 *   setKeys: Function, regenerateKeys: Function, writeMissing: Function}} parts.loreBase - The `loreBase` group's calls
 * @param {{listCharacters: () => Promise<object>, lock: Function, allowAgain: Function, writeNow: Function,
 *   catchUp: Function, runNow: Function}} parts.entityLore - The `entityLore` group's calls
 * @returns {Readonly<object>}
 */
export function buildPublicApi({ readiness, readExtensionVersion, on, off, chat, getSettingsSnapshot, eventBase, loreBase, entityLore }) {
    return Object.freeze({
        apiVersion: PUBLIC_API_VERSION,
        get extensionVersion() {
            return readExtensionVersion();
        },
        capabilities: PUBLIC_API_CAPABILITIES,
        isReady: readiness.isReady,
        whenReady: readiness.whenReady,
        on,
        off,
        chat: Object.freeze({
            getChatId: chat.getChatId,
            getCollectionInUse: chat.getCollectionInUse,
            registerMessageSource: chat.registerMessageSource,
        }),
        getSettingsSnapshot,
        eventBase: Object.freeze({
            listEvents: eventBase.listEvents,
            listCollections: eventBase.listCollections,
            updateEvent: eventBase.updateEvent,
            deleteEvents: eventBase.deleteEvents,
        }),
        loreBase: Object.freeze({
            listBooks: loreBase.listBooks,
            readBook: loreBase.readBook,
            setSelection: loreBase.setSelection,
            setPins: loreBase.setPins,
            setLock: loreBase.setLock,
            newSelection: loreBase.newSelection,
            renameSelection: loreBase.renameSelection,
            deleteSelection: loreBase.deleteSelection,
            setKeys: loreBase.setKeys,
            regenerateKeys: loreBase.regenerateKeys,
            writeMissing: loreBase.writeMissing,
        }),
        entityLore: Object.freeze({
            listCharacters: entityLore.listCharacters,
            lock: entityLore.lock,
            allowAgain: entityLore.allowAgain,
            writeNow: entityLore.writeNow,
            catchUp: entityLore.catchUp,
            runNow: entityLore.runNow,
        }),
    });
}
