import type { ReactNode } from "react";
import { IconButton } from "herp-ui";
import { Box, Card, CardContent, CardHeader, Divider, List, ListItem, ListItemText, Typography } from "@mui/material";
import EditIcon from "@mui/icons-material/Edit";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import React from "react";
import T from "../../../components/translation/Translation";
import MenuAction from "../../../components/menus/MenuAction";
import { getAdminMenu } from "../adminMenuItems";

/**
 * Build the list endpoint for an entity's sub-resources, filtered to the given
 * entity. Properly JSON-encodes the filter (no string interpolation into the
 * query) so a stray character can't break the URL.
 *
 * @param resource  REST collection, e.g. "timelines" / "displays".
 * @param filterKey the field that points at the entity ("entity" for most,
 *                  "target" for timelines).
 */
export function entityResourceFilterPath(resource: string, filterKey: string, entityHid: string): string {
    const filter = JSON.stringify({ _hid: "", fields: { [filterKey]: { $eq: entityHid } } });
    return `/${resource}?filter=${encodeURIComponent(filter)}`;
}

type Props<T> = {
    title: string;
    subheader: string;
    /** Resource-type icon shown top-left next to the card heading. */
    icon: ReactNode;
    items: ReadonlyArray<T>;
    isLoading?: boolean;
    emptyText: string;
    getKey: (item: T) => string;
    getPrimary: (item: T) => ReactNode;
    getSecondary?: (item: T) => ReactNode;
    /** Admin menu opened by the per-item edit button. Ignored when
     *  `onEditItem` is set (in-place editing instead of navigation). */
    editMenu?: string;
    /** What to hand the edit MenuAction as `item` (defaults to the item). Lets
     *  callers pass tuples/wrappers and still target the right record. */
    getEditItem?: (item: T) => unknown;
    /** In-place edit handler — when set, the per-item edit button calls this
     *  (e.g. to open a modal editor) instead of navigating via `editMenu`. */
    onEditItem?: (item: T) => void;
    /** Optional per-item delete handler — renders a delete button next to edit. */
    onDeleteItem?: (item: T) => void;
    /** Header action (e.g. an "Add" button or a details toggle). */
    headerAction?: ReactNode;
};

/**
 * Shared card for an entity's sub-resources (Fields / Forms / Displays / Views /
 * Timelines). Presentational only — callers resolve the items and supply the
 * per-resource icon, labels, edit menu and header action.
 */
export default function EntityResourceOverviewCard<T>(props: Props<T>) {
    const { title, subheader, icon, items, isLoading, emptyText, getKey, getPrimary, getSecondary, editMenu, getEditItem, onEditItem, onDeleteItem, headerAction } = props;

    const renderEditButton = (item: T): ReactNode => {
        if (onEditItem) {
            return <IconButton aria-label="edit" onClick={() => onEditItem(item)}>
                <EditIcon />
            </IconButton>;
        }
        if (!editMenu) return undefined;
        return <MenuAction menu={getAdminMenu(editMenu)} item={(getEditItem ? getEditItem(item) : item) as never}>
            <IconButton aria-label="edit">
                <EditIcon />
            </IconButton>
        </MenuAction>;
    };

    const renderItemActions = (item: T): ReactNode => (
        <Box sx={{ display: "flex" }}>
            {renderEditButton(item)}
            {onDeleteItem && (
                <IconButton aria-label="delete" color="error" onClick={() => onDeleteItem(item)}>
                    <DeleteOutlineIcon />
                </IconButton>
            )}
        </Box>
    );

    const renderSecondary = (item: T): ReactNode => {
        const node = getSecondary?.(item);
        return node
            ? <Typography sx={{ display: "inline" }} component="span" variant="body2" color="text.primary">{node}</Typography>
            : undefined;
    };

    return <Card>
        <CardHeader
            avatar={<Box sx={{ display: "flex", color: "text.secondary" }}>{icon}</Box>}
            title={<T>{title}</T>}
            subheader={<T>{subheader}</T>}
            titleTypographyProps={{ variant: "h4", component: "h2" }}
            action={headerAction}
        />
        <CardContent>
            {items.length <= 0 && !isLoading && <Box><T>{emptyText}</T></Box>}

            {items.length > 0 && <List>
                {items.map((item) => <React.Fragment key={getKey(item)}>
                    <ListItem
                        alignItems="flex-start"
                        secondaryAction={renderItemActions(item)}
                    >
                        <ListItemText
                            primary={getPrimary(item)}
                            secondary={renderSecondary(item)}
                        />
                    </ListItem>
                    <Divider variant="inset" component="li" />
                </React.Fragment>)}
            </List>}
        </CardContent>
    </Card>;
}
