/**
 * FormDesigner Test Harness
 *
 * Usage (in a .spec.tsx file):
 *
 *   // vi.mock calls MUST stay in the test file (vitest hoisting requirement)
 *   vi.mock('axios', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn(), interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } } } }));
 *   vi.mock('../../../../../components/translation/Translation', () => ({ default: ({children}:{children:React.ReactNode}) => <>{children}</>, t: (s:string) => s, TranslationLoader: ({children}:{children:React.ReactNode}) => <>{children}</> }));
 *
 *   import { createFormDesigner, DEFAULT_FIXTURES } from './FormDesignerHarness';
 *
 *   it('example', async () => {
 *       const t = createFormDesigner();
 *       const id = t.addField('string', 'main');
 *       t.renameField(id, 'Journal Notes');
 *       const requests = await t.save();
 *       expect(requests.post('/fields')).toMatchObject({ label: 'Journal Notes' });
 *   });
 */
import React, { useEffect } from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { act } from 'react';
import Axios from 'axios';
import { vi } from 'vitest';
import type { IField, IForm, IFieldTypeInformation, ILayoutRegion, ISchema } from 'herp-types';
import {
    FormDesignerProvider,
    useFormDesignerDispatch,
    useFormDesignerState,
    type FormDesignerAction,
    type IFormDesignerFieldConfiguration,
} from '../FormDesignerContext';
import useFormDesignerSave from '../useFormDesignerSave';
import { buildWidgetValue } from '../WidgetChooser';

// ── Default Fixtures ──────────────────────────────────────────────────

const ONE_COLUMN_HID = 'Layout.70866b7a6a08f4edbfecbce8';

const ONE_COLUMN_ROOT: ILayoutRegion = {
    id: 'root',
    layout: 'stack',
    gap: 'md',
    elements: [{ slot: { id: 'main' } }],
};

const DEFAULT_ENTITY = {
    _hid: 'Entity.test1',
    type: 'entity' as const,
    bundle: 'Bundle.test',
    name: 'testEntity',
    label: 'Test Entity',
    fields: {},
};

const DEFAULT_FORM: IForm = {
    _hid: 'Form.test1',
    type: 'form',
    bundle: 'Bundle.test',
    name: 'testForm',
    label: 'Test Form',
    entity: DEFAULT_ENTITY,
} as IForm;

const DEFAULT_FIELD_TYPES: IFieldTypeInformation[] = [
    {
        fieldType: 'string',
        label: 'Text',
        description: 'A text field',
        schema: {
            label: { _hid: 'Schema.label', type: 'field', fieldType: 'string', name: 'label', label: 'Label', bundle: 'Bundle.test' } as IField,
            name: { _hid: 'Schema.name', type: 'field', fieldType: 'string', name: 'name', label: 'Name', bundle: 'Bundle.test' } as IField,
        } as ISchema,
    } as IFieldTypeInformation,
];

export const DEFAULT_FIXTURES = {
    ONE_COLUMN_HID,
    ONE_COLUMN_ROOT,
    DEFAULT_ENTITY,
    DEFAULT_FORM,
    DEFAULT_FIELD_TYPES,
};

// ── Request Log ───────────────────────────────────────────────────────

export interface CapturedRequest {
    method: 'get' | 'post' | 'put' | 'delete';
    url: string;
    payload?: unknown;
}

export class RequestLog {
    constructor(public readonly requests: CapturedRequest[]) {}

    /** Find first POST whose URL includes `pathFragment` and return its payload. */
    post(pathFragment: string) {
        const req = this.requests.find(r => r.method === 'post' && r.url.includes(pathFragment));
        return req?.payload;
    }

    /** All POST payloads whose URL includes `pathFragment`. */
    allPost(pathFragment: string) {
        return this.requests.filter(r => r.method === 'post' && r.url.includes(pathFragment)).map(r => r.payload);
    }

