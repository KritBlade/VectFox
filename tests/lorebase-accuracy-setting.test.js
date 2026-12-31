/**
 * @vitest-environment jsdom
 *
 * The WorldInfo page's Accuracy dropdown (src/features/settings-panel/lorebase-accuracy-setting.js, D18 of
 * InternalProject/Vectfox/plans/executed/lorebook-semantic-overhaul-passage-index.md): choosing a choice saves it and sets
 * the Pick limit and Lore budget it starts from, each saved through its own box with its slider following; the user may
 * move either after, and choosing again sets them again; and a value the dropdown no longer offers shows as High
 * Accuracy, which it runs.
 */
/* global document -- this file runs under the jsdom environment */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import $ from 'jquery';

const host = vi.hoisted(() => ({ extensionSettings: { vectfox: {} }, saveSettingsDebounced: vi.fn() }));

vi.mock('../src/sillytavern/settings.js', () => ({ extension_settings: host.extensionSettings, saveSettingsDebounced: host.saveSettingsDebounced }));
// LoreBase's own rules for the choice and its numbers; the rest of the feature reaches SillyTavern.
vi.mock('../src/features/lorebase/index.js', async () => {
    const { accuracyPresetOf, loreBaseAccuracyOf, loreBudgetOf } = await vi.importActual('../src/features/lorebase/lorebase-reply-core.js');
    const { pickLimitOf } = await vi.importActual('../src/features/lorebase/lorebase-pick-core.js');
    return { accuracyPresetOf, loreBaseAccuracyOf, loreBudgetOf, pickLimitOf };
});

const { worldInfoPageMarkup } = await import('../src/features/settings-panel/worldinfo-page-markup.js');
const { bindGeneBehaviours } = await import('../src/shared/gui-dna/gene-behaviours.js');
const { bindLoreBaseAccuracy } = await import('../src/features/settings-panel/lorebase-accuracy-setting.js');

const choose = value => $('#VectFox_lorebase_accuracy').val(value).trigger('change');
const type = (id, value) => $(`#${id}`).val(value).trigger('input').trigger('change');
const shown = id => [document.getElementById(id).value, document.querySelector(`.vfx-range[data-vfx-slider-for="${id}"]`).value];

function mount(settings) {
    document.body.innerHTML = `<div id="VectFox_settings">${worldInfoPageMarkup()}</div>`;
    bindGeneBehaviours(document.getElementById('VectFox_settings'));
    host.extensionSettings.vectfox = settings;
    bindLoreBaseAccuracy(settings);
    return settings;
}

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('$', $);
});

describe('the Accuracy dropdown (D18)', () => {
    it('sets the Pick limit to 12 and the Lore budget to 6,000 when High Accuracy is chosen, the boxes and sliders showing them', () => {
        const settings = mount({ lorebase_accuracy: 'fast', lorebase_pick_limit: 6, lorebase_lore_budget_tokens: 4000 });
        choose('high');
        expect(settings).toMatchObject({ lorebase_accuracy: 'high', lorebase_pick_limit: 12, lorebase_lore_budget_tokens: 6000 });
        expect(host.extensionSettings.vectfox).toMatchObject({ lorebase_pick_limit: 12, lorebase_lore_budget_tokens: 6000 });
        expect([shown('VectFox_lorebase_pick_limit'), shown('VectFox_lorebase_lore_budget_tokens')]).toEqual([['12', '12'], ['6000', '6000']]);
        expect(host.saveSettingsDebounced).toHaveBeenCalled();
    });

    it.each(['fast', 'accurate'])('sets the Lore budget to 4,000 and the Pick limit back to 6 when a Jev choice (%s) is chosen', jevChoice => {
        const settings = mount({ lorebase_accuracy: 'high', lorebase_pick_limit: 12, lorebase_lore_budget_tokens: 6000 });
        choose(jevChoice);
        expect(settings).toMatchObject({ lorebase_accuracy: jevChoice, lorebase_pick_limit: 6, lorebase_lore_budget_tokens: 4000 });
        expect(shown('VectFox_lorebase_lore_budget_tokens')).toEqual(['4000', '4000']);
    });

    it('opens on a saved Accurate and Fast [Jev] as itself, setting nothing', () => {
        const settings = mount({ lorebase_accuracy: 'accurate', lorebase_pick_limit: 6, lorebase_lore_budget_tokens: 5000 });
        expect(document.getElementById('VectFox_lorebase_accuracy').value).toBe('accurate');
        expect(settings).toMatchObject({ lorebase_accuracy: 'accurate', lorebase_lore_budget_tokens: 5000 });
        expect(host.saveSettingsDebounced).not.toHaveBeenCalled();
    });

    it("keeps the user's own numbers until the dropdown is chosen again, which sets the choice's own", () => {
        const settings = mount({ lorebase_accuracy: 'fast', lorebase_pick_limit: 6, lorebase_lore_budget_tokens: 4000 });
        choose('high');
        type('VectFox_lorebase_pick_limit', '8');
        type('VectFox_lorebase_lore_budget_tokens', '9000');
        expect(settings).toMatchObject({ lorebase_pick_limit: 8, lorebase_lore_budget_tokens: 9000 });

        choose('fast');
        choose('high');
        expect(settings).toMatchObject({ lorebase_pick_limit: 12, lorebase_lore_budget_tokens: 6000 });
    });

    it('shows the saved numbers as the page opens, and a value the dropdown no longer offers as High Accuracy, setting nothing', () => {
        const settings = mount({ lorebase_accuracy: 'default', lorebase_pick_limit: 9, lorebase_lore_budget_tokens: 5000 });
        expect(document.getElementById('VectFox_lorebase_accuracy').value).toBe('high');
        expect([document.getElementById('VectFox_lorebase_pick_limit').value, document.getElementById('VectFox_lorebase_lore_budget_tokens').value]).toEqual(['9', '5000']);
        expect(settings).toMatchObject({ lorebase_accuracy: 'default', lorebase_pick_limit: 9, lorebase_lore_budget_tokens: 5000 });
        expect(host.saveSettingsDebounced).not.toHaveBeenCalled();
    });
});
