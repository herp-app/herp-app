import type { IFieldTypeInformation } from 'herp-types';
import { Dialog, DialogContent, DialogTitle, Text } from "herp-ui";
import { List, ListItemButton, ListItemText } from '@mui/material';
import T, { t as translateText } from '../../../translation/Translation';
import styles from "./TypePickerDialog.module.css";
import u from "../../../../ui/layout/utils.module.css";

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
                    <Text className={u.p2} variant="body2" color="error">
                        <T>The field types could not be loaded.</T>
                    </Text>
                )}
                {!loadError && loading && (
                    <Text className={u.p2} variant="body2" color="muted">
                        <T>Loading…</T>
                    </Text>
                )}
                {!loadError && !loading && types.length === 0 && (
                    <Text className={u.p2} variant="body2" color="muted">
                        <T>No field types are available here.</T>
                    </Text>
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