    /** Find first PUT whose URL includes `pathFragment` and return its payload. */
    put(pathFragment: string) {
        const req = this.requests.find(r => r.method === 'put' && r.url.includes(pathFragment));
        return req?.payload;
    }

    /** All PUT payloads whose URL includes `pathFragment`. */
    allPut(pathFragment: string) {
        return this.requests.filter(r => r.method === 'put' && r.url.includes(pathFragment)).map(r => r.payload);
    }

    /** Find a GET whose URL includes `pathFragment`. */
    get(pathFragment: string) {
        return this.requests.find(r => r.method === 'get' && r.url.includes(pathFragment));
    }

    /** All requests matching a method + path fragment. */
    filter(method: CapturedRequest['method'], pathFragment: string) {
        return this.requests.filter(r => r.method === method && r.url.includes(pathFragment));
    }

    /** All captured requests. */
    get all() {
        return this.requests;
    }
}

// ── Inner Harness Component ───────────────────────────────────────────

interface WidgetInput {
    widgetType: string;
    name?: string;
    label?: string;
    [key: string]: unknown;
}

interface ApiHolder {
    dispatch: (action: FormDesignerAction) => void;
    save: () => Promise<void>;
    /** Builds + dispatches a widget value using real state (mirrors WidgetChooser.handleConfirm). */
    setWidget: (fieldId: string, widget: WidgetInput, mode: 'input' | 'display') => void;
}

function HarnessInner({ apiRef }: { apiRef: React.MutableRefObject<ApiHolder | null> }) {
    const dispatch = useFormDesignerDispatch();
    const state = useFormDesignerState();
    const { save, saveState } = useFormDesignerSave();

    useEffect(() => {
        // Update on every render so the driver always has the latest closures
        apiRef.current = {
            dispatch,
            save,
            setWidget: (fieldId, widget, mode) => {
                const fieldToEdit = state.elements.find(e => e.id === fieldId);
                const configKey = mode === 'input' ? 'defaultInputWidget' : 'defaultDisplayWidget';
                const key = `${fieldId}:${mode}`;

                // Uses the same buildWidgetValue as WidgetChooser.handleConfirm
                const widgetValue = buildWidgetValue({
                    fieldName: fieldToEdit?.configuration?.name,
                    fieldBundle: fieldToEdit?.configuration?.bundle,
                    widgetTypeName: widget.name ?? 'widget',
                    widgetTypeLabel: widget.label ?? 'Widget',
                    widgetTypeHid: widget.widgetType,
                    configuration: widget.configuration as any,
                });

                dispatch({ type: 'WIDGET_SET', key, widget: widgetValue as any });
                dispatch({
                    type: 'FIELD_CONFIG_UPDATE',
                    id: fieldId,
                    configuration: { [configKey]: widgetValue } as any,
                });
            },
        };
    });

    return (
        <div>
            <button data-testid="save-btn" onClick={save}>Save</button>
            <span data-testid="save-status">{saveState.status}</span>
        </div>
    );
}

// ── Test Driver ───────────────────────────────────────────────────────

let fieldCounter = 0;

export class FormDesignerTestDriver {
    private apiRef: React.MutableRefObject<ApiHolder | null> = { current: null };
    private entity = { ...DEFAULT_ENTITY };
    private createdFieldCounter = 0;

    constructor(
        private options: {
            form?: IForm;
            entity?: typeof DEFAULT_ENTITY;
            root?: ILayoutRegion;
            layoutMeta?: { name: string; label: string; bundle: string; _hid?: string; template?: boolean };
            elements?: IFormDesignerFieldConfiguration[];
            slotAssignments?: Record<string, string[]>;
            fieldTypes?: IFieldTypeInformation[];
            templateLayoutHid?: string;
            templateLayoutLabel?: string;
        } = {},
    ) {
        if (options.entity) this.entity = { ...options.entity };
        this.render();
    }

