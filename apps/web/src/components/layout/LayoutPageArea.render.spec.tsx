import type { ILayoutConfiguration, ILayoutCondition, ILayoutElement, LayoutField, PageAreaKind } from 'herp-types';
import type { ReactElement } from 'react';
import '@testing-library/jest-dom';
import { createContext, useContext, useEffect } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, render, screen, waitFor } from '../../../test/util/test-utils';
import Layout, { type ILayoutHostElement } from './Layout';
import { PageAreaTargetProvider, TabPanelRailProvider, usePageHostTargets, type PageAreaTargets } from '../../ui/section/PageAreaTargetContext';

/**
 * @file Render specs of the `pageArea` layout element: without page-area targets it renders inline;
 * with a target it is portalled into it (keeping its React context, disabled with the host); a
 * nested layout and a page area below the root level render inline; a target that is not attached
 * keeps the content mounted, so attaching, detaching and re-attaching never remounts it; a page
 * area hidden by a visibility group leaves no node in its target. The `ctx_pageArea` pseudo field:
 * visibility groups and placement conditions inside a page area see `placed` / `inline` (nested
 * regions and a page area below the root level too, and a not yet attached target counts as
 * placed), while the rest of the layout and the page area's own group membership see it unset. A
 * placed page area whose region shows nothing stays out of its target, for rules on slots,
 * placements and containers and for hidden empty fields.
 */

