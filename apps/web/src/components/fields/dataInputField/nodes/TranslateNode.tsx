import { $applyNodeReplacement, $getNodeByKey, DecoratorNode } from 'lexical';
import type { EditorConfig, LexicalEditor, LexicalNode, NodeKey, SerializedLexicalNode, Spread } from 'lexical';
import TranslatePill from './TranslatePill';

/**
 * A translate region authored in the data-input editor. Rendered to look like
 * free text flowing between `{ }` braces, but is a single atomic node so the
 * inner text + replacer config round-trips cleanly as one `{{translate(blob)}}`
 * expression (see herp-expressions `TranslateExpression`). The cog on the pill
 * edits the replacer variables and plural (`{{d}}`) conditions.
 */
export type SerializedTranslateNode = Spread<
  {
    text: string;
    replacer: Record<string, string>;
    type: 'translate';
  },
  SerializedLexicalNode
>;

export class TranslateNode extends DecoratorNode<JSX.Element> {
  __text: string;
  __replacer: Record<string, string>;

  static getType(): string {
    return 'translate';
  }

  static clone(node: TranslateNode): TranslateNode {
    return new TranslateNode(node.__text, node.__replacer, node.__key);
  }

  afterCloneFrom(prevNode: this): void {
    super.afterCloneFrom(prevNode);
    this.__text = prevNode.__text;
    this.__replacer = prevNode.__replacer;
  }

  static importJSON(serializedNode: SerializedTranslateNode): TranslateNode {
    return $createTranslateNode(serializedNode.text, serializedNode.replacer ?? {});
  }

  exportJSON(): SerializedTranslateNode {
    return {
      ...super.exportJSON(),
      text: this.__text,
      replacer: this.__replacer,
      type: 'translate',
    };
  }

  constructor(text: string, replacer: Record<string, string>, key?: NodeKey) {
    super(key);
    this.__text = text;
    this.__replacer = replacer ?? {};
  }

  getTextValue(): string {
    return this.__text;
  }

  getReplacer(): Record<string, string> {
    return this.__replacer;
  }

  decorate(editor: LexicalEditor, _config: EditorConfig): JSX.Element {
    const nodeKey = this.getKey();
    return (
      <TranslatePill
        text={this.__text}
        replacer={this.__replacer}
        onChange={(nextText, nextReplacer) => {
          editor.update(() => {
            const node = $getNodeByKey(nodeKey) as TranslateNode | null;
            if (!node) return;
            const writable = node.getWritable();
            writable.__text = nextText;
            writable.__replacer = nextReplacer;
          });
        }}
      />
    );
  }

  createDOM(): HTMLElement {
    return document.createElement('span');
  }

  updateDOM(): false {
    return false;
  }
}

export function $createTranslateNode(text: string, replacer: Record<string, string> = {}): TranslateNode {
  return $applyNodeReplacement(new TranslateNode(text, replacer));
}

export function $isTranslateNode(
  node: TranslateNode | LexicalNode | null | undefined,
): node is TranslateNode {
  return node instanceof TranslateNode;
}
