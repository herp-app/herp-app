import type { DateTypes } from "../nodes/DateNode";
import type { PillSelectorProps } from "./PillSelector";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { Box, Typography } from "@mui/material";
import { TreeItem, TreeView } from "@mui/x-tree-view";
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import LabelIcon from '@mui/icons-material/Label';
import { INSERT_DATE_COMMAND } from "../plugins/DatePlugin";

export default function PillDateSelect(props: PillSelectorProps) {

    const [editor] = useLexicalComposerContext();

    const onClickAddData = (dateType: DateTypes) => {
        editor.dispatchCommand(INSERT_DATE_COMMAND, {
            dateType,
        });
    }

    const dateTypes: Array<{label: string; type: DateTypes}> = [
        {label: "Today", type: "now"},
        {label: "Yesterday", type: "yesterday"},
        {label: "Tomorrow", type: "tomorrow"},
    ]

    return <>
    <TreeView
        aria-label="context data navigation"
        defaultCollapseIcon={<ExpandMoreIcon />}
        defaultExpandIcon={<ChevronRightIcon />}
      >
            {dateTypes.map(({label, type}) => {
                return <TreeItem 
                nodeId={label+type} 
                key={label+type}
                onClick={() => onClickAddData(type)}
                label={ <Box
                    sx={{
                      display: 'flex',
                      alignItems: 'center',
                      p: 0.5,
                      pr: 0,
                    }}
                  >
                    <Box component={LabelIcon} color="inherit" sx={{ mr: 1 }} />
                    <Typography variant="body2" sx={{ fontWeight: 'inherit', flexGrow: 1 }}>
                       {label}
                    </Typography>
                  </Box>}
            >

            </TreeItem>
            })}
      </TreeView>
    </>
}