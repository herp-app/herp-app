import type { ILayoutConfiguration, ILayoutElement, LayoutField } from 'herp-types';
import type { ReactElement } from 'react';
import '@testing-library/jest-dom';
import { createContext, useContext, useEffect } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '../../../test/util/test-utils';
import Layout, { type ILayoutHostElement } from './Layout';
import { PageAreaTargetProvider, type PageAreaTargets } from '../../ui/section/PageAreaTargetContext';

/**
 * @file Render specs of the `pageArea` layout element: without page-area targets it renders inline;
 * with a target it is portalled into it (keeping its React context, disabled with the host); a
 * nested layout and a page area below the root level render inline; a target that is not attached
 * keeps the content mounted, so attaching, detaching and re-attaching never remounts it; a page
 * area hidden by a visibility group leaves no node in its target.
 */

// Translated as is: the real hook reports every unknown string to the backend.
vi.mock('../translation/Translation', () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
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

/** A `rail` page area holding the slot `slotId`. */
function railArea(id: string, slotId: string): ILayoutElement {
    return {
        pageArea: {
            id,
            props: { area: 'rail', region: { id: `${id}Region`, layout: 'stack', elements: [{ slot: { id: slotId } }] } },
        },
    };
}

/** A layout with the given root elements; slot `main` holds `mainHid`, slot `side` holds `sideHid`. */
function layoutOf(
    elements: ILayoutElement[],
    { mainHid = MAIN_HID, sideHid = SIDE_HID, visibilityGroups }: { mainHid?: string; sideHid?: string; visibilityGroups?: ILayoutConfiguration['visibilityGroups'] } = {},
): LayoutField {
    const config = {
        layout: {
            _hid: 'Layout.6a1f00000000000000000034', type: 'layout', bundle: '', name: 'l', label: 'l',
            root: { id: 'root', layout: 'stack', elements },
        },
        slots: [
            { slotId: 'main', element: { field: { fieldReference: mainHid } } },
            { slotId: 'side', element: { field: { fieldReference: sideHid } } },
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

function renderLayout(configuration: LayoutField, scope: PageAreaTargets | null, elements = hostElements()) {
    const tree = (value: PageAreaTargets | null) => (
        <div data-testid="host">
            <PageAreaTargetProvider value={value}>
                <Layout configuration={configuration} elements={elements} host="display" />
            </PageAreaTargetProvider>
        </div>
    );
    const result = render(tree(scope));
    return { ...result, rerenderWith: (value: PageAreaTargets | null) => result.rerender(tree(value)) };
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
        renderLayout(layoutOf(ROOT_WITH_RAIL), { rail });
        const side = screen.getByTestId('side');
        expect(rail).toContainElement(side);
        expect(screen.getByTestId('host')).not.toContainElement(side);
        expect(rail.querySelector('[data-page-area="rail"]')).not.toBeNull();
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
                <PageAreaTargetProvider value={{ rail }}>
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
        renderLayout(layoutOf([{ slot: { id: 'main' } }]), { rail }, hostElements(undefined, inner));
        expect(screen.getByTestId('host')).toContainElement(screen.getByTestId('innerSide'));
        expect(rail).toBeEmptyDOMElement();
    });

    it('renders a page area below the root level inline', () => {
        const rail = makeTarget();
        const nested: ILayoutElement[] = [{ region: { id: 'inner', layout: 'stack', elements: [railArea('rail1', 'side')] } }];
        renderLayout(layoutOf(nested), { rail });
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
        const { rerenderWith } = renderLayout(layoutOf(ROOT_WITH_RAIL), { rail: null }, hostElements(<Probe />));
        expect(screen.queryByTestId('probe')).toBeNull();
        expect(mounted).toHaveBeenCalledTimes(1);

        rerenderWith({ rail });
        expect(rail).toContainElement(screen.getByTestId('probe'));

        rerenderWith({ rail: null });
        expect(screen.queryByTestId('probe')).toBeNull();

        rerenderWith({ rail });
        expect(rail).toContainElement(screen.getByTestId('probe'));
        expect(mounted).toHaveBeenCalledTimes(1);
    });

    it('disables its controls together with the host', () => {
        const rail = makeTarget();
        renderLayout(layoutOf(ROOT_WITH_RAIL), { rail, disabled: true }, hostElements(<input data-testid="sideInput" />));
        expect(screen.getByTestId('sideInput')).toBeDisabled();
    });

    it('keeps its controls enabled on an enabled host', () => {
        const rail = makeTarget();
        renderLayout(layoutOf(ROOT_WITH_RAIL), { rail }, hostElements(<input data-testid="sideInput" />));
        expect(screen.getByTestId('sideInput')).toBeEnabled();
    });

    it('leaves no node in its target when a visibility group hides it', () => {
        const rail = makeTarget();
        const hidden = JSON.stringify({ fields: { ctx_presentation: { $eq: 'read' } } });
        renderLayout(layoutOf(ROOT_WITH_RAIL, { visibilityGroups: [{ name: 'g', filter: hidden, members: ['rail1'] }] }), { rail });
        expect(rail).toBeEmptyDOMElement();
        expect(screen.queryByTestId('side')).toBeNull();
    });
});
