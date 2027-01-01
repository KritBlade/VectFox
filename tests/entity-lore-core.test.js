/**
 * Tests for Entity-Lore's pure rules (src/features/entity-lore/entity-lore-core.js, plan §4.2, §4.4, §4.5, §5, §6 of
 * InternalProject/Vectfox/plans/entity-lore.md).
 *
 * Guards that:
 *   - the switch is off unless turned on, and Write at and Catch up every read as whole numbers in their ranges,
 *   - the record reads back only what it can use, finds a kept name in any case, and each change gives a new record; a
 *     written entry records the place in the story of the newest event it was written from,
 *   - a character is locked by any of its names and unlocked by all of them; a locked one is never due, its entry kept,
 *   - a missing book starts the record over: its written entries are due again, the user's and the name check's answers kept,
 *   - names merged into one entity make its entry the kept name's, or else the first other name's the book holds, moved
 *     to the kept name with the names matched to it, and due again; another name's entry is named; a name split off one
 *     makes the kept name's entry due again, written afresh, which a later merge leaves so, unless the name check
 *     matched the name to it; Allow again on a name the name check matched does so to the entry it was matched to,
 *     and keeps the two apart, each pair once; the name check matching a name to an entry makes it due to be rewritten,
 *     one to be written afresh staying so,
 *   - a character kept apart from others names them, on both sides and with every merged name, whatever its state,
 *     but none once the two are merged,
 *   - an entry's hash ignores line endings and the ends of its text, so SillyTavern's own save is not the user's edit,
 *   - a character is excluded by any of its names, in any case: the chat's character, the persona, another lorebook's
 *     entry, or the card's description; a row excluded for a lorebook names the entry whose title, bare, is its name,
 *     else the first entry its name is in, while only an entry's title as written or a key leaves the name out,
 *   - a name the name check linked to an entry of another book reads as in that book while the chat holds the entry
 *     under its title, and as no record once it does not; the links that hold are listed for their keys; Allow again
 *     on one keeps the name apart from that title and names the entry to take it off; a missing book keeps them,
 *   - the name check is shown Entity-Lore's titles, then the other books', each once in any case, the titles of more
 *     than one entry named; its second ask, each other book's title with at most 8 of its author keys, in order, each
 *     once, none a form of the title or of a key shown before it, the keys of entries sharing a title merged,
 *   - each character's state follows the record first, then the exclusions and Write at; a catch-up falls due at the
 *     count it was written at plus Catch up every, and a rewrite at once when its names changed, on StoryArc's Entity
 *     tab or by Allow again,
 *   - what keeps Entity-Lore from running is named first by LoreBase, then StoryArc mode, then LoreBase's model, each
 *     with its fix and where the panel makes it,
 *   - a run writes new entries, then rewrites, then catch-ups, most events first, at most its limit; a row's button
 *     writes its own character's entry new, catches it up or rewrites it, an edited one only as accepted, and catches
 *     up none due to be rewritten for its names,
 *   - a catch-up reads the events after the newest one its entry was written from, or every one for an entry that
 *     records none,
 *   - an entry's keys are its names, then the keys it already had, each once in any case,
 *   - an event as an entry's call reads it has one time: its DateTime to the minute, or else its scene_time,
 *   - a character's events are cut into slices that fit, oldest first,
 *   - Run now's question says in plain words what it writes, catches up and rewrites, into which lorebook, and the
 *     requests it makes, each count and the book's name a value, and a run's outcome names each kind,
 *   - Write now's question through the public API names the character, how many events the entry is written from, the
 *     lorebook and the requests, a rewrite with no name check, and that it writes over an entry the user edited,
 *   - a split asks whether the entry is written again from scratch, or kept as it is, the names values.
 *
 * Names are made up and match no story.
 */

import { describe, it, expect } from 'vitest';
import {
    CATCH_UP_EVERY_EVENTS, ENTITY_LORE_FIX_AT, ENTITY_LORE_MAX_TOKENS, ENTITY_LORE_NEED, ENTITY_STATE, ENTRIES_PER_AUTOMATIC_RUN, ENTRY_UPDATE,
    EVENT_SLICE_TOKENS, EXCLUSION, NAMES_CHANGED_BY, RECORD_STATE, REWRITE_ANYWAY_TEXT, WRITE_AT_EVENTS, callTimeLimitMs, catchUpEveryEventsOf,
    dueCounts, entityLoreBlocker, entityLoreMaxTokensOf, entityLoreStates, entriesForName,
    entriesForRun, entryContentHash, entryKeysOf, eventsAfterLastRead, exclusionOf, heldLinks, isEntityLoreOn,
    isCharacterLocked, isWrittenAfreshAfter, nameCheckTitles, readEntityLoreRecord, recordOfName, runNowQuestion, runOutcomeText,
    sliceEventLines, splitQuestion, tokenLimitSpentText, withBookName,
    withBookStartedOver, withCharacterLocked, withMergedEntry, withMissingEntriesDeleted, withNameAllowedAgain, withNameCheckAnswer,
    withNameDisallowedAgain, withNameInLorebook, withNameMatchedToEntry, withOneEventTime, withSplitName, withWrittenEntry,
    writeAtEventsOf, writeNowQuestion,
} from '../src/features/entity-lore/entity-lore-core.js';

const row = (name, eventCount, otherNames = [], everydayWords = []) => ({ name, otherNames, everydayWords, eventCount });
const emptyRecord = () => readEntityLoreRecord(undefined);
// An entry of another book the chat loads, as chatExclusions in entity-lore.js reads it.
const loreEntry = (bookName, uid, title, keys = [], standing = {}) => ({
    bookName, uid: String(uid), title, names: [title, ...keys].filter(Boolean), keys: [...keys], isDecidedHere: false, isConstant: false, ...standing,
});

describe('the settings', () => {
    it('keep Entity-Lore off unless it was turned on', () => {
        expect(isEntityLoreOn({})).toBe(false);
        expect(isEntityLoreOn({ entity_lore_enabled: 'true' })).toBe(false);
        expect(isEntityLoreOn({ entity_lore_enabled: true })).toBe(true);
        expect(isEntityLoreOn(undefined)).toBe(false);
    });

    it('read Write at and Catch up every as whole numbers in their ranges, or their defaults', () => {
        expect([writeAtEventsOf(undefined), writeAtEventsOf('x'), writeAtEventsOf('12'), writeAtEventsOf(2), writeAtEventsOf(99)])
            .toEqual([WRITE_AT_EVENTS.default, WRITE_AT_EVENTS.default, 12, WRITE_AT_EVENTS.min, WRITE_AT_EVENTS.max]);
        expect([catchUpEveryEventsOf(null), catchUpEveryEventsOf(45.7), catchUpEveryEventsOf(5), catchUpEveryEventsOf(500)])
            .toEqual([CATCH_UP_EVERY_EVENTS.default, 45, CATCH_UP_EVERY_EVENTS.min, CATCH_UP_EVERY_EVENTS.max]);
        expect([WRITE_AT_EVENTS, CATCH_UP_EVERY_EVENTS]).toEqual([{ default: 10, min: 3, max: 50 }, { default: 30, min: 10, max: 100 }]);
    });

    it('read Max tokens as a whole number from 2,000 to 32,000, or 14,000', () => {
        expect([undefined, null, '', 'x', Number.NaN].map(entityLoreMaxTokensOf)).toEqual([14000, 14000, 14000, 14000, 14000]);
        expect(['20000', 20000.9, 1999, -5, 32001].map(entityLoreMaxTokensOf)).toEqual([20000, 20000, 2000, 2000, 32000]);
        expect(ENTITY_LORE_MAX_TOKENS).toEqual({ default: 14000, min: 2000, max: 32000 });
    });

    it('give a call 180 s up to the default Max tokens, and longer in step above it, so no higher limit asks for a faster model', () => {
        expect([2000, 14000].map(callTimeLimitMs)).toEqual([180000, 180000]);
        const tokensPerSecond = maxTokens => maxTokens / (callTimeLimitMs(maxTokens) / 1000);
        for (const maxTokens of [14500, 21000, 32000]) expect(tokensPerSecond(maxTokens), String(maxTokens)).toBeCloseTo(tokensPerSecond(14000), 2);
        expect(Math.round(callTimeLimitMs(32000) / 1000)).toBe(411);
    });

    it('name Max tokens, the view that shows it and its tab when a model spent them, the same words for the same model and limit', () => {
        const text = tokenLimitSpentText({ connection: 'profile "Harbor" (harbor-model)', maxTokens: 14000 });
        expect(text).toBe('Entity-Lore: profile "Harbor" (harbor-model) spent all 14,000 tokens of a call before its answer ended. '
            + 'Raise Max tokens (Advanced view) on the Entity-Lore tab of the WorldInfo page, or pick a model that thinks less.');
        expect(tokenLimitSpentText({ connection: 'profile "Harbor" (harbor-model)', maxTokens: 20000 })).not.toBe(text);
        expect(tokenLimitSpentText({ connection: 'openrouter (harbor-model)', maxTokens: 14000 })).not.toBe(text);
    });
});

