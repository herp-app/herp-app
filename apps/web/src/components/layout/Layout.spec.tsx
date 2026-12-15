import type { HerpId, IFieldWidget, ILayoutConfiguration, ILayoutElement, ILayoutSlotMapping, LayoutField } from 'herp-types';
import type { ReactNode } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { Provider, createStore } from 'jotai';
import { render, screen } from '../../../test/util/test-utils';
import Layout, { type ILayoutHostElement, type LayoutHostKind } from './Layout';
import { showEmptyFieldsAtom } from '../../app/AppContext';

/**
 * @file Specs of the Layout dispatcher: the per-placement widget override (a display host renders a
 * placement's read widget `displayWidget ?? widget`, a form host only ever its `widget`; a widget
 * document or bare hid string is handed down as is) and the hiding of empty fields
 * (only on a display host asking for it with the viewer's show-empty switch off, whatever widget
 * renders the field; a slot emptied that way keeps its box but hides it, a slot emptied otherwise shows it, a
 * code override fills it again; fieldsets count "+N empty"), empty cards (a fieldset or collapse none of
 * whose slots has a placement is left out on every host; a placement hidden by a condition, a code override
 * or a hidden empty field keeps it) and the container placements (a card placed in a slot shows the
 * placements naming it as their parent; a placement whose parent breaks the rule stays in its own slot; a
 * card hidden by a visibility group hides its content; a card counts the empty fields hidden inside it).
 */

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
});

