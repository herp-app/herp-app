import type { IListResponse } from 'herp-types';
import { Text } from "herp-ui";
import type { INodeTypeDescriptor, NodeTypeGroup } from '../workflowTypes';
import React, { useMemo, useState } from 'react';
import { Box, Card, Collapse, InputAdornment, List, ListItemButton, ListItemText, ListSubheader, TextField, Tooltip } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import useConfiguration from '../../../../../utils/useConfiguration';
import { capitalizeFirstLetter } from '../../../../../utils/helper';
import { useT } from '../../../../../components/translation/Translation';
import { useWorkflowDesignerActions } from '../WorkflowDesignerContext';
import { WorkflowNodePreview } from '../nodes/WorkflowNode';
import { NODE_DRAG_MIME } from '../workflowMapping';

/**
 * @file Node palette / picker of the workflow designer: the registered node types by group
 * (searchable by label); node types with a `subGroup` (e.g. the list nodes) sit under a
 * collapsible sub-heading inside their group, opened while a search runs.
 */

/** Palette group order (mirrors the execution mental model). */
const GROUP_ORDER: NodeTypeGroup[] = ['trigger', 'data', 'logic', 'calculation', 'app', 'utility'];

/** One row of a palette group: a node type, or a collapsible sub-group of node types. */
export type PaletteEntry =
    | { kind: 'node'; descriptor: INodeTypeDescriptor }
    | { kind: 'subGroup'; name: string; descriptors: INodeTypeDescriptor[] };

/** The rows of one group in descriptor order; a sub-group sits where its first node type is. */
export function paletteEntries(descriptors: INodeTypeDescriptor[]): PaletteEntry[] {
    const entries: PaletteEntry[] = [];
    const subGroups = new Map<string, INodeTypeDescriptor[]>();
    for (const descriptor of descriptors) {
        const name = descriptor.subGroup;
        if (!name) {
            entries.push({ kind: 'node', descriptor });
            continue;
        }
        const members = subGroups.get(name);
        if (members) {
            members.push(descriptor);
            continue;
        }
        const created = [descriptor];
        subGroups.set(name, created);
        entries.push({ kind: 'subGroup', name, descriptors: created });
    }
    return entries;
}

export interface NodeSelectorProps {
    /** Restricts the offered node types (e.g. the placeholder pickers only
     *  offer triggers / non-triggers). Default: all types. */
    filter?: (descriptor: INodeTypeDescriptor) => boolean;
    /** Selection handler; default adds the node at a free canvas position
     *  (palette behavior). */
    onSelect?: (descriptor: INodeTypeDescriptor) => void;
}

export default function NodeSelector({ filter, onSelect }: NodeSelectorProps) {
    const { data: loaded } = useConfiguration<IListResponse<INodeTypeDescriptor>>('/workflows/nodeTypes');
    const { addNode } = useWorkflowDesignerActions();
    const t = useT();
    const [search, setSearch] = useState<string>('');
    /** Open sub-groups by `<group>/<subGroup>`; all start closed. */
    const [openSubGroups, setOpenSubGroups] = useState<Record<string, boolean>>({});
    const select = onSelect ?? addNode;
    const searching = search.trim() !== '';

    const grouped = useMemo<Array<[NodeTypeGroup, PaletteEntry[]]>>(() => {
        const query = search.trim().toLowerCase();
        const matching = (loaded?.data ?? []).filter((descriptor) =>
            (filter === undefined || filter(descriptor))
            && (query === '' || descriptor.label.toLowerCase().includes(query)));
        return GROUP_ORDER
            .map((group): [NodeTypeGroup, PaletteEntry[]] =>
                [group, paletteEntries(matching.filter((descriptor) => descriptor.group === group))])
            .filter(([, entries]) => entries.length > 0);
    }, [search, loaded, filter]);

    const renderNode = (descriptor: INodeTypeDescriptor, nested: boolean) => (
        <ListItemButton
            key={descriptor.id}
            onClick={() => select(descriptor)}
            sx={nested ? { pl: 4 } : undefined}
            // Palette entries (default select mode) can also be
            // dragged onto the canvas; picker popovers stay
            // click-only.
            draggable={onSelect === undefined}
            onDragStart={(event) => {
                event.dataTransfer.setData(NODE_DRAG_MIME, descriptor.id);
                event.dataTransfer.effectAllowed = 'move';
            }}
        >
            <Tooltip
                placement="right"
                title={
                    <React.Fragment>
                        <Text color="inherit">{descriptor.label}</Text>
                        {descriptor.description}
                    </React.Fragment>
                }
            >
                <Box sx={{ width: '100%' }}>
                    <WorkflowNodePreview descriptor={descriptor} small />
                </Box>
            </Tooltip>
        </ListItemButton>
    );

    return <Card>
        <TextField
            placeholder="Search"
            fullWidth
            InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon />
                  </InputAdornment>
                ),
              }}
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
        ></TextField>

        <List
            sx={{
                width: '100%',
                maxWidth: 360,
                bgcolor: 'background.paper',
                position: 'relative',
                overflow: 'auto',
                maxHeight: '60vh',
                padding: 0,
                '& ul': { padding: 0 },
            }}
        >
            {grouped.map(([group, entries]) => (<React.Fragment key={group}>
                <ListSubheader>{capitalizeFirstLetter(group)}</ListSubheader>
                {entries.map((entry) => {
                    if (entry.kind === 'node') return renderNode(entry.descriptor, false);
                    const key = `${group}/${entry.name}`;
                    const open = searching || openSubGroups[key] === true;
                    return <React.Fragment key={`subGroup:${key}`}>
                        <ListItemButton
                            aria-expanded={open}
                            onClick={() => setOpenSubGroups((current) => ({ ...current, [key]: !current[key] }))}
                        >
                            {open ? <ExpandMoreIcon fontSize="small" /> : <ChevronRightIcon fontSize="small" />}
                            <ListItemText primary={t(entry.name)} sx={{ ml: 1 }} />
                        </ListItemButton>
                        <Collapse in={open} unmountOnExit>
                            {entry.descriptors.map((descriptor) => renderNode(descriptor, true))}
                        </Collapse>
                    </React.Fragment>;
                })}
            </React.Fragment>))}
        </List>
    </Card>;
}
