import type { ISavedViewFilter } from "herp-types";
import { useState } from "react";
import {
    Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle,
    Divider, IconButton, List, ListItemButton, ListItemText, ListSubheader, Popover,
    TextField, Tooltip, Typography,
} from "@mui/material";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import BookmarkAddIcon from "@mui/icons-material/BookmarkAdd";
import FilterListIcon from "@mui/icons-material/FilterList";
import TuneIcon from "@mui/icons-material/Tune";
import T, { useT } from "../../translation/Translation";

/**
 * @file The menu of the view filter bar's "Filter" button: "Set conditions" (shows or hides the
 * conditions form), the predefined and the user's saved filters to apply, and saving or deleting a
 * user filter. Still MUI (Popover, List, Dialog, icons); it moves to herp-ui as a whole.
 */

/** Section header with a leading filter icon, so it reads distinctly from the
 *  list items below it. */
const SUBHEADER_SX = { display: "flex", alignItems: "center", gap: 0.5, lineHeight: 2.4 } as const;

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
 * Filter popover of the view filter bar (the one "Filter" button opens it): first the entry that
 * opens or closes the conditions form, then the author-defined
 * `predefined` filters (not deletable) and the user's own `userFilters`
 * (deletable, with a confirmation dialog), plus a "save current filter" entry
 * (label dialog) when a live filter is set.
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
            <Popover
                open={open}
                anchorEl={anchorEl}
                onClose={onClose}
                anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
                transformOrigin={{ vertical: "top", horizontal: "right" }}
                slotProps={{ paper: { sx: { minWidth: 260, maxWidth: 360 } } }}
            >
                <List dense disablePadding>
                    {onEditConditions && (
                        <>
                            <ListItemButton onClick={() => { onEditConditions(); onClose(); }}>
                                <TuneIcon fontSize="small" sx={{ mr: 1 }} />
                                <ListItemText primary={conditionsOpen ? <T>Hide conditions</T> : <T>Set conditions</T>} />
                            </ListItemButton>
                            <Divider />
                        </>
                    )}
                    {predefined.length > 0 && (
                        <>
                            <ListSubheader disableSticky sx={SUBHEADER_SX}>
                                <FilterListIcon fontSize="small" /> <T>Predefined filters</T>
                            </ListSubheader>
                            {predefined.map((f, i) => (
                                <ListItemButton
                                    key={`p-${i}-${f.label}`}
                                    selected={activeLabel === f.label}
                                    onClick={() => { onApply(f); onClose(); }}
                                >
                                    <ListItemText primary={f.label} />
                                </ListItemButton>
                            ))}
                        </>
                    )}

                    {userFilters.length > 0 && (
                        <>
                            <ListSubheader disableSticky sx={SUBHEADER_SX}>
                                <FilterListIcon fontSize="small" /> <T>My filters</T>
                            </ListSubheader>
                            {userFilters.map((f, i) => (
                                <ListItemButton
                                    key={`u-${i}-${f.label}`}
                                    selected={activeLabel === f.label}
                                    onClick={() => { onApply(f); onClose(); }}
                                    sx={{ pr: 6 }}
                                >
                                    <ListItemText primary={f.label} />
                                    <Tooltip title={<T>Delete</T>}>
                                        <IconButton
                                            edge="end"
                                            size="small"
                                            sx={{ position: "absolute", right: 8 }}
                                            onClick={(e) => { e.stopPropagation(); setDeleteTarget(f.label); }}
                                        >
                                            <DeleteOutlineIcon fontSize="small" />
                                        </IconButton>
                                    </Tooltip>
                                </ListItemButton>
                            ))}
                        </>
                    )}

                    {empty && (
                        <Typography variant="caption" color="text.secondary" sx={{ display: "block", px: 2, py: 1 }}>
                            <T>No saved filters yet.</T>
                        </Typography>
                    )}

                    {canSave && (
                        <>
                            <Divider />
                            <ListItemButton onClick={() => { setSaveLabel(""); setSaveOpen(true); }}>
                                <BookmarkAddIcon fontSize="small" sx={{ mr: 1 }} />
                                <ListItemText primary={<T>Save current filter</T>} />
                            </ListItemButton>
                        </>
                    )}
                </List>
            </Popover>

            <Dialog open={deleteTarget !== null} onClose={() => setDeleteTarget(null)}>
                <DialogTitle><T>Delete filter</T></DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        {t("Delete the saved filter")} «{deleteTarget}»?
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setDeleteTarget(null)}><T>Cancel</T></Button>
                    <Button
                        color="error"
                        onClick={() => { if (deleteTarget) onDelete(deleteTarget); setDeleteTarget(null); }}
                    >
                        <T>Delete</T>
                    </Button>
                </DialogActions>
            </Dialog>

            <Dialog open={saveOpen} onClose={() => setSaveOpen(false)} fullWidth maxWidth="xs">
                <DialogTitle><T>Save filter</T></DialogTitle>
                <DialogContent>
                    <TextField
                        autoFocus
                        fullWidth
                        margin="dense"
                        label={<T>Label</T>}
                        value={saveLabel}
                        onChange={(e) => setSaveLabel(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") confirmSave(); }}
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