describe('the record', () => {
    it('reads back only the book name, the entries, the locked names and the names kept apart it can use', () => {
        expect(emptyRecord()).toEqual({ bookName: '', entries: {}, lockedNames: [], keptApart: [] });
        expect(readEntityLoreRecord({ bookName: 7, entries: [], lockedNames: 'Mira', keptApart: {} }))
            .toEqual({ bookName: '', entries: {}, lockedNames: [], keptApart: [] });
        const stored = {
            bookName: 'VectFox NPCs - Harbor',
            entries: { Mira: { state: 'written', uid: '4', writtenAtEvents: 12, contentHash: '9' }, Corin: { state: 'lost' }, Tess: 'written' },
            lockedNames: ['Corin', ' ', 7, 'Bram'],
            keptApart: [{ name: 'Corrie', from: 'Corin', note: 'x' }, { name: 'Bram' }, 'Tess', { name: ' ', from: 'Mira' }, null],
        };
        expect(readEntityLoreRecord(stored)).toEqual({
            bookName: 'VectFox NPCs - Harbor', entries: { Mira: stored.entries.Mira }, lockedNames: ['Corin', 'Bram'], keptApart: [{ name: 'Corrie', from: 'Corin' }],
        });
        expect(readEntityLoreRecord(stored).entries.Mira).not.toBe(stored.entries.Mira);
    });

    it('records a written entry under its kept name, with the newest event it was written from, replacing the same name in another case, in a new record', () => {
        const before = withNameCheckAnswer(emptyRecord(), 'MIRA', { state: RECORD_STATE.notNamed });
        const after = withWrittenEntry(before, 'Mira', { uid: 4, writtenAtEvents: 12, lastReadEventSortKey: 340002, content: 'Text' });
        expect(after.entries).toEqual({ Mira: { state: 'written', uid: '4', writtenAtEvents: 12, lastReadEventSortKey: 340002, contentHash: entryContentHash('Text') } });
        expect(readEntityLoreRecord(after).entries.Mira.lastReadEventSortKey).toBe(340002);
        expect(before.entries).toEqual({ MIRA: { state: 'not_named' } });
        expect(recordOfName(after, 'mira')).toBe(after.entries.Mira);
        expect(recordOfName(after, 'Corin')).toBeNull();
    });

    it("records the name check's answer: not a named character, or another name of an entry", () => {
        let record = withNameCheckAnswer(emptyRecord(), 'the bus driver', { state: RECORD_STATE.notNamed, sameAs: 'ignored' });
        record = withNameCheckAnswer(record, 'Corrie', { state: RECORD_STATE.sameAs, sameAs: 'Corin' });
        expect(record.entries).toEqual({ 'the bus driver': { state: 'not_named' }, Corrie: { state: 'same_as', sameAs: 'Corin' } });
    });

    it('forgets a deleted name in any case on Allow again, and names one the name check said is not named (D24)', () => {
        let record = withMissingEntriesDeleted(withWrittenEntry(emptyRecord(), 'Bram', { uid: 4, writtenAtEvents: 12, content: 'a' }), []);
        record = withNameCheckAnswer(record, 'Tess', { state: RECORD_STATE.notNamed });
        expect(withNameAllowedAgain(record, 'BRAM', [])).toEqual({
            record: { ...record, entries: { Tess: { state: 'not_named' } } }, keptApartFrom: null, matchedEntryUid: null, lorebookEntry: null, isNamedByUser: false,
        });
        expect(withNameAllowedAgain(record, 'tess', [])).toEqual({
            record: { ...record, entries: { Bram: record.entries.Bram, tess: { state: 'named_by_user' } } }, keptApartFrom: null, matchedEntryUid: null,
            lorebookEntry: null, isNamedByUser: true,
        });
    });

    it('reads a name the user named as a name with no record until its entry is written, marked whatever its state, so no name check asks about it (D24)', () => {
        const named = withNameAllowedAgain(withNameCheckAnswer(emptyRecord(), 'The Ferrymen', { state: RECORD_STATE.notNamed }), 'the ferrymen', []).record;
        const options = { writeAt: 10, catchUpEvery: 30 };
        expect(entityLoreStates([row('The Ferrymen', 12), row('Corin', 12)], { record: named, ...options }).map(each => [each.name, each.state, each.isNamedByUser]))
            .toEqual([['The Ferrymen', ENTITY_STATE.due, true], ['Corin', ENTITY_STATE.due, undefined]]);
        expect(entityLoreStates([row('The Ferrymen', 4)], { record: named, ...options })[0]).toMatchObject({ state: ENTITY_STATE.waiting, isNamedByUser: true });
        const written = withWrittenEntry(named, 'The Ferrymen', { uid: 3, writtenAtEvents: 12, content: 'c' });
        expect(written.entries).toEqual({ 'The Ferrymen': expect.objectContaining({ state: 'written', uid: '3', isNamedByUser: true }) });
        expect(entityLoreStates([row('The Ferrymen', 12)], { record: written, ...options, bookEntries: [{ uid: 3, content: 'c' }] })[0])
            .toMatchObject({ state: ENTITY_STATE.written, uid: '3', isNamedByUser: true });
        expect(withWrittenEntry(emptyRecord(), 'Corin', { uid: 4, writtenAtEvents: 12, content: 'd' }).entries.Corin).not.toHaveProperty('isNamedByUser');
    });

    it("keeps a name the user named through its entry's delete and its book's start over, Allow again on its deleted entry naming it still (D24)", () => {
        const named = withNameAllowedAgain(withNameCheckAnswer(emptyRecord(), 'The Ferrymen', { state: RECORD_STATE.notNamed }), 'The Ferrymen', []).record;
        const written = withWrittenEntry(withWrittenEntry(named, 'The Ferrymen', { uid: 3, writtenAtEvents: 12, content: 'c' }), 'Corin', { uid: 4, writtenAtEvents: 12, content: 'd' });
        expect(withBookStartedOver(written).entries).toEqual({ 'The Ferrymen': { state: 'named_by_user' } });
        const deleted = withMissingEntriesDeleted(written, [4]);
        expect(deleted.entries['The Ferrymen']).toMatchObject({ state: 'deleted', isNamedByUser: true });
        expect(withNameAllowedAgain(deleted, 'the ferrymen', [4])).toMatchObject({ record: { entries: { 'the ferrymen': { state: 'named_by_user' } } }, isNamedByUser: true });
    });

    it("reads a name the user named as not named again on Disallow again, giving its written entry's uid to delete; nothing for another name (D24)", () => {
        const named = withNameAllowedAgain(withNameCheckAnswer(emptyRecord(), 'The Ferrymen', { state: RECORD_STATE.notNamed }), 'The Ferrymen', []).record;
        expect(withNameDisallowedAgain(named, 'the ferrymen')).toEqual({ record: { ...named, entries: { 'the ferrymen': { state: 'not_named' } } }, entryUid: null });
        const written = withWrittenEntry(named, 'The Ferrymen', { uid: 3, writtenAtEvents: 12, content: 'c' });
        expect(withNameDisallowedAgain(written, 'The Ferrymen')).toEqual({ record: { ...written, entries: { 'The Ferrymen': { state: 'not_named' } } }, entryUid: '3' });
        expect(withNameDisallowedAgain(withMissingEntriesDeleted(written, []), 'The Ferrymen').entryUid).toBeNull();
        expect(withNameDisallowedAgain(withWrittenEntry(emptyRecord(), 'Corin', { uid: 4, writtenAtEvents: 12, content: 'd' }), 'Corin')).toBeNull();
        expect(withNameDisallowedAgain(withNameCheckAnswer(emptyRecord(), 'Tess', { state: RECORD_STATE.notNamed }), 'Tess')).toBeNull();
    });

    it('marks deleted only the written entries whose uid the book no longer holds', () => {
        let record = withWrittenEntry(emptyRecord(), 'Mira', { uid: 4, writtenAtEvents: 12, content: 'a' });
        record = withWrittenEntry(record, 'Corin', { uid: 9, writtenAtEvents: 20, content: 'b' });
        record = withNameCheckAnswer(record, 'Tess', { state: RECORD_STATE.notNamed });
        const after = withMissingEntriesDeleted(record, [9, 11]);
        expect(Object.fromEntries(Object.entries(after.entries).map(([name, entry]) => [name, entry.state])))
            .toEqual({ Mira: 'deleted', Corin: 'written', Tess: 'not_named' });
        expect(after.entries.Mira.uid).toBe('4');
        expect(record.entries.Mira.state).toBe('written');
    });

    it('starts over when its book is missing: no book named, written entries due again, the other answers kept', () => {
        let record = withBookName(emptyRecord(), 'VectFox NPCs - Harbor');
        record = withWrittenEntry(record, 'Mira', { uid: 4, writtenAtEvents: 12, content: 'a' });
        record = withMissingEntriesDeleted(withWrittenEntry(record, 'Bram', { uid: 5, writtenAtEvents: 12, content: 'b' }), [4]);
        record = withNameCheckAnswer(record, 'the bus driver', { state: RECORD_STATE.notNamed });
        record = withNameCheckAnswer(record, 'Corrie', { state: RECORD_STATE.sameAs, sameAs: 'Corin' });
        const after = withBookStartedOver(withCharacterLocked(record, row('Bram', 12), true));
        expect(after.bookName).toBe('');
        expect(after.lockedNames).toEqual(['Bram']);
        expect(Object.keys(after.entries)).toEqual(['Bram', 'the bus driver', 'Corrie']);
        expect(entityLoreStates([row('Mira', 40)], { record: after, writeAt: 10, catchUpEvery: 30 })[0].state).toBe(ENTITY_STATE.due);
        expect(record.entries.Mira.state).toBe('written');
    });

    it('names its book', () => {
        expect(withBookName(emptyRecord(), 'VectFox NPCs - Harbor (2)').bookName).toBe('VectFox NPCs - Harbor (2)');
    });

    it("hashes an entry's text the same whatever its line endings and the space at its ends, and different text differently", () => {
        expect(entryContentHash('[Identity]\r\nMira\r\n')).toBe(entryContentHash('  [Identity]\nMira'));
        expect(entryContentHash('[Identity]\nMira')).not.toBe(entryContentHash('[Identity]\nMira, a sailor'));
        expect(entryContentHash(undefined)).toBe(entryContentHash(''));
    });
});

