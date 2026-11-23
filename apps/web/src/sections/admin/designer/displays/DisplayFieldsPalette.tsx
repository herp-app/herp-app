import type { IField } from 'herp-types';
import { Text } from "herp-ui";
import { Box, InputAdornment, TextField } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import { useMemo, useState } from 'react';
import { useElementPlacer } from '../_shared/layout/ElementPlacer';
import { FieldDraggable } from '../_shared/field/FieldDraggables';
import { StandaloneElementPalette } from '../_shared/layout/standaloneElements';
import { matchesSearch, sortByLabel } from '../_shared/field/paletteHelpers';
import { placedReferenceHid, type PlacedField } from '../_shared/layout/placedField';
import u from "../../../../ui/layout/utils.module.css";

/** Left-sidebar palette for the DisplayDesigner. Only existing entity fields —
 *  displays don't create new fields. Filters out fields already placed in the
 *  layout (a field can only appear once per display). */
export function DisplayFieldsPalette({ fields }: { fields: IField[] }) {
    const [search, setSearch] = useState('');
    const placer = useElementPlacer<PlacedField>();
    const placedHids = useMemo(() => {
        const out = new Set<string>();
        for (const e of placer.state.elements) {
            const h = placedReferenceHid(e);
            if (h) out.add(h);
        }
        return out;
    }, [placer.state.elements]);
    const visible = useMemo(
        () => sortByLabel(
            fields
                .filter((f) => !placedHids.has(String(f._hid)))
                .filter((f) => matchesSearch(f.label, search)),
        ),
        [fields, search, placedHids],
    );

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
            <Box sx={{ p: 1, pb: 0, flexShrink: 0, bgcolor: 'background.paper' }}>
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
                <Text className={`${u.px05} ${u.block}`} variant="overline">
                    Entity Fields
                </Text>
                {visible.length === 0 && (
                    <Box sx={{ p: 1, color: 'text.secondary', fontSize: '0.8rem' }}>
                        {search ? 'No matching fields.' : 'No fields available.'}
                    </Box>
                )}
                {visible.map((field) => {
                    const fHid = String(field._hid);
                    return <FieldDraggable key={fHid} field={field} />;
                })}

                {/* Standalone layout elements — centralised in standaloneElements.tsx. */}
                <StandaloneElementPalette />
            </Box>
        </Box>
    );
}
