import { CANDIDATE_SUFFIX, candidateName, isCandidateName, withoutCandidateSuffix } from './containerNames.js';

/**
 * @file Tests the names of update candidates: how a candidate name is built, how it is recognised
 * and how the suffix is taken off again.
 */

describe('candidate names', () => {
    it('builds the candidate name from the container name', () => {
        expect(candidateName('shipping')).toBe(`shipping${CANDIDATE_SUFFIX}`);
    });

    it('recognises a candidate name by its suffix', () => {
        expect(isCandidateName('shipping-next')).toBe(true);
        expect(isCandidateName('shipping')).toBe(false);
        expect(isCandidateName('next-shipping')).toBe(false);
    });

    it('takes the suffix off the end only', () => {
        expect(withoutCandidateSuffix('shipping-next')).toBe('shipping');
        expect(withoutCandidateSuffix('shipping')).toBe('shipping');
        expect(withoutCandidateSuffix('my-next-app')).toBe('my-next-app');
    });
});
