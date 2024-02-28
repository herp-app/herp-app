import { Grid, IconButton } from "@mui/material";
import { red } from "@mui/material/colors";
import FieldsLayer from "../../../../forms/fieldsLayer/FieldsLayer";
import { useFormDispatch, useFormState } from "../../../../forms/formContext/FormContext";
import { IFormOverrides } from "../../../../forms/IForm";
import { FieldPath } from "../../../../menus/IMenu";
import { ISchema } from "../../../ISchema";
import { IFieldMultiple } from "../../../types/IFieldMultiple";
import RemoveIcon from '@mui/icons-material/Remove';
import { memo } from "react";

type Props = {
    blockSchema : ISchema;
    pathOfItem: string;
    overrides?: IFormOverrides;
    field: IFieldMultiple;
    schemaPath: string;
}

function FieldMultipleBlockDefaultItem(props: Props) {
    const {overrides, pathOfItem, field, schemaPath, blockSchema } = props;
    const setForm = useFormDispatch();
    const { renderedFields } = useFormState();
    const selectedBlock = renderedFields[pathOfItem] ? renderedFields[pathOfItem].value as string : "";

    const isItemRemovable = (index: number): boolean => {
        if (field?.options?.min && index < field.options.min) {
            return false;
        }

        return true;
    }

    const removeElement = (path: FieldPath) => {
        setForm({
            type: "REMOVE_VALUE_FROM_MULTIPLE",
             schemaPath: schemaPath.split("."),
             fieldPath: path,
             source: "local",
        });
    }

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