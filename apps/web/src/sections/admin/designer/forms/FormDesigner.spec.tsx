import { describe, it, expect, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom';
import React from 'react';

// ── Mocks (must stay here — vitest hoists vi.mock calls) ─────────────

vi.mock('axios', () => ({
    default: {
        get: vi.fn(),
        post: vi.fn(),
        put: vi.fn(),
        delete: vi.fn(),
        defaults: { headers: { common: {} } },
        interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
    },
}));

vi.mock('../../../../components/translation/Translation', () => ({
    default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
    TranslationLoader: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    TranslationProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

// ── Imports ──────────────────────────────────────────────────────────

import { createFormDesigner, DEFAULT_FIXTURES } from './__tests__/FormDesignerHarness';

const { ONE_COLUMN_HID } = DEFAULT_FIXTURES;

// ── Tests ────────────────────────────────────────────────────────────

describe('FormDesigner save flow', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('adds a new string field, renames it to "Journal Notes", and saves with correct API calls', async () => {
        const t = createFormDesigner();

        const fieldId = t.addField('string', 'main', { name: 'newField1' });
        t.renameField(fieldId, 'Journal Notes');

        const requests = await t.save();

        // Field was created via POST /fields
        expect(requests.post('/fields')).toMatchObject({
            fieldType: 'string',
            bundle: 'Bundle.test',
            label: 'Journal Notes',
            name: 'newField1',
            type: 'field',
            optional: false,
        });

        // _hid should NOT be sent for new fields
        expect(requests.post('/fields')).not.toHaveProperty('_hid');

        // Entity was fetched and updated with new field ref
        expect(requests.get('/entities/')).toBeDefined();
        expect(requests.put('/entities/')).toMatchObject({
            fields: expect.objectContaining({
                newField1: expect.stringContaining('Field.created'),
            }),
        });

        // Form was saved with layout + slot mapping
        const formPayload = requests.put('/forms/') as Record<string, unknown>;
        expect(formPayload).toBeDefined();
        expect(formPayload.entity).toBe('Entity.test1');
        expect(formPayload.layouts).toEqual([
            {
                layout: ONE_COLUMN_HID,
                slots: [{ slotId: 'main', element: expect.stringContaining('Field.created') }],
            },
        ]);

        expect(t.saveStatus).toBe('success');
    });

    it('adds a multiple field with enumeration items and tags widget, saves correctly', async () => {
        const TAGS_WIDGET_TYPE = 'FieldWidgetType.61ee701cab7c017edfedf4b3';

        const t = createFormDesigner();

        // 1. Add a multiple field to the main slot
        const multipleId = t.addField('multiple', 'main', { name: 'tags' });

        // 2. Drop an enumeration field into the multiple's items slot with options
        t.addSubField(multipleId, 'items', 'enumeration', {
            name: 'tagItems',
            items: { one: 'One', two: 'Two', three: 'Three' },
        } as any);

        // 3. Change the multiple field's widget to "Tags" with color configuration
        t.setWidget(multipleId, {
            widgetType: TAGS_WIDGET_TYPE,
            name: 'tagsInput',
            label: 'Tags',
            configuration: {
                colors: { one: '#ff0000', two: '#00ff00', three: '#0000ff' },
            },
        });

        // 4. Save
        const requests = await t.save();

        // ── Assertions ──────────────────────────────────────────────

        // Widget was created via POST /fieldWidgets with color configuration
        // and uses the field's bundle (Bundle.test), not the system bundle
        expect(requests.post('/fieldWidgets')).toMatchObject({
            widgetType: TAGS_WIDGET_TYPE,
            name: 'tagsTagsInput',
            label: 'Tags',
            bundle: 'Bundle.test',
            configuration: {
                colors: { one: '#ff0000', two: '#00ff00', three: '#0000ff' },
            },
        });

        // Both fields were created via POST /fields
        const fieldPosts = requests.allPost('/fields');
        expect(fieldPosts.length).toBe(2);

        // Enumeration items field was saved with its options
        const enumPayload = fieldPosts.find((p: any) => p.fieldType === 'enumeration');
        expect(enumPayload).toMatchObject({
            fieldType: 'enumeration',
            name: 'tagItems',
            items: { one: 'One', two: 'Two', three: 'Three' },
        });

        // Multiple field was saved with items as HID reference to the created enum field
        const multiplePayload = fieldPosts.find((p: any) => p.fieldType === 'multiple');
        expect(multiplePayload).toMatchObject({
            fieldType: 'multiple',
            name: 'tags',
        });
        // items should be resolved to the created enum field's HID
        expect((multiplePayload as any).items).toEqual(expect.stringContaining('Field.created'));

        // The multiple field should have the widget HID assigned
        expect((multiplePayload as any).defaultInputWidget).toEqual(
            expect.stringContaining('FieldWidget.created'),
        );

        // Entity was updated with the multiple field
        expect(requests.put('/entities/')).toMatchObject({
            fields: expect.objectContaining({
                tags: expect.stringContaining('Field.created'),
            }),
        });

        // Form was saved with the layout
        const formPayload = requests.put('/forms/') as Record<string, unknown>;
        expect(formPayload).toBeDefined();
        expect(formPayload.entity).toBe('Entity.test1');

        expect(t.saveStatus).toBe('success');
    });
});
