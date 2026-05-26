import type { LexicalCommand } from "lexical";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $insertNodes, COMMAND_PRIORITY_EDITOR, createCommand,  } from "lexical";
import { mergeRegister } from "@lexical/utils";
import { useEffect } from "react";
import { $createDataNode, DataNode } from "../nodes/DataNode";

export const INSERT_DATA_COMMAND: LexicalCommand<{contextKey: string, path: string, fallback: string}> = createCommand("data");

export default function DataPlugin(): JSX.Element | null {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    if (!editor.hasNodes([DataNode])) {
      throw new Error('DataPlugin: DataNode not registered on editor (initialConfig.nodes)');
    }

    return mergeRegister(
        editor.registerCommand<{contextKey: string, path: string, fallback: string}>(
            INSERT_DATA_COMMAND,
            (payload) => {
                const dataNode = $createDataNode(payload.contextKey, payload.path, payload.fallback);
                $insertNodes([dataNode]);
                return true;
            },
            COMMAND_PRIORITY_EDITOR,
        ),
    );
  }, [editor]);

  return null;
}