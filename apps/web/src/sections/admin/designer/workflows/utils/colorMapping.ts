import type { Theme } from '@mui/material';
import type { NodeTypeGroup } from '../workflowTypes';
import { teal, orange, cyan, yellow, blueGrey, lime, deepPurple } from '@mui/material/colors';

/** Canvas color per node-type group (dark/light aware). */
export default function colorMapping(group: NodeTypeGroup | undefined, theme: Theme): string {
    const dark = theme.palette.mode === 'dark';
    switch (group) {
        case 'trigger':
            return dark ? cyan[800] : cyan[200];
        case 'data':
            return dark ? blueGrey[800] : blueGrey[200];
        case 'logic':
            return dark ? yellow[800] : yellow[400];
        case 'calculation':
            return dark ? lime[800] : lime[200];
        case 'service':
            return dark ? orange[800] : orange[200];
        case 'utility':
            return dark ? deepPurple[800] : deepPurple[200];
    }
    return dark ? teal[800] : teal[200];
}
