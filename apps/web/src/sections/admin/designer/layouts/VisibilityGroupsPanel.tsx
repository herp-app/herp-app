import type { IEntity, ILayoutRegion, IVisibilityGroup } from 'herp-types';
import { useMemo, useState } from 'react';
import { Box, Button, Checkbox, Collapse, FormControlLabel, IconButton, TextField, Tooltip, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import T from '../../../../components/translation/Translation';
import useConfiguration from '../../../../utils/useConfiguration';
import { isHidOrTempId } from '../../../../utils/helper';
import useBundleDirectory from '../../../../utils/useBundleDirectory';
import { entityContentTypeOf } from '../../../../utils/bundleDirectory';
import { useElementPlacerStateOptional } from '../_shared/layout/ElementPlacer';
import { useLayoutEntity } from '../_shared/layout/LayoutEntityContext';
import { DefaultFilterSetting } from '../_shared/DefaultFilterSetting';
import { useLayoutDesignerState, getElementKey, getElementData, ELEMENT_TYPE_LABELS } from './LayoutDesignerContext';

/**
 * @file Designer panel for visibility groups: named groups of layout nodes that share one
 * visibility filter, stored on the layout config's `visibilityGroups`. The filter uses the host
 * entity's content type with the bundle name.
 */

/** Per-node auto-groups (`node:<id>`) are managed by the node Visibility section;
 *  the panel only deals with user-named, multi-member groups. */
const isAutoGroup = (name: string) => name.startsWith('node:');

function childRegions(key: string, data: any): ILayoutRegion[] {
    if (key === 'region') return [data];
    if (key === 'tabs') return (data?.props?.tabs ?? []).map((t: any) => t.region).filter(Boolean);
    if (key === 'fieldset' || key === 'wrapper' || key === 'collapse' || key === 'fixToTop') {
        return data?.props?.region ? [data.props.region] : [];
    }
    return [];
}

/** Flatten the layout structure into selectable nodes (stable id + a label). */
function collectNodes(region: ILayoutRegion | undefined, acc: Array<{ id: string; label: string }> = []) {
    for (const el of region?.elements ?? []) {
        const key = getElementKey(el);
        const data = getElementData(el);
        if (key && data?.id) acc.push({ id: data.id, label: `${ELEMENT_TYPE_LABELS[key] ?? key} · ${data.id}` });
        if (key) for (const cr of childRegions(key, data)) collectNodes(cr, acc);
    }
    return acc;
}

/**
 * Manage multi-member visibility groups (consumer-side). A named group carries
 * one filter and the node ids it gates — define the filter once, share it
 * across many nodes (DRY). Lives on the layout config's `visibilityGroups`;
 * nothing is written into the reusable layout tree. Renders only inside a
 * placement context (form / display / dashboard designer).
 */
export function VisibilityGroupsPanel() {
    const placer = useElementPlacerStateOptional();
    const { root } = useLayoutDesignerState();
    const { entityHid, contentType: fixedContentType } = useLayoutEntity();
    const { data: entity } = useConfiguration<IEntity>(
        !fixedContentType && entityHid && isHidOrTempId(entityHid) ? `/entities/${entityHid}` : undefined,
    );
    // The entity keeps its bundle as a hid. The type needs the bundle name, so there is no
    // type while the bundle list loads or when the list does not know the bundle.
    const { strictNameOf } = useBundleDirectory();
    const contentType = useMemo<string | undefined>(
        () => fixedContentType || entityContentTypeOf(entity, strictNameOf),
        [fixedContentType, entity, strictNameOf],
    );

    const nodes = useMemo(() => collectNodes(root), [root]);
    const [expanded, setExpanded] = useState<string | null>(null);

    if (!placer) return null;

    const allGroups = placer.state.visibilityGroups ?? [];
    const autoGroups = allGroups.filter((g) => isAutoGroup(g.name));
    const namedGroups = allGroups.filter((g) => !isAutoGroup(g.name));

    // Always preserve the per-node auto-groups when writing named ones back.
    const commit = (named: IVisibilityGroup[]) =>
        placer.dispatch({ type: 'SET_VISIBILITY_GROUPS', visibilityGroups: [...autoGroups, ...named] });

    const addGroup = () => {
        const taken = new Set(namedGroups.map((g) => g.name));
        let n = 1;
        while (taken.has(`group${n}`)) n++;
        const name = `group${n}`;
        commit([...namedGroups, { name, filter: '', members: [] }]);
        setExpanded(name);
    };
    const patchGroup = (name: string, patch: Partial<IVisibilityGroup>) =>
        commit(namedGroups.map((g) => (g.name === name ? { ...g, ...patch } : g)));
    const renameGroup = (name: string, newName: string) => {
        const trimmed = newName.trim();
        if (!trimmed || trimmed === name || namedGroups.some((g) => g.name === trimmed)) return;
        commit(namedGroups.map((g) => (g.name === name ? { ...g, name: trimmed } : g)));
        setExpanded(trimmed);
    };
    const deleteGroup = (name: string) => commit(namedGroups.filter((g) => g.name !== name));
    const toggleMember = (group: IVisibilityGroup, nodeId: string) => {
        const members = group.members ?? [];
        patchGroup(group.name, {
            members: members.includes(nodeId) ? members.filter((m) => m !== nodeId) : [...members, nodeId],
        });
    };

    return (
        <Box sx={{ mt: 2 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', mb: 0.5 }}>
                <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase', flexGrow: 1 }}>
                    <T>Visibility groups</T>
                </Typography>
                <Tooltip title={<T>Add group</T>}>
                    <IconButton size="small" onClick={addGroup}><AddIcon fontSize="small" /></IconButton>
                </Tooltip>
            </Box>

            {namedGroups.length === 0 && (
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', px: 0.5 }}>
                    <T>Share one condition across several nodes. Add a group, give it a filter, then tick the nodes it gates.</T>
                </Typography>
            )}

            {namedGroups.map((group) => {
                const open = expanded === group.name;
                const memberCount = group.members?.length ?? 0;
                return (
                    <Box key={group.name} sx={{ border: 1, borderColor: 'divider', borderRadius: 1, mb: 0.5 }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', p: 0.5 }}>
                            <IconButton size="small" onClick={() => setExpanded(open ? null : group.name)}>
                                {open ? <ExpandMoreIcon fontSize="small" /> : <ChevronRightIcon fontSize="small" />}
                            </IconButton>
                            <Typography variant="body2" sx={{ flexGrow: 1 }}>{group.name}</Typography>
                            <Typography variant="caption" color="text.secondary" sx={{ mr: 0.5 }}>{memberCount}</Typography>
                            <Tooltip title={<T>Delete</T>}>
                                <IconButton size="small" color="error" onClick={() => deleteGroup(group.name)}>
                                    <DeleteOutlineIcon fontSize="small" />
                                </IconButton>
                            </Tooltip>
                        </Box>
                        <Collapse in={open} unmountOnExit>
                            <Box sx={{ p: 1, pt: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
                                <TextField
                                    size="small"
                                    label={<T>Name</T>}
                                    defaultValue={group.name}
                                    onBlur={(e) => renameGroup(group.name, e.target.value)}
                                />
                                {contentType && (
                                    <DefaultFilterSetting
                                        contentType={contentType}
                                        value={group.filter ?? ''}
                                        onChange={(filter) => patchGroup(group.name, { filter })}
                                        contextFields
                                    />
                                )}
                                <Box>
                                    <Typography variant="caption" color="text.secondary"><T>Applies to</T></Typography>
                                    <Box sx={{ display: 'flex', flexDirection: 'column', maxHeight: 200, overflow: 'auto' }}>
                                        {nodes.map((node) => (
                                            <FormControlLabel
                                                key={node.id}
                                                control={
                                                    <Checkbox
                                                        size="small"
                                                        checked={group.members?.includes(node.id) ?? false}
                                                        onChange={() => toggleMember(group, node.id)}
                                                    />
                                                }
                                                label={<Typography variant="caption">{node.label}</Typography>}
                                            />
                                        ))}
                                        {nodes.length === 0 && (
                                            <Typography variant="caption" color="text.secondary"><T>No nodes yet.</T></Typography>
                                        )}
                                    </Box>
                                </Box>
                            </Box>
                        </Collapse>
                    </Box>
                );
            })}
        </Box>
    );
}
