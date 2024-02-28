import { useRef } from "react";
import { LayoutPath, useLayoutDesignerDispatch, useLayoutDesignerState } from "../LayoutDesignerContext";
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import { Button } from "@mui/material";
import { ILayoutComponentTabs} from "../../../../../components/layout/ILayout";
import { get } from "lodash";
import { ISchema } from "../../../../../components/fields/ISchema";
import Form from "../../../../../components/forms/Form";
import { getUntrackedObject } from "react-tracked";
import T from "../../../../../components/translation/Translation";
import { FormActionRef } from "../../../../../components/forms/FormAction";

type Props = {
    path: LayoutPath;
    onClose: () => void;
}
export default function LayoutDesignerTabsEdit(props: Props) {
    const {path, onClose} = props;
    const {schema: layoutSchema, layout} = useLayoutDesignerState();
    const schema: ISchema= getUntrackedObject(get(layoutSchema, ["rows", "items", "fields", "component", "fields", "tabs", "fields"]));
    const dispatch = useLayoutDesignerDispatch();
    const submitRef = useRef<FormActionRef>(null);
    const values: ILayoutComponentTabs = getUntrackedObject(get(layout, [...path, "content", "rows", 0, "component", "tabs"]));

    if (!schema) {
        return null;
    }
    return  <>
        <DialogContent>
            <Form
                hid={"tabsEdit"}
                values={values}
                name="tabsEdit"
                schema={schema}
                actionRef={submitRef}
                onSubmit={async (configuration) => {
                    dispatch({
                        type: "CHANGE_COLUMN_COMPONENT",
                        path,
                        component: {
                            tabs: configuration as ILayoutComponentTabs,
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