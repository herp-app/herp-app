import type { HerpId, IFieldWidget, ILayoutConfiguration, ILayoutElement, ILayoutSlotMapping, LayoutField } from 'herp-types';
import type { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Provider, createStore } from 'jotai';
import { render, screen } from '../../../test/util/test-utils';
import Layout, { type ILayoutHostElement, type LayoutHostKind } from './Layout';
import { showEmptyFieldsAtom } from '../../app/AppContext';

/**
 * @file Specs of the Layout dispatcher: the per-placement widget override (a display host renders a
 * placement's read widget `displayWidget ?? widget`, a form host only ever its `widget`; a widget
 * document or bare hid string is handed down as is, and a placement field design reaches `display`
 * on a display host only, so form inputs keep stable props) and the hiding of empty fields
 * (only on a display host asking for it with the viewer's show-empty switch off; own-empty widget
 * types, unknown types and bare widget hids fail open; a slot emptied that way loses its box, a slot
 * emptied otherwise keeps it, a code override fills it again; fieldsets count "+N empty").
 */

/** The own-empty-state widget types the dispatcher sees (`undefined` = still loading). */
const ownEmpty = vi.hoisted(() => ({ current: new Set<string>() as ReadonlySet<string> | undefined }));
vi.mock('../fields/useOwnEmptyStateWidgetTypes', () => ({
    default: (enabled: boolean) => (enabled ? ownEmpty.current : undefined),
}));

// Translated as is (replacements applied): the real hook reports every unknown string to the backend.
vi.mock('../translation/Translation', () => {
    const translate = (input: string, replace?: Record<string, unknown>) =>
        Object.entries(replace ?? {}).reduce((text, [key, value]) => text.split(key).join(String(value)), input);
    return {
        default: ({ children }: { children: string }) => <>{children}</>,
        t: translate,
        useT: () => translate,
    };
});

const FIELD_HID = 'Field__string.6a1f00000000000000000020';

const widgetDoc = (name: string): IFieldWidget => ({
    _hid: `FieldWidget.${name}`, type: 'fieldWidget', widgetType: 'stringDefault', bundle: '', name, label: name, configuration: { _hid: '' },
});

/** Prints the widget override the dispatcher handed to the field component. */
function WidgetProbe({ widget }: { widget?: HerpId | IFieldWidget | null }) {
    const text = widget === undefined || widget === null
        ? 'none'
        : typeof widget === 'string' ? `hid:${widget}` : `doc:${String(widget._hid)}`;
    return <span data-testid="widget">{text}</span>;
}

/** A layout with one slot holding the field, placed with the given widget overrides. */
function layoutWith(overrides: Pick<ILayoutSlotMapping, 'widget' | 'displayWidget'>): LayoutField {
    const config = {
        layout: {
            _hid: 'Layout.6a1f00000000000000000021', type: 'layout', bundle: '', name: 'l', label: 'l',
            root: { id: 'root', layout: 'stack', elements: [{ slot: { id: 'main' } }] },
        },
        slots: [{ slotId: 'main', element: { field: { fieldReference: FIELD_HID } }, ...overrides }],
    } as unknown as ILayoutConfiguration;
    return [config];
}

function renderLayout(configuration: LayoutField, host?: LayoutHostKind, probe = <WidgetProbe />) {
    const elements: ILayoutHostElement[] = [{ hid: FIELD_HID, key: 'title', component: probe }];
    return render(<Layout configuration={configuration} elements={elements} host={host} />);
}

const widgetText = () => screen.getByTestId('widget').textContent;

describe('Layout: per-placement widget by host', () => {
    it('renders the read widget on a display host', () => {
        renderLayout(layoutWith({ widget: 'FieldWidget.input', displayWidget: 'FieldWidget.read' }), 'display');
        expect(widgetText()).toBe('hid:FieldWidget.read');
    });

    it('falls back to the widget on a display host without a read widget', () => {
        renderLayout(layoutWith({ widget: 'FieldWidget.input', displayWidget: null }), 'display');
        expect(widgetText()).toBe('hid:FieldWidget.input');
    });

    it('ignores the read widget on a form host', () => {
        renderLayout(layoutWith({ widget: 'FieldWidget.input', displayWidget: 'FieldWidget.read' }), 'form');
        expect(widgetText()).toBe('hid:FieldWidget.input');
        renderLayout(layoutWith({ displayWidget: 'FieldWidget.read' }), 'form');
        expect(screen.getAllByTestId('widget')[1].textContent).toBe('none');
    });

    it('treats a layout without a host like a form host', () => {
        renderLayout(layoutWith({ widget: 'FieldWidget.input', displayWidget: 'FieldWidget.read' }));
        expect(widgetText()).toBe('hid:FieldWidget.input');
    });

    it('keeps the host component widget when the placement sets none', () => {
        renderLayout(layoutWith({}), 'display', <WidgetProbe widget="FieldWidget.default" />);
        expect(widgetText()).toBe('hid:FieldWidget.default');
    });
});

