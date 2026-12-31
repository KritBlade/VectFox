/**
 * EventBase's message hash (src/features/eventbase/eventbase-message-hash.js): of a message's name and its words, its
 * HTML comments and tags set aside, so a picture or a background another extension re-rolls in a message leaves it
 * read, while the words between tags, a <maintext>'s story, still count. Every check of whether a message was read
 * accepts the hash of its whole text too, which earlier versions of VectFox recorded, so their records stay read: the
 * window record, the windows the events show, the unread count and auto-sync's marker, all on the real store. A check
 * taken as the record stands, as ghosting takes it before the recap, does not see a window read after it.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../../extensions.js', () => ({
    extension_settings: { vectfox: {} },
    getContext: vi.fn(() => ({ name1: 'Wren', name2: 'Keeper', chat: [] })),
}));
vi.mock('../../../../../script.js', () => ({
    characters: [],
    saveSettingsDebounced: vi.fn(),
    getRequestHeaders: vi.fn(() => ({})),
    getCurrentChatId: vi.fn(() => 'Harbor Night'),
}));
vi.mock('../../../../utils.js', () => ({}));
vi.mock('../../../../openai.js', () => ({}));
vi.mock('../../../../secrets.js', () => ({ SECRET_KEYS: {} }));
vi.mock('../../../../textgen-settings.js', () => ({}));
vi.mock('../../../../popup.js', () => ({}));
vi.mock('../src/sillytavern/log.js', () => ({
    log: { lifecycle: vi.fn(), verbose: vi.fn(), trace: vi.fn(), warn: vi.fn(), error: vi.fn(), enabled: () => false },
}));
const backend = vi.hoisted(() => ({ listChunks: vi.fn() }));
vi.mock('../src/features/vector-backend/index.js', () => ({
    insertVectorItems: vi.fn(),
    deleteVectorItems: vi.fn(),
    purgeVectorIndex: vi.fn(),
    encodeSparseVector: vi.fn(),
    getSavedHashes: vi.fn(),
    getBackend: vi.fn(async () => backend),
    setInsertedCollectionRegistrar: vi.fn(),
}));

import { extension_settings } from '../../../../extensions.js';
import { hashSourceMessage, isMessageKnown, sourceMessageHashes } from '../src/features/eventbase/eventbase-message-hash.js';
import { windowFingerprint, windowFingerprintsOf } from '../src/features/eventbase/eventbase-window-record-core.js';
import {
    moveAutoSyncMarkerBack, isWindowAlreadyExtracted, loadEventWindows, markWindowExtracted, messageReadCheckAsItStands,
    messageReadCheckOf, readEventBaseProgress, unreadMessagePositions, writeEventBaseProgress,
} from '../src/features/eventbase/eventbase-store.js';

/** The hash earlier versions of VectFox recorded: djb2 of "name:" and the message's whole text, trimmed. */
function wholeTextHash({ name = '', mes = '' }) {
    let hash = 5381;
    const text = `${name}:${mes.trim()}`;
    for (let i = 0; i < text.length; i++) {
        hash = ((hash << 5) + hash) ^ text.charCodeAt(i);
        hash >>>= 0;
    }
    return String(hash);
}

/** A reply as mvu-helper and galgame-companion leave it: a background, a picture, a hidden note, the story. */
const replyWith = ({ scene = 'scene_1_1lonw8h', picture = 'Harbor_2026-10-08@23h10m31s598ms.png', story = 'Mira lit the lamp.' } = {}) => ({
    name: 'Keeper',
    mes: `<background scene="gcsdfh2q-jgmkyq_${scene}" />\n<!--gc:hidden\n<classmate_trait_check>Pending: Mira</classmate_trait_check>\n-->\n`
        + `<maintext>\n<p>${story}</p>\n<span class="auto-img-wrap" data-rawtag="&lt;pic char=&quot;Mira&quot;&gt;"><img src="/user/images/Harbor/${picture}"></span>\n</maintext>`,
});

