import { sortPathForField } from "herp-types";
import { Button, Divider, Icon, ListItemText, Menu, MenuItem } from "herp-ui";
import { useState } from "react";
import { useT } from "../../translation/Translation";
import { useAtomValue, useSetAtom } from "jotai";
import { viewConfigAtom, viewQueryAtom, setViewQueryAtom } from "../ViewContext";
import styles from "./ViewKanbanToolbar.module.css";

/**
 * @file The sort of the kanban view on herp-ui: a text button with the sort icon and the field it
 * sorts by (no "Sort:" word; the accessible name says it), of fixed width with the drop-down arrow at
 * its right edge (a long field name ends in "…"; neither the bar nor the arrow jumps) opening a menu of the entity's fields (the custom
 * order first, the current one selected) and, while a field is the sort, the direction (ascending /
 * descending). The custom order has no direction. A date range sorts by its start and a measure by
 * its base amount, read from the herp-types composite table.
 */

export default function ViewKanbanSort(props: {orderFieldKey?: string}) {
    const t = useT();
    const {orderFieldKey} = props;
    const configuration = useAtomValue(viewConfigAtom);
    const query = useAtomValue(viewQueryAtom);
    const setQuery = useSetAtom(setViewQueryAtom);
    const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
    const selected = query.sort ? Object.keys(query.sort)[0] : "";
    const direction = query.sort && query.sort[selected] ? query.sort[selected] : 1;

    // the value is the sort path, so the stored sort key finds its option again
    const fields = Object.entries(configuration.entity.fields).map(([fieldName, field]) => ({
        value: sortPathForField(fieldName, field.fieldType),
        label: t(field.label),
    }));
    const options = [
        ...fields.filter(field => field.value === orderFieldKey).map(field => ({ value: field.value, label: t("Custom Order") })),
        ...fields.filter(field => field.value !== orderFieldKey),
    ];
    const current = options.find(option => option.value === selected)?.label ?? t("Custom Order");

    const sortBy = (value: string) => {
        // The custom order runs one way only.
        setQuery({ skip: 0, sort: { [value]: value === orderFieldKey ? -1 : direction } });
    };
    const setDirection = (next: 1 | -1) => {
        if (!selected) return;
        setQuery({ skip: 0, sort: { [selected]: next } });
    };
    const fieldSort = !!selected && selected !== orderFieldKey;

    return <>
        <span className={styles.sort}>
            <Button
                startIcon={<Icon name="sort" size="md" />}
                aria-label={`${t("Sort by")}: ${current}`}
                aria-haspopup="menu"
                aria-expanded={anchorEl !== null}
                className={styles.sortButton}
                onClick={(event) => setAnchorEl(event.currentTarget)}
            >
                {current}
            </Button>
            {/* The arrow stays at the button's right edge whatever the field's length. */}
            <span className={styles.sortArrow} aria-hidden="true"><Icon name="arrow_drop_down" size="md" /></span>
        </span>
        <Menu open={anchorEl !== null} anchorEl={anchorEl} onClose={() => setAnchorEl(null)} aria-label={t("Sort by")}>
            {options.map(option => <MenuItem key={option.value} selected={option.value === selected} onClick={() => sortBy(option.value)}>
                <ListItemText>{option.label}</ListItemText>
            </MenuItem>)}
            {fieldSort && <Divider />}
            {fieldSort && <MenuItem selected={direction === 1} onClick={() => setDirection(1)}>
                <ListItemText>{t("Ascending")}</ListItemText>
            </MenuItem>}
            {fieldSort && <MenuItem selected={direction === -1} onClick={() => setDirection(-1)}>
                <ListItemText>{t("Descending")}</ListItemText>
            </MenuItem>}
        </Menu>
    </>;
}
