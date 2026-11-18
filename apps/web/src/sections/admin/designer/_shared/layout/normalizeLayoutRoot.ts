import type { ILayoutElement, ILayoutRegion } from 'herp-types';

/**
 * @file Save-boundary normaliser of a layout tree: every region, nested ones included, carries an
 * `elements` array.
 */

/**
 * Walk a layout's region tree and guarantee `elements: []` on every region
 * (including nested regions inside `fieldset`/`tabs`/`collapse`/`wrapper`/
 * `fixToTop`/`pageArea` blocks). The schema marks `elements` as required (`FieldMultiple` with
 * no `optional: true`), but the schema's UPDATE-mode validation falls back
 * to the previous value when a key is missing — so a PUT can persist a
 * region without `elements`, and a later `loadConfigurations` (CREATE-mode
 * validation) then rejects the same yml and the layout disappears from
 * the in-memory list.
 *
 * Apply this at every save boundary that pushes layout data, so the wire
 * payload always satisfies the create-mode invariant. Pure function — never
 * mutates the input.
 */
export function normalizeLayoutRoot(root: ILayoutRegion | undefined): ILayoutRegion | undefined {
    if (!root || typeof root !== 'object') return root;
    return normalizeRegion(root);
}

function normalizeRegion(region: ILayoutRegion): ILayoutRegion {
    const elements = Array.isArray(region.elements)
        ? region.elements.map(normalizeElement)
        : [];
    return { ...region, elements };
}

type ElementBlockKey = 'region' | 'tabs' | 'collapse' | 'fieldset' | 'wrapper' | 'fixToTop' | 'pageArea';
const REGION_BEARING_BLOCKS: ReadonlyArray<ElementBlockKey> = ['region', 'tabs', 'collapse', 'fieldset', 'wrapper', 'fixToTop', 'pageArea'];

function normalizeElement(element: ILayoutElement): ILayoutElement {
    if (!element || typeof element !== 'object') return element;
    // Find the block-type key (slot / heading / region / tabs / collapse / fieldset / wrapper / fixToTop / pageArea).
    const blockKey = Object.keys(element).find((k) => k !== '_hid') as keyof ILayoutElement | undefined;
    if (!blockKey || !REGION_BEARING_BLOCKS.includes(blockKey as ElementBlockKey)) {
        return element;
    }
    const blockVal = (element as Record<string, unknown>)[blockKey];
    if (!blockVal || typeof blockVal !== 'object') return element;

    if (blockKey === 'region') {
        return { ...element, region: normalizeRegion(blockVal as ILayoutRegion) } as ILayoutElement;
    }

    // fieldset / collapse / wrapper / fixToTop / pageArea carry a single `props.region`; `tabs`
    // carries `props.tabs[].region`.
    const block = blockVal as { props?: Record<string, unknown> };
    const props = block.props;
    if (!props || typeof props !== 'object') return element;

    if (blockKey === 'tabs') {
        const tabs = Array.isArray(props.tabs) ? props.tabs as Array<{ region?: ILayoutRegion }> : [];
        const nextTabs = tabs.map((tab) => (
            tab && typeof tab === 'object' && tab.region
                ? { ...tab, region: normalizeRegion(tab.region) }
                : tab
        ));
        return {
            ...element,
            [blockKey]: { ...block, props: { ...props, tabs: nextTabs } },
        } as ILayoutElement;
    }

    // collapse / fieldset / wrapper / fixToTop / pageArea
    const nestedRegion = (props as { region?: ILayoutRegion }).region;
    if (!nestedRegion) return element;
    return {
        ...element,
        [blockKey]: { ...block, props: { ...props, region: normalizeRegion(nestedRegion) } },
    } as ILayoutElement;
}
