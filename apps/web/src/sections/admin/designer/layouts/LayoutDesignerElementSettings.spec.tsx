import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render } from '@testing-library/react';
import type { ILayoutElement, ILayoutFieldsetData, ISchema, IValues } from 'herp-types';
import type { ElementPath } from './LayoutDesignerContext';

/**
 * @file Specs of the fieldset settings: the settings form's onChange leaves cleared fields out, so
 * a cleared `icon` / `description` must leave the dispatched fieldset props instead of surviving
 * the merge with the previous props; set values and the region are kept.
 */

type FormProbeProps = { values: IValues; onChange: (next: IValues) => void };

const captured: { onChange?: (next: IValues) => void; values?: IValues } = {};
const dispatch = vi.fn<(action: { type: string; path: ElementPath; element: ILayoutElement }) => void>();

vi.mock('../../../../components/forms/Form', () => ({
    default: function FormProbe({ values, onChange }: FormProbeProps) {
        captured.values = values;
        captured.onChange = onChange;
        return null;
    },
}));

vi.mock('../../../../components/translation/Translation', () => ({
    default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const FIELDSET_SCHEMA: ISchema = {};

vi.mock('../../../../utils/useConfiguration', () => ({
    default: () => ({ data: { fieldset: FIELDSET_SCHEMA } }),
}));

vi.mock('./LayoutDesignerContext', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./LayoutDesignerContext')>()),
    useLayoutDesignerDispatch: () => dispatch,
}));

const { FieldsetSettings } = await import('./LayoutDesignerElementSettings');

const PATH: ElementPath = [0];

const FIELDSET: ILayoutFieldsetData = {
    id: 'contact',
    props: {
        label: 'Contact',
        region: { id: 'contactRegion', layout: 'stack', elements: [] },
        icon: 'phone',
        description: 'How to reach the customer',
    },
};

/** Renders the settings, fires the form's onChange with `next` and returns the dispatched props. */
function change(next: Record<string, unknown>): ILayoutFieldsetData['props'] {
    render(<FieldsetSettings data={FIELDSET} path={PATH} />);
    if (!captured.onChange) throw new Error('settings form not rendered');
    captured.onChange({ _hid: '__FieldsetSettings__', ...next } as unknown as IValues);
    const action = dispatch.mock.calls[dispatch.mock.calls.length - 1]?.[0];
    if (!action || !('fieldset' in action.element)) throw new Error('no fieldset update dispatched');
    return action.element.fieldset.props;
}

describe('FieldsetSettings', () => {
    beforeEach(() => {
        dispatch.mockClear();
        captured.onChange = undefined;
    });

    it('seeds the form with the set icon and description', () => {
        render(<FieldsetSettings data={FIELDSET} path={PATH} />);
        expect(captured.values).toMatchObject({ icon: 'phone', description: 'How to reach the customer' });
    });

    it('drops a cleared description and icon from the props', () => {
        // The form reports cleared fields by leaving them out.
        const props = change({ label: 'Contact', variant: 'section' });
        expect(props).not.toHaveProperty('description');
        expect(props).not.toHaveProperty('icon');
        expect(props.region).toBe(FIELDSET.props.region);
        expect(props.label).toBe('Contact');
    });

    it('never writes an empty string', () => {
        const props = change({ label: 'Contact', icon: '', description: '' });
        expect(props).not.toHaveProperty('description');
        expect(props).not.toHaveProperty('icon');
    });

    it('keeps and updates set values', () => {
        const props = change({ label: 'Reach', icon: 'mail', description: 'Preferred channel' });
        expect(props).toMatchObject({ label: 'Reach', icon: 'mail', description: 'Preferred channel' });
        expect(props.region).toBe(FIELDSET.props.region);
    });
});
