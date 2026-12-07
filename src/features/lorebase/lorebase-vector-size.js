/**
 * LoreBase's vectors of another size than the embedding model makes, in the account's own Qdrant collection: once a
 * writing run on the progress panel met them (writeBookVectors), ask to delete them all and write them again with the
 * embedding model set now (deleteVectorsAndWriteAgain), naming the collection, how many parts of how many lorebooks go,
 * and what stays (vectorRewriteConfirmLines). The question comes after the run has returned, so a caller waiting on
 * the run, the public API's included, waits for no answer. In vectfox_main, which holds chat memory too, no run asks:
 * the entries' failures say to switch back to the embedding model used before.
 */
import { log } from '../../sillytavern/log.js';
import { confirmPopup } from '../../sillytavern/popup.js';
import { extension_settings } from '../../sillytavern/settings.js';
import { collectionHoldings, deleteVectorsAndWriteAgain, onWritingRunChange } from './lorebase-storage.js';
import { vectorRewriteConfirmLines } from './lorebase-vector-size-core.js';

const LOREBASE_TOAST = 'VectFox — LoreBase';

/**
 * Ask, naming what goes, then delete LoreBase's vectors and write them again. A count that cannot be read is said in
 * the question, which still comes.
 * @param {{collection: string, storedSize: number|null, modelSize: number|null}} mismatch - What the run met
 * @returns {Promise<void>}
 */
async function offerToWriteVectorsAgain(mismatch) {
    let held = null;
    try {
        held = await collectionHoldings(mismatch.collection);
    } catch (error) {
        log.warn(`LoreBase: what ${mismatch.collection} holds could not be counted for the question before deleting it:`, error);
    }
    const isAgreed = await confirmPopup(vectorRewriteConfirmLines(mismatch, held), {
        okButton: 'Delete and write again', cancelButton: 'Not now', isDestructive: true,
    });
    if (!isAgreed) return;
    try {
        await deleteVectorsAndWriteAgain(extension_settings.vectfox);
    } catch (error) {
        log.error(`LoreBase: deleting ${mismatch.collection} to write its vectors again failed:`, error);
        // toastr is SillyTavern's page global, absent where no page is loaded.
        globalThis.toastr?.error(`LoreBase's vectors were not written again: ${error?.message || error}`, LOREBASE_TOAST, { timeOut: 15000 });
    }
}

/** Ask after each writing run that met vectors of another size in the account's own collection. Called once at start-up. */
export function followVectorSizeMismatches() {
    onWritingRunChange(({ outcome, vectorSizeMismatch }) => {
        if (outcome && vectorSizeMismatch) void offerToWriteVectorsAgain(vectorSizeMismatch);
    });
}
