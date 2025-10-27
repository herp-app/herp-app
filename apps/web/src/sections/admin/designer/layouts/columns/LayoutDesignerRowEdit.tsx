import type { LayoutPath } from "../LayoutDesignerContext";
import { useLayoutDesignerDispatch } from "../LayoutDesignerContext";
import DialogActions from '@mui/material/DialogActions';
import { Button } from "@mui/material";
import T from "../../../../../components/translation/Translation";


type RowEditProps = {
    path: LayoutPath;
    onClose: () => void;
}
export default function LayoutDesignerRowEdit(props: RowEditProps) {
    const {path, onClose} = props;
    const dispatch = useLayoutDesignerDispatch();

    return  <>
        <DialogActions>
            <Button onClick={onClose}><T>Cancel</T></Button>
            <Button onClick={() => {
                        dispatch({
                            type: "CHANGE_COLUMN_COMPONENT",
                            path,
                            component: {
                                rows: true,
                            },
                        });
                        onClose();
            }}><T>Apply</T></Button>
        </DialogActions>
    </>
}