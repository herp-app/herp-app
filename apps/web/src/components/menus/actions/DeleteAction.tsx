import * as React from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from 'herp-ui';
import { useDataContextById, useDataContextClear } from '../../../app/dataContext/DataContext';
import { useT } from '../../translation/Translation';
import { getHid, getLabel } from '../../../utils/helper';
import axios from 'axios';
import Config from '../../../Config';
import { parseContentHid } from 'herp-types';
import { useSystemLogMessage } from '../../systemLogMessages/SystemLogMessagesContext';
import { clientMessage } from '../../systemLogMessages/utils';
import styles from './DeleteAction.module.css';

/**
 * @file Delete confirmation of the record in the `delete` data context, on the herp-ui Dialog as an
 * alert dialog (a question that needs an answer): the title asks, the text names the record
 * (emphasised), "Cancel" (focused) on the left and the red filled "Delete" on the right (designer,
 * 2026-11-17). The sentence is one translation key with a `%label%` placeholder, so a translation
 * places the name and its quotes. Deletes the record through its content endpoint, reports success
 * in the log bar like a save does (an error reaches it through the axios interceptor) and clears
 * the context.
 */

export default function ActionDelete() {
    const t = useT();
    const data = useDataContextById("delete");
    const dataContextClear = useDataContextClear("delete");
    const { addMessage } = useSystemLogMessage();
    const [deleting, setDeleting] = React.useState(false);

    if (!data) {
        return null;
    }

    const label = getLabel(data);
    // The translation places the name; it is set in bold where the placeholder stands.
    const [beforeLabel, afterLabel = ""] = t('"%label%" will be deleted.').split("%label%");

    const handleCancel = () => {
        dataContextClear();
    };

    const handleDelete = () => {
        const contentId = getHid(data._hid);
        const ref = parseContentHid(contentId);
        if (!ref) return;
        setDeleting(true);
        axios.delete(`${Config.backend_uri}/content/${ref.bundle}/${ref.entity}/${contentId}`).then(() => {
            addMessage(clientMessage({ title: label, message: t("Deleted") }));
        }).catch(() => {
            // The log bar already shows the error (SystemLogMessagesInterceptor).
        }).finally(() => {
            setDeleting(false);
            dataContextClear();
        });
    };

    return (
        <Dialog open role="alertdialog" maxWidth="xs" fullWidth onClose={handleCancel}>
            <DialogTitle>{t("Delete entry?")}</DialogTitle>
            <DialogContent>
                <DialogContentText>
                    {beforeLabel}<strong className={styles.label}>{label}</strong>{afterLabel}
                </DialogContentText>
            </DialogContent>
            <DialogActions>
                <Button onClick={handleCancel} autoFocus>{t("Cancel")}</Button>
                <Button variant="contained" color="error" loading={deleting} onClick={handleDelete}>{t("Delete")}</Button>
            </DialogActions>
        </Dialog>
    );
}
