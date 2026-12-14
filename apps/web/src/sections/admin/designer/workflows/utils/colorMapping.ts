import type { Theme } from '@mui/material';
import type { AccentColor } from 'herp-ui';
import { herpTokens } from 'herp-ui';
import type { NodeTypeGroup } from '../workflowTypes';

/**
 * @file Colour of a node-type group on the workflow canvas, from the herp-ui accent palette
 * (designer, 2026-11-20): the accent key for kit components (FlowNode) and the accent's fill value of
 * the current theme for what draws itself (handles, edges, loop boxes).
 */

/** The accent key of a node-type group. */
export function groupAccent(group: NodeTypeGroup | undefined): AccentColor {
    switch (group) {
        case 'trigger':
            return 'teal';
        case 'data':
            return 'primary';
        case 'logic':
            return 'amber';
        case 'calculation':
            return 'green';
        case 'app':
            return 'pink';
        case 'utility':
            return 'secondary';
    }
    return 'grey';
}

/** The name of a node-type group, untranslated (`t()` in the caller). */
export function groupLabel(group: NodeTypeGroup | undefined): string {
    switch (group) {
        case 'trigger':
            return 'Trigger';
        case 'data':
            return 'Data';
        case 'logic':
            return 'Logic';
        case 'calculation':
            return 'Calculation';
        case 'app':
            return 'App';
        case 'utility':
            return 'Utility';
    }
    return 'Node';
}

/** Canvas colour of a node-type group: its accent's fill in the current theme (a hex value). */
export default function colorMapping(group: NodeTypeGroup | undefined, theme: Theme): string {
    const mode = theme.palette.mode === 'dark' ? 'dark' : 'light';
    return herpTokens.themes[mode].color.accent[groupAccent(group)].fill;
}