describe('the hash of a message', () => {
    it('stays the same when a picture or a background is re-rolled in it', () => {
        expect(hashSourceMessage(replyWith({ scene: 'scene_1_dz5ei4', picture: 'Harbor_2026-10-14@00h17m30s315ms.png' })))
            .toBe(hashSourceMessage(replyWith()));
    });

    it('changes when a word of the story changes, inside <maintext> too', () => {
        expect(hashSourceMessage(replyWith({ story: 'Mira lit the lantern.' }))).not.toBe(hashSourceMessage(replyWith()));
        expect(hashSourceMessage({ name: 'Keeper', mes: '<gametxt>She laughed.</gametxt>' }))
            .toBe(hashSourceMessage({ name: 'Keeper', mes: 'She laughed.' }));
    });

    it('sets aside comments and tags whose quoted values hold ">", and keeps "<" before no letter as words', () => {
        expect(hashSourceMessage({ name: 'Keeper', mes: 'Dawn. <pic prompt="a > b, 1girl" src="one.png"> Rain.' }))
            .toBe(hashSourceMessage({ name: 'Keeper', mes: 'Dawn. <pic prompt="a > b, 1girl" src="two.png"> Rain.' }));
        expect(hashSourceMessage({ name: 'Keeper', mes: 'I <3 you' })).not.toBe(hashSourceMessage({ name: 'Keeper', mes: 'I you' }));
        expect(hashSourceMessage({ name: 'Keeper', mes: 'a <!-- note --> b' })).toBe(hashSourceMessage({ name: 'Keeper', mes: 'a b' }));
    });

    it("counts a run of white space as one, and counts the name and a message source's own hash", () => {
        expect(hashSourceMessage({ name: 'Wren', mes: 'Go\n\n  now' })).toBe(hashSourceMessage({ name: 'Wren', mes: 'Go now' }));
        expect(hashSourceMessage({ name: 'Wren', mes: 'Go now' })).not.toBe(hashSourceMessage({ name: 'Mira', mes: 'Go now' }));
        expect(hashSourceMessage({ name: 'Wren', mes: 'Go', hash: 'summary-7' })).toBe('summary-7');
    });
});

describe('the hashes a record may hold a message under', () => {
    it('are its hash and the hash of its whole text, once each, as strings', () => {
        const reply = replyWith();
        expect(sourceMessageHashes(reply)).toEqual([String(hashSourceMessage(reply)), wholeTextHash(reply)]);
        expect(sourceMessageHashes({ name: 'Wren', mes: 'Go now' })).toEqual([wholeTextHash({ name: 'Wren', mes: 'Go now' })]);
        expect(sourceMessageHashes({ name: 'Wren', mes: 'Go', hash: 7 })).toEqual(['7']);
    });

    it('know a message by any of them, and give a window both fingerprints', () => {
        const reply = replyWith();
        expect(isMessageKnown(sourceMessageHashes(reply), hash => hash === wholeTextHash(reply))).toBe(true);
        expect(isMessageKnown(12, hash => hash === '12')).toBe(true);
        const user = { name: 'Wren', mes: 'Light it.' };
        expect(windowFingerprintsOf([sourceMessageHashes(user), sourceMessageHashes(reply)])).toEqual([
            windowFingerprint([hashSourceMessage(user), hashSourceMessage(reply)]),
            windowFingerprint([wholeTextHash(user), wholeTextHash(reply)]),
        ]);
    });
});

const CHAT_UUID = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
let collectionNumber = 0;
function freshRegistryKey() {
    collectionNumber += 1;
    return `qdrant:vf_eventbase_qdrant_wren_keeper${collectionNumber}_${CHAT_UUID}`;
}

