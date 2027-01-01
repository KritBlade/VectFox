/**
 * StoryArc's Regenerate links button (src/features/eventbase/story-arc-regenerate-links.js): it asks first, and runs
 * only what the user picked, on the collection whose cost was shown. The question's own words are in
 * story-arc-page-markup.test.js.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const links = vi.hoisted(() => ({ describeStoryLinkPass: vi.fn(), runStoryLinkPass: vi.fn() }));
vi.mock('../src/features/eventbase/story-arc-links.js', () => links);
const names = vi.hoisted(() => ({ runNameCheck: vi.fn() }));
vi.mock('../src/features/eventbase/story-arc-name-check.js', () => names);
const page = vi.hoisted(() => ({ showSortedNames: vi.fn() }));
vi.mock('../src/features/eventbase/story-arc-page.js', () => page);
const chatCollections = vi.hoisted(() => ({ showNoCollectionInUse: vi.fn() }));
vi.mock('../src/features/eventbase/eventbase-chat-collections.js', () => chatCollections);
const popup = vi.hoisted(() => ({ choicePopup: vi.fn() }));
vi.mock('../src/sillytavern/popup.js', () => popup);

const { regenerateStoryLinks } = await import('../src/features/eventbase/story-arc-regenerate-links.js');

const settings = { story_arc_link_model: 'openai/gpt-6-luna' };
const estimate = { inputTokens: 1000, outputTokens: 300, minutes: 1, costUsd: null };
const PASS = {
    collectionId: 'vf_eventbase_chat', collectionName: 'Harbor Keeper', coverage: { decidedCount: 2, totalCount: 3 },
    allEstimate: { ...estimate, eventCount: 3 }, undecidedEstimate: { ...estimate, eventCount: 1 },
    nameCheck: { isAgain: false, estimate: { ...estimate, nameCount: 9 } }, model: settings.story_arc_link_model,
};
/** What ran, by name, once the user pressed the choice with this value. */
async function ranAfterPicking(value) {
    popup.choicePopup.mockResolvedValue(value);
    await regenerateStoryLinks(settings, '4');
    return { passes: links.runStoryLinkPass.mock.calls.map(([options]) => options), checks: names.runNameCheck.mock.calls.map(([options]) => options) };
}

beforeEach(() => {
    vi.clearAllMocks();
    links.describeStoryLinkPass.mockResolvedValue(PASS);
    vi.stubGlobal('toastr', { warning: vi.fn() });
});

describe('Regenerate links', () => {
    it('asks with the pass\'s costs at the slider\'s calls at once, and runs nothing when closed', async () => {
        expect(await ranAfterPicking(null)).toEqual({ passes: [], checks: [] });
        expect(links.describeStoryLinkPass).toHaveBeenCalledWith(settings, 4);
        const [lines, { choices }] = popup.choicePopup.mock.calls[0];
        expect(lines).toContainEqual({ text: 'Collection:', name: 'Harbor Keeper' });
        expect(choices.map(({ value }) => value)).toEqual(['undecided', 'all', 'names']);
        expect(page.showSortedNames).not.toHaveBeenCalled();
    });

    it('links the events not decided, or every one, and shows the names once they are sorted', async () => {
        const pass = { collectionId: PASS.collectionId, settings, parallelCalls: 4, onNamesSorted: page.showSortedNames };
        expect(await ranAfterPicking('undecided')).toEqual({ passes: [{ ...pass, shouldRelinkDecided: false }], checks: [] });
        links.runStoryLinkPass.mockClear();
        expect(await ranAfterPicking('all')).toEqual({ passes: [{ ...pass, shouldRelinkDecided: true }], checks: [] });
        expect(page.showSortedNames).not.toHaveBeenCalled();
    });

    it('sorts names and links nothing, then shows them', async () => {
        names.runNameCheck.mockImplementation(async () => expect(page.showSortedNames).not.toHaveBeenCalled());
        const check = { collectionId: PASS.collectionId, settings, parallelCalls: 4 };
        expect(await ranAfterPicking('names')).toEqual({ passes: [], checks: [{ ...check, isAgain: false }] });
        expect(page.showSortedNames).toHaveBeenCalledTimes(1);
        names.runNameCheck.mockReset();
        expect(await ranAfterPicking('names-again')).toEqual({ passes: [], checks: [{ ...check, isAgain: true }] });
    });

    it('asks nothing and says why with no collection in use, or nothing to link', async () => {
        const noneInUse = { collection: null, reason: 'none-in-use' };
        links.describeStoryLinkPass.mockResolvedValueOnce({ problem: 'No collection is in use.', noneInUse });
        await regenerateStoryLinks(settings, '4');
        expect(chatCollections.showNoCollectionInUse).toHaveBeenCalledWith(noneInUse, 'Regenerate links sent nothing');
        links.describeStoryLinkPass.mockResolvedValueOnce({ problem: 'This chat has no stored events yet.' });
        await regenerateStoryLinks(settings, '4');
        expect(globalThis.toastr.warning.mock.calls).toEqual([['This chat has no stored events yet.', 'VectFox StoryArc']]);
        expect(popup.choicePopup).not.toHaveBeenCalled();
    });

    it('leaves a failure to the button, which tells it', async () => {
        names.runNameCheck.mockRejectedValue(new Error('read failed'));
        popup.choicePopup.mockResolvedValue('names');
        await expect(regenerateStoryLinks(settings, '4')).rejects.toThrow('read failed');
    });
});