    private render() {
        const form = this.options.form ?? DEFAULT_FORM;
        const root = this.options.root ?? ONE_COLUMN_ROOT;
        const layoutMeta = this.options.layoutMeta ?? { name: 'oneColumn', label: 'One Column', bundle: 'Bundle.test', _hid: ONE_COLUMN_HID, template: true };

        render(
            <FormDesignerProvider
                root={root}
                layoutMeta={layoutMeta}
                elements={this.options.elements ?? []}
                slotAssignments={this.options.slotAssignments ?? {}}
                formConfiguration={form}
                fieldTypes={this.options.fieldTypes ?? DEFAULT_FIELD_TYPES}
                templateLayoutHid={this.options.templateLayoutHid ?? ONE_COLUMN_HID}
                templateLayoutLabel={this.options.templateLayoutLabel ?? 'One Column'}
            >
                <HarnessInner apiRef={this.apiRef} />
            </FormDesignerProvider>,
        );
    }

    private get api(): ApiHolder {
        if (!this.apiRef.current) throw new Error('FormDesignerTestDriver: not mounted yet');
        return this.apiRef.current;
    }

    /** Dispatch a raw action. */
    dispatch(action: FormDesignerAction) {
        act(() => { this.api.dispatch(action); });
    }

    /**
     * Add a new field of `fieldType` to `slotId`.
     * For `multiple` fields, a default string items sub-field is included automatically.
     * Returns the field element ID for further operations.
     */
    addField(fieldType: string, slotId: string, overrides: Partial<IField> = {}): string {
        fieldCounter++;
        const id = `TestField_${fieldType}_${fieldCounter}`;
        const bundle = this.entity.bundle ?? 'Bundle.test';

        let extraConfig: Record<string, unknown> = {};
        if (fieldType === 'multiple') {
            extraConfig = {
                items: {
                    _hid: 'multipleString',
                    fieldType: 'string',
                    bundle,
                    label: 'New Field',
                    name: 'newField',
                    type: 'field',
                    optional: false,
                },
            };
        }

        const field: IFormDesignerFieldConfiguration = {
            id,
            configuration: {
                _hid: id,
                fieldType,
                bundle,
                label: `New ${fieldType} ${fieldCounter}`,
                name: `new${fieldType}${fieldCounter}`,
                type: 'field',
                optional: false,
                ...extraConfig,
                ...overrides,
            } as IField,
            isNew: true,
            parent: this.entity._hid,
        };

        act(() => {
            this.api.dispatch({ type: 'FIELD_SET', field });
            this.api.dispatch({ type: 'SLOT_ASSIGN', slotId, fieldId: id });
            this.api.dispatch({ type: 'EDIT_FIELD', id });
        });

        return id;
    }

    /**
     * Add a sub-field to a parent field's sub-slot (e.g. items slot of a multiple field).
     * Returns the sub-field element ID.
     */
    addSubField(parentFieldId: string, slotId: string, fieldType: string, overrides: Partial<IField> = {}): string {
        fieldCounter++;
        const id = `TestField_${fieldType}_${fieldCounter}`;
        const bundle = this.entity.bundle ?? 'Bundle.test';

        // The parent HID is the same as the parent element ID in test context
        const parentHid = parentFieldId;

        const field: IFormDesignerFieldConfiguration = {
            id,
            configuration: {
                _hid: id,
                fieldType,
                bundle,
                label: `New ${fieldType} ${fieldCounter}`,
                name: `new${fieldType}${fieldCounter}`,
                type: 'field',
                optional: false,
                ...overrides,
            } as IField,
            isNew: true,
            parent: parentHid,
        };

        act(() => {
            this.api.dispatch({ type: 'FIELD_SET', field });
            this.api.dispatch({ type: 'SUB_SLOT_ASSIGN', fieldHid: parentHid, slotId, fieldId: id });
            this.api.dispatch({ type: 'EDIT_FIELD', id });
        });

        return id;
    }

    /** Rename a field's label. */
    renameField(id: string, label: string) {
        act(() => {
            this.api.dispatch({ type: 'FIELD_CONFIG_UPDATE', id, configuration: { label } });
        });
    }

