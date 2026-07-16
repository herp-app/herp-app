import type { IListResponse } from 'herp-types';
import type { INodeTypeDescriptor, NodeTypeGroup } from '../workflowTypes';
import React, { useMemo, useState } from 'react';
import { Box, Card, InputAdornment, List, ListItemButton, ListSubheader, TextField, Tooltip, Typography } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import useConfiguration from '../../../../../utils/useConfiguration';
import { capitalizeFirstLetter } from '../../../../../utils/helper';
import { useWorkflowDesignerActions } from '../WorkflowDesignerContext';
import { WorkflowNodePreview } from '../nodes/WorkflowNode';
import { NODE_DRAG_MIME } from '../workflowMapping';

/** Palette group order (mirrors the execution mental model). */
const GROUP_ORDER: NodeTypeGroup[] = ['trigger', 'data', 'logic', 'calculation', 'service', 'utility'];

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
    const [search, setSearch] = useState<string>('');
    const select = onSelect ?? addNode;

    const grouped = useMemo<Array<[NodeTypeGroup, INodeTypeDescriptor[]]>>(() => {
        const query = search.trim().toLowerCase();
        const matching = (loaded?.data ?? []).filter((descriptor) =>
            (filter === undefined || filter(descriptor))
            && (query === '' || descriptor.label.toLowerCase().includes(query)));
        return GROUP_ORDER
            .map((group): [NodeTypeGroup, INodeTypeDescriptor[]] =>
                [group, matching.filter((descriptor) => descriptor.group === group)])
            .filter(([, descriptors]) => descriptors.length > 0);
    }, [search, loaded, filter]);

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
            {grouped.map(([group, descriptors]) => (<React.Fragment key={group}>
                <ListSubheader>{capitalizeFirstLetter(group)}</ListSubheader>
                {descriptors.map((descriptor) => (
                    <ListItemButton
                        key={descriptor.id}
                        onClick={() => select(descriptor)}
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
                                    <Typography color="inherit">{descriptor.label}</Typography>
                                    {descriptor.description}
                                </React.Fragment>
                            }
                        >
                            <Box sx={{ width: '100%' }}>
                                <WorkflowNodePreview descriptor={descriptor} small />
                            </Box>
                        </Tooltip>
                    </ListItemButton>
                ))}
            </React.Fragment>))}
        </List>
    </Card>;
}
