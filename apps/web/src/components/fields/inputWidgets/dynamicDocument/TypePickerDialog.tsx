import type { IFieldTypeInformation } from 'herp-types';
import { Dialog, DialogContent, DialogTitle } from "herp-ui";
import { List, ListItemButton, ListItemText, Typography } from '@mui/material';
import T, { t as translateText } from '../../../translation/Translation';
import styles from "./TypePickerDialog.module.css";

interface Props {
    open: boolean;
    title: string;
    /** Types the author may pick — already reduced to what the manager can
     *  edit and what the field's `allowedFieldTypes` permits. */
    types: Array<IFieldTypeInformation>;
    loading: boolean;
    loadError: boolean;
    onPick: (fieldType: string, label: string) => void;
    onClose: () => void;
}

/** Picker for the field type of a new entry, fed by `/fields/types`. */
function TypePickerDialog({ open, title, types, loading, loadError, onPick, onClose }: Props) {
    return (
        <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth closeText={translateText("Close")}>
            <DialogTitle>{title}</DialogTitle>
            <DialogContent dividers className={styles.flush}>
                {loadError && (
                    <Typography variant="body2" color="error" sx={{ p: 2 }}>
                        <T>The field types could not be loaded.</T>
                    </Typography>
                )}
                {!loadError && loading && (
                    <Typography variant="body2" sx={{ p: 2, color: 'text.secondary' }}>
                        <T>Loading…</T>
                    </Typography>
                )}
                {!loadError && !loading && types.length === 0 && (
                    <Typography variant="body2" sx={{ p: 2, color: 'text.secondary' }}>
                        <T>No field types are available here.</T>
                    </Typography>
                )}
                {!loadError && !loading && types.length > 0 && (
                    <List dense>
                        {types.map(type => (
                            <ListItemButton key={type.fieldType} onClick={() => onPick(type.fieldType, type.label)}>
                                <ListItemText primary={type.label} secondary={type.description} />
                            </ListItemButton>
                        ))}
                    </List>
                )}
            </DialogContent>
        </Dialog>
    );
}

export default TypePickerDialog;