describe('exclusionOf', () => {
    const chat = {
        characterNames: ['Captain Oswin', 'Wren'],
        personaName: 'Ash',
        loreEntries: [loreEntry('Harbor Atlas', 1, 'Harbor Watch'), loreEntry('Harbor Atlas', 2, '', ['Tidewardens'])],
        isInCardDescription: name => ['Gull'].includes(name),
    };

    it('excludes the chat\'s character or a group member, the persona, another lorebook\'s entry and the card\'s description, in that order', () => {
        expect(exclusionOf(row('wren', 30), chat)).toBe(EXCLUSION.chatCharacter);
        expect(exclusionOf(row('ASH ', 30), chat)).toBe(EXCLUSION.persona);
        expect(exclusionOf(row('Tidewardens', 30), chat)).toBe(EXCLUSION.lorebook);
        expect(exclusionOf(row('Gull', 30), chat)).toBe(EXCLUSION.cardDescription);
        expect(exclusionOf(row('Wren', 30, ['Ash']), chat)).toBe(EXCLUSION.chatCharacter);
    });

    it('excludes by an other name too, and nothing else', () => {
        expect(exclusionOf(row('The Captain', 30, ['captain oswin']), chat)).toBe(EXCLUSION.chatCharacter);
        expect(exclusionOf(row('Mira', 30, ['Mirabel']), chat)).toBeNull();
        expect(exclusionOf(row('Mira', 30), {})).toBeNull();
        expect(exclusionOf(row('Mira', 30), { personaName: '', characterNames: ['  '] })).toBeNull();
    });

    it('excludes no one by an everyday word merged into them, as a book\'s or a card\'s the keeper can be anyone', () => {
        const oneCalled = word => ({ characterNames: [word], personaName: word, loreEntries: [loreEntry('Harbor Atlas', 1, word)], isInCardDescription: name => name === word });
        expect(exclusionOf(row('Mira', 30, ['Mirabel'], ['the keeper']), oneCalled('the keeper'))).toBeNull();
        expect(exclusionOf(row('Mira', 30, ['the keeper']), oneCalled('the keeper'))).toBe(EXCLUSION.chatCharacter);
    });
});

describe('entityLoreStates', () => {
    const options = { writeAt: 10, catchUpEvery: 30 };
    const stateOf = (rows, extra = {}) => entityLoreStates(rows, { record: emptyRecord(), ...options, ...extra })
        .map(each => [each.name, each.state, each.writeAt ?? each.writtenAtEvents ?? each.sameAs ?? each.exclusion ?? null]);

    it('makes a name with no record due at Write at, waiting below it, and excluded whatever its count', () => {
        expect(stateOf([row('Mira', 10), row('Corin', 9), row('Wren', 40)], { chat: { characterNames: ['Wren'] } })).toEqual([
            ['Mira', ENTITY_STATE.due, null],
            ['Corin', ENTITY_STATE.waiting, 10],
            ['Wren', ENTITY_STATE.excluded, EXCLUSION.chatCharacter],
        ]);
    });

    it('follows a written entry: written, due to catch up at its count plus Catch up every, edited by the user, or deleted', () => {
        let record = withWrittenEntry(emptyRecord(), 'Mira', { uid: 1, writtenAtEvents: 12, lastReadEventSortKey: 80001, content: 'Mira text' });
        record = withWrittenEntry(record, 'Corin', { uid: 2, writtenAtEvents: 12, lastReadEventSortKey: 90000, content: 'Corin text' });
        record = withWrittenEntry(record, 'Tess', { uid: 3, writtenAtEvents: 12, content: 'Tess text' });
        record = withWrittenEntry(record, 'Bram', { uid: 4, writtenAtEvents: 12, content: 'Bram text' });
        const bookEntries = [
            { uid: 1, content: 'Mira text' },
            { uid: '2', content: 'Corin text\r\n' },
            { uid: 3, content: 'Tess text, changed by hand' },
        ];
        expect(stateOf([row('Mira', 41), row('Corin', 42), row('Tess', 80), row('Bram', 50)], { record, bookEntries })).toEqual([
            ['Mira', ENTITY_STATE.written, 12],
            ['Corin', ENTITY_STATE.catchUpDue, 12],
            ['Tess', ENTITY_STATE.editedByUser, 12],
            ['Bram', ENTITY_STATE.deletedByUser, 12],
        ]);
        const [, corin] = entityLoreStates([row('Mira', 41), row('Corin', 42)], { record, ...options, bookEntries });
        expect(corin).toMatchObject({ uid: '2', writtenAtEvents: 12, lastReadEventSortKey: 90000 });
    });

    it("puts the record first, found in any case, over the exclusions and Write at", () => {
        let record = withNameCheckAnswer(emptyRecord(), 'the bus driver', { state: RECORD_STATE.notNamed });
        record = withNameCheckAnswer(record, 'Corrie', { state: RECORD_STATE.sameAs, sameAs: 'Corin' });
        record = withMissingEntriesDeleted(withWrittenEntry(record, 'Tess', { uid: 3, writtenAtEvents: 12, content: 'a' }), []);
        const chat = { characterNames: ['Tess'] };
        expect(stateOf([row('The Bus Driver', 30), row('corrie', 2), row('Tess', 50)], { record, chat })).toEqual([
            ['The Bus Driver', ENTITY_STATE.notNamed, null],
            ['corrie', ENTITY_STATE.sameAs, 'Corin'],
            ['Tess', ENTITY_STATE.deletedByUser, null],
        ]);
    });

    it('makes an entry due again at once when its names changed on StoryArc (D17), unless the user edited or locked it', () => {
        const uids = [0, 1, 2, 3];
        let record = emptyRecord();
        for (const [uid, name] of ['Mira', 'Corin', 'Tess', 'Bram'].entries()) record = withWrittenEntry(record, name, { uid, writtenAtEvents: 12, content: name });
        record = withSplitName(record, { keptName: 'Mira', splitName: 'Mirabel' }, uids).record;
        for (const name of ['Corin', 'Tess', 'Bram']) record = withMergedEntry(record, { keptName: name, otherNames: [`${name} Vale`], everydayWords: [] }, uids).record;
        record = withCharacterLocked(record, row('Bram', 13), true);
        const bookEntries = [{ uid: 0, content: 'Mira' }, { uid: 1, content: 'Corin' }, { uid: 2, content: 'Tess, changed by hand' }, { uid: 3, content: 'Bram' }];
        const states = entityLoreStates([row('Mira', 13), row('Corin', 13), row('Tess', 13), row('Bram', 13)], { record, ...options, bookEntries });
        expect(states.map(({ name, state, namesChangedBy = null }) => [name, state, namesChangedBy])).toEqual([
            ['Mira', ENTITY_STATE.rewriteDue, NAMES_CHANGED_BY.split],
            ['Corin', ENTITY_STATE.rewriteDue, NAMES_CHANGED_BY.merge],
            ['Tess', ENTITY_STATE.editedByUser, null],
            ['Bram', ENTITY_STATE.locked, null],
        ]);
        expect(entriesForName(states, 'Mira')).toEqual([expect.objectContaining({ state: ENTITY_STATE.rewriteDue, namesChangedBy: NAMES_CHANGED_BY.split })]);
        const rewritten = withWrittenEntry(record, 'Mira', { uid: 0, writtenAtEvents: 13, content: 'Mira again' });
        expect(entityLoreStates([row('Mira', 13)], { record: rewritten, ...options, bookEntries: [{ uid: 0, content: 'Mira again' }] })[0].state)
            .toBe(ENTITY_STATE.written);
    });

    it('names the characters Allow again kept a row apart from, on both sides and with every merged name, whatever its state, but none once the two are merged (D18)', () => {
        const rows = [row('Corin', 30, ['Corin Vale']), row('corrie', 12), row('Tess', 12)];
        const record = withCharacterLocked({ ...emptyRecord(), keptApart: [{ name: 'Corrie', from: 'Corin' }] }, rows[0], true);
        expect(entityLoreStates(rows, { record, ...options }).map(({ name, state, keptApartFrom = [] }) => [name, state, keptApartFrom])).toEqual([
            ['Corin', ENTITY_STATE.locked, ['corrie']], ['corrie', ENTITY_STATE.due, ['Corin', 'Corin Vale']], ['Tess', ENTITY_STATE.due, []],
        ]);
        expect(entityLoreStates([row('Corin', 30, ['Corrie'])], { record, ...options })[0]).not.toHaveProperty('keptApartFrom');
    });

    it('keeps a row apart from the character an everyday word is merged into, by their names alone', () => {
        const rows = [row('Corin', 30, ['Corin Vale'], ['the keeper']), row('Tess', 12)];
        const record = { ...emptyRecord(), keptApart: [{ name: 'Tess', from: 'The Keeper' }] };
        expect(entityLoreStates(rows, { record, ...options }).map(({ name, keptApartFrom }) => [name, keptApartFrom])).toEqual([['Corin', ['Tess']], ['Tess', ['Corin', 'Corin Vale']]]);
    });

    it('gives the same states for the same names and counts, and keeps each row as it was', () => {
        const rows = [row('Mira', 10, ['Mirabel']), row('Corin', 3)];
        const first = entityLoreStates(rows, { record: emptyRecord(), ...options });
        expect(entityLoreStates(rows, { record: emptyRecord(), ...options })).toEqual(first);
        expect(first[0]).toMatchObject(rows[0]);
        expect(rows[0]).toEqual(row('Mira', 10, ['Mirabel']));
    });
});

