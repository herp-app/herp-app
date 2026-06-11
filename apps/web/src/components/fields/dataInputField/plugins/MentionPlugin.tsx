import type { LexicalCommand } from "lexical";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $insertNodes, COMMAND_PRIORITY_EDITOR, createCommand } from "lexical";
import { mergeRegister } from "@lexical/utils";
import { useEffect } from "react";
import { $createMentionNode, MentionNode } from "../nodes/MentionNode";

export interface InsertMentionPayload {
    /** Mentioned user's hid, or the literal "all" for @all. */
    userId: string;
    /** Display username captured at insert time. */
    label: string;
}

export const INSERT_MENTION_COMMAND: LexicalCommand<InsertMentionPayload> = createCommand("mention");

export default function MentionPlugin(): JSX.Element | null {
    const [editor] = useLexicalComposerContext();

    useEffect(() => {
        if (!editor.hasNodes([MentionNode])) {
            throw new Error('MentionPlugin: MentionNode not registered on editor (initialConfig.nodes)');
        }

        return mergeRegister(
            editor.registerCommand<InsertMentionPayload>(
                INSERT_MENTION_COMMAND,
                (payload) => {
                    const node = $createMentionNode(payload.userId, payload.label);
                    $insertNodes([node]);
                    return true;
                },
                COMMAND_PRIORITY_EDITOR,
            ),
        );
    }, [editor]);

    return null;
}
