// features/lorebase — LoreBase (InternalProject/Vectfox/plans/executed/lorebook-semantic-overhaul-passage-index.md and
// lorebook-multi-vector.md): for the lorebook entries the user selects, a model picks the ones the next reply needs. On
// Fast and Cheap [Jev], the default, Jev rates each entry, above 100 entries only a search's 100 best, and the picks go
// whole; on Accurate and Fast [Jev] (InternalProject/Vectfox/plans/lorebase-accurate-and-fast.md) Jev then rates the parts
// of the best ones, and only the parts it rates high enough go; on High Accuracy GPT-6 Luna picks, and the picks go whole.
// All stay within the lore budget, and choosing one sets the Pick limit and Lore budget it starts from. VectFox's
// generation interceptor asks it for each reply's lore beside its retrieval: the books
// taking part, the scene read from the stored chat, the search and the pick as the trials asked them, and a toast for
// lore a failed call left out. The picks are held for SillyTavern's World Info scan, whose copy of the books LoreBase
// arms so that a selected entry goes in only when picked, after adding to it the books added to the chat through
// LoreBase, which load only while it acts (L1 of InternalProject/Vectfox/plans/entity-lore.md). SillyTavern's World Info
// budget pays for its own entries first, then for the picks, the most needed one always in, and a toast says when it cut
// the others. All of it waits for LoreBase's switch on the WorldInfo page, off by default, and never runs beside the
// World Info search of SillyTavern's Vector Storage: turning LoreBase on, or a reply that finds that search on again,
// asks the user which of the two to keep. A book holds one or more selections of its entries, a chat using one of them,
// the one locked to it or its character. The selection screen is where the user chooses a selection's entries, locks it
// to the chat or character, and makes, renames and deletes selections; the WorldInfo page lists the open chat's
// books with the selection each uses here, which its switcher changes or makes anew, and their locks,
// adds a book the chat does not load, to the chat's own books, any number of them, or through the character's
// Additional Lorebooks, locked where it was added (Add a lorebook),
// and opens the screen, and writes the keys, the vectors or both of every selected entry, or deletes them all, through
// LoreBase's storage module, which every page that counts, writes or deletes them calls; the Database Browser lists
// each book's keys and vectors as rows through it too, what LoreBase cannot use here among its leftovers, and exports,
// imports and deletes them a row at a time, a file its global Import takes going to the book the file names; Remove from
// LoreBase, on a lorebook's row there and on the WorldInfo page's book row, deletes all LoreBase holds of a book, its
// record of selections and locks included, after the one confirm both pages share; its Chunk
// Visualizer shows a book's vectors read only, and its Edit entry opens LoreBase's entry editor, whose Save writes the
// entry's title and text into the lorebook through SillyTavern, then its vectors. Each
// selected entry's vectors, one point per part, live in Qdrant, every book of an account a tenant of one collection,
// and an entry takes part once it has its keys and vectors. The tester keeps this session's reports of each reply, the
// search, what was picked and why, which picks the lore budget or SillyTavern's own left out, the tokens against what
// SillyTavern's keys would send, and the seconds, for the WorldInfo page's tester card. The folder also holds the entry
// splitter, which cuts the parts the vectors are written for; the per-book record of selections, locks and seen entries,
// whose locks on chats and characters that no longer exist the Action page's Clean up locks removes; LoreBase's model
// connection, whose Test connection the WorldInfo page runs; the first thing LoreBase's setup lacks, which the page's
// model card names; and the start-up deletion of the old vectorized lorebook collections LoreBase replaced, whose locks
// move to their books, with a notice naming the books. Each armed scan keeps its picks, so the reply lore list
// (features/reply-lore) tells LoreBase's picks from SillyTavern's own entries.
// Entity-Lore adds a chat's name for a character to the keys of that character's entry in a book it did not write, and
// takes it off them (setNamesInLoreBaseKeys), and reads which entries LoreBase decides in the open chat (decidedUidsHere).
// The public API reads every book's record with its selections (loreBookRecords), and where each entry of a book
// stands with its keys and vectors (readBookEntryStates); and changes them through the routes VectFox's own pages take:
// the record's setters, the selection delete, an entry's keys, and the writing of what selected entries lack, refused
// while LoreBase writes and, for a book's selections, while the selection screen shows the book
// (selectionScreenBookName). One notification says a book's record or keys changed once the changes settle
// (onLoreBookChange), which the WorldInfo page's books card and the public API listen to.
//
// Re-exports only. Code outside this folder imports the feature here, never its files (.dependency-cruiser.cjs).
export { onLoreBookChange } from './lorebase-book-changes.js';
export {
    cleanUpLoreBookLocks, ensureLoreSelection, hasSillyTavernBook, loadBookEntries, loreBookRecords, loreSelectionsOf, newLoreSelection,
    onLoreBookChatLocksMoved, renameLoreSelection, selectedLoreBookNames, selectionInUse, setLoreBookSelection, setLoreSelectionLock,
} from './lorebase-books.js';
export {
    ADD_TO_CHAT, addLoreBookToChat, booksToAdd, chatBookLocks, chatBookNames, chatCharacters, decidedUidsHere, newLoreSelectionHere,
    selectionInUseHere, useLoreSelectionHere,
} from './lorebase-chat-books.js';
export { loreBasePickOf } from './lorebase-delivery.js';
export { editLoreBookEntry } from './lorebase-entry-editor.js';
export { askTextOnLoreBase, resolveLoreBaseLlmConfig, testLoreBaseConnection } from './lorebase-connection.js';
export { loreBaseSetupProblem, writingProblem } from './lorebase-setup.js';
export { JEV_PROFILE_SETTING, resolveJevConnection, testJevConnection } from './lorebase-jev.js';
export { KEY_CALLS_AT_ONCE_DEFAULT, editedKeys, keyCallsAtOnceOf } from './lorebase-keys-core.js';
export { regenerateKeys, saveEditedKeys } from './lorebase-keys.js';
export { deleteOldLorebookCollections } from './lorebase-old-collections.js';
export { PICK_LIMIT_DEFAULT, pickLimitOf } from './lorebase-pick-core.js';
export { initializeLoreBase, prepareLoreBesideRetrieval, tryLoreBasePick } from './lorebase-reply.js';
export {
    LORE_BUDGET_DEFAULT, PICK_TIMEOUT_SECONDS_DEFAULT, accuracyPresetOf, isJevAccuracy, isReplyGeneration, loreBaseAccuracyOf, loreBudgetOf,
    pickTimeoutSecondsOf,
} from './lorebase-reply-core.js';
export { openLoreBaseSelection, selectionScreenBookName } from './lorebase-selection-screen.js';
export { deleteSelectionLines } from './lorebase-selection-markup.js';
export { selectedUidsOf } from './lorebase-selections-core.js';
export {
    LOREBASE_KEYS_FILE_TYPE, LOREBASE_LOREBOOK_FILE_TYPE, LOREBASE_VECTORS_FILE_TYPE, describeDelete, describeExport, describeImport, describeImported,
    describeLorebookExport, describeLorebookImport, describeLorebookImported, modelWords, describeRemovedLoreBook, nothingToImportText,
} from './lorebase-files-core.js';
export { deleteLoreSelectionAfterConfirm, deleteLoreSelectionWithVectors, removeLoreBookAfterConfirm } from './lorebase-removal.js';
export {
    deleteEntryWithVectors, deleteStored, deleteStoredRow, exportLoreBook, exportStored, isLoreBaseWriting, loreBaseImportRow, loreBaseStorageRows,
    onWritingProgress, onWritingRunChange, planImport, planLoreBookImport, readBookEntryStates, regenerateKeysOfEntries, removableLoreBookNames,
    saveEntryWithVectors, selectedEntriesNotReady, setNamesInLoreBaseKeys, storedCountsOfBooks, writeImport, writeLoreBookImport, writeMissing,
} from './lorebase-storage.js';
export { currentEmbeddingModel, pruneBookVectors, tenantChunkSource } from './lorebase-vectors.js';
export { BOTH_KINDS, KEYS, VECTORS, kindsLacking, missingCountsOf } from './lorebase-storage-core.js';
export { entryTitle, estimatedTokens } from './lorebase-splitter.js';
export { isLoreBaseBackend, isLoreBaseSwitchedOn, loreBaseInactiveReason, onLoreBaseSwitchChange, turnLoreBaseOff } from './lorebase-switch.js';
export { loreBaseReports, measureLoreBaseReport, onLoreBaseReportsChange } from './lorebase-tester.js';
export { turnLoreBaseOn } from './lorebase-vector-storage.js';
