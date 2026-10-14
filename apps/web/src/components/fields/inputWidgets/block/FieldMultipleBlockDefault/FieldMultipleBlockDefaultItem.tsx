import type { FieldPath, IFieldMultiple, ISchema } from "herp-types";
import type { IFormOverrides } from "../../../../forms/FormInterfaces";
import { Grid, IconButton } from "@mui/material";
import { red } from "@mui/material/colors";
import FieldsLayer from "../../../../forms/fieldsLayer/FieldsLayer";
import { useFormActions, useFormField } from "../../../../forms/formContext/FormContext";
import RemoveIcon from '@mui/icons-material/Remove';
import { memo, useContext } from "react";
import { FieldReadOnlyContext } from '../../../../forms/fieldsLayer/FieldReadOnlyContext';

type Props = {
    blockSchema : ISchema;
    pathOfItem: string;
    overrides?: IFormOverrides;
    field: IFieldMultiple;
    schemaPath: string;
}

function FieldMultipleBlockDefaultItem(props: Props) {
    const {overrides, pathOfItem, field, schemaPath, blockSchema } = props;
    const formActions = useFormActions();
    const itemField = useFormField(pathOfItem);
    const selectedBlock = (itemField?.value as string) ?? "";
    // Rendered by the list's own widget, so the context says whether the list is read-only.
    const readOnly = useContext(FieldReadOnlyContext);

    const isItemRemovable = (index: number): boolean => {
        if (readOnly) {
            return false;
        }
        if (field?.options?.min && index < field.options.min) {
            return false;
        }

        return true;
    }

    const removeElement = (path: FieldPath) => {
        formActions.removeValueFromMultiple({ schemaPath: schemaPath.split("."), fieldPath: path });
    };

    if (!selectedBlock) {
        return null;
    }

    if (!blockSchema.hasOwnProperty(selectedBlock)) {
        return null;
    }

    return <FieldsLayer
    schema={{[selectedBlock]: blockSchema[selectedBlock]} as ISchema} 
    layoutElementId={field._hid} 
    path={pathOfItem.split(".")} 
    overrides={overrides}
    fieldWrapper={(props: {children: React.ReactElement, path: FieldPath}) => {
        const {children, path} = props;
        const index: number = Number(path[path.length - 1]);

        return <Grid container>
                <Grid item xs={12} sx={{
                    position: "relative",
                    "&:hover button": {
                        opacity: 1,
                        transition: "opacity 300ms ease-in"
                    }
                }}>
                    {children}
                    {isItemRemovable(index) && <IconButton
                        data-testid="button-remove" 
                        aria-label="Remove"
                        onClick={() => { removeElement(pathOfItem.split("."))}}
                        sx={{
                            m: 2,
                            fontSize: 2,
                            width:  "25px",
                            height: "25px",
                            minHeight: "25px",
                            minWidth: "25px",
                            backgroundColor: red[700],
                            color: "#fff",
                            position: "absolute",
                            top: 0,
                            right: 0,
                            transform: `translate(12px, -12px)`,
                            opacity: 0,
                            transition: "opacity 300ms ease-out"
                        }}
                    >
                        <RemoveIcon />
                    </IconButton>}
                </Grid>
        </Grid>
    }} />;
}

export default memo(FieldMultipleBlockDefaultItem);