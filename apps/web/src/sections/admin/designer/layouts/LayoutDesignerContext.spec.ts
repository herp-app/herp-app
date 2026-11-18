import { describe, it, expect } from 'vitest';
import type { ILayoutElement, ILayoutRegion } from 'herp-types';
import {
    NON_HISTORY_ACTIONS,
    adjustGridColumns,
    canPlaceElement,
    collectExistingIds,
    createDefaultElement,
    historyReducer,
    innerReducer,
    normalizeLayoutCollapse,
    rootPageAreaKinds,
    type ILayoutDesignerState,
    type IHistoryState,
} from './LayoutDesignerContext';

/**
 * @file Specs of the layout designer reducer's page-area rules: a `pageArea` lands only directly
 * in the root and each area at most once (add and move), moves within the root stay allowed, the
 * page-area preview toggle is session state outside the history, root page areas do not count as
 * grid columns, and the id / collapse walkers reach the content of page areas.
 */

const rail = (id: string, elements: ILayoutElement[] = []): ILayoutElement => ({
    pageArea: { id, props: { area: 'headerMedia', region: { id: `${id}-region`, layout: 'stack', elements } } },
});

const headerMeta = (id: string): ILayoutElement => ({
    pageArea: { id, props: { area: 'headerMeta', region: { id: `${id}-region`, layout: 'stack', elements: [] } } },
});

const fieldset = (id: string, elements: ILayoutElement[] = []): ILayoutElement => ({
    fieldset: { id, props: { label: 'Fieldset', region: { id: `${id}-region`, layout: 'stack', elements } } },
});

const stateOf = (root: ILayoutRegion): ILayoutDesignerState => ({ root, name: 't', label: 'T', bundle: 'Bundle.t' });

const rootOf = (elements: ILayoutElement[], extra: Partial<ILayoutRegion> = {}): ILayoutRegion => ({
    id: 'root', layout: 'stack', elements, ...extra,
});

