import type { IField } from 'herp-types';
import { Icon, Text, TextField } from "herp-ui";
import { useMemo, useState } from 'react';
import { useElementPlacer } from '../_shared/layout/ElementPlacer';
import { FieldDraggable } from '../_shared/field/FieldDraggables';
import { StandaloneElementPalette } from '../_shared/layout/standaloneElements';
import { matchesSearch, sortByLabel } from '../_shared/field/paletteHelpers';
import { placedReferenceHid, type PlacedField } from '../_shared/layout/placedField';
import u from "../../../../ui/layout/utils.module.css";
import palette from '../_shared/palette/PaletteLists.module.css';

/** @file Left-sidebar palette of the display designer, built on herp-ui (handover 10.10). */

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
        <div className={palette.root}>
            <div className={palette.head}>
                <TextField
                    size="small"
                    className={palette.search}
                    placeholder="Search fields…"
                    aria-label="Search fields"
                    value={search}
                    onValueChange={setSearch}
                    startAdornment={<Icon name="search" size="sm" className={palette.searchIcon} />}
                />
            </div>
            <div className={palette.scroll}>
                <Text className={`${u.px05} ${u.block}`} variant="overline">
                    Entity Fields
                </Text>
                {visible.length === 0 && (
                    <Text className={palette.note} variant="caption" color="muted">
                        {search ? 'No matching fields.' : 'No fields available.'}
                    </Text>
                )}
                {visible.map((field) => {
                    const fHid = String(field._hid);
                    return <FieldDraggable key={fHid} field={field} />;
                })}

                {/* Standalone layout elements — centralised in standaloneElements.tsx. */}
                <StandaloneElementPalette />
            </div>
        </div>
    );
}
