import type { NodeProps } from 'reactflow';
import type { INodeData } from '../workflowInterfaces';
import { Position } from 'reactflow';
import NodeDisplay, { NodeDisplayError, NodeDisplayHandle, NodeDisplayIcon, NodeDisplayText } from '../ui/NodeDisplay';
import { NodeType } from './NodeRegistry';


export default function DataNode({ data, selected }: NodeProps<INodeData>) {
  return (
    <>
        <NodeDisplayHandle type="target" position={Position.Left} id="a"  nodeType={NodeType.data} />
        <DataNodePreview data={data} selected={selected} />
        <NodeDisplayHandle type="source" position={Position.Right} id="b"  nodeType={NodeType.data} />
    </>
  );
}

export function DataNodePreview(props: {data: INodeData, small?: boolean, selected?: boolean}) {
    const {data, small, selected} = props;

    return <NodeDisplay 
            nodeType={NodeType.data} 
            size={small ? "small" : "large"} 
            selected={selected}
        >
            <NodeDisplayIcon icon={data.nodeReference.icon ? data.nodeReference.icon : "data_thresholding"} />
            <NodeDisplayText label={data.nodeReference.label} />
            <NodeDisplayError errorText={data.error} />
        </NodeDisplay>
}