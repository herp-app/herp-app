import type { IFieldReferenceBackwardsViewFormConfiguration, IReferenceBackwardsItem } from "./FieldReferenceBackwardsViewForm"
import type { IFieldReferenceBackwards, IFieldWidget } from "herp-types";
import { Text } from "herp-ui";
import { Box, IconButton } from "@mui/material";
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import DisplayLoader from "../../../../displays/DisplayLoader";
import red from '@mui/material/colors/red';


type Props = {
    item: IReferenceBackwardsItem;
    field: IFieldReferenceBackwards;
    widget?: IFieldWidget<IFieldReferenceBackwardsViewFormConfiguration>;
    onRemove?: (id: string) => void;
    /** Opens the widget's modal on the edit tab for this item — only passed
     *  when an editForm is configured. */
    onEdit?: (id: string) => void;
}
export default function ReferenceBackwardsItem(props: Props) {
    const {item, widget, onRemove, onEdit} = props;
    // A card per record when configured (`itemDesign: card`), else a plain row.
    const card = widget?.configuration?.itemDesign === "card";

    return <Box
        sx={{
            display: "flex",
            alignItems: "center",
            "&:hover button": {
                opacity: 1,
                transition: "opacity 300ms ease-in",
            },
            pt: 1,
            pb: 1,
            ...(card ? { px: 1.5, mb: 1, border: 1, borderColor: "divider", borderRadius: 1, bgcolor: "background.paper" } : {}),
    }}>
        <Box sx={{flexGrow: 1 }}>
            <>
                {widget && widget?.configuration?.display && item.values && <DisplayLoader displayId={ widget.configuration.display as string} values={item.values} />}
                {!widget?.configuration?.display && <Text>{item.name}</Text>}
            </>
        </Box>

        {onEdit && <IconButton
            data-testid="button-edit"
            aria-label="Edit"
            onClick={() => onEdit(item.value)}
            size="small"
            sx={{
                fontSize: 2,
                width:  "25px",
                height: "25px",
                minHeight: "25px",
                minWidth: "25px",
                mr: 0.5,
                opacity: 0,
                transition: "opacity 300ms ease-out",
                flexGrow: 0,
            }}
        >
            <EditIcon />
        </IconButton>}

        {onRemove && <IconButton
            data-testid="button-remove"
            aria-label="Remove"
            onClick={() => onRemove(item.value)}
            size="small"
            sx={{
                fontSize: 2,
                width:  "25px",
                height: "25px",
                minHeight: "25px",
                minWidth: "25px",
                backgroundColor: red[700],
                color: "#fff",
                opacity: 0,
                transition: "opacity 300ms ease-out",
                flexGrow: 0,
            }}
        >
            <DeleteIcon />
        </IconButton>}
    </Box>
}