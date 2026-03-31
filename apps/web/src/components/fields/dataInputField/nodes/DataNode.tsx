import { $applyNodeReplacement, DecoratorNode } from 'lexical';
import type { DOMConversionMap, DOMConversionOutput, DOMExportOutput, EditorConfig, LexicalEditor, LexicalNode, NodeKey, SerializedLexicalNode, Spread } from 'lexical';
import PillComponent from './PillComponent';

function convertDataElement(
    domNode: HTMLSpanElement,
): DOMConversionOutput | null {
    const contextKey = domNode.getAttribute('data-lexical-data-contextKey');
    const path = domNode.getAttribute('data-lexical-data-path');
    const fallback = domNode.getAttribute('data-lexical-data-fallback');
    if (contextKey && path && fallback) {
        const node = $createDataNode(contextKey, path, fallback);
        return {node};
    }
    return null;
}

export type SerializedDataNode = Spread<
  {
    contextKey: string;
    path: string;
    fallback: string;
    type: 'data';
  },
  SerializedLexicalNode
>;

export class DataNode extends DecoratorNode<JSX.Element> {
    __contextKey: string;
    __path: string;
    __fallback: string;

    static getType(): string {
        return 'data';
    }

    static clone(node: DataNode): DataNode {
        return new DataNode(node.__contextKey, node.__path, node.__fallback, node.__key);
    }

    afterCloneFrom(prevNode: this): void {
        super.afterCloneFrom(prevNode);
        this.__contextKey = prevNode.__contextKey;
        this.__path = prevNode.__path;
        this.__fallback = prevNode.__fallback;
    }

    static importJSON(serializedNode: SerializedDataNode): DataNode {
        return $createDataNode(serializedNode.contextKey, serializedNode.path, serializedNode.fallback);
    }

    updateFromJSON(serializedNode: SerializedDataNode): this {
        return super.updateFromJSON(serializedNode);
    }

    exportJSON(): SerializedDataNode {
        return {
            ...super.exportJSON(),
            contextKey: this.getContextKey(),
            path: this.getPath(),
            fallback: this.getError(),
            type: 'data',
        };
    }

    static importDOM(): DOMConversionMap<HTMLSpanElement> | null {
        return {
        span: (domNode: HTMLSpanElement) => {
            if (!domNode.hasAttribute('data-lexical-data-contextKey')) {
                return null;
            }
            return {
                conversion: convertDataElement,
                priority: 0,
            };
        },
        };
    }

  exportDOM(): DOMExportOutput {
    const element = document.createElement('span');
    element.setAttribute('data-lexical-data-contextKey', this.__contextKey);
    element.setAttribute('data-lexical-data-path', this.__path);
    element.setAttribute('data-lexical-data-fallback', this.__fallback);
    return {element};
  }

  constructor(contextKey: string, path: string, fallback: string , key?: NodeKey) {
    super(key);
    this.__contextKey = contextKey;
    this.__path = path;
    this.__fallback = fallback;
  }

  getContextKey(): string {
    return this.__contextKey;
  }
  getPath(): string {
    return this.__path;
  }
  getError(): string {
    return this.__fallback;
  }

  decorate(_editor: LexicalEditor, _config: EditorConfig): JSX.Element {
    return (
      <PillComponent
        expressionType="context"
        label={`${this.getContextKey()}:${this.getPath()}`}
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

export function $createDataNode(contextKey: string, path: string, fallback: string): DataNode {
  return $applyNodeReplacement(new DataNode(contextKey, path, fallback));
}

export function $isDataNode(
  node: DataNode | LexicalNode | null | undefined,
): node is DataNode {
  return node instanceof DataNode;
}
