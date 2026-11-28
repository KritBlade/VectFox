// features/public-api — the `VectFox` object other extensions call, the `vectfox_*` events they listen to, the message
// sources they register, and the mark on VectFox's own requests (InternalProject/Vectfox/plans/executed/vectfox-public-api.md),
// and the writes they make once the user says yes (InternalProject/Vectfox/plans/executed/public-api-writes.md), whose answers
// src/index.js hands the PublicAPI page, which lists and changes them, with the reader of Suppress all warnings: one
// documented, versioned way in, so an extension reads and changes VectFox's data and follows what it does without
// forking it or importing its files by path.
//
// Re-exports only. Code outside this folder imports the feature here, never its files (.dependency-cruiser.cjs).
export {
    announceCollectionInUseChanged,
    announceEntityLoreChanged,
    announceEventBaseEventsRemoved,
    announceEventBaseRunEnded,
    announceLlmCallFinished,
    announceLoreBookChanged,
    announcePublicApiReady,
    announcePurgedCollection,
    askMessageSources,
    askWriteGroupQuestion,
    denyWriteGroup,
    listWriteAnswers,
    markOwnRequestWhenSwitchedOn,
    onWriteAnswersChange,
    publishPublicApi,
} from './public-api.js';
export { areWriteQuestionsSuppressed } from './public-api-core.js';
