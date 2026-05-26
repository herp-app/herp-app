import type { NodeProps } from 'reactflow';
import type { INodeData } from '../workflowInterfaces';
import { Position } from 'reactflow';
import NodeDisplay, { NodeDisplayError, NodeDisplayHandle, NodeDisplayIcon, NodeDisplayText } from '../ui/NodeDisplay';
import { NodeType } from './NodeRegistry';


export default function ActionNode({ data, selected }: NodeProps<INodeData>) {
  return (
    <>
        <NodeDisplayHandle type="target" position={Position.Left} id="a"  nodeType={NodeType.action} />
        <ActionNodePreview data={data} selected={selected} />
        <NodeDisplayHandle type="source" position={Position.Right} id="b"  nodeType={NodeType.action} />
    </>
  );
}

export function ActionNodePreview(props: {data: INodeData, small?: boolean, selected?: boolean}) {
    const {data, small, selected} = props;

    return <NodeDisplay nodeType={NodeType.action} size={small ? "small" : "large"} selected={selected}>
            <NodeDisplayIcon icon={data.nodeReference.icon} />
            <NodeDisplayText label={data.nodeReference.label} />
            <NodeDisplayError errorText={data.error} />
        </NodeDisplay>
}