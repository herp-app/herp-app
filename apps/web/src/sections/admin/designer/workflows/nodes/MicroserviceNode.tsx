import type { NodeProps } from 'reactflow';
import type { INodeData } from '../workflowInterfaces';
import { Position } from 'reactflow';
import NodeDisplay, { NodeDisplayError, NodeDisplayHandle, NodeDisplayIcon, NodeDisplayText } from '../ui/NodeDisplay';
import { NodeType } from './NodeRegistry';


export default function MicroserviceNode({ data, selected }: NodeProps<INodeData>) {
  return (
    <>
        <NodeDisplayHandle type="target" position={Position.Left} id="a"  nodeType={NodeType.microservice} />
        <MicroserviceNodePreview data={data} selected={selected} />
        <NodeDisplayHandle type="source" position={Position.Right} id="b"  nodeType={NodeType.microservice} />
    </>
  );
}

export function MicroserviceNodePreview(props: {data: INodeData, small?: boolean, selected?: boolean}) {
    const {data, small, selected} = props;

    return <NodeDisplay nodeType={NodeType.microservice} size={small ? "small" : "large"} selected={selected}>
            <NodeDisplayIcon icon={data.nodeReference.icon ? data.nodeReference.icon : "sms"} />
            <NodeDisplayText label={data.nodeReference.label} />
            <NodeDisplayError errorText={data.error} />
        </NodeDisplay>
}