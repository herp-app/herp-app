import { Box } from '@mui/material';
import { $applyNodeReplacement, DecoratorNode } from 'lexical';
import type { DOMConversionMap, DOMConversionOutput, DOMExportOutput, EditorConfig, LexicalEditor, LexicalNode, NodeKey, SerializedLexicalNode, Spread } from 'lexical';

export type DataComponentProps = Readonly<{
    nodeKey: NodeKey;
    contextKey: string;
    path: string;
    fallback: string;
}>;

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

function DataComponent({
    contextKey,
    path,
    fallback,
}: DataComponentProps) {
  return (
    <Box
        component={"span"}
        sx={{
            display: "inline-block",
            backgroundColor: "primary.main",
            borderRadius: 2,
            padding: 0.35,
            userSelect: "text",
            caretColor: "purple",
            cursor: "default",
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
        }}
    >
        {contextKey}:{path}
    </Box>
  );
}

export type SerializedDataNode = Spread<
  {
    contextKey: string;
    path: string;
    fallback: string;
    type: 'data';
    version: 1;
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

    static importJSON(serializedNode: SerializedDataNode): DataNode {
        const node = $createDataNode(serializedNode.contextKey, serializedNode.path, serializedNode.fallback);
        return node;
    }

    exportJSON(): SerializedDataNode {
        return {
            contextKey: this.getContextKey(),
            path: this.getPath(),
            fallback: this.getError(),
            type: 'data',
            version: 1,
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

  decorate(editor: LexicalEditor, config: EditorConfig): JSX.Element {
    return (
      <DataComponent
        nodeKey={this.getKey()}
        contextKey={this.getContextKey()}
        path={this.getPath()}
        fallback={this.getError()}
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