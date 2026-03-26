import type {  NodeProps } from 'reactflow';
import type { INodeData } from '../workflowInterfaces';
import { Box, ClickAwayListener } from '@mui/material';
import { NodeToolbar, Position } from 'reactflow';
import NodeSelector from '../ui/NodeSelector';
import { useT } from '../../../../../components/translation/Translation';
import { useWorkflowDesignerDispatch } from '../WorkflowDesignerContext';
import { NodeType } from './NodeRegistry';
import NodeDisplay, { NodeDisplayHandle, NodeDisplayIcon, NodeDisplayText } from '../ui/NodeDisplay';


export default function AddNode({ data }: NodeProps<INodeData>) {
    const dispatch = useWorkflowDesignerDispatch();

    const onClickAway = () => {
        dispatch({type: "CLOSE_ADD_NEW_NODE"});
    }

  return (
    <ClickAwayListener onClickAway={onClickAway}>
      <Box sx={{width: 200}}>
        <NodeToolbar className="nowheel nodrag" position={Position.Right} isVisible={true}>
            <NodeSelector />
        </NodeToolbar>
        <AddNodePreview data={data} />
        <NodeDisplayHandle type="target" position={Position.Left} id="a" nodeType={NodeType.add} />
      </Box>
    </ClickAwayListener>
  );
}

export function AddNodePreview(props: {data: INodeData, small?: boolean}) {
    const t = useT();
    const {small} = props;

    return <NodeDisplay nodeType={NodeType.add} size={small ? "small" : "large"}>
        <NodeDisplayIcon icon="add" />
        <NodeDisplayText label={t("Add Node")} />
    </NodeDisplay>
}