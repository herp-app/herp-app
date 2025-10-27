import type { ILayoutColumn } from "herp-types"
import type { LayoutPath } from "./LayoutDesignerContext";
import { Box } from "@mui/material";
import { get } from "lodash";
import { useLayoutDesignerState } from "./LayoutDesignerContext";
import { LayoutFieldsetRaw } from "../../../../components/layout/components/LayoutFieldset";
import { getUntrackedObject } from "react-tracked";
import LayoutDesignerRows from "./LayoutDesignerRows";

type RowsProps = {
    path: LayoutPath;
}

export default function LayoutDesignerFieldset(props: RowsProps) {
    const {path} = props;
    const {layout} = useLayoutDesignerState();
    const col = getUntrackedObject(get(layout, [...path, ])) as ILayoutColumn;

    return <Box sx={{p: 1}}>
        <LayoutFieldsetRaw
            _hid=" "
            label={col.component?.fieldset?.label ? col.component.fieldset.label : "Label"}
            collapsed={col.component?.fieldset?.collapsed}
        >
            <LayoutDesignerRows 
                path={[...path, "content"]}

            />

        </LayoutFieldsetRaw>
    </Box>
}

