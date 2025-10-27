import type { EditorState, SerializedElementNode, SerializedLexicalNode, SerializedTextNode } from "lexical";
import type { SerializedDataNode } from "../nodes/DataNode";
import type { SerializedDateNode } from "../nodes/DateNode";
import { isOfType } from "../../../../utils/helper";

export type SerializedNodes = SerializedLexicalNode | SerializedElementNode<SerializedLexicalNode | SerializedDataNode | SerializedTextNode> | SerializedDataNode | SerializedTextNode;

export default function lexicalToHerpStringifier(editorState: EditorState): string {
    const state = editorState.toJSON();
    let output = "";
    const runner = (node: SerializedNodes) => {
        if (isOfType<SerializedElementNode>(node, "children")) {
            node.children.forEach(runner);
        }

        if (isOfType<SerializedDataNode>(node, "type", "data")) {
            output += `{{context(${node.contextKey}:${node.path},${node.fallback})}}`
        }

        if (isOfType<SerializedDateNode>(node, "type", "date")) {
            output += `{{date(${node.dateType})}}`
        }

        if (isOfType<SerializedTextNode>(node, "type", "text")) {
            output += node.text;    
        }

    }

    runner(state.root);

    return output;
}