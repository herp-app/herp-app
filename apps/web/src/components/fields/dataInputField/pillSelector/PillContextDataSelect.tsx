import type { PillSelectorProps } from "./PillSelector";
import type { IField } from "herp-types";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { INSERT_DATA_COMMAND } from "../plugins/DataPlugin";
import { Box, Tooltip, Typography } from "@mui/material";
import { useMergedDataContext } from "../../../../app/dataContext/DataContext";
import { useAvailableContracts } from "../../../../app/dataContext/ConfigContext";
import { eachFieldDeep, isDataCompatible } from "../../../../utils/schemasUtils";
import { TreeItem, TreeView } from "@mui/x-tree-view";
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import LabelIcon from '@mui/icons-material/Label';


function describeIncompatibility(source: IField | undefined, target: PillSelectorProps['acceptData']): string {
    const targetType = (target as IField | undefined)?.fieldType;
    const sourceType = source?.fieldType;
    if (!sourceType || !targetType) {
        return 'Source or target field type missing';
    }
    return `Source ${sourceType} not assignable to target ${targetType}`;
}


export default function PillContextDataSelect(props: PillSelectorProps) {
    const { acceptData, query, scope } = props;
    const [editor] = useLexicalComposerContext();
    const {data} = useMergedDataContext();
    const available = useAvailableContracts();
    const queryLower = query?.toLowerCase() ?? '';

    // When an enclosing ConfigContext declares the contracts, gate by its
    // explicit allowlist (kills designer scaffolding leaks); otherwise fall back
    // to the legacy `dataInputScope` regex.
    const contextKeyAllowed = (key: string): boolean => {
        if (available) {
            if (!available.keys.has(key)) return false;
            if (available.exclude.some(re => re.test(key))) return false;
            return true;
        }
        if (scope?.contextKeys && scope.contextKeys.length > 0) {
            if (!scope.contextKeys.some(re => re.test(key))) return false;
        }
        if (scope?.excludeContextKeys && scope.excludeContextKeys.some(re => re.test(key))) {
            return false;
        }
        return true;
    };

    const onClickAddData = (contextKey: string, path: string) => {
        // Default fallback inserts a diagnostic placeholder. Users can change
        // the fallback mode/value inline on the inserted pill via its gear
        // toggle — see DataNode.tsx.
        editor.dispatchCommand(INSERT_DATA_COMMAND, {
            contextKey,
            path,
            fallback: `defaultValue:Could not resolve ${contextKey}:${path} `,
        });
    }

    const handleDisabledClick = (contextKey: string, path: string, reason: string) => {
        if (import.meta.env?.DEV) {
            console.warn(`[PillContextDataSelect] click on ${contextKey}:${path} dropped — ${reason}`);
        }
    };

    return <>
    <TreeView
        aria-label="context data navigation"
        defaultCollapseIcon={<ExpandMoreIcon />}
        defaultExpandIcon={<ChevronRightIcon />}
      >
            {data && Object.keys(data).filter(k => !k.startsWith('_') && contextKeyAllowed(k)).map((contextKey) => {
                let output: JSX.Element[] = [];
                const schema = data[contextKey].schema;
                let hasFields = false;
                if (schema) {
                    eachFieldDeep(schema, (path, fieldName, field) => {
                        hasFields = true;
                        const fullPath = contextKey + ":" + path.join(".");
                        // Filter by query if present
                        if (queryLower && !fullPath.toLowerCase().includes(queryLower) && !fieldName.toLowerCase().includes(queryLower)) {
                            return;
                        }
                        const disabled = !isDataCompatible(field, acceptData);
                        const reason = disabled ? describeIncompatibility(field, acceptData) : '';
                        const labelNode = (<Box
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
                              </Box>);
                        output.push(<TreeItem
                            nodeId={contextKey + "." + path.join(".")}
                            key={path.join(".")}
                            onClick={() => {
                                if (disabled) {
                                    handleDisabledClick(contextKey, path.join("."), reason);
                                    return;
                                }
                                onClickAddData(contextKey, "/" + path.join("."));
                            }}
                            disabled={disabled}
                            label={disabled
                                ? <Tooltip title={reason} placement="right" arrow>{labelNode}</Tooltip>
                                : labelNode}
                        >

                        </TreeItem>);
                    });
                }

                // No schema fields but the context still has values — expose the
                // context root itself as a clickable leaf so users can insert
                // the whole value. Without this, the parent TreeItem would be a
                // folder with no children and clicks would silently no-op.
                if (!hasFields && data[contextKey].values && Object.keys(data[contextKey].values).filter(k => k !== '_hid').length > 0) {
                    const matchesQuery = !queryLower || contextKey.toLowerCase().includes(queryLower);
                    if (matchesQuery) {
                        return <TreeItem
                            nodeId={contextKey}
                            key={contextKey}
                            onClick={() => onClickAddData(contextKey, '/')}
                            label={<Box sx={{ display: 'flex', alignItems: 'center', p: 0.5, pr: 0 }}>
                                <Box component={LabelIcon} color="inherit" sx={{ mr: 1 }} />
                                <Typography variant="body2" sx={{ fontWeight: 'inherit', flexGrow: 1 }}>
                                    {contextKey}
                                </Typography>
                            </Box>}
                        />;
                    }
                    return null;
                }

                if (queryLower && output.length === 0) return null;
                return <TreeItem nodeId={contextKey} key={contextKey} label={contextKey}>
                    {output}
                </TreeItem>
            })}
      </TreeView>
    </>
}