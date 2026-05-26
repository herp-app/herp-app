import type { LexicalCommand } from "lexical";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $insertNodes, COMMAND_PRIORITY_EDITOR, createCommand } from "lexical";
import { mergeRegister } from "@lexical/utils";
import { useEffect } from "react";
import { $createConfigNode, ConfigNode } from "../nodes/ConfigNode";

export const INSERT_CONFIG_COMMAND: LexicalCommand<{ path: string }> = createCommand("config");

export default function ConfigPlugin(): JSX.Element | null {
    const [editor] = useLexicalComposerContext();

    useEffect(() => {
        if (!editor.hasNodes([ConfigNode])) {
            throw new Error('ConfigPlugin: ConfigNode not registered on editor (initialConfig.nodes)');
        }

        return mergeRegister(
            editor.registerCommand<{ path: string }>(
                INSERT_CONFIG_COMMAND,
                (payload) => {
                    const node = $createConfigNode(payload.path);
                    $insertNodes([node]);
                    return true;
                },
                COMMAND_PRIORITY_EDITOR,
            ),
        );
    }, [editor]);

    return null;
}
