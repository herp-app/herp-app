import type { IField, IFieldTypeInformation, IListResponse } from 'herp-types';
import { Box, InputAdornment, Tab, Tabs, TextField, Typography } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import { useEffect, useMemo, useState } from 'react';
import useConfiguration from '../../../../../utils/useConfiguration';
import { useElementPlacer } from '../layout/ElementPlacer';
import { useLayoutDesignerState } from '../../layouts/LayoutDesignerContext';
import { matchesSearch, sortByLabel } from './paletteHelpers';
import { EmbeddedDraggable, FieldDraggable, LayoutElementDraggable, NewFieldDraggable } from './FieldDraggables';
import { placedReferenceHid, type EmbeddedLayout, type PlacedField } from '../layout/placedField';

/** Left-sidebar palette: search + Existing/New tabs over draggable cards.
 *
 *  `mode`:
 *    - `'input'`  (default) — Existing + New tabs; lets users add fresh
 *      fields to a form via the type palette.
 *    - `'display'` — Existing only; the DisplayDesigner never creates new
 *      fields, it only places fields that already exist on the entity (or
 *      sub-fields of a document). Tabs are hidden, layout collapses to a
 *      single list.
 */
export function FieldsPalette({
    fields, bundle, embeddedItems, mode = 'input',
}: {
    fields: IField[];
    bundle: string;
    embeddedItems: EmbeddedLayout[];
    mode?: 'input' | 'display';
}) {
    // Default to "Existing" — `useState` initial only fires on first mount,
    // so the auto-pick rule lives in the effect below to also kick in when
    // the host re-mounts the palette (outer tab switch) or when fields list
    // transitions to empty mid-session.
    const [tab, setTab] = useState<0 | 1>(0);
    const [search, setSearch] = useState('');

    // Auto-pick "New" whenever there's nothing actionable on "Existing"
    // (no entity fields, no embedded layouts). Lets the user land on
    // something useful instead of an empty list.
    const isEmptyExisting = fields.length === 0 && embeddedItems.length === 0;
    useEffect(() => {
        if (mode === 'display') return; // no New tab to auto-pick
        if (isEmptyExisting) setTab(1);
    }, [isEmptyExisting, mode]);

    const showNewTab = mode !== 'display';

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
            <Box sx={{ p: 1, pb: 0, flexShrink: 0, bgcolor: 'background.paper' }}>
                {showNewTab && (
                    <Tabs
                        value={tab}
                        onChange={(_, v) => setTab(v as 0 | 1)}
                        variant="fullWidth"
                        sx={{ minHeight: 32, mb: 1, '& .MuiTab-root': { minHeight: 32, py: 0.5, fontSize: '0.75rem' } }}
                    >
                        <Tab label="Existing" value={0} />
                        <Tab label="New" value={1} />
                    </Tabs>
                )}
                <TextField
                    size="small"
                    placeholder="Search fields…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    fullWidth
                    InputProps={{
                        startAdornment: (
                            <InputAdornment position="start">
                                <SearchIcon sx={{ fontSize: 16, color: 'text.disabled' }} />
                            </InputAdornment>
                        ),
                        sx: { fontSize: '0.8rem', py: 0 },
                    }}
                    sx={{ mb: 1 }}
                />
            </Box>
            <Box sx={{ flexGrow: 1, overflow: 'auto', minHeight: 0, p: 1, pt: 0 }}>
                {(!showNewTab || tab === 0)
                    ? <ExistingFieldsList fields={fields} bundle={bundle} embeddedItems={embeddedItems} search={search} />
                    : <NewFieldsList search={search} />}
            </Box>
        </Box>
    );
}

/** "Existing" tab: entity fields (always), bundle fields (advanced mode),
 *  embedded layouts. Already-placed items are filtered out for clarity. */
