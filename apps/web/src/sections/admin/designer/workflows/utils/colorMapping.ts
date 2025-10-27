import type { Theme } from '@mui/material';
import { teal, orange, cyan, yellow, blueGrey, lime, deepPurple } from '@mui/material/colors';
import { NodeType } from '../nodes/NodeRegistry';

export default function colorMapping(type: NodeType | undefined, theme: Theme): string {
    switch (type) {
        case NodeType.add:
            return theme.palette.text.primary;
        case NodeType.select:
            return theme.palette.text.primary;
        case NodeType.trigger:
            return theme.palette.mode === "dark" ?  cyan[800] :  cyan[200];
        case NodeType.action:
            return theme.palette.mode === "dark" ?  yellow[800] :  yellow[400];
        case NodeType.data:
            return theme.palette.mode === "dark" ?  blueGrey[800] :  blueGrey[200];
        case NodeType.microservice:
            return theme.palette.mode === "dark" ?  orange[800] :  orange[200];
        case NodeType.output:
            return theme.palette.mode === "dark" ?  lime[800] :  lime[200];
        case NodeType.utility:
            return theme.palette.mode === "dark" ?  deepPurple[800] :  deepPurple[200];
    }

    return theme.palette.mode === "dark" ?  teal[800] :  teal[200];
}