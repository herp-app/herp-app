import type { IFieldReferenceViewFormConfiguration, ReferenceOption } from "../FieldReferenceViewForm/FieldReferenceViewForm";
import { Button, CircularProgress } from "herp-ui";
import type { IFieldReference, IFieldWidget } from "herp-types";
import { Box, styled, Tooltip, Typography } from "@mui/material";
import { useMemo } from "react";
import { getHid, getLabel } from "../../../../../utils/helper";
import useContentById, { isNotFoundError } from "../../../../../utils/useContentById";
import DisplayLoader from "../../../../displays/DisplayLoader";
import { useT } from "../../../../translation/Translation";
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';


const EditRow = styled(Box)(({theme}) => ({
    display: "flex", 
            alignItems: "center",
            "&:hover": {
                background: theme.palette.mode === "dark" ? "rgba(0,0,0,0.4)"  : "rgba(0,0,0,0.05)",
            }
}));

type Props = {
    hid: string;
    widget: IFieldWidget<IFieldReferenceViewFormConfiguration>;
    field: IFieldReference;
    isRemovable?: boolean;
    onEdit?: (hid: string) => void;
    onRemove?: (hid: string) => void;
}

export default function FieldMultipleReferenceViewFormItem(props: Props) {
    const t = useT();
    const {hid, widget, field, isRemovable, onEdit, onRemove} = props;

    const {data: loadedOption, isLoading, error: loadError} = useContentById(hid);
    // The listed reference points to a record that no longer exists (404).
    const referenceMissing = isNotFoundError(loadError);

    const fieldValue: ReferenceOption | null = useMemo(() => loadedOption ? {
        name: getLabel(loadedOption, widget.configuration.labelField), 
        value: getHid(loadedOption), 
        values: loadedOption
    } : null, [loadedOption, widget.configuration.labelField]);


    return <EditRow>
        <Box sx={{flexGrow: 1 }}>
            <>
            {referenceMissing && <Typography color="warning.main">{t("The referenced record no longer exists.")} ({hid})</Typography>}
            {!referenceMissing && field.defaultInputWidget?.configuration.display &&  fieldValue?.values && <DisplayLoader displayId={ field.defaultInputWidget.configuration.display as string} values={fieldValue.values} />}
            {!referenceMissing && !field.defaultInputWidget?.configuration.display && <Typography>{fieldValue?.name}</Typography>}
            </>
        </Box>
        {isLoading ? <CircularProgress color="inherit" size={20} /> : null}

        <Box sx={{ display: "flex", gap: 1 }}>
            <Tooltip title={t("Change Selection of %title%", {"%title%": t(field.label)})}>
                <Button
                    variant="outlined"
                    size="small"
                    onClick={() => {
                        if (onEdit) {
                            onEdit(hid);
                        }
                    }}
                >
                    <EditIcon />
                </Button>
            </Tooltip>
            {isRemovable && <Tooltip title={t("Remove %title% from the list", {"%title%": t(field.label)})}>
                <Button
                    variant="outlined"
                    size="small"
                    color="error"
                    onClick={() => {
                        if (onRemove) {
                            onRemove(hid);
                        }
                    }}
                >
                    <DeleteIcon />
                </Button>
            </Tooltip>}
        </Box>
    </EditRow>
}