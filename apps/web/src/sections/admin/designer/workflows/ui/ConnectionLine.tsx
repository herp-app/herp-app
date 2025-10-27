import type { ConnectionLineComponentProps, Node } from "reactflow";
import { useRef, useState } from "react";
import { getBezierPath } from "reactflow";
import useInterval from "../../../../../utils/useInterval";
import { useTheme } from "@mui/material";
import { AddNodePreview } from "../nodes/AddNode";
import { NodeType } from "../nodes/NodeRegistry";
import generateTemporaryHid from "../../../../../utils/generateTemporaryHid";

export interface IConnectionLineNewNode {fromNode: Node | undefined, toX: number, toY: number, newNode: boolean};

export default function ConnectionLine  ({
    fromX,
    fromY,
    fromPosition,
    fromNode,
    toX,
    toY,
    toPosition,
    connectionStatus,
    newNodeCallback,
  }: ConnectionLineComponentProps & {newNodeCallback: (args: IConnectionLineNewNode) => void;}) {
    const theme = useTheme();
    const [edgePath] = getBezierPath({
        sourceX: fromX,
        sourceY: fromY,
        sourcePosition: fromPosition,
        targetX: toX,
        targetY: toY,
        targetPosition: toPosition,
    });
    const lastMouseCoordinates = useRef<{x: number; y: number}>({x: 0, y: 0});
    const [showNew, setShowNew] = useState(false);
    const accuracy = 10;
    const element = useRef<any>();

    useInterval(() => {
        const distance = Math.hypot(Math.abs(toX - lastMouseCoordinates.current.x), Math.abs(toY - lastMouseCoordinates.current.y));
        if (distance > accuracy && connectionStatus !== "valid") {
            lastMouseCoordinates.current = {x: toX, y: toY};
            setShowNew(false);
        } else {
            setShowNew(true);
        }
    }, 200);

    let shouldShow = showNew;
    const distanceNow = Math.hypot(Math.abs(toX - lastMouseCoordinates.current.x), Math.abs(toY - lastMouseCoordinates.current.y));
    if (distanceNow > accuracy) {
        shouldShow = false;
    }

    const rectWidth = 200;
    const rectHeight = 104;

    newNodeCallback({fromNode, toX, toY: toY - (rectHeight / 2), newNode: shouldShow});

    return (
      <g>
        <path
          fill="none"
          stroke={theme.palette.text.primary}
          strokeWidth={1.5}
          className="animated"
          d={edgePath}
          ref={element}
        />
         {shouldShow && <foreignObject x={toX} y={toY - (rectHeight / 2)} width={rectWidth} height={rectHeight}>
            <AddNodePreview 
                    data={{
                        nodeReference: {
                            _hid: "new",
                             type: "nodeTypeMeta", 
                             bundle: "system", 
                             name: "new", 
                             label: "Add Node", 
                             nodeType: NodeType.add
                        }, 
                        configurationData: {
                            _hid: generateTemporaryHid("NodeConfiguration"),
                        }
                    }}
                 />
         </foreignObject>}
      </g>
    );
  };