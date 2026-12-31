/**
 * Which parts of its entry a LoreBase pick sends, in words (src/shared/sent-parts-label.js): numbered from 1, as Jev's
 * request, the LoreBase tester, Last reply's lore and the console number them.
 */
import { describe, expect, it } from 'vitest';
import { sentPartsLabel } from '../src/shared/sent-parts-label.js';

describe('sentPartsLabel', () => {
    it.each([
        [[2], 'part 3 of 7'],
        [[0, 2], 'parts 1 and 3 of 7'],
        [[0, 2, 3], 'parts 1, 3, and 4 of 7'],
    ])('names the parts at places %j from 1, and how many the entry has: %s', (indexes, label) => {
        expect(sentPartsLabel({ indexes, count: 7 })).toBe(label);
    });
});
