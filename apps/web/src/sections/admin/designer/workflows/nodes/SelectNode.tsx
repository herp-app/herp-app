import type { NodeProps } from 'reactflow';
import type { INodeData } from '../workflowInterfaces';
import { Box, ClickAwayListener } from '@mui/material';
import { NodeToolbar, Position } from 'reactflow';
import NodeSelector from '../ui/NodeSelector';
import { useT } from '../../../../../components/translation/Translation';
import { NodeType } from './NodeRegistry';
import NodeDisplay, { NodeDisplayHandle, NodeDisplayIcon, NodeDisplayText } from '../ui/NodeDisplay';
import React from 'react';


export default function SelectNode({ data }: NodeProps<INodeData>) {

    const [showToolbar, setShowToolbar] = React.useState(false);

    const onClickAway = () => {
        setShowToolbar(false);
    }

    const onClick = () => {
        setShowToolbar(true);
    };

  return (
    <ClickAwayListener onClickAway={onClickAway}>
      <Box sx={{width: 200}}>
        <NodeToolbar className="nowheel nodrag" position={Position.Right} isVisible={showToolbar}>
            <NodeSelector 
                replaceId={data.nodeReference._hid.toString()} 
                includeNodeTypes={data.nodeReference.nodeType === NodeType.trigger ? [NodeType.trigger] : undefined}
                excludeNodeTypes={data.nodeReference.nodeType !== NodeType.trigger ? [NodeType.trigger] : undefined}
            />
        </NodeToolbar>
        <SelectNodePreview data={data} onClick={onClick} />
        
        {data.nodeReference.nodeType === NodeType.trigger && <NodeDisplayHandle type="source" position={Position.Right} id="out" nodeType={NodeType.add} />}
        {data.nodeReference.nodeType !== NodeType.trigger &&<NodeDisplayHandle type="target" position={Position.Left} id="in" nodeType={NodeType.add} />}
      </Box>
    </ClickAwayListener>
  );
}

export function SelectNodePreview(props: {data: INodeData, small?: boolean, onClick?: () => void}) {
    const t = useT();
    const {small, onClick, data} = props;

    return <NodeDisplay nodeType={NodeType.add} size={small ? "small" : "large"} onClick={onClick}>
        <NodeDisplayIcon icon="add" />
        <NodeDisplayText label={t(data.nodeReference.label)} />
    </NodeDisplay>
}