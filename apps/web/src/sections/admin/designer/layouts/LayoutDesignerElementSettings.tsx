import type { IEntity, ILayoutRegion, IVisibilityGroup, LayoutGapSize, LayoutLayoutMode, LayoutGridSpan, LayoutAlign, ISchema, IValues } from 'herp-types';
import { Box, Button, Chip, IconButton, MenuItem, Select, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { useMemo, useRef } from 'react';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import T from '../../../../components/translation/Translation';
import Form from '../../../../components/forms/Form';
import type { FormActionRef } from '../../../../components/forms/FormAction';
import useConfiguration from '../../../../utils/useConfiguration';
import { isHidOrTempId } from '../../../../utils/helper';
import useBundleDirectory from '../../../../utils/useBundleDirectory';
import { entityContentTypeOf } from '../../../../utils/bundleDirectory';
import { useElementPlacerStateOptional } from '../_shared/layout/ElementPlacer';
import { useLayoutEntity } from '../_shared/layout/LayoutEntityContext';
import { DefaultFilterSetting } from '../_shared/DefaultFilterSetting';
import {
    useLayoutDesignerState,
    useLayoutDesignerDispatch,
    getElementKey,
    getElementData,
    ELEMENT_TYPE_LABELS,
    type ElementPath,
    type LayoutElementType,
    nextId,
} from './LayoutDesignerContext';
import _ from 'lodash';

/**
 * @file Settings sidebar of the layout designer: the settings of the selected region, slot, heading,
 * tabs, fieldset or wrapper, and a node's visibility condition. The condition uses the host
 * entity's content type with the bundle name.
 */

const GAP_OPTIONS: LayoutGapSize[] = ['none', 'xs', 'sm', 'md', 'lg', 'xl'];
const LAYOUT_OPTIONS: LayoutLayoutMode[] = ['stack', 'grid'];
const ALIGN_OPTIONS: LayoutAlign[] = ['left', 'center', 'right'];

// ── Region Settings ───────────────────────────────────────────────────

function RegionSettings({ region, path }: { region: ILayoutRegion; path: ElementPath }) {
    const dispatch = useLayoutDesignerDispatch();

    const updateRegion = (partial: Partial<ILayoutRegion>) => {
        dispatch({ type: 'REGION_UPDATE', path, region: partial });
    };

    const addColumn = () => {
        const columns = [...(region.columns ?? [])];
        const totalSpan = columns.reduce((s, c) => s + c.span, 0);
        const remaining = 12 - totalSpan;

        if (remaining >= 1) {
            columns.push({ span: Math.min(remaining, 6) as LayoutGridSpan });
        } else {
            const last = columns[columns.length - 1];
            if (last && last.span >= 2) {
                const half = Math.floor(last.span / 2) as LayoutGridSpan;
                columns[columns.length - 1] = { span: half };
                columns.push({ span: (last.span - half) as LayoutGridSpan });
            } else {
                columns.push({ span: 1 as LayoutGridSpan });
            }
        }
        updateRegion({ columns });
    };

    const removeColumn = (idx: number) => {
        const columns = [...(region.columns ?? [])];
        if (columns.length <= 1) return;
        const removed = columns[idx].span;
        columns.splice(idx, 1);
        // Give removed span to neighbor
        const neighbor = Math.min(idx, columns.length - 1);
        columns[neighbor] = { span: Math.min(12, columns[neighbor].span + removed) as LayoutGridSpan };
        updateRegion({ columns });
    };

    const totalSpan = (region.columns ?? []).reduce((s, c) => s + c.span, 0);

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            <TextField
                label="ID"
                size="small"
                value={region.id}
                onChange={(e) => updateRegion({ id: e.target.value })}
                fullWidth
            />
            <Box>
                <Typography variant="caption" sx={{ mb: 0.5, display: 'block' }}>Layout</Typography>
                <ToggleButtonGroup
                    size="small"
                    exclusive
                    value={region.layout}
                    onChange={(_, v) => v && updateRegion({ layout: v })}
                >
                    {LAYOUT_OPTIONS.map(l => (
                        <ToggleButton key={l} value={l}>{l}</ToggleButton>
                    ))}
                </ToggleButtonGroup>
            </Box>
            <Box>
                <Typography variant="caption" sx={{ mb: 0.5, display: 'block' }}>Gap</Typography>
                <ToggleButtonGroup
                    size="small"
                    exclusive
                    value={region.gap ?? 'md'}
                    onChange={(_, v) => v && updateRegion({ gap: v })}
                >
                    {GAP_OPTIONS.map(g => (
                        <ToggleButton key={g} value={g}>{g}</ToggleButton>
                    ))}
                </ToggleButtonGroup>
            </Box>
            {region.layout === 'grid' && (
                <Box>
                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}>
                        <Typography variant="caption">
                            Columns ({(region.columns ?? []).map(c => c.span).join('-')})
                            {totalSpan !== 12 && (
                                <Typography component="span" variant="caption" sx={{ color: 'warning.main', ml: 0.5 }}>
                                    = {totalSpan}/12
                                </Typography>
                            )}
                        </Typography>
                        <Box>
                            <IconButton size="small" onClick={addColumn}><AddIcon fontSize="small" /></IconButton>
                        </Box>
                    </Box>
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, mt: 0.5 }}>
                        {(region.columns ?? []).map((col, idx) => (
                            <Box key={idx} sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                                <TextField
                                    size="small"
                                    type="number"
                                    value={col.span}
                                    onChange={(e) => {
                                        const val = Math.max(1, Math.min(12, Number(e.target.value) || 1)) as LayoutGridSpan;
                                        const columns = [...(region.columns ?? [])];
                                        columns[idx] = { span: val };
                                        updateRegion({ columns });
                                    }}
                                    inputProps={{ min: 1, max: 12, style: { textAlign: 'center' } }}
                                    sx={{ width: 64 }}
                                />
                                {(region.columns ?? []).length > 1 && (
                                    <IconButton size="small" onClick={() => removeColumn(idx)}>
                                        <DeleteOutlineIcon fontSize="small" />
                                    </IconButton>
                                )}
                            </Box>
                        ))}
                    </Box>
                </Box>
            )}
        </Box>
    );
}

