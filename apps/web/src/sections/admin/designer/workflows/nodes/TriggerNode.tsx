import type { NodeProps } from 'reactflow';
import type { INodeData } from '../workflowInterfaces';
import { Position } from 'reactflow';
import NodeDisplay, { NodeDisplayError, NodeDisplayHandle, NodeDisplayIcon, NodeDisplayText } from '../ui/NodeDisplay';
import { NodeType } from './NodeRegistry';

export default function TriggerNode({ data, selected }: NodeProps<INodeData>) {

  return (
    <>
      <TriggerNodePreview data={data} selected={selected} />
      <NodeDisplayHandle type="source" position={Position.Right} id="a"  nodeType={NodeType.trigger} />
    </>
  );
}

export function TriggerNodePreview(props: {data: INodeData, small?: boolean, selected?: boolean}) {
    const {data, small, selected} = props;

    return <NodeDisplay nodeType={NodeType.trigger} size={small ? "small" : "large"} selected={selected}>
            <NodeDisplayIcon icon={data.nodeReference.icon ? data.nodeReference.icon : "start"} />
            <NodeDisplayText label={data.nodeReference.label} />
            <NodeDisplayError errorText={data.error} />
        </NodeDisplay>
}