describe('LayoutDesignerContext page areas', () => {
    describe('ELEMENT_ADD guard', () => {
        it('adds a page area directly to the root', () => {
            const state = stateOf(rootOf([{ slot: { id: 'main' } }]));
            const next = innerReducer(state, { type: 'ELEMENT_ADD', parentPath: ['root'], element: rail('rail-1'), index: 0 });
            expect(rootPageAreaKinds(next.root)).toEqual(new Set(['headerMedia']));
        });

        it('refuses a page area off the root without touching the state', () => {
            const state = stateOf(rootOf([fieldset('fs-1')]));
            const next = innerReducer(state, {
                type: 'ELEMENT_ADD',
                parentPath: ['root', 'elements', 0, 'fieldset', 'props', 'region'],
                element: rail('rail-1'),
            });
            expect(next).toBe(state);
        });

        it('refuses a second page area of the same area', () => {
            const state = stateOf(rootOf([rail('rail-1')]));
            const next = innerReducer(state, { type: 'ELEMENT_ADD', parentPath: ['root'], element: rail('rail-2') });
            expect(next).toBe(state);
        });

        it('allows a page area of another area next to an existing one', () => {
            const state = stateOf(rootOf([rail('rail-1')]));
            const next = innerReducer(state, { type: 'ELEMENT_ADD', parentPath: ['root'], element: headerMeta('meta-1') });
            expect(rootPageAreaKinds(next.root)).toEqual(new Set(['headerMedia', 'headerMeta']));
        });

        it('lets any element into a page area region', () => {
            const state = stateOf(rootOf([rail('rail-1')]));
            const next = innerReducer(state, {
                type: 'ELEMENT_ADD',
                parentPath: ['root', 'elements', 0, 'pageArea', 'props', 'region'],
                element: fieldset('fs-1'),
            });
            const area = next.root.elements[0];
            expect('pageArea' in area && area.pageArea.props.region.elements).toHaveLength(1);
        });
    });

    describe('ELEMENT_MOVE guard', () => {
        it('moves a page area within the root', () => {
            const state = stateOf(rootOf([{ slot: { id: 'main' } }, rail('rail-1')]));
            const next = innerReducer(state, { type: 'ELEMENT_MOVE', fromPath: ['root', 'elements', 1], toParentPath: ['root'], toIndex: 0 });
            expect(next.root.elements.map((el) => Object.keys(el)[0])).toEqual(['pageArea', 'slot']);
        });

        it('refuses moving a page area into a nested region', () => {
            const state = stateOf(rootOf([fieldset('fs-1'), rail('rail-1')]));
            const next = innerReducer(state, {
                type: 'ELEMENT_MOVE',
                fromPath: ['root', 'elements', 1],
                toParentPath: ['root', 'elements', 0, 'fieldset', 'props', 'region'],
                toIndex: 0,
            });
            expect(next).toBe(state);
        });

        it('moves ordinary elements out of a page area', () => {
            const state = stateOf(rootOf([rail('rail-1', [{ slot: { id: 'side' } }])]));
            const next = innerReducer(state, {
                type: 'ELEMENT_MOVE',
                fromPath: ['root', 'elements', 0, 'pageArea', 'props', 'region', 'elements', 0],
                toParentPath: ['root'],
                toIndex: 1,
            });
            expect(next.root.elements).toHaveLength(2);
        });
    });

    it('canPlaceElement only restricts page areas', () => {
        const root = rootOf([rail('rail-1'), fieldset('fs-1')]);
        const nested = ['root', 'elements', 1, 'fieldset', 'props', 'region'];
        expect(canPlaceElement(root, fieldset('fs-2'), nested)).toBe(true);
        expect(canPlaceElement(root, headerMeta('meta-1'), nested)).toBe(false);
        expect(canPlaceElement(root, headerMeta('meta-1'), ['root'])).toBe(true);
        expect(canPlaceElement(root, rail('rail-2'), ['root'])).toBe(false);
        // The moved page area does not block itself.
        expect(canPlaceElement(root, rail('rail-1'), ['root'], ['root', 'elements', 0])).toBe(true);
    });

    describe('page-area preview toggle', () => {
        it('is a non-history action', () => {
            expect(NON_HISTORY_ACTIONS.has('TOGGLE_PAGE_AREA_PREVIEW')).toBe(true);
        });

        it('flips the session flag without a history entry and survives undo', () => {
            const initial: IHistoryState<ILayoutDesignerState> = { past: [], present: stateOf(rootOf([rail('rail-1')])), future: [] };
            const toggled = historyReducer(initial, { type: 'TOGGLE_PAGE_AREA_PREVIEW' });
            expect(toggled.present.pageAreaPreview).toBe(true);
            expect(toggled.past).toHaveLength(0);

            const edited = historyReducer(toggled, { type: 'ELEMENT_ADD', parentPath: ['root'], element: { slot: { id: 'main' } } });
            expect(edited.past).toHaveLength(1);
            const undone = historyReducer(edited, { type: 'UNDO' });
            expect(undone.present.root.elements).toHaveLength(1);
            expect(undone.present.pageAreaPreview).toBe(true);
        });
    });

    it('adjustGridColumns does not count root page areas as columns', () => {
        const state = stateOf(rootOf([{ slot: { id: 'a' } }, { slot: { id: 'b' } }], { layout: 'grid', columns: [{ span: 12 }] }));
        const next = innerReducer(state, { type: 'ELEMENT_ADD', parentPath: ['root'], element: rail('rail-1') });
        expect(next.root.columns).toEqual([{ span: 6 }, { span: 6 }]);

        const draft = { root: rootOf([rail('rail-1'), { slot: { id: 'a' } }], { layout: 'grid', columns: [{ span: 6 }, { span: 6 }] }) };
        adjustGridColumns(draft, ['root']);
        expect(draft.root.columns).toEqual([{ span: 12 }]);
    });

    it('collectExistingIds walks into page areas', () => {
        const ids = collectExistingIds(rootOf([rail('rail-1', [{ slot: { id: 'side' } }])]));
        expect(ids).toEqual(new Set(['root', 'rail-1', 'rail-1-region', 'side']));
    });

    it('createDefaultElement builds a page area of the requested area with collision-free ids', () => {
        const root = rootOf([rail('pageArea-1')]);
        const element = createDefaultElement('pageArea', { pageArea: 'headerMedia', root });
        expect(element).toEqual({
            pageArea: {
                id: 'pageArea-2',
                props: { area: 'headerMedia', region: { id: 'region-1', layout: 'stack', gap: 'sm', elements: [] } },
            },
        });
    });

    it('normalizeLayoutCollapse converts collapses inside page areas', () => {
        const collapse: ILayoutElement = {
            collapse: { id: 'c-1', props: { title: 'More', region: { id: 'c-1-region', layout: 'stack', elements: [] } } },
        };
        const normalized = normalizeLayoutCollapse(rootOf([rail('rail-1', [collapse])]));
        const area = normalized.elements[0];
        expect('pageArea' in area && Object.keys(area.pageArea.props.region.elements[0])).toEqual(['fieldset']);
    });
});