// ── Slot Settings ─────────────────────────────────────────────────────

function SlotSettings({ data, path }: { data: any; path: ElementPath }) {
    const dispatch = useLayoutDesignerDispatch();
    const key: LayoutElementType = 'slot';

    const update = (partial: any) => {
        dispatch({
            type: 'ELEMENT_UPDATE',
            path,
            element: { [key]: { ...data, ...partial } } as any,
        });
    };

    const addColumn = () => {
        const columns = [...(data.columns ?? [])];
        const totalSpan = columns.reduce((s: number, c: any) => s + c.span, 0);
        const remaining = 12 - totalSpan;

        if (remaining >= 1) {
            columns.push({ span: Math.min(remaining, 6) as LayoutGridSpan });
        } else {
            const last = columns[columns.length - 1];
            if (last && last.span >= 2) {
                const half = Math.floor(last.span / 2) as LayoutGridSpan;
                columns[columns.length - 1] = { span: half };
                columns.push({ span: (last.span - half) as LayoutGridSpan });
            } else {
                columns.push({ span: 1 as LayoutGridSpan });
            }
        }
        update({ columns });
    };

    const removeColumn = (idx: number) => {
        const columns = [...(data.columns ?? [])];
        if (columns.length <= 1) return;
        const removed = columns[idx].span;
        columns.splice(idx, 1);
        const neighbor = Math.min(idx, columns.length - 1);
        columns[neighbor] = { span: Math.min(12, columns[neighbor].span + removed) as LayoutGridSpan };
        update({ columns });
    };

    const totalSpan = (data.columns ?? []).reduce((s: number, c: any) => s + c.span, 0);

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            <TextField
                label="Slot ID"
                size="small"
                value={data.id}
                onChange={(e) => update({ id: e.target.value })}
                fullWidth
            />
            <Box>
                <Typography variant="caption" sx={{ mb: 0.5, display: 'block' }}>Layout</Typography>
                <ToggleButtonGroup
                    size="small"
                    exclusive
                    value={data.layout ?? 'stack'}
                    onChange={(_, v) => {
                        if (!v) return;
                        const partial: any = { layout: v };
                        if (v === 'grid' && !data.columns) {
                            partial.columns = [{ span: 6 }, { span: 6 }];
                        }
                        update(partial);
                    }}
                >
                    {LAYOUT_OPTIONS.map(l => (
                        <ToggleButton key={l} value={l}>{l}</ToggleButton>
                    ))}
                </ToggleButtonGroup>
            </Box>
            <Box>
                <Typography variant="caption" sx={{ mb: 0.5, display: 'block' }}>Gap</Typography>
                <ToggleButtonGroup
                    size="small"
                    exclusive
                    value={data.gap ?? 'md'}
                    onChange={(_, v) => v && update({ gap: v })}
                >
                    {GAP_OPTIONS.map(g => (
                        <ToggleButton key={g} value={g}>{g}</ToggleButton>
                    ))}
                </ToggleButtonGroup>
            </Box>
            <Box>
                <Typography variant="caption" sx={{ mb: 0.5, display: 'block' }}>Align</Typography>
                <ToggleButtonGroup
                    size="small"
                    exclusive
                    value={data.align ?? 'left'}
                    onChange={(_, v) => v && update({ align: v })}
                >
                    {ALIGN_OPTIONS.map(a => (
                        <ToggleButton key={a} value={a}>{a}</ToggleButton>
                    ))}
                </ToggleButtonGroup>
            </Box>
            {data.layout === 'grid' && (
                <Box>
                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}>
                        <Typography variant="caption">
                            Columns ({(data.columns ?? []).map((c: any) => c.span).join('-')})
                            {totalSpan !== 12 && (
                                <Typography component="span" variant="caption" sx={{ color: 'warning.main', ml: 0.5 }}>
                                    = {totalSpan}/12
                                </Typography>
                            )}
                        </Typography>
                        <Box>
                            <IconButton size="small" onClick={addColumn}><AddIcon fontSize="small" /></IconButton>
                        </Box>
                    </Box>
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, mt: 0.5 }}>
                        {(data.columns ?? []).map((col: any, idx: number) => (
                            <Box key={idx} sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                                <TextField
                                    size="small"
                                    type="number"
                                    value={col.span}
                                    onChange={(e) => {
                                        const val = Math.max(1, Math.min(12, Number(e.target.value) || 1)) as LayoutGridSpan;
                                        const columns = [...(data.columns ?? [])];
                                        columns[idx] = { span: val };
                                        update({ columns });
                                    }}
                                    inputProps={{ min: 1, max: 12, style: { textAlign: 'center' } }}
                                    sx={{ width: 64 }}
                                />
                                {(data.columns ?? []).length > 1 && (
                                    <IconButton size="small" onClick={() => removeColumn(idx)}>
                                        <DeleteOutlineIcon fontSize="small" />
                                    </IconButton>
                                )}
                            </Box>
                        ))}
                    </Box>
                </Box>
            )}
        </Box>
    );
}