function ExistingFieldsList({
    fields, bundle, embeddedItems, search,
}: {
    fields: IField[];
    bundle: string;
    embeddedItems: EmbeddedLayout[];
    search: string;
}) {
    const placer = useElementPlacer<PlacedField>();
    const { advancedMode } = useLayoutDesignerState();
    // Set of all placement reference-hids (field / embeddedLayout / display /
    // view) — used to grey out palette cards that already live on the canvas.
    // `text` placements have no reference and don't appear in the set.
    const placedHids = useMemo(() => {
        const out = new Set<string>();
        for (const e of placer.state.elements) {
            const h = placedReferenceHid(e);
            if (h) out.add(h);
        }
        return out;
    }, [placer.state.elements]);

    // Top-level entity fields, excluding any already placed in the layout.
    // Sub-fields (document/block subfields, multiple items) are handled by
    // the widget designer later — not surfaced here.
    const entityVisible = useMemo(
        () => sortByLabel(
            fields
                .filter((f) => !placedHids.has(String(f._hid)))
                .filter((f) => matchesSearch(f.label, search)),
        ),
        [fields, search, placedHids],
    );

    // Other fields in the same bundle, not yet on the entity — only fetched
    // and shown in advanced mode.
    const bundleFilter = useMemo(
        () => JSON.stringify({ fields: { bundle: { $eq: bundle } } }),
        [bundle],
    );
    const bundleQuery = useConfiguration<IListResponse<IField>>(
        advancedMode && bundle ? `/fields?filter=${encodeURIComponent(bundleFilter)}` : undefined,
    );
    const entityNames = useMemo(() => new Set(fields.map((f) => f.name)), [fields]);
    const bundleVisible = useMemo(() => {
        const list = (bundleQuery.data?.data ?? [])
            .filter((f) => !entityNames.has(f.name))
            .filter((f) => !placedHids.has(String(f._hid)))
            .filter((f) => matchesSearch(f.label, search));
        return sortByLabel(list);
    }, [bundleQuery.data, entityNames, placedHids, search]);

    // Embedded layouts available for placement; hide ones already placed.
    const embeddedVisible = useMemo(() => {
        return embeddedItems
            .filter((e) => !placedHids.has(String(e._hid)))
            .filter((e) => matchesSearch(e.label, search))
            .sort((a, b) => (a.label ?? '').localeCompare(b.label ?? ''));
    }, [embeddedItems, placedHids, search]);

    return (
        <Box>
            <Typography variant="overline" sx={{ px: 0.5, display: 'block' }}>
                Entity Fields
            </Typography>
            {entityVisible.length === 0 && (
                <Box sx={{ p: 1, color: 'text.secondary', fontSize: '0.8rem' }}>
                    {search ? 'No matching fields.' : 'Entity has no fields yet.'}
                </Box>
            )}
            {entityVisible.map((field) => {
                const fHid = String(field._hid);
                return <FieldDraggable key={fHid} field={field} />;
            })}

            {advancedMode && (
                <>
                    <Typography variant="overline" sx={{ px: 0.5, pt: 1.5, display: 'block' }}>
                        Fields in Bundle
                    </Typography>
                    {bundleVisible.length === 0 && (
                        <Box sx={{ p: 1, color: 'text.secondary', fontSize: '0.8rem' }}>
                            {search ? 'No matching fields.' : 'No additional fields available.'}
                        </Box>
                    )}
                    {bundleVisible.map((field) => {
                        const fHid = String(field._hid);
                        return <FieldDraggable key={fHid} field={field} />;
                    })}
                </>
            )}

            {embeddedVisible.length > 0 && (
                <>
                    <Typography variant="overline" sx={{ px: 0.5, pt: 1.5, display: 'block' }}>
                        Embedded
                    </Typography>
                    {embeddedVisible.map((item) => (
                        <EmbeddedDraggable key={String(item._hid)} item={item} />
                    ))}
                </>
            )}

            {/* Standalone layout elements — text / display / view. These are
                always available (independent of entity / bundle context) and
                placed by `kind` rather than by a hid reference. See
                notes/STANDALONE_LAYOUT_ELEMENTS.md. */}
            <Typography variant="overline" sx={{ px: 0.5, pt: 1.5, display: 'block' }}>
                Layout Elements
            </Typography>
            <LayoutElementDraggable kind="text" />
            <LayoutElementDraggable kind="display" />
            <LayoutElementDraggable kind="view" />
        </Box>
    );
}

/** "New" tab: field-type cards. Drop creates a fresh IField via getFieldDataEmpty. */
function NewFieldsList({ search }: { search: string }) {
    const fieldTypesQuery = useConfiguration<IFieldTypeInformation[]>('/fields/types');
    const fieldTypes = fieldTypesQuery.data ?? [];
    const visible = fieldTypes
        .filter((ft) => matchesSearch(ft.label, search))
        .sort((a, b) => (a.label ?? '').localeCompare(b.label ?? ''));

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
            {visible.length === 0 && (
                <Box sx={{ p: 1, color: 'text.secondary', fontSize: '0.8rem' }}>
                    {search ? 'No matching field types.' : 'No field types available.'}
                </Box>
            )}
            {visible.map((ft) => (
                <NewFieldDraggable key={ft.fieldType} fieldTypeInfo={ft} />
            ))}
        </Box>
    );
}