describe('names in another book the chat loads (E1 to E3 of entity-lore-names-across-languages.md)', () => {
    const options = { writeAt: 10, catchUpEvery: 30 };
    const ysolde = loreEntry('Harbor Atlas', 7, '[NPC] Ysolde', ['Ysolde Marr'], { isDecidedHere: true });
    const loreEntries = [loreEntry('Harbor Atlas', 3, 'Harbor Watch', ['Tidewardens']), ysolde, loreEntry('Tide Tables', 2, 'Tidewardens')];
    const linkedRecord = () => withNameInLorebook(emptyRecord(), 'Isolde', { bookName: 'Harbor Atlas', uid: 7, title: '[NPC] Ysolde' });

    it('names the first entry, in book order, whose title or key holds an excluded name, when no title is that name bare (E3)', () => {
        const charts = loreEntry('Tide Tables', 4, 'Harbor Charts', ['Tidewardens']);
        const [excluded] = entityLoreStates([row('Corrie', 30, ['tidewardens'])], { record: emptyRecord(), ...options, chat: { loreEntries: [loreEntries[0], ysolde, charts] } });
        expect(excluded).toMatchObject({ state: ENTITY_STATE.excluded, exclusion: EXCLUSION.lorebook, lorebookEntry: loreEntries[0] });
        expect(entityLoreStates([row('Corrie', 30)], { record: emptyRecord(), ...options, chat: { characterNames: ['Corrie'], loreEntries } })[0])
            .not.toHaveProperty('lorebookEntry');
    });

    it('names first the entry whose title, bare of its tags and note, is one of the names, before an entry whose key holds it (E4)', () => {
        const [titled] = entityLoreStates([row('Corrie', 30, ['tidewardens'])], { record: emptyRecord(), ...options, chat: { loreEntries } });
        expect(titled).toMatchObject({ state: ENTITY_STATE.excluded, exclusion: EXCLUSION.lorebook, lorebookEntry: loreEntries[2] });

        const hillFolk = loreEntry('Harbor Atlas', 4, '[Race] Hill Folk', ['Orla Vance', 'Bram']);
        const orla = loreEntry('Harbor Atlas', 8, '[NPC] Orla Vance (pilot)', ['Wren']);
        const bram = loreEntry('Tide Tables', 9, '【NPC】Bram', []);
        const rows = [row('Orla Vance', 30), row('Wren', 30, ['Bram']), row('Bram', 31, ['Orla Vance'])];
        const states = entityLoreStates(rows, { record: emptyRecord(), ...options, chat: { loreEntries: [hillFolk, orla, bram] } });
        // A title bare of its tag and its note; one of a row's other names; of two titles, the first in book order.
        expect(states.map(each => each.lorebookEntry)).toEqual([orla, bram, orla]);
    });

    it('leaves out a character only for an entry whose title as written or a key holds its name: one a title holds only bare goes to the name check (E4)', () => {
        const orla = loreEntry('Harbor Atlas', 8, '[NPC] Orla Vance (pilot)', ['Wren']);
        expect(exclusionOf(row('Orla Vance', 30), { loreEntries: [orla] })).toBeNull();
        expect(entityLoreStates([row('Orla Vance', 30)], { record: emptyRecord(), ...options, chat: { loreEntries: [orla] } })[0])
            .toMatchObject({ state: ENTITY_STATE.due });
        expect(exclusionOf(row('Wren', 30), { loreEntries: [orla] })).toBe(EXCLUSION.lorebook);
        expect(exclusionOf(row('[npc] orla vance (pilot)', 30), { loreEntries: [orla] })).toBe(EXCLUSION.lorebook);
    });

    it("records a link to an entry of another book, which reads as in that book while the chat holds the entry under its title, in any case (E2)", () => {
        const record = linkedRecord();
        expect(record.entries).toEqual({ Isolde: { state: 'in_lorebook', bookName: 'Harbor Atlas', uid: '7', title: '[NPC] Ysolde' } });
        expect(readEntityLoreRecord(record).entries).toEqual(record.entries);
        const [linked] = entityLoreStates([row('Isolde', 30)], { record, ...options, chat: { loreEntries } });
        expect(linked).toMatchObject({ state: ENTITY_STATE.inLorebook, lorebookEntry: ysolde });
        expect(entriesForName([linked], 'Isolde')).toEqual([]);
        expect(dueCounts([linked])).toEqual({ newCount: 0, catchUpCount: 0, rewriteCount: 0 });
        expect(heldLinks(record, loreEntries)).toEqual([{ name: 'Isolde', lorebookEntry: ysolde }]);
        const otherCase = [{ ...ysolde, title: '[npc] YSOLDE' }];
        expect(entityLoreStates([row('Isolde', 30)], { record, ...options, chat: { loreEntries: otherCase } })[0].state).toBe(ENTITY_STATE.inLorebook);
    });

    it('reads a link as no record once the chat no longer loads its book, or the book holds no entry at its uid under its title', () => {
        const record = linkedRecord();
        for (const held of [[], [{ ...ysolde, uid: '8' }], [{ ...ysolde, title: '[NPC] Ysolde the Elder' }], [{ ...ysolde, bookName: 'Tide Tables' }]]) {
            expect(entityLoreStates([row('Isolde', 30), row('Bram', 3)], { record, ...options, chat: { loreEntries: held } }).map(each => each.state))
                .toEqual([ENTITY_STATE.due, ENTITY_STATE.waiting]);
            expect(heldLinks(record, held)).toEqual([]);
        }
    });

    it("keeps a linked name apart from its entry's title once Allow again forgets it, and names the entry to take it off (D18)", () => {
        const record = linkedRecord();
        const allowed = withNameAllowedAgain(record, 'ISOLDE', []);
        expect(allowed).toEqual({
            record: { ...record, entries: {}, keptApart: [{ name: 'ISOLDE', from: '[NPC] Ysolde' }] }, keptApartFrom: '[NPC] Ysolde', matchedEntryUid: null,
            lorebookEntry: { bookName: 'Harbor Atlas', uid: '7' }, isNamedByUser: false,
        });
        expect(entityLoreStates([row('Isolde', 30)], { record: allowed.record, ...options, chat: { loreEntries } })[0])
            .toMatchObject({ state: ENTITY_STATE.due, keptApartFrom: ['[NPC] Ysolde'] });
    });

    it('keeps a link when the record starts over for a missing book', () => {
        const record = withWrittenEntry(linkedRecord(), 'Mira', { uid: 1, writtenAtEvents: 12, content: 'a' });
        expect(withBookStartedOver(record).entries).toEqual({ Isolde: record.entries.Isolde });
    });

    it("shows the name check Entity-Lore's titles, then the other books', each once in any case, and names those of more than one entry (E1)", () => {
        let record = withWrittenEntry(emptyRecord(), 'Mira', { uid: 1, writtenAtEvents: 12, content: 'a' });
        record = withNameCheckAnswer(record, 'Corrie', { state: RECORD_STATE.sameAs, sameAs: 'Mira' });
        const entries = [loreEntry('Harbor Atlas', 3, 'Harbor Watch'), loreEntry('Harbor Atlas', 4, ''), loreEntry('Tide Tables', 2, 'harbor watch'),
            loreEntry('Tide Tables', 5, ' MIRA '), ysolde];
        expect(nameCheckTitles(record, entries)).toEqual({
            entryTitles: ['Mira', 'Harbor Watch', '[NPC] Ysolde'], sharedTitles: ['Mira', 'Harbor Watch'], keysByTitle: new Map(),
        });
        expect(nameCheckTitles(emptyRecord(), [])).toEqual({ entryTitles: [], sharedTitles: [], keysByTitle: new Map() });
    });

    it("gives the second ask each other book's title with at most 8 of its author keys, in order, each once, none a form of the title or of a key before it (E5)", () => {
        const orla = loreEntry('Harbor Atlas', 8, '[NPC] Orla Vance (harbor)', [
            'Orla', 'orla vance', 'Lady Orla', 'Wren', 'WREN', 'Silent Wren', 'The Gray Gull', 'オルラ', 'Lantern Keeper', 'Gull', 'Tide Witch',
            'Saltmarsh Heir', 'Ninth Bell', 'Tenth Bell', 'Eleventh Bell',
        ]);
        const { keysByTitle } = nameCheckTitles(emptyRecord(), [orla, loreEntry('Harbor Atlas', 9, 'Bo Lin', ['Bo the Fair', 'Lin Hollow'])]);
        expect(keysByTitle).toEqual(new Map([
            ['[NPC] Orla Vance (harbor)', ['Wren', 'The Gray Gull', 'オルラ', 'Lantern Keeper', 'Tide Witch', 'Saltmarsh Heir', 'Ninth Bell', 'Tenth Bell']],
            // A title's word shorter than 3 letters, as "Bo", leaves a key holding it shown.
            ['Bo Lin', ['Bo the Fair']],
        ]));
    });

    it("merges the keys of the entries one title names, and shows none under Entity-Lore's own titles (E5)", () => {
        const record = withWrittenEntry(emptyRecord(), 'Tamsin', { uid: 1, writtenAtEvents: 12, content: 'a' });
        const entries = [loreEntry('Harbor Atlas', 9, 'Gull Rock', ['Rookery']), loreEntry('Tide Tables', 3, 'gull rock', ['Nesting Ledge', 'rookery'])];
        expect(nameCheckTitles(record, entries)).toEqual({
            entryTitles: ['Tamsin', 'Gull Rock'], sharedTitles: ['Gull Rock'], keysByTitle: new Map([['Gull Rock', ['Rookery', 'Nesting Ledge']]]),
        });
    });
});

