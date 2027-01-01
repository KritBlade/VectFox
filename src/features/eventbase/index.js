// features/eventbase — EventBase, the event memory: extraction from chat windows, the event store, retrieval
// and injection, AgentMode retrieval, copying another chat's events that a chat shares, and the summarizer injection. The settings
// panel runs the Test connection of the EventBase model, Agent Mode's planner and StoryArc's link model here.
//
// src/index.js runs the reply step (runEventBaseReplyStep) from the manifest's generation interceptor and auto-sync
// (runAutoSync) on chat events, hands clearCachesForDeletedOrImportedCollection to collection deletion and
// import, and sets the listeners told of runs, removals and the collection in use (setEventBaseListeners,
// followCollectionInUse); the Database Browser's Chunk Visualizer writes an event's new text, a field alone and deletes
// events through EventBase's route for an edit of its events (writeEventText, writeStoredFields, deleteEventPoints),
// which tells them of the events it deletes; src/app/ runs ensureEventBaseIndexes at startup. The settings panel opens
// Vectorize Content and runs Sync chat and, before its switch turns auto-sync on, the question of a chat far behind
// with its catch-up (catchUpBeforeAutoSync). The slash commands read the open chat's status as
// the AutoSync page does (getChatAutoSyncStatus), search as a reply (searchEventBaseAsReply, which the public API's
// eventBase.search() runs too), and run Sync chat and a stretch named by message IDs (syncOpenChat,
// vectorizeOpenChatStretch), which answer in READ_OUTCOME's words. The Database Browser runs a collection's StoryArc
// link actions and Compact collection here. The public API answers which chat is open and the collection it uses from
// openChatCollectionInUse, lists the chat's collections from chatOwnCollections and collectionInUse, reads a
// collection's events and removals after a change number from readEventFeed, and edits and deletes events by their
// event IDs through the same route (writeEventFields, readEventsById, deleteEventPoints).
//
// Re-exports only. Code outside this folder imports the feature here, never its files (.dependency-cruiser.cjs).
export { testAgentModeConnection, testStoryArcConnection } from './agentic-retrieval.js';
export { catchUpBeforeAutoSync, openContentVectorizer, syncOpenChat, vectorizeOpenChatStretch } from './content-vectorizer.js';
export { READ_OUTCOME } from './content-vectorizer-core.js';
export { setEventBaseListeners } from './eventbase-announcements.js';
export {
    askWhichChatCollection, branchParentChatId, chatOwnCollections, collectionInUse, followCollectionInUse,
    isOtherChatsCollection, lockCollectionToOpenChat, noticeBranchWithoutCollection, openChatCollectionInUse,
    otherChatsCollectionsText, showNoCollectionInUse, useChatCollection,
} from './eventbase-chat-collections.js';
export { describeCompaction } from './eventbase-compaction-core.js';
export { compactCollection, planCollectionCompaction } from './eventbase-compaction.js';
export { runAutoSync } from './eventbase-chat-sync.js';
export { deleteEventPoints, readEventsById, writeEventFields, writeEventText } from './eventbase-event-edits.js';
export { testEventBaseConnection } from './eventbase-extractor.js';
export { readEventFeed } from './eventbase-feed.js';
export { writeStoredFields } from './eventbase-write-turns.js';
export { copyEventsQuestionOf } from './eventbase-fork-core.js';
export { findEventBaseForkSource, forkEventBaseFromSource } from './eventbase-fork.js';
export { clearInterceptorPrompts, runEventBaseReplyStep, searchEventBaseAsReply } from './eventbase-reply.js';
export { packTimelineSortKey } from './eventbase-schema.js';
export {
    clearAutoSyncMarker,
    clearCachesForDeletedOrImportedCollection,
    ensureEventBaseIndexes,
    loadEventWindows,
    moveAutoSyncMarkerForward,
    readEventBaseProgress,
    stampAutoSyncMarker,
} from './eventbase-store.js';
export { windowsReadForExport } from './eventbase-window-record-core.js';
export {
    getChatAutoSyncStatus,
    previewEventBaseRetrieval,
} from './eventbase-workflow.js';
export { formatStoryLine } from './eventbase-injection.js';
export { setMemoryCutWarning } from './memory-cut-warning.js';
export { chineseScriptNameOf, getEventBaseExtractionPrompt } from './prompts-i18n.js';
export { isStoryArcActive } from './story-arc-core.js';
export { readEntityNameRules, shownEntityRows } from './story-arc-entities.js';
export {
    buildEntityNameWriter, eventsNamingEntity, everydayWordNotes, everydayWordsOfPeople, filterEntities, holdsName, listEntities, withKeptEntityNames,
} from './story-arc-entity-core.js';
export { readStoryLanguage } from './story-language.js';
export { STORY_LINKS_FILE_TYPE, describeStoryLinkCoverage, describeStoryLinksImport, inTimelineOrder, linkParallelCallsOf, timelineValueOf } from './story-arc-links-core.js';
export {
    buildCollectionLinksFile,
    deleteStoryLinks,
    describeStoryLinkPass,
    planStoryLinksDelete,
    planStoryLinksImport,
    readChatStoryEvents,
    readCollectionLinkCoverage,
    readStoryLinkCoverage,
    runStoryLinkPass,
    writeImportedStoryLinks,
} from './story-arc-links.js';
export { linkEstimateText, linkPassChoices, storyArcPageMarkup, storyLinkPill, storyLinkStatusMarkup } from './story-arc-page-markup.js';
export { hideStoryArcPage, showStoryArcPage, wireStoryArcPage } from './story-arc-page.js';
export {
    buildSummarizerInjection,
    refreshWorldInfoEntryDepthCache,
} from './summarizer-injection.js';
