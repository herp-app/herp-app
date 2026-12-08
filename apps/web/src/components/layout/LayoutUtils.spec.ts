import type { ILayoutRegion } from 'herp-types';
import { describe, it, expect } from 'vitest';
import { isRegionWithoutPlacements } from './LayoutUtils';

/**
 * @file Specs of the empty-card rule of the layout renderer (`isRegionWithoutPlacements`): a
 * region whose slots, nested containers included, have no placement shows nothing; a region with
 * one placed slot or with no slot at all is not judged empty.
 */

const region = (elements: ILayoutRegion['elements']): ILayoutRegion => ({ id: 'r', layout: 'stack', elements } as ILayoutRegion);

describe('isRegionWithoutPlacements', () => {
    it('is true when none of the slots has a placement', () => {
        expect(isRegionWithoutPlacements(region([{ slot: { id: 'a' } }, { slot: { id: 'b' } }]), new Set(['other']))).toBe(true);
    });

    it('is false when one slot has a placement', () => {
        expect(isRegionWithoutPlacements(region([{ slot: { id: 'a' } }, { slot: { id: 'b' } }]), new Set(['b']))).toBe(false);
    });

    it('finds the slots of nested containers', () => {
        const nested = region([{ fieldset: { id: 'f', props: { label: 'F', region: region([{ slot: { id: 'deep' } }]) } } } as ILayoutRegion['elements'][number]]);
        expect(isRegionWithoutPlacements(nested, new Set<string>())).toBe(true);
        expect(isRegionWithoutPlacements(nested, new Map([['deep', null]]))).toBe(false);
    });

    it('is false for a region without any slot', () => {
        expect(isRegionWithoutPlacements(region([]), new Set<string>())).toBe(false);
        expect(isRegionWithoutPlacements(undefined, new Set<string>())).toBe(false);
    });
});