// ── Heading Settings ──────────────────────────────────────────────────

function HeadingSettings({ data, path }: { data: any; path: ElementPath }) {
    const dispatch = useLayoutDesignerDispatch();
    const key: LayoutElementType = 'heading';

    const update = (partial: any) => {
        dispatch({
            type: 'ELEMENT_UPDATE',
            path,
            element: { [key]: { ...data, props: { ...data.props, ...partial } } } as any,
        });
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            <TextField
                label="Text"
                size="small"
                value={data.props.text}
                onChange={(e) => update({ text: e.target.value })}
                fullWidth
            />
            <Select
                size="small"
                value={data.props.level}
                onChange={(e) => update({ level: Number(e.target.value) })}
            >
                {[1, 2, 3, 4, 5, 6].map(l => (
                    <MenuItem key={l} value={l}>H{l}</MenuItem>
                ))}
            </Select>
        </Box>
    );
}

// ── Tabs Settings ─────────────────────────────────────────────────────

function TabsSettings({ data, path }: { data: any; path: ElementPath }) {
    const dispatch = useLayoutDesignerDispatch();
    const key: LayoutElementType = 'tabs';

    const addTab = () => {
        const newTab = {
            id: nextId('tab'),
            label: `Tab ${data.props.tabs.length + 1}`,
            region: { id: nextId('region'), layout: 'stack' as const, gap: 'sm' as const, elements: [] },
        };
        dispatch({
            type: 'ELEMENT_UPDATE',
            path,
            element: { [key]: { ...data, props: { ...data.props, tabs: [...data.props.tabs, newTab] } } } as any,
        });
    };

    const removeTab = (idx: number) => {
        const tabs = data.props.tabs.filter((_: any, i: number) => i !== idx);
        dispatch({
            type: 'ELEMENT_UPDATE',
            path,
            element: { [key]: { ...data, props: { ...data.props, tabs } } } as any,
        });
    };

    const updateTabLabel = (idx: number, label: string) => {
        const tabs = [...data.props.tabs];
        tabs[idx] = { ...tabs[idx], label };
        dispatch({
            type: 'ELEMENT_UPDATE',
            path,
            element: { [key]: { ...data, props: { ...data.props, tabs } } } as any,
        });
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Typography variant="caption"><T>Tabs</T></Typography>
            {data.props.tabs.map((tab: any, idx: number) => (
                <Box key={tab.id} sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                    <TextField
                        size="small"
                        value={tab.label}
                        onChange={(e) => updateTabLabel(idx, e.target.value)}
                        sx={{ flexGrow: 1 }}
                    />
                    <IconButton size="small" onClick={() => removeTab(idx)}>
                        <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                </Box>
            ))}
            <Button size="small" startIcon={<AddIcon />} onClick={addTab}>
                <T>Add Tab</T>
            </Button>
        </Box>
    );
}

