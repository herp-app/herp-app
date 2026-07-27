import type { PillSelectorProps } from "./PillSelector";
import type { ContextTreeEntry } from "./contextTreeItems";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { INSERT_DATA_COMMAND } from "../plugins/DataPlugin";
import { Box, Tooltip, Typography } from "@mui/material";
import { useMergedDataContext } from "../../../../app/dataContext/DataContext";
import { useAvailableContracts } from "../../../../app/dataContext/ConfigContext";
import { contextSchemaTree, flattenContextTree, matchesQuery } from "./contextTreeItems";
import { TreeItem, TreeView } from "@mui/x-tree-view";
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import LabelIcon from '@mui/icons-material/Label';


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

    const rowLabel = (contextKey: string, entry: ContextTreeEntry, text: string) => {
        const labelNode = (
            <Box
                sx={{
                    display: 'flex',
                    alignItems: 'center',
                    p: 0.5,
                    pr: 0,
                    ...(entry.disabled ? { color: 'text.disabled' } : {}),
                }}
                onClick={(event) => {
                    if (entry.disabled) {
                        // No stopPropagation: an incompatible PARENT still
                        // expands through the TreeItem's own content handler.
                        handleDisabledClick(contextKey, entry.path, entry.reason ?? '');
                        return;
                    }
                    event.stopPropagation(); // insert only — expansion stays on the chevron
                    onClickAddData(contextKey, "/" + entry.path);
                }}
            >
                <Box component={LabelIcon} color="inherit" sx={{ mr: 1 }} />
                <Typography variant="body2" sx={{ fontWeight: 'inherit' }}>
                    {text}
                </Typography>
                {entry.caption && (
                    <Typography variant="caption" color="text.secondary" sx={{ ml: 1 }}>
                        {entry.caption}
                    </Typography>
                )}
            </Box>
        );
        return entry.disabled
            ? <Tooltip title={entry.reason ?? ''} placement="right" arrow>{labelNode}</Tooltip>
            : labelNode;
    };

    // Nested browse mode: one TreeItem per field, human label + technical
    // caption. Incompatible fields stay visible (their children may match)
    // but are not insertable.
    const renderEntry = (contextKey: string, entry: ContextTreeEntry): JSX.Element => (
        <TreeItem
            nodeId={contextKey + "." + entry.path}
            key={entry.path}
            label={rowLabel(contextKey, entry, entry.label)}
        >
            {entry.children.map((child) => renderEntry(contextKey, child))}
        </TreeItem>
    );

    // Query mode: flat hit list with the technical full path as row text —
    // the tree collapses into results, like the picker always behaved.
    const renderFlatMatches = (contextKey: string, tree: ContextTreeEntry[]): JSX.Element[] =>
        flattenContextTree(tree)
            .filter((entry) => matchesQuery(entry, contextKey, queryLower))
            .map((entry) => (
                <TreeItem
                    nodeId={contextKey + "." + entry.path}
                    key={entry.path}
                    label={rowLabel(contextKey, { ...entry, caption: undefined }, contextKey + ":" + entry.path)}
                />
            ));

    return <>
    <TreeView
        aria-label="context data navigation"
        defaultCollapseIcon={<ExpandMoreIcon />}
        defaultExpandIcon={<ChevronRightIcon />}
      >
            {data && Object.keys(data).filter(k => !k.startsWith('_') && contextKeyAllowed(k)).map((contextKey) => {
                const schema = data[contextKey].schema;
                const tree = schema ? contextSchemaTree(schema, acceptData) : [];

                // No schema fields but the context still has values — expose the
                // context root itself as a clickable leaf so users can insert
                // the whole value. Without this, the parent TreeItem would be a
                // folder with no children and clicks would silently no-op.
                if (tree.length === 0 && data[contextKey].values && Object.keys(data[contextKey].values).filter(k => k !== '_hid').length > 0) {
                    const matchesRootQuery = !queryLower || contextKey.toLowerCase().includes(queryLower);
                    if (matchesRootQuery) {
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

                const children = queryLower
                    ? renderFlatMatches(contextKey, tree)
                    : tree.map((entry) => renderEntry(contextKey, entry));
                if (queryLower && children.length === 0) return null;
                return <TreeItem nodeId={contextKey} key={contextKey} label={contextKey}>
                    {children}
                </TreeItem>
            })}
      </TreeView>
    </>
}
