import { ToggleGroup, type ToggleGroupOption } from 'herp-ui';
import type { ReactElement } from 'react';

/**
 * @file The structure / preview toggle of the display and dashboard designers' headers: a kit
 * ToggleGroup with an icon and a label per mode (handover 10.10).
 */

export type PreviewMode = 'structure' | 'preview';

const MODES: ReadonlyArray<ToggleGroupOption<PreviewMode>> = [
    { value: 'structure', label: 'Structure', icon: 'view_module' },
    { value: 'preview', label: 'Preview', icon: 'visibility' },
];

export function PreviewModeToggle({ value, onChange }: {
    value: PreviewMode;
    onChange: (next: PreviewMode) => void;
}): ReactElement {
    return (
        <ToggleGroup<PreviewMode>
            size="small"
            aria-label="Canvas mode"
            options={MODES}
            value={value}
            onValueChange={onChange}
        />
    );
}