// ── Fieldset Settings (also absorbs the former Collapse element) ──────

/**
 * Schema-driven: the fieldset element's props schema is pulled from the backend
 * (`/layouts/element-schemas`) and rendered by `<Form>`, which builds itself —
 * including the real icon picker via the icon fields' populated
 * `defaultInputWidget`. No hand-built controls. The nested `region` is not part
 * of the settings schema, so it is preserved untouched on each change.
 */
function FieldsetSettings({ data, path }: { data: any; path: ElementPath }) {
    const dispatch = useLayoutDesignerDispatch();
    const actionRef = useRef<FormActionRef>(null);
    const { data: elementSchemas } = useConfiguration<{ fieldset: ISchema }>('/layouts/element-schemas');

    const initialValues = useMemo<IValues>(() => ({
        _hid: '__FieldsetSettings__' as unknown as IValues['_hid'],
        label: data.props.label ?? '',
        variant: data.props.variant ?? 'section',
        labelVariant: data.props.labelVariant ?? 'h5',
        collapsible: data.props.collapsible ?? true,
        defaultOpen: data.props.defaultOpen ?? true,
        iconExpanded: data.props.iconExpanded ?? '',
        iconCollapsed: data.props.iconCollapsed ?? '',
        hideToggleIcon: data.props.hideToggleIcon ?? false,
    } as unknown as IValues), [data.props]);

    if (!elementSchemas?.fieldset) return null;

    return (
        <Box sx={{ p: 0.5 }}>
            <Form
                hid={'fieldsetSettings'}
                name="fieldsetSettings"
                schema={elementSchemas.fieldset}
                values={initialValues}
                actionRef={actionRef}
                // Editor-internal — don't publish these into the data-context chain.
                publishContext={false}
                onChange={(next) => {
                    const { _hid, ...rest } = next as IValues;
                    dispatch({
                        type: 'ELEMENT_UPDATE',
                        path,
                        // `rest` is exactly the fieldset props (minus region); region
                        // is kept via the `...data.props` spread.
                        element: { fieldset: { ...data, props: { ...data.props, ...rest } } } as any,
                    });
                }}
            />
        </Box>
    );
}

// ── Wrapper Settings (schema-driven, like the fieldset) ───────────────

function WrapperSettings({ data, path }: { data: any; path: ElementPath }) {
    const dispatch = useLayoutDesignerDispatch();
    const actionRef = useRef<FormActionRef>(null);
    const { data: elementSchemas } = useConfiguration<{ wrapper: ISchema }>('/layouts/element-schemas');

    const initialValues = useMemo<IValues>(() => ({
        _hid: '__WrapperSettings__' as unknown as IValues['_hid'],
        variant: data.props.variant ?? 'card',
    } as unknown as IValues), [data.props]);

    if (!elementSchemas?.wrapper) return null;

    return (
        <Box sx={{ p: 0.5 }}>
            <Form
                hid={'wrapperSettings'}
                name="wrapperSettings"
                schema={elementSchemas.wrapper}
                values={initialValues}
                actionRef={actionRef}
                publishContext={false}
                onChange={(next) => {
                    const { _hid, ...rest } = next as IValues;
                    dispatch({
                        type: 'ELEMENT_UPDATE',
                        path,
                        // region stays out of the settings schema → preserved via spread.
                        element: { wrapper: { ...data, props: { ...data.props, ...rest } } } as any,
                    });
                }}
            />
        </Box>
    );
}

// ── Node visibility (structural conditional visibility) ───────────────

