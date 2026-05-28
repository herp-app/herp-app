import type { LexicalCommand } from "lexical";
import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $insertNodes, COMMAND_PRIORITY_EDITOR, createCommand } from "lexical";
import { mergeRegister } from "@lexical/utils";
import { useEffect } from "react";
import { $createTranslateNode, TranslateNode } from "../nodes/TranslateNode";

export const INSERT_TRANSLATE_COMMAND: LexicalCommand<{ text: string; replacer?: Record<string, string> }> = createCommand("translate");

export default function TranslatePlugin(): JSX.Element | null {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    if (!editor.hasNodes([TranslateNode])) {
      throw new Error('TranslatePlugin: TranslateNode not registered on editor (initialConfig.nodes)');
    }

    return mergeRegister(
      editor.registerCommand<{ text: string; replacer?: Record<string, string> }>(
        INSERT_TRANSLATE_COMMAND,
        (payload) => {
          const node = $createTranslateNode(payload.text, payload.replacer ?? {});
          $insertNodes([node]);
          return true;
        },
        COMMAND_PRIORITY_EDITOR,
      ),
    );
  }, [editor]);

  return null;
}
