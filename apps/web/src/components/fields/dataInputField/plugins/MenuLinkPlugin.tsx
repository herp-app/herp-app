import type { LexicalCommand } from "lexical";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $insertNodes, COMMAND_PRIORITY_EDITOR, createCommand } from "lexical";
import { mergeRegister } from "@lexical/utils";
import { useEffect } from "react";
import { $createMenuLinkNode, MenuLinkNode } from "../nodes/MenuLinkNode";

export interface InsertMenuLinkPayload {
    menuHid: string;
    text: string;
    style: 'link' | 'button';
}

export const INSERT_MENU_LINK_COMMAND: LexicalCommand<InsertMenuLinkPayload> = createCommand("menuLink");

export default function MenuLinkPlugin(): JSX.Element | null {
    const [editor] = useLexicalComposerContext();

    useEffect(() => {
        if (!editor.hasNodes([MenuLinkNode])) {
            throw new Error('MenuLinkPlugin: MenuLinkNode not registered on editor (initialConfig.nodes)');
        }

        return mergeRegister(
            editor.registerCommand<InsertMenuLinkPayload>(
                INSERT_MENU_LINK_COMMAND,
                (payload) => {
                    const node = $createMenuLinkNode(payload.menuHid, payload.text, payload.style);
                    $insertNodes([node]);
                    return true;
                },
                COMMAND_PRIORITY_EDITOR,
            ),
        );
    }, [editor]);

    return null;
}
