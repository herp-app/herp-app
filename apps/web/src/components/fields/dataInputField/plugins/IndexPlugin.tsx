import type { LexicalCommand } from "lexical";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $insertNodes, COMMAND_PRIORITY_EDITOR, createCommand } from "lexical";
import { mergeRegister } from "@lexical/utils";
import { useEffect } from "react";
import { $createIndexNode, IndexNode } from "../nodes/IndexNode";

export const INSERT_INDEX_COMMAND: LexicalCommand<{ indexName: string; length: number }> = createCommand("index");

export default function IndexPlugin(): JSX.Element | null {
    const [editor] = useLexicalComposerContext();

    useEffect(() => {
        if (!editor.hasNodes([IndexNode])) {
            throw new Error('IndexPlugin: IndexNode not registered on editor (initialConfig.nodes)');
        }

        return mergeRegister(
            editor.registerCommand<{ indexName: string; length: number }>(
                INSERT_INDEX_COMMAND,
                (payload) => {
                    const node = $createIndexNode(payload.indexName, payload.length);
                    $insertNodes([node]);
                    return true;
                },
                COMMAND_PRIORITY_EDITOR,
            ),
        );
    }, [editor]);

    return null;
}
