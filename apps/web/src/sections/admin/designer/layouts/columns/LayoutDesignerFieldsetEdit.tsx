import { useRef } from "react";
import { LayoutPath, useLayoutDesignerDispatch, useLayoutDesignerState } from "../LayoutDesignerContext";
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import { Button } from "@mui/material";
import { ILayoutComponentFieldset } from "../../../../../components/layout/ILayout";
import { get } from "lodash";
import { ISchema } from "../../../../../components/fields/ISchema";
import Form from "../../../../../components/forms/Form";
import { getUntrackedObject } from "react-tracked";
import T from "../../../../../components/translation/Translation";
import { FormActionRef } from "../../../../../components/forms/FormAction";

type Props = {
    values?: ILayoutComponentFieldset;
    path: LayoutPath;
    onClose: () => void;
}
export default function LayoutDesignerFieldsetEdit(props: Props) {
    const {values, path, onClose} = props;
    const {schema: layoutSchema} = useLayoutDesignerState();
    const schema: ISchema= getUntrackedObject(get(layoutSchema, ["rows", "items", "fields", "columns", "items", "fields", "component", "fields", "fieldset", "fields"]));
    const dispatch = useLayoutDesignerDispatch();
    const submitRef = useRef<FormActionRef>(null);

    if (!schema) {
        return null;
    }

    return  <>
        <DialogContent>
            <Form
                hid={"fieldsetEdit"}
                values={values}
                name="fieldsetEdit"
                schema={schema}
                actionRef={submitRef}
                onSubmit={async (configuration) => {
                    console.log({
                        type: "CHANGE_COLUMN_COMPONENT",
                        path,
                        component: {
                            fieldset: configuration as ILayoutComponentFieldset,
                        },
                    });

                    dispatch({
                        type: "CHANGE_COLUMN_COMPONENT",
                        path,
                        component: {
                            fieldset: configuration as ILayoutComponentFieldset,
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