import { Box, IconButton, Typography } from "@mui/material";
import { IFieldReferenceBackwardsViewFormConfiguration, IReferenceBackwardsItem } from "./FieldReferenceBackwardsViewForm"
import RemoveIcon from '@mui/icons-material/Remove';
import { IFieldWidget } from "../../../IFields";
import DisplayLoader from "../../../../displays/DisplayLoader";
import { IFieldReferenceBackwards } from "../../../types/IFieldReferenceBackwards";
import red from '@mui/material/colors/red';


type Props = {
    item: IReferenceBackwardsItem;
    field: IFieldReferenceBackwards;
    widget?: IFieldWidget<IFieldReferenceBackwardsViewFormConfiguration>;
    onRemove?: (id: string) => void;
}
export default function ReferenceBackwardsItem(props: Props) {
    const {item, widget, onRemove} = props;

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
    }}>
        <Box sx={{flexGrow: 1 }}>
            <>
                {widget && widget?.configuration.display && item.values && <DisplayLoader displayId={ widget.configuration.display as string} values={item.values} />}
                {!widget?.configuration.display && <Typography>{item.name}</Typography>}
            </>
        </Box>

        <IconButton 
            data-testid="button-remove" 
            aria-label="Remove"
            onClick={() => { if(onRemove) onRemove(item.value); }}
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
            <RemoveIcon />
        </IconButton>
    </Box>
}