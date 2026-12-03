import type { IField, ILayoutConfiguration, ISchema, IValues, LayoutField, PresentationMode } from 'herp-types';
import { FormValidationModes } from 'herp-types';
import type { ReactNode } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { Provider, createStore } from 'jotai';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '../../../test/util/test-utils';
import { queryClient } from '../../utils/queryClient';
import { DataContextProvider } from '../../app/dataContext/DataContext';
import { READ_PRESENTATION_DATA } from '../../app/dataContext/presentationContext';
import { deviceAtom, type DeviceKind } from '../../app/AppContext';
import Form from '../forms/Form';
import Display from '../displays/Display';
import { useLayoutVisibility } from './LayoutVisibility';
import type { PageAreaPlacement } from '../filter/contextFilterFields';

/**
 * @file Specs of the `ctx_presentation` pseudo field in layout visibility: a condition on it passes
 * inside a display scope (a real Display gates its placements on it) (`read`, seeded by the provider's initial data) and fails under a form in
 * edit mode (`create` under a create form, cleared again on unmount), for placement conditions and
 * visibility groups alike; with no host publishing a mode (none, or a search form), `$ne read` passes
 * and `$eq read` fails. Specs of the `ctx_device` pseudo field (`desktop` by default, `mobile` from
 * the device atom) and of `withContext`, which adds `ctx_pageArea` to a derived scope only. One
 * more spec pins a top-level `$nor` inside `fields`, for a block whose value is its bare key or an
 * object keyed by the chosen alternative (the shape a form publishes, also with only an empty list
 * below the alternative).
 */