describe('a run', () => {
    const states = [
        { name: 'Bram', eventCount: 70, state: ENTITY_STATE.rewriteDue },
        { name: 'Mira', eventCount: 12, state: ENTITY_STATE.due },
        { name: 'Corin', eventCount: 30, state: ENTITY_STATE.due },
        { name: 'Hollis', eventCount: 95, state: ENTITY_STATE.catchUpDue },
        { name: 'Ada', eventCount: 12, state: ENTITY_STATE.due },
        { name: 'Tess', eventCount: 45, state: ENTITY_STATE.rewriteDue },
        { name: 'Wren', eventCount: 90, state: ENTITY_STATE.waiting },
        { name: 'Oswin', eventCount: 90, state: ENTITY_STATE.editedByUser },
        { name: 'Pell', eventCount: 40, state: ENTITY_STATE.catchUpDue },
    ];

    it('writes new entries, then rewrites, then catch-ups, each most events first, then by name, up to its limit', () => {
        expect(entriesForRun(states).map(each => each.name)).toEqual(['Corin', 'Ada', 'Mira', 'Bram', 'Tess', 'Hollis', 'Pell']);
        expect(entriesForRun(states, 4).map(each => each.name)).toEqual(['Corin', 'Ada', 'Mira', 'Bram']);
        expect(ENTRIES_PER_AUTOMATIC_RUN).toBe(5);
    });

    it('counts what is due: new, to catch up and to be rewritten', () => {
        expect(dueCounts(states)).toEqual({ newCount: 3, catchUpCount: 2, rewriteCount: 2 });
        expect(dueCounts([])).toEqual({ newCount: 0, catchUpCount: 0, rewriteCount: 0 });
    });

    it("writes a row's own character from its button: due new, written caught up or rewritten, edited only as accepted, any other none", () => {
        const rows = [...states, { name: 'Ivo', eventCount: 20, state: ENTITY_STATE.written }, { name: 'Quill', eventCount: 20, state: ENTITY_STATE.deletedByUser }];
        for (const update of Object.values(ENTRY_UPDATE)) expect(entriesForName(rows, 'mira', update)).toEqual([states[1]]);
        expect(entriesForName(rows, 'Ivo')).toEqual([{ name: 'Ivo', eventCount: 20, state: ENTITY_STATE.rewriteDue }]);
        expect(entriesForName(rows, 'Ivo', ENTRY_UPDATE.rewrite)).toEqual([{ name: 'Ivo', eventCount: 20, state: ENTITY_STATE.rewriteDue }]);
        expect(entriesForName(rows, 'Ivo', ENTRY_UPDATE.catchUp)).toEqual([{ name: 'Ivo', eventCount: 20, state: ENTITY_STATE.catchUpDue }]);
        expect(entriesForName(rows, 'Hollis', ENTRY_UPDATE.rewrite)).toEqual([{ ...states[3], state: ENTITY_STATE.rewriteDue }]);
        expect(entriesForName(rows, 'Hollis', ENTRY_UPDATE.catchUp)).toEqual([states[3]]);
        expect(entriesForName(rows, 'Bram')).toEqual([states[0]]);
        expect(entriesForName(rows, 'Oswin', ENTRY_UPDATE.rewrite)).toEqual([{ name: 'Oswin', eventCount: 90, state: ENTITY_STATE.rewriteDue, isEditAccepted: true }]);
        expect(entriesForName(rows, 'Oswin', ENTRY_UPDATE.catchUp)).toEqual([{ name: 'Oswin', eventCount: 90, state: ENTITY_STATE.catchUpDue, isEditAccepted: true }]);
        for (const update of Object.values(ENTRY_UPDATE)) {
            for (const name of ['Wren', 'Quill', 'Nobody']) expect(entriesForName(rows, name, update)).toEqual([]);
        }
    });

    it('catches up no entry due to be rewritten for a change of its names, as the events that change brings are not new (D17)', () => {
        expect(entriesForName(states, 'Bram', ENTRY_UPDATE.catchUp)).toEqual([]);
        expect(entriesForName(states, 'Bram', ENTRY_UPDATE.rewrite)).toEqual([states[0]]);
    });

    it('catches up on the events after the newest one the last write read, by their place in the story, or on every one when the record holds none', () => {
        const events = [{ at: 10004 }, { at: 20000 }, { at: 20001 }, { at: 30000 }];
        const placeOf = event => event.at;
        expect(eventsAfterLastRead(events, 20000, placeOf)).toEqual([{ at: 20001 }, { at: 30000 }]);
        expect(eventsAfterLastRead(events, 30000, placeOf)).toEqual([]);
        expect(eventsAfterLastRead(events, 0, placeOf)).toEqual(events);
        expect(eventsAfterLastRead(events, undefined, placeOf)).toEqual(events);
    });

    it("names what a run did: the entries written, caught up and rewritten, and the failures", () => {
        expect(runOutcomeText({ written: 2, caughtUp: 3, rewritten: 1, failed: 1 })).toBe('2 entries written, 3 caught up, 1 rewritten, 1 failed (see the console)');
        expect(runOutcomeText({ written: 0, caughtUp: 1, rewritten: 0, failed: 0 })).toBe('0 entries written, 1 caught up');
        expect(runOutcomeText({ written: 1, caughtUp: 0, rewritten: 0, failed: 0 })).toBe('1 entry written');
    });

    it('names the names a run left due, and says so first when Stop ended it', () => {
        const nothingDone = { written: 0, caughtUp: 0, rewritten: 0, failed: 0 };
        expect(runOutcomeText(nothingDone, { stillDue: 2, isStoppedByUser: true })).toBe('Stopped by you: 0 entries written; 2 names still due');
        expect(runOutcomeText({ ...nothingDone, written: 1, failed: 1 }, { stillDue: 1 })).toBe('1 entry written, 1 failed (see the console); 1 name still due');
        expect(runOutcomeText({ ...nothingDone, written: 3 }, { stillDue: 0, isStoppedByUser: true })).toBe('Stopped by you: 3 entries written');
        expect(runOutcomeText(nothingDone, {})).toBe('0 entries written');
    });
});