// Translated as is: the real hook reports every unknown string to the backend.
vi.mock('../translation/Translation', () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

// Every widget type hides its empty fields while the host asks for it.
vi.mock('../fields/useOwnEmptyStateWidgetTypes', () => ({
    default: (enabled: boolean) => (enabled ? new Set<string>() : undefined),
}));

const MAIN_HID = 'Field__string.6a1f00000000000000000030';
const SIDE_HID = 'Field__string.6a1f00000000000000000031';
const INNER_MAIN_HID = 'Field__string.6a1f00000000000000000032';
const INNER_SIDE_HID = 'Field__string.6a1f00000000000000000033';

const targets: HTMLElement[] = [];

afterEach(() => {
    for (const target of targets.splice(0)) target.remove();
});

/** A page-area target attached to the document. */
function makeTarget(): HTMLElement {
    const target = document.createElement('div');
    document.body.appendChild(target);
    targets.push(target);
    return target;
}

/** A `headerMedia` page area holding the slot `slotId` (named after the area it once tested). */
function railArea(id: string, slotId: string): ILayoutElement {
    return {
        pageArea: {
            id,
            props: { area: 'headerMedia', region: { id: `${id}Region`, layout: 'stack', elements: [{ slot: { id: slotId } }] } },
        },
    };
}

/** A page area of `area` holding the slot `slotId`. */
function areaOf(area: PageAreaKind, id: string, slotId: string): ILayoutElement {
    return {
        pageArea: {
            id,
            props: { area, region: { id: `${id}Region`, layout: 'stack', elements: [{ slot: { id: slotId } }] } },
        },
    };
}

/** A layout with the given root elements; slot `main` holds `mainHid`, slot `side` holds `sideHid`.
 *  `conditions` gates those placements by slot id. */
function layoutOf(
    elements: ILayoutElement[],
    { mainHid = MAIN_HID, sideHid = SIDE_HID, visibilityGroups, conditions }: {
        mainHid?: string;
        sideHid?: string;
        visibilityGroups?: ILayoutConfiguration['visibilityGroups'];
        conditions?: { main?: ILayoutCondition; side?: ILayoutCondition };
    } = {},
): LayoutField {
    const config = {
        layout: {
            _hid: 'Layout.6a1f00000000000000000034', type: 'layout', bundle: '', name: 'l', label: 'l',
            root: { id: 'root', layout: 'stack', elements },
        },
        slots: [
            { slotId: 'main', element: { field: { fieldReference: mainHid } }, ...(conditions?.main ? { condition: conditions.main } : {}) },
            { slotId: 'side', element: { field: { fieldReference: sideHid } }, ...(conditions?.side ? { condition: conditions.side } : {}) },
        ],
        ...(visibilityGroups ? { visibilityGroups } : {}),
    } as unknown as ILayoutConfiguration;
    return [config];
}

const ROOT_WITH_RAIL: ILayoutElement[] = [{ slot: { id: 'main' } }, railArea('rail1', 'side')];

function hostElements(side: ReactElement = <span data-testid="side">side</span>, main: ReactElement = <span data-testid="main">main</span>): ILayoutHostElement[] {
    return [
        { hid: MAIN_HID, key: 'main', component: main },
        { hid: SIDE_HID, key: 'side', component: side },
    ];
}

function renderLayout(configuration: LayoutField, scope: PageAreaTargets | null, elements = hostElements(), hideEmpty = false) {
    const tree = (value: PageAreaTargets | null, config: LayoutField) => (
        <div data-testid="host">
            <PageAreaTargetProvider value={value}>
                <Layout configuration={config} elements={elements} host="display" hideEmpty={hideEmpty} />
            </PageAreaTargetProvider>
        </div>
    );
    const result = render(tree(scope, configuration));
    return {
        ...result,
        rerenderWith: (value: PageAreaTargets | null, config: LayoutField = configuration) => result.rerender(tree(value, config)),
    };
}

/** A page host, as the real ones wire it: its header-media target. */
function RailHost({ configuration }: { configuration: LayoutField }): ReactElement {
    const host = usePageHostTargets({});
    return (
        <>
            <div data-testid="railHost">{host.headerMedia}</div>
            <PageAreaTargetProvider value={host.targets}>
                <Layout configuration={configuration} elements={hostElements()} host="display" />
            </PageAreaTargetProvider>
        </>
    );
}

function renderRailHost(configuration: LayoutField) {
    return render(<TabPanelRailProvider><RailHost configuration={configuration} /></TabPanelRailProvider>);
}

/** The target `RailHost` renders. */
function railTarget(): Element {
    const target = screen.getByTestId('railHost').firstElementChild;
    if (!target) throw new Error('no target');
    return target;
}

describe('LayoutPageArea', () => {
    it('renders inline without page-area targets', () => {
        renderLayout(layoutOf(ROOT_WITH_RAIL), null);
        expect(screen.getByTestId('host')).toContainElement(screen.getByTestId('side'));
    });

    it('renders inline when the host offers no target for its area', () => {
        renderLayout(layoutOf(ROOT_WITH_RAIL), { headerMeta: makeTarget() });
        expect(screen.getByTestId('host')).toContainElement(screen.getByTestId('side'));
    });

    it('portals into the target of its area', () => {
        const rail = makeTarget();
        renderLayout(layoutOf(ROOT_WITH_RAIL), { headerMedia: rail });
        const side = screen.getByTestId('side');
        expect(rail).toContainElement(side);
        expect(screen.getByTestId('host')).not.toContainElement(side);
        expect(rail.querySelector('[data-page-area="headerMedia"]')).not.toBeNull();
        // The rest of the layout stays in place.
        expect(screen.getByTestId('host')).toContainElement(screen.getByTestId('main'));
    });

    it('keeps the React context of the layout in the portal', () => {
        const HostContext = createContext('none');
        function Reader() {
            return <span data-testid="side">{useContext(HostContext)}</span>;
        }
        const rail = makeTarget();
        render(
            <HostContext.Provider value="host value">
                <PageAreaTargetProvider value={{ headerMedia: rail }}>
                    <Layout configuration={layoutOf(ROOT_WITH_RAIL)} elements={hostElements(<Reader />)} host="display" />
                </PageAreaTargetProvider>
            </HostContext.Provider>,
        );
        expect(rail).toContainElement(screen.getByTestId('side'));
        expect(screen.getByTestId('side')).toHaveTextContent('host value');
    });

    it('renders a nested layout\'s page area inline', () => {
        const rail = makeTarget();
        const inner = (
            <Layout
                configuration={layoutOf([{ slot: { id: 'main' } }, railArea('innerRail', 'side')], { mainHid: INNER_MAIN_HID, sideHid: INNER_SIDE_HID })}
                elements={[
                    { hid: INNER_MAIN_HID, key: 'innerMain', component: <span data-testid="innerMain">inner</span> },
                    { hid: INNER_SIDE_HID, key: 'innerSide', component: <span data-testid="innerSide">inner side</span> },
                ]}
                host="display"
            />
        );
        renderLayout(layoutOf([{ slot: { id: 'main' } }]), { headerMedia: rail }, hostElements(undefined, inner));
        expect(screen.getByTestId('host')).toContainElement(screen.getByTestId('innerSide'));
        expect(rail).toBeEmptyDOMElement();
    });

    it('renders a page area below the root level inline', () => {
        const rail = makeTarget();
        const nested: ILayoutElement[] = [{ region: { id: 'inner', layout: 'stack', elements: [railArea('rail1', 'side')] } }];
        renderLayout(layoutOf(nested), { headerMedia: rail });
        expect(screen.getByTestId('host')).toContainElement(screen.getByTestId('side'));
        expect(rail).toBeEmptyDOMElement();
    });

    it('keeps its content mounted while the target is not attached', () => {
        const mounted = vi.fn();
        function Probe() {
            useEffect(() => { mounted(); }, []);
            return <input data-testid="probe" />;
        }
        const rail = makeTarget();
        const { rerenderWith } = renderLayout(layoutOf(ROOT_WITH_RAIL), { headerMedia: null }, hostElements(<Probe />));
        expect(screen.queryByTestId('probe')).toBeNull();
        expect(mounted).toHaveBeenCalledTimes(1);

        rerenderWith({ headerMedia: rail });
        expect(rail).toContainElement(screen.getByTestId('probe'));

        rerenderWith({ headerMedia: null });
        expect(screen.queryByTestId('probe')).toBeNull();

        rerenderWith({ headerMedia: rail });
        expect(rail).toContainElement(screen.getByTestId('probe'));
        expect(mounted).toHaveBeenCalledTimes(1);
    });

    it('disables its controls together with the host', () => {
        const rail = makeTarget();
        renderLayout(layoutOf(ROOT_WITH_RAIL), { headerMedia: rail, disabled: true }, hostElements(<input data-testid="sideInput" />));
        expect(screen.getByTestId('sideInput')).toBeDisabled();
    });

    it('keeps its controls enabled on an enabled host', () => {
        const rail = makeTarget();
        renderLayout(layoutOf(ROOT_WITH_RAIL), { headerMedia: rail }, hostElements(<input data-testid="sideInput" />));
        expect(screen.getByTestId('sideInput')).toBeEnabled();
    });

    it('leaves no node in its target when a visibility group hides it', () => {
        const rail = makeTarget();
        const hidden = JSON.stringify({ fields: { ctx_presentation: { $eq: 'read' } } });
        renderLayout(layoutOf(ROOT_WITH_RAIL, { visibilityGroups: [{ name: 'g', filter: hidden, members: ['rail1'] }] }), { headerMedia: rail });
        expect(rail).toBeEmptyDOMElement();
        expect(screen.queryByTestId('side')).toBeNull();
    });
});

describe('LayoutPageArea: a placed region that shows nothing', () => {
    const hidden = JSON.stringify({ fields: { ctx_pageArea: { $eq: 'inline' } } });
    /** A rail page area with these elements. */
    const railWith = (...elements: ILayoutElement[]): ILayoutElement => ({
        pageArea: { id: 'rail1', props: { area: 'headerMedia', region: { id: 'railRegion', layout: 'stack', elements } } },
    });
    const sideSlot: ILayoutElement = { slot: { id: 'side' } };
    const hideSide = { visibilityGroups: [{ name: 'g', filter: hidden, members: ['side'] }] };
    const emptySide: ILayoutHostElement[] = [
        { hid: MAIN_HID, key: 'main', component: <span data-testid="main">main</span> },
        { hid: SIDE_HID, key: 'side', component: <span data-testid="side">side</span>, empty: true },
    ];

    it('counts a container with nothing visible inside as nothing', () => {
        const containers: ILayoutElement[] = [
            { region: { id: 'inner', layout: 'stack', elements: [sideSlot] } },
            { wrapper: { id: 'w', props: { region: { id: 'wr', layout: 'stack', elements: [sideSlot] } } } },
            { fieldset: { id: 'f', props: { label: 'F', region: { id: 'fr', layout: 'stack', elements: [sideSlot] } } } },
            { tabs: { id: 't', props: { tabs: [{ id: 'a', label: 'A', region: { id: 'tr', layout: 'stack', elements: [sideSlot] } }] } } },
        ];
        const rail = makeTarget();
        renderLayout(layoutOf([railWith(...containers)], hideSide), { headerMedia: rail });
        expect(rail).toBeEmptyDOMElement();
    });

    it('stays in its target while one slot still shows', () => {
        const rail = makeTarget();
        const configuration = layoutOf([railWith(sideSlot, { slot: { id: 'main' } })], hideSide);
        renderLayout(configuration, { headerMedia: rail });
        expect(rail).toContainElement(screen.getByTestId('main'));
    });

    it('stays in its target for a heading', () => {
        const rail = makeTarget();
        const heading: ILayoutElement = { heading: { id: 'h', props: { text: 'Title', level: 2 } } };
        renderLayout(layoutOf([railWith(sideSlot, heading)], hideSide), { headerMedia: rail });
        expect(rail).toHaveTextContent('Title');
    });

    it('sees a page area nested in it as inline', () => {
        const rail = makeTarget();
        const nested = areaOf('headerMeta', 'nested1', 'side');
        renderLayout(layoutOf([railWith(nested)], hideSide), { headerMedia: rail, headerMeta: makeTarget() });
        expect(rail).toContainElement(screen.getByTestId('side'));
    });

    it('re-attaches the same node when something shows again', () => {
        const rail = makeTarget();
        const { rerenderWith } = renderLayout(layoutOf(ROOT_WITH_RAIL), { headerMedia: rail });
        const node = rail.firstChild;
        expect(node).not.toBeNull();

        const scope = { headerMedia: rail };
        rerenderWith(scope, layoutOf(ROOT_WITH_RAIL, hideSide));
        expect(rail).toBeEmptyDOMElement();

        rerenderWith(scope, layoutOf(ROOT_WITH_RAIL));
        expect(rail.firstChild).toBe(node);
        expect(rail).toContainElement(screen.getByTestId('side'));
    });

    it('counts a hidden empty field as nothing', () => {
        const rail = makeTarget();
        renderLayout(layoutOf(ROOT_WITH_RAIL), { headerMedia: rail }, emptySide, true);
        expect(rail).toBeEmptyDOMElement();
    });

    it('stays in its target for a fieldset showing the "+N empty" of its hidden fields', () => {
        const rail = makeTarget();
        const fieldset: ILayoutElement = { fieldset: { id: 'f', props: { label: 'F', region: { id: 'fr', layout: 'stack', elements: [sideSlot] } } } };
        renderLayout(layoutOf([railWith(fieldset)]), { headerMedia: rail }, emptySide, true);
        expect(rail).toContainElement(screen.getByTestId('empty-fields-count'));
    });
});

describe('LayoutPageArea: ctx_pageArea', () => {
    const rule = (op: '$eq' | '$ne', placement: 'placed' | 'inline'): string => JSON.stringify({ fields: { ctx_pageArea: { [op]: placement } } });
    const exists = (value: boolean): string => JSON.stringify({ fields: { ctx_pageArea: { $exists: value } } });
    const group = (filter: string, member: string): NonNullable<ILayoutConfiguration['visibilityGroups']> => [{ name: 'g', filter, members: [member] }];
    /** The two kinds of rule: a visibility group on the slot, a condition on its placement. */
    const gatedBy: Array<[string, (filter: string) => Parameters<typeof layoutOf>[1]]> = [
        ['visibility group', (filter) => ({ visibilityGroups: group(filter, 'side') })],
        ['placement condition', (filter) => ({ conditions: { side: { filter } } })],
    ];
    const AREAS: PageAreaKind[] = ['headerMedia', 'headerMeta'];

    describe.each(gatedBy)('%s inside a page area', (_kind, gate) => {
        it.each(AREAS)('$eq inline hides it placed in %s and shows it inline', (area) => {
            const target = makeTarget();
            const configuration = layoutOf([{ slot: { id: 'main' } }, areaOf(area, 'area1', 'side')], gate(rule('$eq', 'inline')));
            const { rerenderWith } = renderLayout(configuration, { [area]: target });
            expect(screen.queryByTestId('side')).toBeNull();
            expect(target).toBeEmptyDOMElement();
            rerenderWith(null);
            expect(screen.getByTestId('host')).toContainElement(screen.getByTestId('side'));
        });

        it.each(AREAS)('$eq placed shows it placed in %s and hides it inline', (area) => {
            const target = makeTarget();
            const configuration = layoutOf([{ slot: { id: 'main' } }, areaOf(area, 'area1', 'side')], gate(rule('$eq', 'placed')));
            const { rerenderWith } = renderLayout(configuration, { [area]: target });
            expect(target).toContainElement(screen.getByTestId('side'));
            rerenderWith(null);
            expect(screen.queryByTestId('side')).toBeNull();
        });

        it('treats a host without a target for its area as inline', () => {
            renderLayout(layoutOf(ROOT_WITH_RAIL, gate(rule('$eq', 'inline'))), { headerMeta: makeTarget() });
            expect(screen.getByTestId('host')).toContainElement(screen.getByTestId('side'));
        });

        it('treats a target that is not attached yet as placed', () => {
            const mounted = vi.fn();
            function Probe() {
                useEffect(() => { mounted(); }, []);
                return <input data-testid="probe" />;
            }
            renderLayout(layoutOf(ROOT_WITH_RAIL, gate(rule('$eq', 'placed'))), { headerMedia: null }, hostElements(<Probe />));
            expect(mounted).toHaveBeenCalledTimes(1);
        });

        it('reaches a slot in a region nested inside the page area', () => {
            const nested: ILayoutElement = {
                pageArea: {
                    id: 'rail1',
                    props: {
                        area: 'headerMedia',
                        region: { id: 'railRegion', layout: 'stack', elements: [{ region: { id: 'inner', layout: 'stack', elements: [{ slot: { id: 'side' } }] } }] },
                    },
                },
            };
            const rail = makeTarget();
            renderLayout(layoutOf([nested], gate(rule('$eq', 'inline'))), { headerMedia: rail });
            expect(screen.queryByTestId('side')).toBeNull();
            expect(rail).toBeEmptyDOMElement();
        });

        it('$eq inline leaves the target of a real page host empty', async () => {
            renderRailHost(layoutOf(ROOT_WITH_RAIL, gate(rule('$eq', 'inline'))));
            await act(async () => {});
            expect(railTarget()).toBeEmptyDOMElement();
        });

        it('$eq placed fills the target of a real page host', async () => {
            renderRailHost(layoutOf(ROOT_WITH_RAIL, gate(rule('$eq', 'placed'))));
            await waitFor(() => expect(railTarget()).toContainElement(screen.getByTestId('side')));
        });

        it('sees inline in a page area below the root level, even with a target', () => {
            const nested: ILayoutElement[] = [{ region: { id: 'inner', layout: 'stack', elements: [railArea('rail1', 'side')] } }];
            renderLayout(layoutOf(nested, gate(rule('$eq', 'inline'))), { headerMedia: makeTarget() });
            expect(screen.getByTestId('host')).toContainElement(screen.getByTestId('side'));
        });

        it('leaves a rule without ctx_pageArea alone', () => {
            const notMobile = JSON.stringify({ fields: { ctx_device: { $ne: 'mobile' } } });
            const rail = makeTarget();
            renderLayout(layoutOf(ROOT_WITH_RAIL, gate(notMobile)), { headerMedia: rail });
            expect(rail).toContainElement(screen.getByTestId('side'));
        });
    });

    describe('outside page areas', () => {
        it.each([
            ['visibility group', (filter: string): Parameters<typeof layoutOf>[1] => ({ visibilityGroups: group(filter, 'main') })],
            ['placement condition', (filter: string): Parameters<typeof layoutOf>[1] => ({ conditions: { main: { filter } } })],
        ])('a %s on a sibling slot sees it unset', (_kind, gate) => {
            const present = renderLayout(layoutOf(ROOT_WITH_RAIL, gate(exists(true))), { headerMedia: makeTarget() });
            expect(screen.queryByTestId('main')).toBeNull();
            present.unmount();

            renderLayout(layoutOf(ROOT_WITH_RAIL, gate(exists(false))), { headerMedia: makeTarget() });
            expect(screen.getByTestId('host')).toContainElement(screen.getByTestId('main'));
        });

        it('the rail itself is gated outside its own scope: its group sees ctx_pageArea unset', () => {
            const rail = makeTarget();
            const absent = renderLayout(layoutOf(ROOT_WITH_RAIL, { visibilityGroups: group(exists(false), 'rail1') }), { headerMedia: rail });
            expect(rail).toContainElement(screen.getByTestId('side'));
            absent.unmount();

            renderLayout(layoutOf(ROOT_WITH_RAIL, { visibilityGroups: group(rule('$eq', 'placed'), 'rail1') }), { headerMedia: rail });
            expect(rail).toBeEmptyDOMElement();
            expect(screen.queryByTestId('side')).toBeNull();
        });

        it('a slot in a nested layout inside a page area sees it unset: the scope ends at its layout', () => {
            const rail = makeTarget();
            const inner = (
                <Layout
                    configuration={layoutOf([{ slot: { id: 'main' } }], { mainHid: INNER_MAIN_HID, conditions: { main: { filter: exists(false) } } })}
                    elements={[{ hid: INNER_MAIN_HID, key: 'innerMain', component: <span data-testid="innerMain">inner</span> }]}
                    host="display"
                />
            );
            renderLayout(layoutOf(ROOT_WITH_RAIL), { headerMedia: rail }, hostElements(inner));
            expect(rail).toContainElement(screen.getByTestId('innerMain'));
        });
    });
});
