import type { EditorState, SerializedElementNode, SerializedLexicalNode, SerializedTextNode } from "lexical";
import type { SerializedDataNode } from "../nodes/DataNode";
import type { SerializedDateNode } from "../nodes/DateNode";
import type { SerializedIndexNode } from "../nodes/IndexNode";
import type { SerializedConfigNode } from "../nodes/ConfigNode";
import type { SerializedGenerateNode } from "../nodes/GenerateNode";
import type { SerializedParentIndexNode } from "../nodes/ParentIndexNode";
import type { SerializedMenuLinkNode } from "../nodes/MenuLinkNode";
import type { SerializedMentionNode } from "../nodes/MentionNode";
import type { SerializedTranslateNode } from "../nodes/TranslateNode";
import { stringify } from "herp-expressions";
import type { Expression } from "herp-expressions";
import { isOfType } from "../../../../utils/helper";
import { dataPillExpression } from "./dataPillTransform";

/**
 * @file Serializes a DataInput editor state into a herp-expressions template string: each pill node
 * becomes its expression (an index with its scope), text stays text.
 */

export type SerializedNodes = SerializedLexicalNode | SerializedElementNode<SerializedLexicalNode | SerializedDataNode | SerializedTextNode> | SerializedDataNode | SerializedTextNode;

function lexicalNodeToExpression(node: SerializedNodes): Expression | null {
    if (isOfType<SerializedDataNode>(node, "type", "data")) {
        return dataPillExpression(node.contextKey, node.path, node.fallback, node.transform);
    }
    if (isOfType<SerializedDateNode>(node, "type", "date")) {
        return { type: 'date', dateType: node.dateType };
    }
    if (isOfType<SerializedIndexNode>(node, "type", "index")) {
        return { type: 'index', indexName: node.indexName, length: node.length, ...(node.scope?.length ? { scope: node.scope } : {}) };
    }
    if (isOfType<SerializedConfigNode>(node, "type", "config")) {
        return { type: 'config', path: node.path };
    }
    if (isOfType<SerializedGenerateNode>(node, "type", "generate")) {
        return { type: 'generate', length: node.length, characters: node.characters };
    }
    if (isOfType<SerializedParentIndexNode>(node, "type", "parentIndex")) {
        return { type: 'parentIndex', length: node.length };
    }
    if (isOfType<SerializedMenuLinkNode>(node, "type", "menuLink")) {
        return { type: 'menuLink', menuHid: node.menuHid, text: node.text, style: node.style };
    }
    if (isOfType<SerializedMentionNode>(node, "type", "mention")) {
        return { type: 'mention', userId: node.userId, label: node.label };
    }
    if (isOfType<SerializedTranslateNode>(node, "type", "translate")) {
        return { type: 'translate', text: node.text, replacer: node.replacer };
    }
    if (isOfType<SerializedTextNode>(node, "type", "text")) {
        return { type: 'text', text: node.text };
    }
    return null;
}

function collectExpressions(node: SerializedNodes): Expression[] {
    const expressions: Expression[] = [];
    if (isOfType<SerializedElementNode>(node, "children")) {
        for (const child of node.children) {
            expressions.push(...collectExpressions(child as SerializedNodes));
        }
    }
    const expr = lexicalNodeToExpression(node);
    if (expr) {
        expressions.push(expr);
    }
    return expressions;
}

export default function lexicalToHerpStringifier(editorState: EditorState): string {
    const state = editorState.toJSON();
    const expressions = collectExpressions(state.root as SerializedNodes);
    return stringify(expressions);
}
