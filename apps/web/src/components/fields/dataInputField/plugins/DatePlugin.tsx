import type { LexicalCommand } from "lexical";
import type { DateTypes } from "../nodes/DateNode";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $insertNodes, COMMAND_PRIORITY_EDITOR, createCommand,  } from "lexical";
import { mergeRegister } from "@lexical/utils";
import { useEffect } from "react";
import { $createDateNode, DateNode } from "../nodes/DateNode";

export const INSERT_DATE_COMMAND: LexicalCommand<{dateType: DateTypes}> = createCommand("date");

export default function DatePlugin(): JSX.Element | null {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    if (!editor.hasNodes([DateNode])) {
      throw new Error('DataPlugin: DataNode not registered on editor (initialConfig.nodes)');
    }

    return mergeRegister(
        editor.registerCommand<{dateType: DateTypes}>(
            INSERT_DATE_COMMAND,
            (payload) => {
                const dataNode = $createDateNode(payload.dateType);
                $insertNodes([dataNode]);
                return true;
            },
            COMMAND_PRIORITY_EDITOR,
        ),
    );
  }, [editor]);

  return null;
}