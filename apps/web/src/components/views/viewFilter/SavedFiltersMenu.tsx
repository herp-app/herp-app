import type { ISavedViewFilter } from "herp-types";
import { useState } from "react";
import {
    Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle,
    Divider, Icon, ListItemIcon, ListItemText, Menu, MenuGroup, MenuItem, Text, TextField,
} from "herp-ui";
import T, { useT } from "../../translation/Translation";
import styles from "./ViewFilter.module.css";

type Props = {
    anchorEl: HTMLElement | null;
    open: boolean;
    onClose: () => void;
    predefined: Array<ISavedViewFilter>;
    userFilters: Array<ISavedViewFilter>;
    /** Label of the currently-applied saved filter (highlighted). */
    activeLabel?: string;
    onApply: (filter: ISavedViewFilter) => void;
    onDelete: (label: string) => void;
    /** Whether there's a live filter that can be saved. */
    canSave: boolean;
    onSave: (label: string) => void;
    /** First entry: opens or closes the filter conditions form. */
    onEditConditions?: () => void;
    /** Whether the conditions form is open (the entry then reads "Hide conditions"). */
    conditionsOpen?: boolean;
};

/**
 * @file The menu of the view filter bar's "Filter" button, on the herp-ui Menu: first the entry that
 * opens or closes the conditions form, then the author-defined `predefined` filters (not deletable)
 * and the user's own `userFilters` as MenuGroups, the applied one selected; an own filter is deleted
 * through its row's trailing action and a confirmation dialog. "Save current filter" (when a live
 * filter is set) asks for a label in a dialog. Both dialogs are herp-ui Dialogs.
 */
export default function SavedFiltersMenu({
    anchorEl, open, onClose, predefined, userFilters, activeLabel, onApply, onDelete, canSave, onSave,
    onEditConditions, conditionsOpen,
}: Props) {
    const t = useT();
    const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
    const [saveOpen, setSaveOpen] = useState(false);
    const [saveLabel, setSaveLabel] = useState("");

    const confirmSave = () => {
        const label = saveLabel.trim();
        if (!label) return;
        onSave(label);
        setSaveLabel("");
        setSaveOpen(false);
        onClose();
    };

    const empty = predefined.length === 0 && userFilters.length === 0;

    return (
        <>
            <Menu open={open} anchorEl={anchorEl} onClose={onClose} placement="bottom-end" aria-label={t("Filter")} className={styles.menu}>
                {onEditConditions && (
                    <MenuItem onClick={onEditConditions}>
                        <ListItemIcon><Icon name="tune" size="md" /></ListItemIcon>
                        <ListItemText>{conditionsOpen ? <T>Hide conditions</T> : <T>Set conditions</T>}</ListItemText>
                    </MenuItem>
                )}
                {onEditConditions && <Divider />}
                {predefined.length > 0 && (
                    <MenuGroup label={t("Predefined filters")} icon="filter_list">
                        {predefined.map((filter, i) => (
                            <MenuItem
                                key={`p-${i}-${filter.label}`}
                                selected={activeLabel === filter.label}
                                onClick={() => onApply(filter)}
                            >
                                {filter.label}
                            </MenuItem>
                        ))}
                    </MenuGroup>
                )}
                {userFilters.length > 0 && (
                    <MenuGroup label={t("My filters")} icon="filter_list">
                        {userFilters.map((filter, i) => (
                            <MenuItem
                                key={`u-${i}-${filter.label}`}
                                selected={activeLabel === filter.label}
                                onClick={() => onApply(filter)}
                                trailingAction={{
                                    icon: "delete_outline",
                                    label: `${t("Delete filter")} «${filter.label}»`,
                                    onClick: () => setDeleteTarget(filter.label),
                                }}
                            >
                                {filter.label}
                            </MenuItem>
                        ))}
                    </MenuGroup>
                )}
                {empty && (
                    <Text variant="caption" color="muted" component="p" className={styles.menuEmpty}>
                        <T>No saved filters yet.</T>
                    </Text>
                )}
                {canSave && <Divider />}
                {canSave && (
                    <MenuItem onClick={() => { setSaveLabel(""); setSaveOpen(true); }}>
                        <ListItemIcon><Icon name="bookmark_add" size="md" /></ListItemIcon>
                        <ListItemText><T>Save current filter</T></ListItemText>
                    </MenuItem>
                )}
            </Menu>

            <Dialog role="alertdialog" open={deleteTarget !== null} onClose={() => setDeleteTarget(null)} maxWidth="xs">
                <DialogTitle><T>Delete filter</T></DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        {t("Delete the saved filter")} «{deleteTarget}»?
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setDeleteTarget(null)}><T>Cancel</T></Button>
                    <Button
                        variant="contained"
                        color="error"
                        onClick={() => { if (deleteTarget) onDelete(deleteTarget); setDeleteTarget(null); }}
                    >
                        <T>Delete</T>
                    </Button>
                </DialogActions>
            </Dialog>

            <Dialog open={saveOpen} onClose={() => setSaveOpen(false)} fullWidth maxWidth="xs" closeText={t("Close")}>
                <DialogTitle><T>Save filter</T></DialogTitle>
                <DialogContent>
                    <TextField
                        autoFocus
                        label={t("Label")}
                        value={saveLabel}
                        onValueChange={setSaveLabel}
                        onKeyDown={(event) => { if (event.key === "Enter") confirmSave(); }}
                    />
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setSaveOpen(false)}><T>Cancel</T></Button>
                    <Button variant="contained" disabled={!saveLabel.trim()} onClick={confirmSave}><T>Save</T></Button>
                </DialogActions>
            </Dialog>
        </>
    );
}
