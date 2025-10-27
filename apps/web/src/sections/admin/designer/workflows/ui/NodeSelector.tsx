import type { Dictionary } from "lodash";
import type { INodeTypeMeta } from "../workflowInterfaces";
import React, { useMemo, useState } from "react";
import { Box, Card, InputAdornment, List, ListItemButton, ListSubheader, TextField, Tooltip, Typography } from "@mui/material";
import useContent from "../../../../../utils/useContent";
import { groupBy } from "lodash";
import { NodeType, availableNodesPreview } from "../nodes/NodeRegistry";
import { useWorkflowDesignerDispatch } from "../WorkflowDesignerContext";
import generateTemporaryHid from "../../../../../utils/generateTemporaryHid";
import { capitalizeFirstLetter } from "../../../../../utils/helper";
import SearchIcon from '@mui/icons-material/Search';

type NodeSelectorProps = {
    replaceId?: string;
    includeNodeTypes?: NodeType[];
    excludeNodeTypes?: NodeType[];
}

export default function NodeSelector({replaceId, includeNodeTypes, excludeNodeTypes}: NodeSelectorProps) {
    const {data: loadedNodes} = useContent<INodeTypeMeta>("/nodes");
    const dispatch = useWorkflowDesignerDispatch();
    const [search, setSearch] = useState<string>("");

    let grouped = useMemo<Dictionary<INodeTypeMeta[]>>(() => {
        if (loadedNodes) {
            let nodesToUse = loadedNodes.data;
            if (includeNodeTypes) {
                nodesToUse = nodesToUse.filter(node => includeNodeTypes.includes(node.nodeType) ? true : false);
            }
            if (excludeNodeTypes) {
                nodesToUse = nodesToUse.filter(node => excludeNodeTypes?.includes(node.nodeType) ? false : true);
            }
            return groupBy(nodesToUse.filter(node => search === "" ? true : node.label.match(new RegExp(search, "i"))), "nodeType");
        }
        return {};
    }, [search, loadedNodes, includeNodeTypes, excludeNodeTypes]);

    return <Card>
        <TextField 
            placeholder="Search"
            fullWidth
            InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon />
                  </InputAdornment>
                ),
              }}
            value={search}
            onChange={(event) => setSearch(event.currentTarget.value)}
        ></TextField>

        <List
            sx={{
                width: '100%',
                maxWidth: 360,
                bgcolor: 'background.paper',
                position: 'relative',
                overflow: 'auto',
                maxHeight: "60vh",
                padding: 0,
                '& ul': { padding: 0 },
            }}
        >

            {Object.entries(grouped).map(([nodeTypeName, nodeTypes]) => (<React.Fragment key={nodeTypeName}>                
                <ListSubheader>{capitalizeFirstLetter(nodeTypeName)}</ListSubheader>
                {nodeTypes.map(nodeType => {
                    const type: NodeType = nodeType.nodeType in NodeType ? nodeType.nodeType as NodeType : NodeType.default;
                    const Preview = availableNodesPreview[type];
                    const addNode = () => {
                        let _hid = generateTemporaryHid("NodeConfiguration");
                        dispatch({
                            type: "ADD_NODE", 
                            data: {
                                nodeReference: nodeType, 
                                configurationData: {_hid: ""}
                            }, 
                            _hid, 
                            replaceId,
                        })
                    }

                    return <ListItemButton key={nodeType._hid} onClick={addNode}>
                        <Tooltip
                            placement="right"
                            title={
                                <React.Fragment>
                                    <Typography color="inherit">{nodeType.label}</Typography>
                                    {nodeType.description}
                                </React.Fragment>
                            }
                        >
                            <Box sx={{width: "100%"}}>
                                <Preview data={{
                                        nodeReference: nodeType, 
                                        configurationData: {
                                            _hid: generateTemporaryHid("NodeConfigurationData"), 
                                        },
                                    }} 
                                    small 
                                />
                            </Box>
                        </Tooltip>
                    </ListItemButton>
                })}
            </React.Fragment>))} 
        </List>
    </Card>
}