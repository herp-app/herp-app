import { describe, it, expect } from 'vitest';
import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, act } from '@testing-library/react';

import { DesignerSave, useChange, useDesignerSave } from './DesignerSave';
import { validateSaveOrder } from './references';

/**
 * @file Smoke tests of DesignerSave and of the save order. Only three for now,
 * extend later.
 */

function Harness({ apiRef }: { apiRef: { current: ReturnType<typeof useDesignerSave> | null } }) {
    const api = useDesignerSave();
    apiRef.current = api;
    const change = useChange('field', 'Field.123');
    return <div data-testid="hid-data">{change?.kind === 'update' ? JSON.stringify((change as any).data) : ''}</div>;
}

describe('DesignerSave', () => {
    it('renders without crashing', () => {
        render(
            <DesignerSave dryRun>
                <div data-testid="child">ok</div>
            </DesignerSave>,
        );
        expect(screen.getByTestId('child')).toHaveTextContent('ok');
    });

    it('pushChange + useChange roundtrip the value', () => {
        const apiRef: { current: ReturnType<typeof useDesignerSave> | null } = { current: null };
        render(
            <DesignerSave dryRun>
                <Harness apiRef={apiRef} />
            </DesignerSave>,
        );
        act(() => {
            apiRef.current!.pushChange({
                type: 'field',
                op: { kind: 'update', hid: 'Field.123', data: { label: 'Hello' } },
            });
        });
        expect(screen.getByTestId('hid-data')).toHaveTextContent('"label":"Hello"');
    });
});

describe('SAVE_ORDER vs REFERENCES', () => {
    // The reference graph is legitimately cyclic (form/display/view/widget
    // cross-reference), so SAVE_ORDER can't be a strict topological sort. We
    // only assert completeness: every referenced type is listed in SAVE_ORDER.
    it('SAVE_ORDER covers every type referenced in REFERENCES', () => {
        expect(() => validateSaveOrder()).not.toThrow();
    });
});