describe('Layout: widget override shapes', () => {
    it('passes a bare hid string through as is', () => {
        const seen: Array<HerpId | IFieldWidget | null | undefined> = [];
        function Capture({ widget }: { widget?: HerpId | IFieldWidget | null }) {
            seen.push(widget);
            return null;
        }
        renderLayout(layoutWith({ displayWidget: 'FieldWidget.read' }), 'display', <Capture />);
        expect(seen.at(-1)).toBe('FieldWidget.read');
    });

    it('hands down a populated widget document as is, keeping its reference stable', () => {
        const doc = widgetDoc('read');
        const seen: Array<HerpId | IFieldWidget | null | undefined> = [];
        function Capture({ widget }: { widget?: HerpId | IFieldWidget | null }) {
            seen.push(widget);
            return null;
        }
        renderLayout(layoutWith({ widget: widgetDoc('input'), displayWidget: doc }), 'display', <Capture />);
        expect(seen.at(-1)).toBe(doc);
    });

    it('merges a placement field design into `display` on a display host only', () => {
        const seen: Array<{ host: string; display: unknown }> = [];
        function Capture({ display, host }: { display?: unknown; host: string }) {
            seen.push({ host, display });
            return null;
        }
        const withDesign = (): LayoutField => {
            const configuration = layoutWith({});
            configuration[0].slots[0].fieldDesign = 'none';
            return configuration;
        };
        renderLayout(withDesign(), 'display', <Capture host="display" display={{ _hid: '' }} />);
        renderLayout(withDesign(), 'form', <Capture host="form" />);
        expect(seen.filter((entry) => entry.host === 'display').at(-1)?.display).toEqual({ _hid: '', fieldDesign: 'none' });
        // A form input carries no `display`; a fresh one would defeat its `React.memo`.
        expect(seen.filter((entry) => entry.host === 'form').at(-1)?.display).toBeUndefined();
    });
});

