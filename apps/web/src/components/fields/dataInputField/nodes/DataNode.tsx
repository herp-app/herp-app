import { $applyNodeReplacement, $getNodeByKey, DecoratorNode } from 'lexical';
import type { DOMConversionMap, DOMConversionOutput, DOMExportOutput, EditorConfig, LexicalEditor, LexicalNode, NodeKey, SerializedLexicalNode, Spread } from 'lexical';
import PillComponent from './PillComponent';
import type { PillParamDef, PillParams } from './PillComponent';


/**
 * Fallback modes that map onto the prefixes the herp-expressions resolver
 * recognises (see {@link file://./../../../../../../packages/herp-expressions/src/resolver.ts}):
 *   - `debug`   → `defaultValue:Could not resolve <key>:<path>` — visible diagnostic placeholder.
 *   - `default` → `defaultValue:<value>` — renders the configured literal.
 *   - `error`   → `error:<message>` — throws at resolution time.
 *   - `empty`   → empty string — resolves to `undefined`.
 */
type FallbackMode = 'debug' | 'default' | 'error' | 'empty';

const DEBUG_FALLBACK_RE = /^Could not resolve [^:]+:[^ ]* ?$/;

function parseFallback(raw: string): { mode: FallbackMode; value: string } {
    if (raw === '') return { mode: 'empty', value: '' };
    if (raw.startsWith('error:')) return { mode: 'error', value: raw.slice('error:'.length) };
    if (raw.startsWith('defaultValue:')) {
        const value = raw.slice('defaultValue:'.length);
        if (DEBUG_FALLBACK_RE.test(value)) return { mode: 'debug', value: '' };
        return { mode: 'default', value };
    }
    return { mode: 'default', value: raw };
}

function buildFallback(mode: FallbackMode, value: string, contextKey: string, path: string): string {
    switch (mode) {
        case 'debug':   return `defaultValue:Could not resolve ${contextKey}:${path} `;
        case 'default': return `defaultValue:${value}`;
        case 'error':   return `error:${value || `Could not resolve ${contextKey}:${path}`}`;
        case 'empty':   return '';
    }
}

const FALLBACK_MODE_DEF: PillParamDef = {
    key: 'mode',
    type: 'select',
    tooltip: 'Fallback mode when the context value is missing',
    options: [
        { label: 'Debug',   value: 'debug' },
        { label: 'Default', value: 'default' },
        { label: 'Error',   value: 'error' },
        { label: 'Empty',   value: 'empty' },
    ],
};
const FALLBACK_VALUE_DEF: PillParamDef = {
    key: 'value',
    type: 'text',
    tooltip: 'Fallback value / error message',
    placeholder: 'value',
    width: 12,
};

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

  decorate(editor: LexicalEditor, _config: EditorConfig): JSX.Element {
    const nodeKey = this.getKey();
    const contextKey = this.getContextKey();
    const path = this.getPath();
    const { mode, value } = parseFallback(this.__fallback);
    // For modes without a value the inline text input is irrelevant; drop it
    // from the param defs so the pill renders compactly.
    const paramDefs: PillParamDef[] = (mode === 'debug' || mode === 'empty')
        ? [FALLBACK_MODE_DEF]
        : [FALLBACK_MODE_DEF, FALLBACK_VALUE_DEF];
    const params: PillParams = { mode, value };
    return (
      <PillComponent
        expressionType="context"
        label={`${contextKey}:${path}`}
        paramDefs={paramDefs}
        params={params}
        collapsible
        onUpdate={(next) => {
          editor.update(() => {
            const node = $getNodeByKey(nodeKey) as DataNode | null;
            if (!node) return;
            const nextMode = (String(next.mode) as FallbackMode);
            const nextValue = String(next.value ?? '');
            const writable = node.getWritable();
            writable.__fallback = buildFallback(nextMode, nextValue, contextKey, path);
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

export function $createDataNode(contextKey: string, path: string, fallback: string): DataNode {
  return $applyNodeReplacement(new DataNode(contextKey, path, fallback));
}

export function $isDataNode(
  node: DataNode | LexicalNode | null | undefined,
): node is DataNode {
  return node instanceof DataNode;
}