    /** Update arbitrary field configuration properties. */
    updateField(id: string, configuration: Partial<IField>) {
        act(() => {
            this.api.dispatch({ type: 'FIELD_CONFIG_UPDATE', id, configuration });
        });
    }

    /** Delete a field. */
    deleteField(id: string) {
        act(() => { this.api.dispatch({ type: 'FIELD_DELETE', id }); });
    }

    /** Assign an existing field to a slot. */
    assignToSlot(fieldId: string, slotId: string, index?: number) {
        act(() => { this.api.dispatch({ type: 'SLOT_ASSIGN', slotId, fieldId, index }); });
    }

    /** Move a field from one slot to another. */
    moveField(fieldId: string, fromSlotId: string, toSlotId: string, toIndex?: number) {
        act(() => { this.api.dispatch({ type: 'SLOT_MOVE_FIELD', fieldId, fromSlotId, toSlotId, toIndex }); });
    }

    /**
     * Set a widget on a field (mirrors WidgetChooser.handleConfirm exactly).
     * Widget value is built inside the React tree using real state from context.
     */
    setWidget(fieldId: string, widget: WidgetInput, mode: 'input' | 'display' = 'input') {
        act(() => { this.api.setWidget(fieldId, widget, mode); });
    }

    /**
     * Trigger save. Sets up Axios mocks automatically, fires save,
     * waits for completion, and returns a RequestLog for assertions.
     */
    async save(): Promise<RequestLog> {
        const captured: CapturedRequest[] = [];
        const mockedAxios = vi.mocked(Axios, true);

        // POST mock: fields, fieldWidgets, forms, layouts
        mockedAxios.post.mockImplementation(async (url: string, data?: any) => {
            captured.push({ method: 'post', url, payload: data });
            this.createdFieldCounter++;
            if (url.includes('/fields')) {
                return { data: { ...data, _hid: `Field.created${this.createdFieldCounter}` } };
            }
            if (url.includes('/fieldWidgets')) {
                return { data: { ...data, _hid: `FieldWidget.created${this.createdFieldCounter}` } };
            }
            if (url.includes('/layouts')) {
                return { data: { ...data, _hid: `Layout.created${this.createdFieldCounter}` } };
            }
            if (url.includes('/forms')) {
                return { data: { ...data, _hid: `Form.created${this.createdFieldCounter}` } };
            }
            return { data: {} };
        });

        // GET mock: entities
        mockedAxios.get.mockImplementation(async (url: string) => {
            captured.push({ method: 'get', url });
            if (url.includes('/entities/')) {
                return { data: { ...this.entity } };
            }
            return { data: {} };
        });

        // PUT mock
        mockedAxios.put.mockImplementation(async (url: string, data?: any) => {
            captured.push({ method: 'put', url, payload: data });
            return { data: {} };
        });

        // DELETE mock
        mockedAxios.delete.mockImplementation(async (url: string) => {
            captured.push({ method: 'delete', url });
            return { data: {} };
        });

        await act(async () => {
            fireEvent.click(screen.getByTestId('save-btn'));
        });

        await waitFor(() => {
            const status = screen.getByTestId('save-status').textContent;
            if (status !== 'success' && status !== 'error') {
                throw new Error(`Save still in progress: ${status}`);
            }
        }, { timeout: 5000 });

        return new RequestLog(captured);
    }

    /** Check the current save status text. */
    get saveStatus(): string {
        return screen.getByTestId('save-status').textContent ?? '';
    }
}

// ── Factory ───────────────────────────────────────────────────────────

/**
 * Create a FormDesigner test driver with a one-column layout.
 * Call methods like `addField`, `renameField`, then `save()` to get request log.
 */
export function createFormDesigner(
    options?: ConstructorParameters<typeof FormDesignerTestDriver>[0],
): FormDesignerTestDriver {
    return new FormDesignerTestDriver(options);
}
