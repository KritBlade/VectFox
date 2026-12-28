// features/entity-lore — Entity-Lore (InternalProject/Vectfox/plans/entity-lore.md): a lorebook entry for each named
// character StoryArc counts often, written by LoreBase's model from the character's stored events into the chat's own
// book, which LoreBase's Add to this chat adds to that chat alone, and caught up on their newer events as their story
// grows, or rewritten from their whole story.
// src/index.js tells it of each EventBase run that ends (onEventBaseRunEnded), after which it writes at most 5 entries,
// and of names merged on StoryArc's Entity tab (onEntityNamesMerged), which make an entry under any of them the kept name's,
// or split off there (onEntityNameSplit), which has the entity's entry written afresh without that name; and hands each
// change of a chat's Entity-Lore (onEntityLoreChange) to the public API, which sends it on.
// The WorldInfo page's Entity-Lore card turns it on, sets its two counts and its Max tokens, runs it now (runEntityLoreNow), and lists the
// open chat's characters (readEntityLoreCharacters), each row drawn here (entity-lore-ui.js) with its state and the
// buttons that state offers (entityLoreRowActions): one entry written or rewritten now (writeEntityLoreEntryNow) or
// caught up now (catchUpEntityLoreEntryNow), Allow again (allowEntityLoreAgain), Disallow again (disallowEntityLoreAgain),
// Lock and Unlock (lockEntityLoreCharacter). The public API's `entityLore` calls take the same functions, and the same buttons a
// character's state offers; its Write now asks first, naming how many events the entry is written from (writeNowQuestion). It runs while its switch, StoryArc mode and LoreBase are on (entityLoreBlocker,
// entityLoreProblem), and imports EventBase and LoreBase through their barrels, neither of which imports it.
//
// Re-exports only. Code outside this folder imports the feature here, never its files (.dependency-cruiser.cjs).
export {
    allowEntityLoreAgain, catchUpEntityLoreEntryNow, disallowEntityLoreAgain, entityLoreBlocker, entityLoreProblem, isEntityLoreWriting, lastEntityLoreRun,
    lockEntityLoreCharacter, onEntityLoreChange, onEntityLoreRunEnded, onEntityNameSplit, onEntityNamesMerged, onEventBaseRunEnded,
    readEntityLoreCharacters, runEntityLoreNow, writeEntityLoreEntryNow,
} from './entity-lore.js';
export {
    CATCH_UP_EVERY_EVENTS, ENTITY_LORE_FIX_AT, ENTITY_LORE_MAX_TOKENS, ENTITY_LORE_SETTING, ENTITY_STATE, WRITE_AT_EVENTS, catchUpEveryEventsOf,
    entityLoreMaxTokensOf, isEntityLoreOn, isSameName, writeAtEventsOf, writeNowQuestion,
} from './entity-lore-core.js';
export {
    ENTITY_LORE_ACTION, anywayQuestionOf, disallowQuestionOf, entityLoreBookLine, entityLoreLastRunText, entityLoreListMarkup, entityLoreNoticeMarkup,
    entityLoreProblemMarkup, entityLoreRowActions, isSwitchGatedBy,
} from './entity-lore-ui.js';
