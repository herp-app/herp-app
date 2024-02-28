import { Box, Button, CircularProgress, styled, Tooltip, Typography } from "@mui/material";
import { useMemo } from "react";
import { getHid, getLabel } from "../../../../../utils/helper";
import useContentById from "../../../../../utils/useContentById";
import DisplayLoader from "../../../../displays/DisplayLoader";
import { t } from "../../../../translation/Translation";
import { IFieldWidget } from "../../../IFields";
import { IFieldReference } from "../../../types/IFieldReference";
import { IFieldReferenceViewFormConfiguration, ReferenceOption } from "../FieldReferenceViewForm/FieldReferenceViewForm";
import EditIcon from '@mui/icons-material/Edit';
import RemoveIcon from '@mui/icons-material/Remove';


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
    const {hid, widget, field, isRemovable, onEdit, onRemove} = props;

    const {data: loadedOption, isLoading} = useContentById(hid);

    const fieldValue: ReferenceOption | null = useMemo(() => loadedOption ? {
        name: getLabel(loadedOption, widget.configuration.labelField), 
        value: getHid(loadedOption), 
        values: loadedOption
    } : null, [loadedOption, widget.configuration.labelField]);


    return <EditRow>
        <Box sx={{flexGrow: 1 }}>
            <>
            { field.defaultInputWidget?.configuration.display &&  fieldValue?.values && <DisplayLoader displayId={ field.defaultInputWidget.configuration.display as string} values={fieldValue.values} />}
            {!field.defaultInputWidget?.configuration.display && <Typography>{fieldValue?.name}</Typography>}
            </>
        </Box>
        {isLoading ? <CircularProgress color="inherit" size={20} /> : null}

        <Box>
            <Tooltip title={t("Change Selection of %title%", {"%title%": t(field.label)})}>
                <Button 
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
                    size="small"
                    onClick={() => {
                        if (onRemove) {
                            onRemove(hid);
                        }
                    }}
                >
                    <RemoveIcon />
                </Button>
            </Tooltip>}
        </Box>
    </EditRow>
}