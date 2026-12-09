import type { SerializedEditorState} from "lexical";
import type { SerializedNodes } from "./lexicalToHerpStringifier";
import { parse } from "herp-expressions";
import type { Expression } from "herp-expressions";

/**
 * @file Turns a herp-expressions template string into the DataInput editor state: each expression
 * becomes its pill node (an index keeps its scope), text stays text.
 */

function expressionToLexicalNode(expr: Expression) {
    switch (expr.type) {
        case 'context':
            return {
                contextKey: expr.contextKey,
                path: expr.path,
                fallback: expr.fallback,
                ...(expr.transform ? { transform: expr.transform } : {}),
                type: "data" as const,
                version: 1,
            };
        case 'date':
            return {
                dateType: expr.dateType,
                type: "date" as const,
                version: 1,
            };
        case 'index':
            return {
                indexName: expr.indexName,
                length: expr.length,
                ...(expr.scope?.length ? { scope: expr.scope } : {}),
                type: "index" as const,
                version: 1,
            };
        case 'config':
            return {
                path: expr.path,
                type: "config" as const,
                version: 1,
            };
        case 'generate':
            return {
                length: expr.length,
                characters: expr.characters,
                type: "generate" as const,
                version: 1,
            };
        case 'parentIndex':
            return {
                length: expr.length,
                type: "parentIndex" as const,
                version: 1,
            };
        case 'menuLink':
            return {
                menuHid: expr.menuHid,
                text: expr.text,
                style: expr.style,
                type: "menuLink" as const,
                version: 1,
            };
        case 'mention':
            return {
                userId: expr.userId,
                label: expr.label,
                type: "mention" as const,
                version: 1,
            };
        case 'translate':
            return {
                text: expr.text,
                replacer: expr.replacer ?? {},
                type: "translate" as const,
                version: 1,
            };
        default:
            return {
                detail: 0,
                format: 0,
                mode: "normal" as const,
                style: "",
                text: 'text' in expr ? expr.text : '',
                type: "text" as const,
                version: 1,
            };
    }
}

export default function herpStringToLexical(herpString?: string): string {
    const expressions = parse(typeof herpString === 'string' ? herpString : "");
    const state: SerializedEditorState<SerializedNodes> = {
        root: {
            direction: null,
            format: "",
            indent: 0,
            type: "root",
            version: 1,
            children: [
                {
                    children: expressions.map(expressionToLexicalNode),
                    direction: "ltr",
                    format: "",
                    indent: 0,
                    type: "paragraph",
                    version: 1,
                }
            ],
        }
    };

    return JSON.stringify(state);
}