describe('Layout: hiding empty fields', () => {
    const EMPTY_HID = 'Field__string.6a1f00000000000000000030';
    const FILLED_HID = 'Field__string.6a1f00000000000000000031';
    const OWN_TYPE = 'FieldWidgetType.6a1f00000000000000000032';

    beforeEach(() => {
        ownEmpty.current = new Set<string>([OWN_TYPE]);
    });

    function Probe({ id }: { id: string; widget?: HerpId | IFieldWidget | null }) {
        return <span data-testid={id}>{id}</span>;
    }

    const elements = (emptyWidget?: HerpId | IFieldWidget): ILayoutHostElement[] => [
        { hid: EMPTY_HID, key: 'empty', empty: true, component: <Probe id="empty" widget={emptyWidget} /> },
        { hid: FILLED_HID, key: 'filled', empty: false, component: <Probe id="filled" /> },
    ];

    /** Slot `main` holds the empty field (with the given placement extras), slot `other` the filled one. */
    function layout(main: Partial<ILayoutSlotMapping> = {}, rootElements?: ILayoutElement[]): LayoutField {
        return [{
            layout: {
                _hid: 'Layout.6a1f00000000000000000033', type: 'layout', bundle: '', name: 'l', label: 'l',
                root: { id: 'root', layout: 'stack', elements: rootElements ?? [{ slot: { id: 'main' } }, { slot: { id: 'other' } }] },
            },
            slots: [
                { slotId: 'main', element: { field: { fieldReference: EMPTY_HID } }, ...main },
                { slotId: 'other', element: { field: { fieldReference: FILLED_HID } } },
            ],
        } as unknown as ILayoutConfiguration];
    }

    type RenderOptions = {
        host?: LayoutHostKind;
        hideEmpty?: boolean;
        showEmpty?: boolean;
        configuration?: LayoutField;
        hostElements?: ILayoutHostElement[];
        slotOverrides?: Record<string, ReactNode>;
    };

    function renderHiding(options: RenderOptions = {}) {
        const store = createStore();
        store.set(showEmptyFieldsAtom, options.showEmpty ?? false);
        return render(
            <Provider store={store}>
                <Layout
                    configuration={options.configuration ?? layout()}
                    elements={options.hostElements ?? elements()}
                    host={options.host ?? 'display'}
                    hideEmpty={options.hideEmpty ?? true}
                    slotOverrides={options.slotOverrides}
                />
            </Provider>,
        );
    }

    /** The slot boxes in the region box (the parent of the filled field's slot box); the region's
     *  HTML-comment anchor span is not one. */
    const slotBoxes = () => {
        const region = (screen.getByTestId('filled').parentElement as HTMLElement).parentElement as HTMLElement;
        return Array.from(region.children).filter((child) => child.tagName === 'DIV');
    };

    it('drops an empty field and its slot box while hiding', () => {
        renderHiding();
        expect(screen.queryByTestId('empty')).toBeNull();
        expect(slotBoxes()).toHaveLength(1);
    });

    it('shows empty fields when the host does not hide them', () => {
        renderHiding({ hideEmpty: false });
        expect(screen.getByTestId('empty')).toBeTruthy();
        expect(slotBoxes()).toHaveLength(2);
    });

    it('never hides on a form host', () => {
        renderHiding({ host: 'form' });
        expect(screen.getByTestId('empty')).toBeTruthy();
    });

    it('shows empty fields while the viewer switched them on', () => {
        renderHiding({ showEmpty: true });
        expect(screen.getByTestId('empty')).toBeTruthy();
    });

    it('keeps a field whose widget type draws its own empty state', () => {
        renderHiding({ configuration: layout({ displayWidget: { ...widgetDoc('own'), widgetType: OWN_TYPE } }) });
        expect(screen.getByTestId('empty')).toBeTruthy();
    });

    it('hides a field whose populated widget type has no own empty state', () => {
        renderHiding({ configuration: layout({ displayWidget: { ...widgetDoc('plain'), widgetType: 'FieldWidgetType.6a1f00000000000000000034' } }) });
        expect(screen.queryByTestId('empty')).toBeNull();
    });

    it('fails open while the own-empty-state types load', () => {
        ownEmpty.current = undefined;
        renderHiding();
        expect(screen.getByTestId('empty')).toBeTruthy();
    });

    it('fails open for a bare widget hid (type unknown)', () => {
        renderHiding({ hostElements: elements('FieldWidget.6a1f00000000000000000035') });
        expect(screen.getByTestId('empty')).toBeTruthy();
    });

    it('keeps the box of a slot emptied by a condition', () => {
        const condition = { filter: JSON.stringify({ fields: { ctx_presentation: { $eq: 'edit' } } }) };
        renderHiding({ hideEmpty: false, configuration: layout({ condition }) });
        expect(screen.queryByTestId('empty')).toBeNull();
        expect(slotBoxes()).toHaveLength(2);
    });

    it('gives an emptied slot its box back when a code override fills it', () => {
        renderHiding({ slotOverrides: { main: <span data-testid="override">override</span> } });
        expect(screen.getByTestId('override')).toBeTruthy();
        expect(slotBoxes()).toHaveLength(2);
    });

    it('drops empty fields without a layout configuration too', () => {
        renderHiding({ configuration: [] });
        expect(screen.queryByTestId('empty')).toBeNull();
        expect(screen.getByTestId('filled')).toBeTruthy();
    });

    it('counts the hidden fields in the enclosing fieldset', async () => {
        const fieldset: ILayoutElement = {
            fieldset: { id: 'facts', props: { label: 'Facts', collapsible: false, region: { id: 'facts-region', layout: 'stack', elements: [{ slot: { id: 'main' } }, { slot: { id: 'other' } }] } } },
        } as ILayoutElement;
        renderHiding({ configuration: layout({}, [fieldset]) });
        expect((await screen.findByTestId('empty-fields-count')).textContent).toBe('+1 empty');
    });
});
