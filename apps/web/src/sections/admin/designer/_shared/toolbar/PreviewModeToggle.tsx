import { Icon, ToggleButton, ToggleButtonGroup } from 'herp-ui';
import type { ReactElement } from 'react';

/**
 * @file The structure / preview toggle of the display and dashboard designers' headers: a kit
 * ToggleButtonGroup with an icon and a label per mode (handover 10.10).
 */

export type PreviewMode = 'structure' | 'preview';

export function PreviewModeToggle({ value, onChange }: {
    value: PreviewMode;
    onChange: (next: PreviewMode) => void;
}): ReactElement {
    return (
        <ToggleButtonGroup<PreviewMode> size="small" aria-label="Canvas mode" value={value} onChange={onChange}>
            <ToggleButton value="structure">
                <Icon name="view_module" size="sm" />
                Structure
            </ToggleButton>
            <ToggleButton value="preview">
                <Icon name="visibility" size="sm" />
                Preview
            </ToggleButton>
        </ToggleButtonGroup>
    );
}
