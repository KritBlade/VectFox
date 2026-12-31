/**
 * ============================================================================
 * LOREBASE ACCURACY SETTING
 * ============================================================================
 * Wires the WorldInfo page's Accuracy dropdown and the two numbers it sets (D18 of InternalProject/Vectfox/plans/
 * executed/lorebook-semantic-overhaul-passage-index.md): the Pick limit, which High Accuracy reads, and the Lore budget,
 * which every choice reads. Choosing one in the dropdown sets the Pick limit and Lore budget it starts from
 * (accuracyPresetOf), each through its own box, so its slider follows and the box's own handler saves it; the user may
 * move either after, and choosing again sets them again. A value the dropdown no longer offers shows as the choice it
 * runs, High Accuracy (loreBaseAccuracyOf). connection-rows.js shows the rows each choice uses.
 * ============================================================================
 */
import { extension_settings, saveSettingsDebounced } from '../../sillytavern/settings.js';
import { accuracyPresetOf, loreBaseAccuracyOf, loreBudgetOf, pickLimitOf } from '../lorebase/index.js';
import { bindNumberSetting } from './number-setting.js';

const PICK_LIMIT_ID = 'VectFox_lorebase_pick_limit';
const LORE_BUDGET_ID = 'VectFox_lorebase_lore_budget_tokens';

/**
 * Wire the Accuracy dropdown, the Pick limit and the Lore budget, each read by every reply as it starts.
 * @param {object} settings - extension_settings.vectfox
 */
export function bindLoreBaseAccuracy(settings) {
    $('#VectFox_lorebase_accuracy')
        .val(loreBaseAccuracyOf(settings.lorebase_accuracy))
        .on('change', function () {
            settings.lorebase_accuracy = String($(this).val());
            Object.assign(extension_settings.vectfox, settings);
            saveSettingsDebounced();
            const preset = accuracyPresetOf(settings.lorebase_accuracy);
            $(`#${PICK_LIMIT_ID}`).val(preset.pickLimit).trigger('input').trigger('change');
            $(`#${LORE_BUDGET_ID}`).val(preset.loreBudget).trigger('input').trigger('change');
        });
    bindNumberSetting(settings, { id: LORE_BUDGET_ID, key: 'lorebase_lore_budget_tokens', initial: loreBudgetOf(settings.lorebase_lore_budget_tokens), isInteger: true });
    bindNumberSetting(settings, { id: PICK_LIMIT_ID, key: 'lorebase_pick_limit', initial: pickLimitOf(settings.lorebase_pick_limit), isInteger: true });
}
