import type { LexicalCommand } from "lexical";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $insertNodes, COMMAND_PRIORITY_EDITOR, createCommand } from "lexical";
import { mergeRegister } from "@lexical/utils";
import { useEffect } from "react";
import { $createParentIndexNode, ParentIndexNode } from "../nodes/ParentIndexNode";

export const INSERT_PARENT_INDEX_COMMAND: LexicalCommand<{ length: number }> = createCommand("parentIndex");

export default function ParentIndexPlugin(): JSX.Element | null {
    const [editor] = useLexicalComposerContext();

    useEffect(() => {
        if (!editor.hasNodes([ParentIndexNode])) {
            throw new Error('ParentIndexPlugin: ParentIndexNode not registered on editor (initialConfig.nodes)');
        }

        return mergeRegister(
            editor.registerCommand<{ length: number }>(
                INSERT_PARENT_INDEX_COMMAND,
                (payload) => {
                    const node = $createParentIndexNode(payload.length);
                    $insertNodes([node]);
                    return true;
                },
                COMMAND_PRIORITY_EDITOR,
            ),
        );
    }, [editor]);

    return null;
}