describe('Layout: hiding empty fields', () => {
    const EMPTY_HID = 'Field__string.6a1f00000000000000000030';
    const FILLED_HID = 'Field__string.6a1f00000000000000000031';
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

    it('drops an empty field and hides its slot box while hiding', () => {
        renderHiding();
        expect(screen.queryByTestId('empty')).toBeNull();
        // The box stays in the tree (content that reports itself empty must stay mounted) and is hidden.
        expect(slotBoxes()).toHaveLength(2);
        expect(slotBoxes().filter((box) => !(box as HTMLElement).hidden)).toHaveLength(1);
    });

    it('shows empty fields when the host does not hide them', () => {
        renderHiding({ hideEmpty: false });
        expect(screen.getByTestId('empty')).toBeTruthy();
        expect(slotBoxes()).toHaveLength(2);
    });

    it('hides on a form host what its layer marks empty (only locked, empty fields), also without hideEmpty', () => {
        renderHiding({ host: 'form', hideEmpty: false });
        expect(screen.queryByTestId('empty')).toBeNull();
    });

    it('shows on a form host what its layer marks empty while the viewer switched empty fields on', () => {
        renderHiding({ host: 'form', showEmpty: true });
        expect(screen.getByTestId('empty')).toBeTruthy();
    });

    it('shows empty fields while the viewer switched them on', () => {
        renderHiding({ showEmpty: true });
        expect(screen.getByTestId('empty')).toBeTruthy();
    });

    it('hides an empty field rendered by a placed widget', () => {
        renderHiding({ configuration: layout({ displayWidget: { ...widgetDoc('plain'), widgetType: 'FieldWidgetType.6a1f00000000000000000034' } }) });
        expect(screen.queryByTestId('empty')).toBeNull();
    });

    it('hides an empty field with a bare widget hid too', () => {
        renderHiding({ hostElements: elements('FieldWidget.6a1f00000000000000000035') });
        expect(screen.queryByTestId('empty')).toBeNull();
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
        expect(slotBoxes().filter((box) => (box as HTMLElement).hidden)).toHaveLength(0);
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

describe('Layout: empty cards', () => {
    const FIELD = 'Field__string.6a1f00000000000000000040';
    function Probe() {
        return <span data-testid="field">field</span>;
    }
    const hostElements = (empty = false): ILayoutHostElement[] => [{ hid: FIELD, key: 'field', empty, component: <Probe /> }];

    /** A card element of the given kind around a region with the given slot ids. */
    function card(label: string, slotIds: string[], kind: 'fieldset' | 'collapse' = 'fieldset', inner: ILayoutElement[] = []): ILayoutElement {
        const region = { id: `${label}-region`, layout: 'stack', elements: [...slotIds.map((id) => ({ slot: { id } })), ...inner] };
        return (kind === 'fieldset'
            ? { fieldset: { id: label, props: { label, variant: 'card', collapsible: false, region } } }
            : { collapse: { id: label, props: { title: label, defaultOpen: true, region } } }) as ILayoutElement;
    }

    /** A layout whose root holds `elements`; `placements` maps a slot id to the field placed there. */
    function layoutOf(elements: ILayoutElement[], placements: Array<Partial<ILayoutSlotMapping> & { slotId: string }>): LayoutField {
        return [{
            layout: {
                _hid: 'Layout.6a1f00000000000000000041', type: 'layout', bundle: '', name: 'l', label: 'l',
                root: { id: 'root', layout: 'stack', elements },
            },
            slots: placements.map((placement) => ({ element: { field: { fieldReference: FIELD } }, ...placement })),
        } as unknown as ILayoutConfiguration];
    }

    type CardRender = { host?: LayoutHostKind; hideEmpty?: boolean; empty?: boolean; slotOverrides?: Record<string, ReactNode> };

    function renderCards(configuration: LayoutField, options: CardRender = {}) {
        const store = createStore();
        store.set(showEmptyFieldsAtom, false);
        return render(
            <Provider store={store}>
                <Layout
                    configuration={configuration}
                    elements={hostElements(options.empty)}
                    host={options.host ?? 'form'}
                    hideEmpty={options.hideEmpty}
                    slotOverrides={options.slotOverrides}
                />
            </Provider>,
        );
    }

    it('leaves out a card whose slots have no placement, on a form host', () => {
        renderCards(layoutOf([{ slot: { id: 'main' } }, card('Extras', ['extra'])], [{ slotId: 'main' }]));
        expect(screen.getByTestId('field')).toBeTruthy();
        expect(screen.queryByText('Extras')).toBeNull();
    });

    it('leaves out a card whose slots have no placement, on a display host', () => {
        renderCards(layoutOf([{ slot: { id: 'main' } }, card('Extras', ['extra', 'more'])], [{ slotId: 'main' }]), { host: 'display' });
        expect(screen.getByTestId('field')).toBeTruthy();
        expect(screen.queryByText('Extras')).toBeNull();
    });

    it('keeps a card with one placement among empty slots', () => {
        renderCards(layoutOf([card('Facts', ['extra', 'main'])], [{ slotId: 'main' }]));
        expect(screen.getByText('Facts')).toBeTruthy();
        expect(screen.getByTestId('field')).toBeTruthy();
    });

    it('keeps a card whose placements are hidden by a condition', () => {
        const condition = { filter: JSON.stringify({ fields: { ctx_presentation: { $eq: 'edit' } } }) };
        renderCards(layoutOf([card('Facts', ['main'])], [{ slotId: 'main', condition }]), { host: 'display' });
        expect(screen.queryByTestId('field')).toBeNull();
        expect(screen.getByText('Facts')).toBeTruthy();
    });

    it('keeps the header and "+N empty" of a card whose fields are all hidden as empty', async () => {
        renderCards(layoutOf([card('Facts', ['main'])], [{ slotId: 'main' }]), { host: 'display', hideEmpty: true, empty: true });
        expect(screen.getByText('Facts')).toBeTruthy();
        expect((await screen.findByTestId('empty-fields-count')).textContent).toBe('+1 empty');
    });

    it('keeps a card whose slot a code override fills', () => {
        renderCards(layoutOf([card('Code', ['extra'])], []), { slotOverrides: { extra: <span data-testid="override">override</span> } });
        expect(screen.getByText('Code')).toBeTruthy();
        expect(screen.getByTestId('override')).toBeTruthy();
    });

    it('keeps a card that holds no slot at all', () => {
        renderCards(layoutOf([{ slot: { id: 'main' } }, card('Plain', [])], [{ slotId: 'main' }]));
        expect(screen.getByText('Plain')).toBeTruthy();
    });

    it('leaves out a card whose only content is an empty card', () => {
        renderCards(layoutOf([{ slot: { id: 'main' } }, card('Outer', [], 'fieldset', [card('Inner', ['extra'])])], [{ slotId: 'main' }]));
        expect(screen.queryByText('Outer')).toBeNull();
        expect(screen.queryByText('Inner')).toBeNull();
    });

    it('leaves out a legacy collapse whose slots have no placement, keeps one with a placement', () => {
        renderCards(layoutOf([card('Empty collapse', ['extra'], 'collapse'), card('Filled collapse', ['main'], 'collapse')], [{ slotId: 'main' }]));
        expect(screen.queryByText('Empty collapse')).toBeNull();
        expect(screen.getByText('Filled collapse')).toBeTruthy();
    });
});

describe('Layout: container placements', () => {
    const NAME_HID = 'Field__string.6a1f00000000000000000040';
    const CITY_HID = 'Field__string.6a1f00000000000000000041';
    const CARD = 'Item.6a1f00000000000000000042';
    function Probe({ id }: { id: string; widget?: HerpId | IFieldWidget | null }) {
        return <span data-testid={id}>{id}</span>;
    }
    const hostElements = (cityEmpty = false): ILayoutHostElement[] => [
        { hid: NAME_HID, key: 'name', component: <Probe id="name" /> },
        { hid: CITY_HID, key: 'city', empty: cityEmpty, component: <Probe id="city" /> },
    ];

    /** Slot `main` holds the card and the name field, the city field names the card as its parent. */
    function layout(city: Partial<ILayoutSlotMapping> = {}, extra: Partial<ILayoutConfiguration> = {}): LayoutField {
        return [{
            layout: {
                _hid: 'Layout.6a1f00000000000000000043', type: 'layout', bundle: '', name: 'l', label: 'l',
                root: { id: 'root', layout: 'stack', elements: [{ slot: { id: 'main' } }] },
            },
            slots: [
                { _hid: CARD, slotId: 'main', element: { fieldset: { label: 'Address', variant: 'card', collapsible: false } } },
                { _hid: 'Item.6a1f00000000000000000044', slotId: 'main', element: { field: { fieldReference: NAME_HID } } },
                { _hid: 'Item.6a1f00000000000000000045', slotId: 'main', element: { field: { fieldReference: CITY_HID } }, parent: { placement: CARD, slot: 'content' }, ...city },
            ],
            ...extra,
        } as unknown as ILayoutConfiguration];
    }

    function renderContainers(configuration: LayoutField, options: { cityEmpty?: boolean; host?: LayoutHostKind; hideEmpty?: boolean } = {}) {
        const store = createStore();
        store.set(showEmptyFieldsAtom, false);
        return render(
            <Provider store={store}>
                <Layout configuration={configuration} elements={hostElements(options.cityEmpty)} host={options.host ?? 'display'} hideEmpty={options.hideEmpty} />
            </Provider>,
        );
    }

    /** The card's section element (the SectionCard root around its title). */
    const cardOf = (title: string) => screen.getByText(title).closest('section') as HTMLElement;

    it('shows a placement inside the card that it names as its parent', () => {
        renderContainers(layout());
        const card = cardOf('Address');
        expect(card.contains(screen.getByTestId('city'))).toBe(true);
        expect(card.contains(screen.getByTestId('name'))).toBe(false);
    });

    // The card is left out then: nothing names it as parent any more, so it has nothing to show.
    it('keeps a placement whose parent is missing in its own slot', () => {
        renderContainers(layout({ parent: { placement: 'Item.6a1f000000000000000000ff', slot: 'content' } }));
        expect(screen.getByTestId('city')).toBeTruthy();
        expect(screen.queryByText('Address')).toBeNull();
    });

    it('keeps a placement that names an unknown inner slot in its own slot', () => {
        renderContainers(layout({ parent: { placement: CARD, slot: 'left' } }));
        expect(screen.getByTestId('city')).toBeTruthy();
        expect(screen.queryByText('Address')).toBeNull();
    });

    it('leaves out a placed card none of whose inner slots has a placement', () => {
        renderContainers(layout({ parent: undefined }));
        expect(screen.queryByText('Address')).toBeNull();
        expect(screen.getByTestId('city')).toBeTruthy();
    });

    it('keeps a placed card whose only placement is hidden by a condition', () => {
        const condition = { filter: JSON.stringify({ fields: { ctx_presentation: { $eq: 'edit' } } }) };
        renderContainers(layout({ condition }));
        expect(screen.getByText('Address')).toBeTruthy();
        expect(screen.queryByTestId('city')).toBeNull();
    });

    it('hides the card with its content when a visibility group hides the card', () => {
        renderContainers(layout({}, {
            visibilityGroups: [{ name: 'never', filter: JSON.stringify({ fields: { ctx_never: { $eq: 'yes' } } }), members: [CARD] }],
        }));
        expect(screen.queryByText('Address')).toBeNull();
        expect(screen.queryByTestId('city')).toBeNull();
        expect(screen.getByTestId('name')).toBeTruthy();
    });

    it('counts the empty fields hidden inside the card', async () => {
        renderContainers(layout(), { cityEmpty: true, hideEmpty: true });
        expect(screen.queryByTestId('city')).toBeNull();
        expect((await screen.findByTestId('empty-fields-count')).textContent).toBe('+1 empty');
    });

    /** Slot `main` holds tabs (Sales, Purchase), the name field sits in Purchase, the city field in Sales. */
    const TABS = 'Item.6a1f00000000000000000046';
    function tabsLayout(tabs: Record<string, unknown> = {}, extra: Partial<ILayoutConfiguration> = {}): LayoutField {
        return [{
            layout: {
                _hid: 'Layout.6a1f00000000000000000043', type: 'layout', bundle: '', name: 'l', label: 'l',
                root: { id: 'root', layout: 'stack', elements: [{ slot: { id: 'main' } }] },
            },
            slots: [
                { _hid: TABS, slotId: 'main', element: { tabs: { tabs: [{ id: 'sales', label: 'Sales' }, { id: 'purchase', label: 'Purchase' }], ...tabs } } },
                { _hid: 'Item.6a1f00000000000000000044', slotId: 'main', element: { field: { fieldReference: NAME_HID } }, parent: { placement: TABS, slot: 'purchase' } },
                { _hid: 'Item.6a1f00000000000000000045', slotId: 'main', element: { field: { fieldReference: CITY_HID } }, parent: { placement: TABS, slot: 'sales' } },
            ],
            ...extra,
        } as unknown as ILayoutConfiguration];
    }
    const panelOf = (tab: string) => document.getElementById(screen.getByRole('tab', { name: tab }).getAttribute('aria-controls') ?? '') as HTMLElement;

    it('shows each placement in the tab it names as its parent', () => {
        renderContainers(tabsLayout());
        expect(panelOf('Sales').contains(screen.getByTestId('city'))).toBe(true);
        expect(panelOf('Purchase').contains(screen.getByTestId('name'))).toBe(true);
        expect(screen.getByRole('tab', { name: 'Sales' }).getAttribute('aria-selected')).toBe('true');
    });

    it('opens the tab named as the one to open first', () => {
        renderContainers(tabsLayout({ defaultTab: 'purchase' }));
        expect(screen.getByRole('tab', { name: 'Purchase' }).getAttribute('aria-selected')).toBe('true');
    });

    it('puts the tabs in a frame when they have a label', () => {
        renderContainers(tabsLayout({ label: 'Price', variant: 'card', collapsible: false }));
        expect(cardOf('Price').contains(screen.getByRole('tab', { name: 'Sales' }))).toBe(true);
    });

    it('keeps a placement whose tab is gone in its own slot', () => {
        renderContainers(tabsLayout({ tabs: [{ id: 'purchase', label: 'Purchase' }] }));
        expect(screen.queryByRole('tab', { name: 'Sales' })).toBeNull();
        expect(panelOf('Purchase').contains(screen.getByTestId('city'))).toBe(false);
        expect(screen.getByTestId('city')).toBeTruthy();
    });

    it('hides the tabs with their content when a visibility group hides them', () => {
        renderContainers(tabsLayout({}, {
            visibilityGroups: [{ name: 'never', filter: JSON.stringify({ fields: { ctx_never: { $eq: 'yes' } } }), members: [TABS] }],
        }));
        expect(screen.queryByRole('tab', { name: 'Sales' })).toBeNull();
        expect(screen.queryByTestId('city')).toBeNull();
        expect(screen.queryByTestId('name')).toBeNull();
    });
});