// Translated as is: the real hook reports every unknown string to the backend.
vi.mock('../translation/Translation', () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

afterEach(() => {
    queryClient.clear();
});

const filter = (op: '$eq' | '$ne', mode: PresentationMode): string => JSON.stringify({ fields: { ctx_presentation: { [op]: mode } } });

/** Visibility groups gating the node `readOnly` (`$eq read`) and `notRead` (`$ne read`). */
const config = {
    layout: { _hid: 'Layout.6a1f00000000000000000010', type: 'layout', bundle: '', name: 'l', label: 'l', root: { id: 'root', layout: 'stack', elements: [] } },
    slots: [],
    visibilityGroups: [
        { name: 'read', filter: filter('$eq', 'read'), members: ['readOnly'] },
        { name: 'notRead', filter: filter('$ne', 'read'), members: ['notRead'] },
    ],
} as unknown as ILayoutConfiguration;

/** Prints which gates pass: both groups, then inline conditions `$eq read`, `$ne read`,
 *  `$eq edit` and `$eq create`. */
function Probe() {
    const visibility = useLayoutVisibility(config);
    const gates = [
        visibility.isNodeVisible('readOnly'),
        visibility.isNodeVisible('notRead'),
        visibility.isConditionVisible({ filter: filter('$eq', 'read') }),
        visibility.isConditionVisible({ filter: filter('$ne', 'read') }),
        visibility.isConditionVisible({ filter: filter('$eq', 'edit') }),
        visibility.isConditionVisible({ filter: filter('$eq', 'create') }),
    ];
    return <span data-testid="gates">{gates.map((pass) => (pass ? '1' : '0')).join('')}</span>;
}

function renderScoped(children: ReactNode) {
    return render(
        <Provider store={createStore()}>
            <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
        </Provider>,
    );
}

const gates = () => screen.getByTestId('gates').textContent;

describe('LayoutVisibility: ctx_presentation', () => {
    it('passes $eq read inside a display scope from the first render on', () => {
        renderScoped(
            <DataContextProvider contextName="display" initialData={READ_PRESENTATION_DATA}>
                <Probe />
            </DataContextProvider>,
        );
        expect(gates()).toBe('101000');
    });

    it('fails $eq read under a form in edit mode', async () => {
        const values = { _hid: 'Content__task.6a1f00000000000000000011', title: 't' } as IValues;
        renderScoped(
            <DataContextProvider contextName="page">
                <Form hid="presentationForm" name="presentationForm" schema={{}} values={values} configuration={{ mode: FormValidationModes.edit }} />
                <Probe />
            </DataContextProvider>,
        );
        await waitFor(() => expect(gates()).toBe('010110'));
    });

    it('publishes create for a form in create mode and clears it on unmount', async () => {
        const store = createStore();
        const page = (withForm: boolean) => (
            <Provider store={store}>
                <QueryClientProvider client={queryClient}>
                    <DataContextProvider contextName="page">
                        {withForm && <Form hid="createForm" name="createForm" schema={{}} configuration={{ mode: FormValidationModes.create }} />}
                        <Probe />
                    </DataContextProvider>
                </QueryClientProvider>
            </Provider>
        );
        const { rerender } = render(page(true));
        await waitFor(() => expect(gates()).toBe('010101'));
        rerender(page(false));
        await waitFor(() => expect(gates()).toBe('010100'));
    });

    it('lets a display inside a form scope read its own mode', async () => {
        const values = { _hid: 'Content__task.6a1f00000000000000000012', title: 't' } as IValues;
        renderScoped(
            <DataContextProvider contextName="page">
                <Form hid="presentationForm" name="presentationForm" schema={{}} values={values} configuration={{ mode: FormValidationModes.edit }} />
                <DataContextProvider contextName="display" initialData={READ_PRESENTATION_DATA}>
                    <Probe />
                </DataContextProvider>
            </DataContextProvider>,
        );
        await waitFor(() => expect(gates()).toBe('101000'));
    });

    it('passes $ne read and fails $eq read when no host publishes a mode', () => {
        renderScoped(
            <DataContextProvider contextName="page">
                <Probe />
            </DataContextProvider>,
        );
        expect(gates()).toBe('010100');
    });

    it('publishes nothing for a search form', async () => {
        renderScoped(
            <DataContextProvider contextName="page">
                <Form hid="searchForm" name="searchForm" schema={{}} configuration={{ mode: FormValidationModes.search }} />
                <Probe />
            </DataContextProvider>,
        );
        // The form's own effects (formValues publish) have run: nothing else will publish.
        await act(async () => { await Promise.resolve(); });
        expect(gates()).toBe('010100');
    });
});

describe('LayoutVisibility: ctx_presentation in a real Display', () => {
    const TITLE_HID = 'Field__string.6a1f00000000000000000013';
    const schema: ISchema = {
        title: { _hid: TITLE_HID, type: 'field', fieldType: 'string', bundle: '', name: 'title', label: 'Title', optional: true } as IField,
    };
    /** The title placed once, gated by a condition on the given mode. */
    const layoutGatedOn = (mode: PresentationMode): LayoutField => [{
        layout: { _hid: 'Layout.6a1f00000000000000000014', type: 'layout', bundle: '', name: 'l', label: 'l', root: { id: 'root', layout: 'stack', elements: [{ slot: { id: 'main' } }] } },
        slots: [{ slotId: 'main', element: { field: { fieldReference: TITLE_HID } }, condition: { filter: filter('$eq', mode) } }],
    } as unknown as ILayoutConfiguration];
    const values = { _hid: 'Content__task.6a1f00000000000000000015', title: 'Hello' } as IValues;

    it('shows a placement gated on read', () => {
        renderScoped(<Display schema={schema} values={values} layouts={layoutGatedOn('read')} />);
        expect(screen.getByText('Hello')).toBeTruthy();
    });

    it('hides a placement gated on edit', () => {
        renderScoped(<Display schema={schema} values={values} layouts={layoutGatedOn('edit')} />);
        expect(screen.queryByText('Hello')).toBeNull();
    });
});

describe('LayoutVisibility: ctx_device and withContext', () => {
    const deviceFilter = (op: '$eq' | '$ne', device: DeviceKind): string => JSON.stringify({ fields: { ctx_device: { [op]: device } } });
    const pageAreaFilter = (op: '$eq' | '$ne', placement: PageAreaPlacement): string => JSON.stringify({ fields: { ctx_pageArea: { [op]: placement } } });
    const existsFilter = JSON.stringify({ fields: { ctx_pageArea: { $exists: true } } });
    /** The node `phoneOnly` is gated by `ctx_device $eq mobile`. */
    const deviceConfig = {
        ...config,
        visibilityGroups: [{ name: 'phone', filter: deviceFilter('$eq', 'mobile'), members: ['phoneOnly'] }],
    } as unknown as ILayoutConfiguration;

    /** Prints the device gates (`phoneOnly`, `$ne mobile`, `$eq desktop`), then — base scope and a
     *  derived `inline` scope — `$eq inline`, `$exists` and the `phoneOnly` group. */
    function DeviceProbe() {
        const visibility = useLayoutVisibility(deviceConfig);
        const inline = visibility.withContext({ pageArea: 'inline' });
        const gates = [
            visibility.isNodeVisible('phoneOnly'),
            visibility.isConditionVisible({ filter: deviceFilter('$ne', 'mobile') }),
            visibility.isConditionVisible({ filter: deviceFilter('$eq', 'desktop') }),
            visibility.isConditionVisible({ filter: pageAreaFilter('$eq', 'inline') }),
            visibility.isConditionVisible({ filter: existsFilter }),
            inline.isConditionVisible({ filter: pageAreaFilter('$eq', 'inline') }),
            inline.isConditionVisible({ filter: existsFilter }),
            inline.isNodeVisible('phoneOnly'),
        ];
        return <span data-testid="gates">{gates.map((pass) => (pass ? '1' : '0')).join('')}</span>;
    }

    function renderWith(store: ReturnType<typeof createStore>) {
        return render(
            <Provider store={store}>
                <QueryClientProvider client={queryClient}>
                    <DataContextProvider contextName="page">
                        <DeviceProbe />
                    </DataContextProvider>
                </QueryClientProvider>
            </Provider>,
        );
    }

    it('matches desktop by default and has no page-area placement outside a derived scope', () => {
        renderWith(createStore());
        expect(gates()).toBe('01100110');
    });

    it('matches mobile once the device atom says so, in a derived scope too', () => {
        const store = createStore();
        store.set(deviceAtom, 'mobile');
        renderWith(store);
        expect(gates()).toBe('10000111');
    });
});

describe('LayoutVisibility: a top-level $nor on a value with two shapes', () => {
    // A form does not publish the chosen key of a block on its own (the block's own state is
    // excluded). It publishes an object keyed by the alternative once a value below it is
    // published, and right after the choice that can be just an empty list. A bare key only comes
    // from values handed over as such. The condition hides a placement for `workflow` in all three.
    const notWorkflow = '{"_hid":"","fields":{"$nor":[{"kind":{"$eq":"workflow"}},{"kind.workflow":{"$exists":true}}]}}';

    function NorProbe() {
        const visibility = useLayoutVisibility(config);
        return <span data-testid="gates">{visibility.isConditionVisible({ filter: notWorkflow }) ? '1' : '0'}</span>;
    }

    function gateFor(record: Record<string, unknown>): string | null {
        const values = { _hid: '', ...record } as IValues;
        const view = renderScoped(
            <DataContextProvider contextName="form" initialData={{ formValues: { values, schema: {} } }}>
                <NorProbe />
            </DataContextProvider>,
        );
        const gate = gates();
        view.unmount();
        return gate;
    }

    it('shows the placement for no value and for another alternative in both shapes', () => {
        expect(gateFor({})).toBe('1');
        expect(gateFor({ kind: 'list' })).toBe('1');
        expect(gateFor({ kind: { list: {} } })).toBe('1');
    });

    it('hides the placement for the alternative as a key and as an object', () => {
        expect(gateFor({ kind: 'workflow' })).toBe('0');
        expect(gateFor({ kind: { _hid: 'x', workflow: {} } })).toBe('0');
    });

    it('hides the placement when only an empty list below the alternative is published', () => {
        expect(gateFor({ kind: { workflow: { inputFields: [] } } })).toBe('0');
        expect(gateFor({ kind: { list: { filterFields: [] } } })).toBe('1');
    });
});