/**
 * "Visibility" editor for a structural node (slot / region / fieldset / tabs /
 * …). Stores the condition as a single-member visibility group on the layout
 * config (`group.members = [nodeId]`) — never in the reusable layout tree.
 * Only renders inside a placement context (a mounted `<ElementPlacer>`, i.e.
 * the form / display / dashboard designers — not the standalone layout
 * designer) and when a host content type is available for the filter builder.
 */
function NodeVisibilitySection({ nodeId }: { nodeId: string | undefined }) {
    const placer = useElementPlacerStateOptional();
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

    if (!placer || !contentType || !nodeId) return null;

    const groupName = `node:${nodeId}`;
    const groups = placer.state.visibilityGroups ?? [];
    const current = groups.find((g) => g.name === groupName);

    const onChange = (filterJson: string) => {
        const others = groups.filter((g) => g.name !== groupName);
        const next: IVisibilityGroup[] = filterJson
            ? [...others, { name: groupName, filter: filterJson, members: [nodeId] }]
            : others;
        placer.dispatch({ type: 'SET_VISIBILITY_GROUPS', visibilityGroups: next });
    };

    return (
        <Box sx={{ borderTop: 1, borderColor: 'divider', pt: 1, mt: 1 }}>
            <Typography variant="subtitle2" sx={{ px: 0.5 }}><T>Visibility</T></Typography>
            <Typography variant="caption" color="text.secondary" sx={{ px: 0.5, pb: 0.5, display: 'block' }}>
                <T>Show this element only when the condition matches. Leave empty to always show.</T>
            </Typography>
            <DefaultFilterSetting contentType={contentType} value={current?.filter ?? ''} onChange={onChange} contextFields />
        </Box>
    );
}

// ── Main Element Settings ─────────────────────────────────────────────

export default function LayoutDesignerElementSettings() {
    const { selectedPath, root } = useLayoutDesignerState();
    const dispatch = useLayoutDesignerDispatch();

    if (!selectedPath) return null;

    // Check if root region is selected
    if (selectedPath.length === 1 && selectedPath[0] === 'root') {
        return (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                <Chip label="Root Region" size="small" color="primary" />
                <RegionSettings region={root} path={['root']} />
            </Box>
        );
    }

    // Get the element at the selected path
    const element = _.get({ root }, selectedPath);
    if (!element) return null;

    // Check if this is a region path (ends with a region key)
    const lastKey = selectedPath[selectedPath.length - 1];
    if (typeof lastKey === 'string' && lastKey !== 'root' && element.id && element.layout && element.elements) {
        // It's a region
        return (
            <Box key={selectedPath.join('.')} sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                <Chip label={`Region: ${element.id}`} size="small" color="secondary" />
                <RegionSettings region={element} path={selectedPath} />
                <NodeVisibilitySection nodeId={element.id} />
            </Box>
        );
    }

    // It's an element (has a block key)
    const elementKey = getElementKey(element);
    const elementData = getElementData(element);

    if (!elementKey || !elementData) return null;

    // Key by the selected path so switching between two same-type siblings
    // (slot-1 → slot-2, etc.) remounts the settings subtree — the inner <Form>s
    // are schema-initial-only and won't otherwise re-seed from the new element.
    return (
        <Box key={selectedPath.join('.')} sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Chip label={ELEMENT_TYPE_LABELS[elementKey]} size="small" color="primary" />

            {elementKey === 'slot' && <SlotSettings data={elementData} path={selectedPath} />}
            {elementKey === 'heading' && <HeadingSettings data={elementData} path={selectedPath} />}
            {elementKey === 'tabs' && <TabsSettings data={elementData} path={selectedPath} />}
            {elementKey === 'fieldset' && <FieldsetSettings data={elementData} path={selectedPath} />}
            {elementKey === 'wrapper' && <WrapperSettings data={elementData} path={selectedPath} />}

            {/* Region settings for container elements */}
            {elementKey === 'region' && (
                <RegionSettings region={elementData} path={[...selectedPath, elementKey]} />
            )}

            <NodeVisibilitySection nodeId={elementData.id} />

            <Button
                size="small"
                color="error"
                startIcon={<DeleteOutlineIcon />}
                onClick={() => dispatch({ type: 'ELEMENT_REMOVE', path: selectedPath })}
                sx={{ mt: 1 }}
            >
                <T>Remove Element</T>
            </Button>
        </Box>
    );
}
