import type { LexicalCommand } from "lexical";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $insertNodes, COMMAND_PRIORITY_EDITOR, createCommand } from "lexical";
import { mergeRegister } from "@lexical/utils";
import { useEffect } from "react";
import { $createGenerateNode, GenerateNode } from "../nodes/GenerateNode";

export const INSERT_GENERATE_COMMAND: LexicalCommand<{ length: number; characters: string }> = createCommand("generate");

export default function GeneratePlugin(): JSX.Element | null {
    const [editor] = useLexicalComposerContext();

    useEffect(() => {
        if (!editor.hasNodes([GenerateNode])) {
            throw new Error('GeneratePlugin: GenerateNode not registered on editor (initialConfig.nodes)');
        }

        return mergeRegister(
            editor.registerCommand<{ length: number; characters: string }>(
                INSERT_GENERATE_COMMAND,
                (payload) => {
                    const node = $createGenerateNode(payload.length, payload.characters);
                    $insertNodes([node]);
                    return true;
                },
                COMMAND_PRIORITY_EDITOR,
            ),
        );
    }, [editor]);

    return null;
}
