import * as React from 'react';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import { useDataContextById, useDataContextClear } from '../../../app/dataContext/DataContext';
import T from '../../translation/Translation';
import { getHid, getLabel } from '../../../utils/helper';
import axios from 'axios';
import Config from '../../../Config';
import { useSetAtom } from 'jotai';
import { addNotificationAtom } from '../../notifications/NotificationContext';
import { parseContentHid } from 'herp-types';

/**
 * @file Delete confirmation of the record in the `delete` data context: deletes it through its content
 * endpoint and clears the context.
 */

type Props = {
}

export default function ActionDelete(props: Props) {
    const data = useDataContextById("delete");
    const dataContextClear = useDataContextClear("delete");
    const notify = useSetAtom(addNotificationAtom);


    if (!data) {
        return null;
    }

  const handleCancel = (e: React.MouseEvent<HTMLElement>) => {
        dataContextClear();
  };


  const handleDelete= (e: React.MouseEvent<HTMLElement>) => {
      const contentId = getHid(data._hid);
      const ref = parseContentHid(contentId);

      if (ref) {
            axios.delete(`${Config.backend_uri}/content/${ref.bundle}/${ref.entity}/${contentId}`).then(() => {
                notify({
                    title: getLabel(data),
                    message: `Deleted data`,
                })
                dataContextClear();
            }).catch((e) => {
                console.log("ERR", e);
                dataContextClear();
            });
      }
  };

  return (<Dialog
        open={true}
        onClose={handleCancel}
        aria-labelledby="alert-dialog-title"
        aria-describedby="alert-dialog-description"
      >
        <DialogTitle id="alert-dialog-title">
            <T>Delete</T>
        </DialogTitle>
        <DialogContent>
          <DialogContentText id="alert-dialog-description">
            <T replace={{"%label%": getLabel(data)}}>Do you want to delete %label%?</T>
          </DialogContentText>
        </DialogContent>
        <DialogActions>
            <Button onClick={handleDelete} color="error">
                <T>Delete</T>
            </Button>
            <Button onClick={handleCancel} autoFocus>
                <T>Cancel</T>
            </Button>
        </DialogActions>
      </Dialog>
  );
}