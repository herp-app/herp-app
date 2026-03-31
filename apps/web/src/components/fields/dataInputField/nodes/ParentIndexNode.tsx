import { $applyNodeReplacement, $getNodeByKey, DecoratorNode } from 'lexical';
import type { DOMConversionMap, DOMConversionOutput, DOMExportOutput, EditorConfig, LexicalEditor, LexicalNode, NodeKey, SerializedLexicalNode, Spread } from 'lexical';
import PillComponent from './PillComponent';
import type { PillParamDef } from './PillComponent';

const PARENT_INDEX_PARAM_DEFS: PillParamDef[] = [
    { key: 'length', type: 'number', tooltip: 'Digits (zero-padded)', placeholder: '4', min: 1, max: 20, width: 5 },
];

function convertParentIndexElement(domNode: HTMLSpanElement): DOMConversionOutput | null {
    const length = domNode.getAttribute('data-lexical-parentindex-length');
    if (length) {
        return { node: $createParentIndexNode(Number(length)) };
    }
    return null;
}

export type SerializedParentIndexNode = Spread<
    { length: number; type: 'parentIndex' },
    SerializedLexicalNode
>;

export class ParentIndexNode extends DecoratorNode<JSX.Element> {
    __length: number;

    static getType(): string { return 'parentIndex'; }

    static clone(node: ParentIndexNode): ParentIndexNode {
        return new ParentIndexNode(node.__length, node.__key);
    }

    afterCloneFrom(prevNode: this): void {
        super.afterCloneFrom(prevNode);
        this.__length = prevNode.__length;
    }

    static importJSON(serializedNode: SerializedParentIndexNode): ParentIndexNode {
        return $createParentIndexNode(serializedNode.length);
    }

    exportJSON(): SerializedParentIndexNode {
        return { ...super.exportJSON(), length: this.__length, type: 'parentIndex' };
    }

    static importDOM(): DOMConversionMap<HTMLSpanElement> | null {
        return {
            span: (domNode: HTMLSpanElement) => {
                if (!domNode.hasAttribute('data-lexical-parentindex-length')) return null;
                return { conversion: convertParentIndexElement, priority: 0 };
            },
        };
    }

    exportDOM(): DOMExportOutput {
        const element = document.createElement('span');
        element.setAttribute('data-lexical-parentindex-length', String(this.__length));
        return { element };
    }

    constructor(length: number, key?: NodeKey) {
        super(key);
        this.__length = length;
    }

    getLength(): number { return this.__length; }

    decorate(editor: LexicalEditor, _config: EditorConfig): JSX.Element {
        const nodeKey = this.getKey();
        return <PillComponent
            expressionType="parentIndex"
            label={`${this.__length}`}
            paramDefs={PARENT_INDEX_PARAM_DEFS}
            params={{ length: this.__length }}
            onUpdate={(values) => {
                editor.update(() => {
                    const node = $getNodeByKey(nodeKey) as ParentIndexNode | null;
                    if (!node) return;
                    const writable = node.getWritable();
                    writable.__length = Number(values.length);
                });
            }}
        />;
    }

    createDOM(): HTMLElement { return document.createElement('span'); }
    updateDOM(): false { return false; }
}

export function $createParentIndexNode(length: number): ParentIndexNode {
    return $applyNodeReplacement(new ParentIndexNode(length));
}

export function $isParentIndexNode(node: LexicalNode | null | undefined): node is ParentIndexNode {
    return node instanceof ParentIndexNode;
}