describe('entityLoreBlocker', () => {
    const running = { loreBaseReason: null, isLoreBaseSwitchedOn: true, isStoryArcActive: true, modelProblem: null };

    it('names nothing while LoreBase acts, StoryArc mode is on and the model is set', () => {
        expect(entityLoreBlocker(running)).toBeNull();
    });

    it('names LoreBase first, as its reason holds what StoryArc needs too, then StoryArc mode, then the model', () => {
        const everythingOff = { loreBaseReason: 'Use LoreBase is off.', isLoreBaseSwitchedOn: false, isStoryArcActive: false, modelProblem: 'No model.' };
        expect(entityLoreBlocker(everythingOff)).toEqual({
            need: ENTITY_LORE_NEED.loreBase, reason: 'Use LoreBase is off.',
            fix: "Turn on Use LoreBase on the Main tab first. Entity-Lore's entries go through LoreBase.", fixAt: ENTITY_LORE_FIX_AT.worldInfoMain,
        });
        expect(entityLoreBlocker({ ...running, loreBaseReason: 'LoreBase runs on the Qdrant backend only.' })).toEqual({
            need: ENTITY_LORE_NEED.loreBase, reason: 'LoreBase runs on the Qdrant backend only.',
            fix: "LoreBase runs on the Qdrant backend only. Entity-Lore's entries go through LoreBase.", fixAt: null,
        });
        expect(entityLoreBlocker({ ...running, isStoryArcActive: false, modelProblem: 'No model.' })).toEqual({
            need: ENTITY_LORE_NEED.storyArc, reason: 'StoryArc mode is off.',
            fix: 'Turn on StoryArc mode first. Entity-Lore counts characters in its events.', fixAt: ENTITY_LORE_FIX_AT.storyArcPage,
        });
        expect(entityLoreBlocker({ ...running, modelProblem: "Set LoreBase's model on the Main tab first." })).toEqual({
            need: ENTITY_LORE_NEED.loreBaseModel, reason: "Set LoreBase's model on the Main tab first.",
            fix: "Set LoreBase's model on the Main tab first.", fixAt: ENTITY_LORE_FIX_AT.worldInfoMain,
        });
    });
});

describe('entryKeysOf', () => {
    it("keys an entry by its kept name and other names, then the keys it had, each once in any case", () => {
        expect(entryKeysOf(row('Mira', 12, ['Mirabel', 'mira'], ['the keeper']))).toEqual(['Mira', 'Mirabel']);
        expect(entryKeysOf(row('Mira', 12, ['Mirabel']), ['mirabel', 'the lighthouse girl', ' ', 'Corrie', 'MIRA']))
            .toEqual(['Mira', 'Mirabel', 'the lighthouse girl', 'Corrie']);
    });
});

describe('a lock (T3)', () => {
    it('locks a character under its kept name, finds it by any of its names in any case, and unlocks every one of them', () => {
        const locked = withCharacterLocked(emptyRecord(), row('Mira', 12), true);
        expect(locked.lockedNames).toEqual(['Mira']);
        expect(isCharacterLocked(locked, row('mira', 12))).toBe(true);
        expect(isCharacterLocked(locked, row('Mirabel', 12, ['MIRA']))).toBe(true);
        expect(isCharacterLocked(locked, row('Corin', 12))).toBe(false);
        expect(withCharacterLocked(withCharacterLocked(locked, row('Corin', 12), true), row('Mirabel', 12, ['Mira']), false).lockedNames).toEqual(['Corin']);
        expect(emptyRecord().lockedNames).toEqual([]);
    });

    it('holds for a character by an everyday word merged into them, which an unlock takes out too', () => {
        const locked = withCharacterLocked(emptyRecord(), row('the keeper', 4), true);
        const merged = row('Mira', 12, [], ['The Keeper']);
        expect(isCharacterLocked(locked, merged)).toBe(true);
        expect(withCharacterLocked(locked, merged, true).lockedNames).toEqual(['Mira']);
        expect(withCharacterLocked(locked, merged, false).lockedNames).toEqual([]);
    });

    it('makes a locked character never due, its entry kept, while one deleted, not named, matched or excluded stays so', () => {
        let record = withWrittenEntry(emptyRecord(), 'Mira', { uid: 4, writtenAtEvents: 12, content: 'a' });
        record = withWrittenEntry(record, 'Corin', { uid: 5, writtenAtEvents: 12, content: 'b' });
        record = withNameCheckAnswer(record, 'the bus driver', { state: RECORD_STATE.notNamed });
        for (const name of ['Mira', 'Corin', 'Tess', 'Bram', 'the bus driver', 'Keeper Orrin']) record = withCharacterLocked(record, row(name, 1), true);
        const rows = [row('Mira', 90), row('Corin', 90), row('Tess', 40), row('Bram', 3), row('the bus driver', 40), row('Keeper Orrin', 40)];
        const states = entityLoreStates(rows, {
            record, writeAt: 10, catchUpEvery: 30, chat: { characterNames: ['Keeper Orrin'] }, bookEntries: [{ uid: 4, content: 'a' }, { uid: 5, content: 'edited' }],
        });
        expect(states.map(({ name, state }) => [name, state])).toEqual([
            ['Mira', ENTITY_STATE.locked], ['Corin', ENTITY_STATE.locked], ['Tess', ENTITY_STATE.locked], ['Bram', ENTITY_STATE.locked],
            ['the bus driver', ENTITY_STATE.notNamed], ['Keeper Orrin', ENTITY_STATE.excluded],
        ]);
        expect(states[0]).toMatchObject({ uid: '4', writtenAtEvents: 12 });
        expect(entriesForRun(states)).toEqual([]);
        expect(dueCounts(states)).toEqual({ newCount: 0, catchUpCount: 0, rewriteCount: 0 });
        for (const update of Object.values(ENTRY_UPDATE)) expect(entriesForName(states, 'Mira', update)).toEqual([]);
        expect(entityLoreStates([row('Mira', 90)], { record: withMissingEntriesDeleted(record, []), writeAt: 10, catchUpEvery: 30 })[0].state)
            .toBe(ENTITY_STATE.deletedByUser);
    });
});

