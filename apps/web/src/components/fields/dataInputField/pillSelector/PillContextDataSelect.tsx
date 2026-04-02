import type { PillSelectorProps } from "./PillSelector";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { INSERT_DATA_COMMAND } from "../plugins/DataPlugin";
import { Box, Typography } from "@mui/material";
import { useDataContext } from "../../../../app/dataContext/DataContext";
import { eachFieldDeep, isDataCompatible } from "../../../../utils/schemasUtils";
import { TreeItem, TreeView } from "@mui/x-tree-view";
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import LabelIcon from '@mui/icons-material/Label';



export default function PillContextDataSelect(props: PillSelectorProps) {
    const { acceptData, query } = props;
    const [editor] = useLexicalComposerContext();
    const {data} = useDataContext();
    const queryLower = query?.toLowerCase() ?? '';

    const onClickAddData = (contextKey: string, path: string) => {
        editor.dispatchCommand(INSERT_DATA_COMMAND, {
            contextKey,
            path,
            fallback: `defaultValue:Could not resolve ${contextKey}:${path} `,
        });
    }

    return <>
    <TreeView
        aria-label="context data navigation"
        defaultCollapseIcon={<ExpandMoreIcon />}
        defaultExpandIcon={<ChevronRightIcon />}
      >
            {data && Object.keys(data).filter(k => !k.startsWith('_')).map((contextKey) => {
                let output: JSX.Element[] = [];
                const schema = data[contextKey].schema;
                if (schema) {
                    eachFieldDeep(schema, (path, fieldName, field) => {
                        const fullPath = contextKey + ":" + path.join(".");
                        // Filter by query if present
                        if (queryLower && !fullPath.toLowerCase().includes(queryLower) && !fieldName.toLowerCase().includes(queryLower)) {
                            return;
                        }
                        const disabled = !isDataCompatible(field, acceptData);
                        output.push(<TreeItem
                            nodeId={contextKey + "." + path.join(".")}
                            key={path.join(".")}
                            onClick={() => {
                                if (!disabled) {
                                    onClickAddData(contextKey, "/" + path.join("."));
                                }
                            }}
                            disabled={disabled}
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
                                    {fullPath}
                                </Typography>
                              </Box>}
                        >

                        </TreeItem>);
                    });
                }
                if (queryLower && output.length === 0) return null;
                return <TreeItem nodeId={contextKey} key={contextKey} label={contextKey}>
                    {output}
                </TreeItem>
            })}
      </TreeView>
    </>
}