describe('a message read before', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        extension_settings.vectfox = { collections: {} };
    });

    const user = { name: 'Wren', mes: 'Light it.' };

    it('stays read under the hash of its whole text, on the record and among the windows the events show', async () => {
        const reply = replyWith();
        const registryKey = freshRegistryKey();
        writeEventBaseProgress(registryKey, { extractedWindows: [windowFingerprint([wholeTextHash(user), wholeTextHash(reply)])] });
        expect(isWindowAlreadyExtracted([sourceMessageHashes(user), sourceMessageHashes(reply)], registryKey)).toBe(true);
        expect(unreadMessagePositions([sourceMessageHashes(user), sourceMessageHashes(reply)], registryKey)).toEqual([]);

        const shown = freshRegistryKey();
        backend.listChunks.mockResolvedValue({ items: [{ hash: 1, text: 'e', metadata: { eventbase: true, source_message_hashes: [wholeTextHash(user), wholeTextHash(reply)] } }], total: 1, hasMore: false });
        await loadEventWindows(shown, { vector_backend: 'qdrant' });
        expect(isWindowAlreadyExtracted([sourceMessageHashes(user), sourceMessageHashes(reply)], shown)).toBe(true);
    });

    it('stays read once its picture is re-rolled, when the record holds its hash', () => {
        const registryKey = freshRegistryKey();
        markWindowExtracted([hashSourceMessage(user), hashSourceMessage(replyWith())], registryKey);
        const reRolled = replyWith({ scene: 'scene_1_dz5ei4', picture: 'Harbor_2026-10-14@00h17m30s315ms.png' });
        expect(isWindowAlreadyExtracted([sourceMessageHashes(user), sourceMessageHashes(reRolled)], registryKey)).toBe(true);
        expect(readEventBaseProgress(registryKey).extractedWindows).toEqual([windowFingerprint([hashSourceMessage(user), hashSourceMessage(reRolled)])]);
    });

    it('reads as new when its words changed, or its picture was re-rolled after a record of its whole text', () => {
        const registryKey = freshRegistryKey();
        writeEventBaseProgress(registryKey, { extractedWindows: [windowFingerprint([wholeTextHash(user), wholeTextHash(replyWith())])] });
        const reRolled = replyWith({ picture: 'Harbor_2026-10-14@00h17m30s315ms.png' });
        const reWritten = replyWith({ story: 'Mira put out the lamp.' });
        expect(unreadMessagePositions([sourceMessageHashes(user), sourceMessageHashes(reRolled), sourceMessageHashes(reWritten)], registryKey)).toEqual([1, 2]);
    });

    it('is not read on a check taken as the record stood before its window was read, and is on one taken live', () => {
        const registryKey = freshRegistryKey();
        const reply = replyWith();
        markWindowExtracted([hashSourceMessage({ name: 'Wren', mes: 'Earlier.' })], registryKey);
        const asItStood = messageReadCheckAsItStands(registryKey);
        const live = messageReadCheckOf(registryKey);
        markWindowExtracted([hashSourceMessage(user), hashSourceMessage(reply)], registryKey);
        expect(isMessageKnown(sourceMessageHashes(reply), asItStood)).toBe(false);
        expect(isMessageKnown(sourceMessageHashes(reply), live)).toBe(true);
        expect(isMessageKnown(sourceMessageHashes(reply), messageReadCheckAsItStands(registryKey))).toBe(true);
    });

    it("keeps auto-sync's marker where the record of whole-text hashes says reading ended", () => {
        const registryKey = freshRegistryKey();
        const reply = replyWith();
        writeEventBaseProgress(registryKey, {
            extractedWindows: [windowFingerprint([wholeTextHash(user), wholeTextHash(reply)])], autoSyncStartMarker: 9,
        });
        const unread = { name: 'Wren', mes: 'And the door?' };
        expect(moveAutoSyncMarkerBack(registryKey, [user, reply, unread], { windowSize: 2, step: 2, hashFn: sourceMessageHashes })).toBe(2);
    });
});
