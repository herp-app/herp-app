import type { NodeProps } from 'reactflow';
import type { INodeData } from '../workflowInterfaces';
import { Position } from 'reactflow';
import NodeDisplay, { NodeDisplayError, NodeDisplayHandle, NodeDisplayIcon, NodeDisplayText } from '../ui/NodeDisplay';
import { NodeType } from './NodeRegistry';


export default function UtilityNode({ data, selected }: NodeProps<INodeData>) {
  return (
    <>
        <NodeDisplayHandle type="target" position={Position.Left} id="a"  nodeType={NodeType.utility} />
        <UtilityNodePreview data={data} selected={selected} />
        <NodeDisplayHandle type="source" position={Position.Right} id="b"  nodeType={NodeType.utility} />
    </>
  );
}

export function UtilityNodePreview(props: {data: INodeData, small?: boolean, selected?: boolean}) {
    const {data, small, selected} = props;

    return <NodeDisplay nodeType={NodeType.utility} size={small ? "small" : "large"} selected={selected}>
            <NodeDisplayIcon icon={data.nodeReference.icon ? data.nodeReference.icon : "accessibility"} />
            <NodeDisplayText label={data.nodeReference.label} />
            <NodeDisplayError errorText={data.error} />
        </NodeDisplay>
}