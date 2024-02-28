import { useRef } from "react";
import { LayoutPath, useLayoutDesignerDispatch, useLayoutDesignerState } from "../LayoutDesignerContext";
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import { Button } from "@mui/material";
import { ILayoutRegion } from "../../../../../components/layout/ILayout";
import { get } from "lodash";
import { ISchema } from "../../../../../components/fields/ISchema";
import Form from "../../../../../components/forms/Form";
import { getUntrackedObject } from "react-tracked";
import T from "../../../../../components/translation/Translation";
import { FormActionRef } from "../../../../../components/forms/FormAction";

type RegionEditProps = {
    values?: ILayoutRegion;
    path: LayoutPath;
    onClose: () => void;
}
export default function LayoutDesignerRegionEdit(props: RegionEditProps) {
    const {values, path, onClose} = props;
    const {schema} = useLayoutDesignerState();
    const regionSchema: ISchema= getUntrackedObject(get(schema, ["rows", "items", "fields", "columns", "items", "fields", "content", "fields", "region", "fields"]));
    const dispatch = useLayoutDesignerDispatch();
    const submitRef = useRef<FormActionRef>(null);

    if (!regionSchema) {
        return null;
    }

    return  <>
        <DialogContent>
            <Form
                hid={"regionEdit"}
                values={values}
                name="regionEdit"
                schema={regionSchema}
                actionRef={submitRef}
                onSubmit={async (region) => {
                    dispatch({
                        type: "CHANGE_COLUMN_COMPONENT",
                        path,
                        component: {
                            region: region as ILayoutRegion,
                        },
                    });
                }}
            />
        </DialogContent>
        <DialogActions>
            <Button onClick={onClose}><T>Cancel</T></Button>
            <Button onClick={() => {
                if (submitRef.current) {
                    submitRef.current.saved((success) => {
                        if (success) {
                            onClose();
                        }
                    });
                }
            }}><T>Apply</T></Button>
        </DialogActions>
    </>
}