describe("names merged or split on StoryArc's Entity tab, and a matched name allowed again (D14, D17)", () => {
    const written = (record, name, uid) => withWrittenEntry(record, name, { uid, writtenAtEvents: 12, content: `${name} keeps the ferry.` });

    it("moves an entry written under a merged name to the kept name, with the names matched to it, due again", () => {
        let record = written(emptyRecord(), 'Marrow', 4);
        record = withNameCheckAnswer(withNameCheckAnswer(record, 'the ferry witch', { state: RECORD_STATE.sameAs, sameAs: 'Marrow' }), 'Tamsin', { state: RECORD_STATE.notNamed });
        const merged = withMergedEntry(record, { keptName: 'Tamsin', otherNames: ['Marrow'], everydayWords: [] }, [4, 7]);
        expect(merged).toEqual({
            record: {
                bookName: '',
                entries: {
                    'the ferry witch': { state: RECORD_STATE.sameAs, sameAs: 'Tamsin' },
                    Tamsin: { ...recordOfName(record, 'Marrow'), namesChangedBy: NAMES_CHANGED_BY.merge },
                },
                lockedNames: [],
                keptApart: [],
            },
            uid: '4', movedFrom: 'Marrow', alsoWritten: [],
        });
        expect(recordOfName(record, 'Marrow').state).toBe(RECORD_STATE.written);
    });

    it("keeps the kept name's own entry and names another name's, and finds none the book no longer holds", () => {
        const record = written(written(emptyRecord(), 'Tamsin', 2), 'marrow', 4);
        expect(withMergedEntry(record, { keptName: 'Tamsin', otherNames: ['Marrow'], everydayWords: [] }, [2, 4])).toEqual({
            record: { ...record, entries: { ...record.entries, Tamsin: { ...record.entries.Tamsin, namesChangedBy: NAMES_CHANGED_BY.merge } } },
            uid: '2', movedFrom: null, alsoWritten: ['Marrow'],
        });
        expect(withMergedEntry(record, { keptName: 'Tamsin', otherNames: ['Marrow'], everydayWords: [] }, [4]).movedFrom).toBe('Marrow');
        expect(withMergedEntry(record, { keptName: 'Tamsin', otherNames: ['Marrow'], everydayWords: [] }, [])).toBeNull();
        expect(withMergedEntry(withNameCheckAnswer(emptyRecord(), 'Marrow', { state: RECORD_STATE.notNamed }), { keptName: 'Tamsin', otherNames: ['Marrow'], everydayWords: [] }, [4])).toBeNull();
    });

    it("takes the entry written under an everyday word merged in, after the other names' own", () => {
        const merge = { keptName: 'Tamsin', otherNames: ['Marrow'], everydayWords: ['the keeper'] };
        const record = written(emptyRecord(), 'the keeper', 4);
        expect(withMergedEntry(record, merge, [4])).toMatchObject({ uid: '4', movedFrom: 'the keeper', alsoWritten: [] });
        expect(withMergedEntry(written(record, 'Marrow', 5), merge, [4, 5])).toMatchObject({ uid: '5', movedFrom: 'Marrow', alsoWritten: ['the keeper'] });
    });

    it("marks the kept name's entry to be written afresh once a name is split off, which a later merge leaves so", () => {
        const record = written(emptyRecord(), 'Tamsin', 2);
        const split = withSplitName(record, { keptName: 'Tamsin', splitName: 'Marrow' }, [2]);
        expect(split).toEqual({ record: { ...record, entries: { Tamsin: { ...record.entries.Tamsin, namesChangedBy: NAMES_CHANGED_BY.split } } }, uid: '2', title: 'Tamsin' });
        expect(record.entries.Tamsin.namesChangedBy).toBeUndefined();
        const mergedAgain = withMergedEntry(split.record, { keptName: 'Tamsin', otherNames: ['Marrow'], everydayWords: [] }, [2]);
        expect(recordOfName(mergedAgain.record, 'Tamsin').namesChangedBy).toBe(NAMES_CHANGED_BY.split);
    });

    it('marks nothing on a split with no entry of the kept name the book holds, or of a name the name check matched to it', () => {
        const record = written(emptyRecord(), 'Tamsin', 2);
        expect(withSplitName(record, { keptName: 'Tamsin', splitName: 'Marrow' }, [])).toBeNull();
        expect(withSplitName(written(emptyRecord(), 'Marrow', 4), { keptName: 'Tamsin', splitName: 'Marrow' }, [4])).toBeNull();
        const matched = withNameCheckAnswer(record, 'marrow', { state: RECORD_STATE.sameAs, sameAs: 'Tamsin' });
        expect(withSplitName(matched, { keptName: 'Tamsin', splitName: 'Marrow' }, [2])).toBeNull();
    });

    it('keeps a name the name check matched apart from its entry once Allow again forgets it, and marks the entry to be written afresh, which a later merge leaves so', () => {
        const record = withNameCheckAnswer(written(emptyRecord(), 'Tamsin', 2), 'Marrow', { state: RECORD_STATE.sameAs, sameAs: 'tamsin' });
        const allowed = withNameAllowedAgain(record, 'MARROW', [2]);
        expect(allowed).toEqual({
            record: { ...record, entries: { Tamsin: { ...record.entries.Tamsin, namesChangedBy: NAMES_CHANGED_BY.allowAgain } }, keptApart: [{ name: 'MARROW', from: 'Tamsin' }] },
            keptApartFrom: 'Tamsin', matchedEntryUid: '2', lorebookEntry: null, isNamedByUser: false,
        });
        const mergedAgain = withMergedEntry(allowed.record, { keptName: 'Tamsin', otherNames: ['Corin'], everydayWords: [] }, [2]);
        expect(recordOfName(mergedAgain.record, 'Tamsin').namesChangedBy).toBe(NAMES_CHANGED_BY.allowAgain);
        expect(withNameAllowedAgain(record, 'Marrow', [])).toEqual({
            record: { ...record, entries: { Tamsin: record.entries.Tamsin }, keptApart: [{ name: 'Marrow', from: 'tamsin' }] }, keptApartFrom: 'tamsin', matchedEntryUid: null,
            lorebookEntry: null, isNamedByUser: false,
        });
        const matchedAgain = withNameCheckAnswer(allowed.record, 'Marrow', { state: RECORD_STATE.sameAs, sameAs: 'Tamsin' });
        expect(withNameAllowedAgain(matchedAgain, 'marrow', [2]).record.keptApart).toEqual([{ name: 'MARROW', from: 'Tamsin' }]);
        expect([NAMES_CHANGED_BY.merge, NAMES_CHANGED_BY.match, NAMES_CHANGED_BY.split, NAMES_CHANGED_BY.allowAgain, undefined].map(isWrittenAfreshAfter))
            .toEqual([false, false, true, true, false]);
    });

    it('marks an entry the name check matched a name to for a rewrite with every name\'s events (D23), one to be written afresh staying so, and nothing else', () => {
        const record = written(emptyRecord(), 'Tamsin', 2);
        const matched = withNameMatchedToEntry(record, 'TAMSIN', [2]);
        expect(matched).toEqual({ ...record, entries: { Tamsin: { ...record.entries.Tamsin, namesChangedBy: NAMES_CHANGED_BY.match } } });
        expect(entityLoreStates([row('Tamsin', 13)], { record: matched, writeAt: 10, catchUpEvery: 30, bookEntries: [{ uid: 2, content: 'Tamsin keeps the ferry.' }] })[0])
            .toMatchObject({ state: ENTITY_STATE.rewriteDue, namesChangedBy: NAMES_CHANGED_BY.match });
        expect(withNameMatchedToEntry(record, 'Tamsin', [])).toBe(record);
        expect(withNameMatchedToEntry(record, 'Marrow', [2])).toBe(record);
        const split = withSplitName(record, { keptName: 'Tamsin', splitName: 'Marrow' }, [2]).record;
        expect(recordOfName(withNameMatchedToEntry(split, 'Tamsin', [2]), 'Tamsin').namesChangedBy).toBe(NAMES_CHANGED_BY.split);
    });
});

describe('withOneEventTime', () => {
    it("gives an event one time: its DateTime to the minute, or its scene_time where it has none, the event given left as it was", () => {
        const event = { text: 'Tamsin signs the ledger.', DateTime: '2026-04-08T18:58:00.000Z', scene_time: 'April 8th, six to seven' };
        expect(withOneEventTime(event)).toEqual({ ...event, DateTime: '2026-04-08 18:58', scene_time: '' });
        expect(event.DateTime).toBe('2026-04-08T18:58:00.000Z');
        const ownCalendar = { text: 'The tide turns.', DateTime: null, scene_time: 'Day 3 of the Long Tide, dusk' };
        expect(withOneEventTime(ownCalendar)).toBe(ownCalendar);
        expect(withOneEventTime({ DateTime: '0947-11-02T06:05:00.000Z' }).DateTime).toBe('0947-11-02 06:05');
    });
});

describe('sliceEventLines', () => {
    const tokensOf = text => text.length;

    it('keeps every line in one slice while they fit', () => {
        expect(sliceEventLines(['aaaa', 'bbbb'], tokensOf, 8)).toEqual([['aaaa', 'bbbb']]);
        expect(sliceEventLines([], tokensOf, 8)).toEqual([]);
    });

    it('cuts the lines into slices that fit, oldest first, with a line too long for any slice alone', () => {
        expect(sliceEventLines(['aaaa', 'bbbb', 'cc', 'dddddddddd', 'e'], tokensOf, 8)).toEqual([['aaaa', 'bbbb'], ['cc'], ['dddddddddd'], ['e']]);
        expect(EVENT_SLICE_TOKENS).toBe(30000);
    });
});

