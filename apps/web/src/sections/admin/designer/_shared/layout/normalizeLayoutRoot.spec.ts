import { describe, it, expect } from 'vitest';
import type { ILayoutElement, ILayoutRegion } from 'herp-types';
import { normalizeLayoutRoot } from './normalizeLayoutRoot';

/**
 * @file Specs of the save-boundary layout normaliser: every region gets an `elements` array,
 * nested regions of every region-bearing element (fieldset, tabs, page area) included, without
 * mutating the input.
 */

/** A region as a PUT may carry it: `elements` missing. */
const bareRegion = (id: string): ILayoutRegion => ({ id, layout: 'stack' } as unknown as ILayoutRegion);

describe('normalizeLayoutRoot', () => {
    it('adds elements to the root and to regions nested in a fieldset and tabs', () => {
        const root: ILayoutRegion = {
            id: 'root',
            layout: 'stack',
            elements: [
                { fieldset: { id: 'fs-1', props: { label: 'A', region: bareRegion('fs-1-region') } } },
                { tabs: { id: 'tabs-1', props: { tabs: [{ id: 'tab-1', label: 'Tab', region: bareRegion('tab-1-region') }] } } },
            ],
        };
        const normalized = normalizeLayoutRoot(root);
        const [fs, tabs] = normalized?.elements ?? [];
        expect('fieldset' in fs && fs.fieldset.props.region.elements).toEqual([]);
        expect('tabs' in tabs && tabs.tabs.props.tabs[0].region.elements).toEqual([]);
    });

    it('adds elements to a region inside a page area, also one level deeper', () => {
        const inner: ILayoutElement = { fieldset: { id: 'fs-1', props: { label: 'A', region: bareRegion('fs-1-region') } } };
        const pageAreaRegion = { id: 'rail-region', layout: 'stack', elements: [inner] } as ILayoutRegion;
        const root: ILayoutRegion = {
            id: 'root',
            layout: 'stack',
            elements: [
                { pageArea: { id: 'rail-1', props: { area: 'headerMedia', region: pageAreaRegion } } },
                { pageArea: { id: 'meta-1', props: { area: 'headerMeta', region: bareRegion('meta-region') } } },
            ],
        };
        const normalized = normalizeLayoutRoot(root);
        const [railArea, metaArea] = normalized?.elements ?? [];
        expect('pageArea' in metaArea && metaArea.pageArea.props.region.elements).toEqual([]);
        const nested = 'pageArea' in railArea ? railArea.pageArea.props.region.elements[0] : undefined;
        expect(nested && 'fieldset' in nested && nested.fieldset.props.region.elements).toEqual([]);
        // Pure: the input keeps its shape.
        const inputMeta = root.elements[1];
        expect('pageArea' in inputMeta && 'elements' in inputMeta.pageArea.props.region).toBe(false);
    });
});
