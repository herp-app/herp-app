import * as React from 'react';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import { useDataContextById, useDataContextClear } from '../../../app/dataContext/DataContext';
import T from '../../translation/Translation';
import { getLabel } from '../../../utils/helper';
import axios from 'axios';
import Config from '../../../Config';
import { useNotificationDispatch } from '../../notifications/NotificationContext';

type Props = {
}

export default function ActionDelete(props: Props) {
    const data = useDataContextById("delete");
    const dataContextClear = useDataContextClear("delete");
    const notify = useNotificationDispatch();


    if (!data) {
        return null;
    }

  const handleCancel = (e: React.MouseEvent<HTMLElement>) => {
        dataContextClear();
  };


  const handleDelete= (e: React.MouseEvent<HTMLElement>) => {
      const contentId = data._hid.toString();
      const hidType = contentId.split(".")[0];

      if (hidType.startsWith("Content")) {
          const [, bundle, entity] = hidType.split("__");
            axios.delete(`${Config.backend_uri}/content/${bundle}/${entity}/${contentId}`).then(() => {
                notify({type: "NEW", notification: {
                    title: getLabel(data),
                    message: `Deleted data`,
                }})
                dataContextClear();
            }).catch((e) => {
                console.log("ERR", e);
                notify({type: "NEW", notification: {
                    severity: "error",
                    title: `Could not save ${getLabel(data)}`,
                    message: e.message,
                }})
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