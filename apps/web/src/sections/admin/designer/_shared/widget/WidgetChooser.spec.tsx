import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom';
import React, { useEffect } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import type { IField, ILayoutRegion } from 'herp-types';

import WidgetChooser, {
    FieldEditContext,
    placementOverrideKey,
    widgetChooserCaption,
    type PlacementOverrideKey,
} from './WidgetChooser';
import ElementPlacer, { useElementPlacer } from '../layout/ElementPlacer';
import { HistoryProvider } from '../history/HistoryProvider';
import { LayoutDesignerProvider } from '../../layouts/LayoutDesignerContext';
import { DesignerSave } from '../save/DesignerSave';
import type { PlacedField } from '../layout/placedField';

/**
 * @file Specs of the widget chooser's placement override key per mode: the input chooser always
 * overrides `widget`; the display chooser overrides `widget` in the display designer and
 * `displayWidget` ("Read widget") when the form designer asks for the read widget — and resetting
 * one never touches the other.
 */

vi.mock('../../../../../components/translation/Translation', () => ({
    default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    TranslationProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

vi.mock('../../../../../utils/useConfiguration', () => ({
    default: () => ({ data: undefined }),
}));

vi.mock('./WidgetConfigurator', () => ({
    WidgetConfigurator: () => null,
}));

vi.mock('../../../../../app/modal/Modal', () => ({
    Modal: () => null,
}));

const FIELD = {
    _hid: 'Field.title',
    type: 'field',
    fieldType: 'string',
    bundle: 'Bundle.test',
    name: 'title',
    label: 'Title',
} as IField;

const ROOT: ILayoutRegion = { id: 'root', layout: 'stack', elements: [{ slot: { id: 'main' } }] };

const PLACEMENT: PlacedField = {
    id: 'p1',
    element: { field: { fieldReference: 'Field.title' } },
    widget: 'FieldWidget.input',
    displayWidget: 'FieldWidget.read',
};

function PlacerProbe({ onState }: { onState: (p: PlacedField | undefined) => void }) {
    const placer = useElementPlacer<PlacedField>();
    useEffect(() => {
        onState(placer.state.elements.find((e) => e.id === 'p1'));
    });
    return null;
}

/** Clicks the chooser's "Reset to default widget" icon button (shown while overridden). */
function clickReset(): void {
    const button = screen.getByTestId('RestartAltIcon').closest('button');
    if (!button) throw new Error('reset button missing');
    fireEvent.click(button);
}

/** Renders one chooser for the placement inside the placer; returns the latest placement. */
function setup(mode: 'input' | 'display', displayOverrideKey?: PlacementOverrideKey) {
    const latest: { current: PlacedField | undefined } = { current: undefined };
    render(
        <HistoryProvider>
            <DesignerSave dryRun>
                <LayoutDesignerProvider root={ROOT} name="t" label="T" bundle="Bundle.test">
                    <ElementPlacer<PlacedField> initialElements={[PLACEMENT]} initialSlotAssignments={{ main: ['p1'] }}>
                        <FieldEditContext.Provider value={{ outerFieldHid: 'Field.title', field: FIELD, placementId: 'p1', displayOverrideKey }}>
                            <WidgetChooser mode={mode} onChange={() => undefined} />
                        </FieldEditContext.Provider>
                        <PlacerProbe onState={(p) => { latest.current = p; }} />
                    </ElementPlacer>
                </LayoutDesignerProvider>
            </DesignerSave>
        </HistoryProvider>,
    );
    return latest;
}

describe('placementOverrideKey', () => {
    it('lets the input chooser always override widget', () => {
        expect(placementOverrideKey('input')).toBe('widget');
        expect(placementOverrideKey('input', 'displayWidget')).toBe('widget');
    });

    it('lets the display chooser override widget unless the read widget is asked for', () => {
        expect(placementOverrideKey('display')).toBe('widget');
        expect(placementOverrideKey('display', 'widget')).toBe('widget');
        expect(placementOverrideKey('display', 'displayWidget')).toBe('displayWidget');
    });

    it('captions the read widget chooser', () => {
        expect(widgetChooserCaption('display', 'displayWidget')).toBe('Read widget');
        expect(widgetChooserCaption('display', 'widget')).toBe('Display Widget');
        expect(widgetChooserCaption('input', 'widget')).toBe('Input Widget');
    });
});

describe('WidgetChooser', () => {
    it('resets only the read widget in the form designer', () => {
        const latest = setup('display', 'displayWidget');
        expect(screen.getByText('Read widget')).toBeInTheDocument();
        clickReset();
        expect(latest.current?.displayWidget).toBeUndefined();
        expect(latest.current?.widget).toBe('FieldWidget.input');
    });

    it('resets only the widget in the display designer', () => {
        const latest = setup('display');
        expect(screen.getByText('Display Widget')).toBeInTheDocument();
        clickReset();
        expect(latest.current?.widget).toBeUndefined();
        expect(latest.current?.displayWidget).toBe('FieldWidget.read');
    });

    it('resets only the widget from the input chooser, even when the read widget is asked for', () => {
        const latest = setup('input', 'displayWidget');
        expect(screen.getByText('Input Widget')).toBeInTheDocument();
        clickReset();
        expect(latest.current?.widget).toBeUndefined();
        expect(latest.current?.displayWidget).toBe('FieldWidget.read');
    });
});