describe("Run now's question (§4.1)", () => {
    const linesText = lines => lines.map(line => (line.parts ?? [line]).map(part => part.text ?? part.name).join(''));
    const CHECK_LINE = "First, one request to LoreBase's model checks which names are named characters: a job or a title gets no entry, and "
        + "another name of a character joins that character's entry. A second request looks for the named ones among the keys of the "
        + "chat's other lorebooks, when they have keys. Each entry then takes two more requests, one for the entry and one for its "
        + "LoreBase keys, a few more for a very long story, and VectFox's embedding model writes its vectors.";

    it('says in plain words what it writes, into which lorebook, and the requests it makes, LoreBase\'s keys among them, each count and the book a value', () => {
        const lines = runNowQuestion({ newCount: 25, rewriteCount: 0, bookName: 'VectFox NPCs - Harbor', isBookMade: true });
        expect(linesText(lines)).toEqual([
            'Write lorebook entries for 25 characters?',
            "One entry per character, from the story's events about them, into this chat's lorebook VectFox NPCs - Harbor.",
            CHECK_LINE,
        ]);
        expect(lines[0]).toEqual({ icon: 'fa-users-viewfinder', parts: [{ text: 'Write lorebook entries for ' }, { name: '25' }, { text: ' characters' }, { text: '?' }] });
        expect(lines[1].parts[1]).toEqual({ name: 'VectFox NPCs - Harbor' });
        expect(lines[2]).toEqual({ text: CHECK_LINE });
    });

    const CATCH_UP_LINE = "A catch-up adds the character's events since their entry was last written to the entry as it stands: two requests "
        + 'each, one for the entry and one for its LoreBase keys, a few more when very many came since.';
    const REWRITE_LINE = "A rewrite writes the entry again from the character's whole story so far: two requests each, one for the entry and "
        + 'one for its LoreBase keys, a few more for a very long story.';
    const asked = counts => linesText(runNowQuestion({ newCount: 0, catchUpCount: 0, rewriteCount: 0, bookName: 'VectFox NPCs - Harbor', isBookMade: true, ...counts }));

    it('names the new lorebook the first entry makes, says one character in the singular, and adds the catch-ups and rewrites', () => {
        expect(linesText(runNowQuestion({ newCount: 1, catchUpCount: 0, rewriteCount: 1, bookName: 'VectFox NPCs - Harbor', isBookMade: false }))).toEqual([
            'Write a lorebook entry for 1 character, and rewrite 1 existing one?',
            "One entry per character, from the story's events about them, into a new lorebook for this chat, VectFox NPCs - Harbor.",
            CHECK_LINE,
            REWRITE_LINE,
        ]);
        expect(asked({ newCount: 3, rewriteCount: 4 })[0]).toBe('Write lorebook entries for 3 characters, and rewrite 4 existing ones?');
        expect(asked({ newCount: 2, catchUpCount: 1 })).toEqual([
            'Write lorebook entries for 2 characters, and catch up 1 existing one?',
            "One entry per character, from the story's events about them, into this chat's lorebook VectFox NPCs - Harbor.",
            CHECK_LINE,
            CATCH_UP_LINE,
        ]);
        expect(asked({ newCount: 2, catchUpCount: 3, rewriteCount: 1 })).toEqual([
            'Write lorebook entries for 2 characters, catch up 3 existing ones and rewrite 1?',
            "One entry per character, from the story's events about them, into this chat's lorebook VectFox NPCs - Harbor.",
            CHECK_LINE,
            CATCH_UP_LINE,
            REWRITE_LINE,
        ]);
    });

    it('asks about the catch-ups and rewrites alone when no new entry is due, with no name check', () => {
        const IN_BOOK = "They are in this chat's lorebook VectFox NPCs - Harbor, and LoreBase writes their keys and vectors again.";
        expect(asked({ rewriteCount: 4 })).toEqual(['Rewrite 4 lorebook entries?', REWRITE_LINE, IN_BOOK]);
        expect(asked({ rewriteCount: 1 })[0]).toBe('Rewrite 1 lorebook entry?');
        expect(asked({ catchUpCount: 3 })).toEqual(['Catch up 3 lorebook entries?', CATCH_UP_LINE, IN_BOOK]);
        expect(asked({ catchUpCount: 1, rewriteCount: 2 })).toEqual(['Catch up 1 lorebook entry and rewrite 2?', CATCH_UP_LINE, REWRITE_LINE, IN_BOOK]);
        const [headline] = runNowQuestion({ newCount: 0, catchUpCount: 3, rewriteCount: 0, bookName: 'VectFox NPCs - Harbor', isBookMade: true });
        expect(headline).toEqual({ icon: 'fa-users-viewfinder', parts: [{ text: 'Catch up ' }, { name: '3' }, { text: ' lorebook entries' }, { text: '?' }] });
    });
});

describe("Write now's question through the public API (D6 of public-api-writes.md)", () => {
    const linesText = lines => lines.map(line => (line.parts ?? [line]).map(part => part.text ?? part.name).join(''));
    const NAME_CHECK_REQUESTS = "First, one request to LoreBase's model checks that the name is a named character's: a job or a title gets "
        + "no entry, and another name of a character joins that character's entry. A second request looks for it among the keys "
        + "of the chat's other lorebooks, when they have keys. The entry then takes two more requests, one for the entry and one "
        + "for its LoreBase keys, a few more for a very long story, and VectFox's embedding model writes its vectors.";
    const REWRITE_REQUESTS = "It takes two requests to LoreBase's model, one for the entry and one for its LoreBase keys, a few more for a "
        + "very long story, and VectFox's embedding model writes its vectors again.";
    const question = parts => writeNowQuestion({
        name: 'Tamsin', eventCount: 14, isRewrite: false, isEdited: false, bookName: 'VectFox NPCs - Harbor', isBookMade: true, ...parts,
    });

    it('names the character, how many events the entry is written from, the lorebook and the requests, each count and name a value', () => {
        const lines = question();
        expect(linesText(lines)).toEqual([
            'Write a lorebook entry for Tamsin from 14 events?', "It goes into this chat's lorebook VectFox NPCs - Harbor.", NAME_CHECK_REQUESTS,
        ]);
        expect(lines[0]).toEqual({
            icon: 'fa-pen-nib', parts: [{ text: 'Write a lorebook entry for ' }, { name: 'Tamsin' }, { text: ' from ' }, { name: '14' }, { text: ' events?' }],
        });
        expect(lines[1].parts[1]).toEqual({ name: 'VectFox NPCs - Harbor' });
        expect(linesText(question({ eventCount: 1, isBookMade: false })).slice(0, 2)).toEqual([
            'Write a lorebook entry for Tamsin from 1 event?', 'It goes into a new lorebook for this chat, VectFox NPCs - Harbor.',
        ]);
    });

    it('says a rewrite writes the entry again from those events with no name check, and that it writes over an entry the user edited', () => {
        expect(linesText(question({ name: 'Hollis', eventCount: 30, isRewrite: true }))).toEqual([
            'Rewrite the lorebook entry for Hollis from 30 events?',
            "Its entry in this chat's lorebook VectFox NPCs - Harbor is written again from those events, in new words.",
            REWRITE_REQUESTS,
        ]);
        const edited = question({ name: 'Brannoc', eventCount: 22, isRewrite: true, isEdited: true });
        expect(linesText(edited)).toEqual(['Rewrite the lorebook entry for Brannoc from 22 events?', REWRITE_ANYWAY_TEXT, REWRITE_REQUESTS]);
        expect(edited[0].icon).toBe('fa-rotate');
        expect(REWRITE_ANYWAY_TEXT).toBe('You edited it. It is written again from the entry as you left it and from their events, in new words.');
    });
});

describe('the question a split asks (D21)', () => {
    it('asks whether the entry is written again from scratch or kept as it is, the split name coming off its keys either way', () => {
        const lines = splitQuestion({ title: 'Tamsin', splitName: 'Marrow' });
        expect(lines.map(line => (line.parts ?? [line]).map(part => part.text ?? part.name).join(''))).toEqual([
            'Write the lorebook entry for Tamsin again from scratch?',
            'It was written with the events of Marrow too, the name just split off.',
            "Write again: the next run writes it from the events of the names it keeps, with requests to LoreBase's model. Keep as it is: its text stays as it stands.",
            'Either way, Marrow comes off its keys.',
        ]);
        expect(lines[0]).toEqual({ icon: 'fa-code-branch', parts: [{ text: 'Write the lorebook entry for ' }, { name: 'Tamsin' }, { text: ' again from scratch?' }] });
        expect(lines[1].parts[1]).toEqual({ name: 'Marrow' });
        expect(lines[3].parts[1]).toEqual({ name: 'Marrow' });
    });
});
