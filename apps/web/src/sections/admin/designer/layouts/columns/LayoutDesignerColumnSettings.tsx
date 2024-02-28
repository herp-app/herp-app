import { useState } from "react";
import { LayoutPath } from "../LayoutDesignerContext";
import Dialog from '@mui/material/Dialog';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import { ToggleButton, ToggleButtonGroup } from "@mui/material";
import { ILayoutColumn } from "../../../../../components/layout/ILayout";
import T from "../../../../../components/translation/Translation";
import LayoutDesignerRegionEdit from "./LayoutDesignerRegionEdit";
import LayoutDesignerRowEdit from "./LayoutDesignerRowEdit";
import LayoutDesignerFieldsetEdit from "./LayoutDesignerFieldsetEdit";
import LayoutDesignerTabsEdit from "./LayoutDesignerTabsEdit";

type ColumnSettingsProps = {
    open?: boolean;
    onClose: (event: {}, reason?: "backdropClick" | "escapeKeyDown") => void;
    path: LayoutPath;
    column: ILayoutColumn;
}

export default function LayoutDesignerColumnSettings(props: ColumnSettingsProps) {
    const {open, onClose, path, column} = props;
    const components = column.component ? Object.keys(column.component) : undefined;
    const [formats, setFormats] = useState(() => components ? components : Object.keys(column.content));

    const handleFormat = (
        event: React.MouseEvent<HTMLElement>,
        newFormats: string[],
      ) => {
        if (!newFormats) {
            return;
        }
        
        setFormats(newFormats);
      };

    return  <Dialog open={!!open} onClose={onClose}>
        <DialogTitle>Column Settings</DialogTitle>
        <DialogContent>
            <ToggleButtonGroup
                value={formats}
                onChange={handleFormat}
                aria-label="text formatting"
                exclusive
            >
                <ToggleButton value="region" aria-label="region">
                        <T>Region</T>
                </ToggleButton>
                <ToggleButton value="rows" aria-label="rows">
                        <T>Rows</T>
                </ToggleButton>
                <ToggleButton value="fieldset" aria-label="fieldset">
                        <T>Fieldset</T>
                </ToggleButton>
                <ToggleButton value="tabs" aria-label="tabs">
                        <T>Tabs</T>
                </ToggleButton>
            </ToggleButtonGroup>
        </DialogContent>

        {formats.includes("region") && <LayoutDesignerRegionEdit
            values={column.content.region} 
            path={path} 
            onClose={() => onClose({})}
        />}

        {formats.includes("rows") && <LayoutDesignerRowEdit
            path={path} 
            onClose={() => onClose({})}
        />}

        {formats.includes("fieldset") && <LayoutDesignerFieldsetEdit
            path={path} 
            values={column.component?.fieldset} 
            onClose={() => onClose({})}
        />}

        {formats.includes("tabs") && <LayoutDesignerTabsEdit
            path={path} 
            onClose={() => onClose({})}
        />}

    </Dialog>
}