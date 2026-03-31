import { $applyNodeReplacement, $getNodeByKey, DecoratorNode } from 'lexical';
import type { DOMConversionMap, DOMConversionOutput, DOMExportOutput, EditorConfig, LexicalEditor, LexicalNode, NodeKey, SerializedLexicalNode, Spread } from 'lexical';
import PillComponent from './PillComponent';
import type { PillParamDef } from './PillComponent';

const GENERATE_PARAM_DEFS: PillParamDef[] = [
    { key: 'length', type: 'number', tooltip: 'Number of random characters', placeholder: '8', min: 1, max: 100, width: 5 },
    { key: 'characters', type: 'select', tooltip: 'Character set to pick from', options: [
        { label: 'Alphanumeric', value: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789' },
        { label: 'Numeric', value: '0123456789' },
        { label: 'Alpha (A-Z)', value: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' },
        { label: 'Alpha (a-z)', value: 'abcdefghijklmnopqrstuvwxyz' },
        { label: 'Hex', value: '0123456789abcdef' },
    ]},
];

function convertGenerateElement(domNode: HTMLSpanElement): DOMConversionOutput | null {
    const length = domNode.getAttribute('data-lexical-generate-length');
    const characters = domNode.getAttribute('data-lexical-generate-characters');
    if (length && characters) {
        return { node: $createGenerateNode(Number(length), characters) };
    }
    return null;
}

export type SerializedGenerateNode = Spread<
    { length: number; characters: string; type: 'generate' },
    SerializedLexicalNode
>;

export class GenerateNode extends DecoratorNode<JSX.Element> {
    __length: number;
    __characters: string;

    static getType(): string { return 'generate'; }

    static clone(node: GenerateNode): GenerateNode {
        return new GenerateNode(node.__length, node.__characters, node.__key);
    }

    afterCloneFrom(prevNode: this): void {
        super.afterCloneFrom(prevNode);
        this.__length = prevNode.__length;
        this.__characters = prevNode.__characters;
    }

    static importJSON(serializedNode: SerializedGenerateNode): GenerateNode {
        return $createGenerateNode(serializedNode.length, serializedNode.characters);
    }

    exportJSON(): SerializedGenerateNode {
        return { ...super.exportJSON(), length: this.__length, characters: this.__characters, type: 'generate' };
    }

    static importDOM(): DOMConversionMap<HTMLSpanElement> | null {
        return {
            span: (domNode: HTMLSpanElement) => {
                if (!domNode.hasAttribute('data-lexical-generate-length')) return null;
                return { conversion: convertGenerateElement, priority: 0 };
            },
        };
    }

    exportDOM(): DOMExportOutput {
        const element = document.createElement('span');
        element.setAttribute('data-lexical-generate-length', String(this.__length));
        element.setAttribute('data-lexical-generate-characters', this.__characters);
        return { element };
    }

    constructor(length: number, characters: string, key?: NodeKey) {
        super(key);
        this.__length = length;
        this.__characters = characters;
    }

    getLength(): number { return this.__length; }
    getCharacters(): string { return this.__characters; }

    decorate(editor: LexicalEditor, _config: EditorConfig): JSX.Element {
        const nodeKey = this.getKey();
        return <PillComponent
            expressionType="generate"
            label={`${this.__length};${this.__characters}`}
            paramDefs={GENERATE_PARAM_DEFS}
            params={{ length: this.__length, characters: this.__characters }}
            onUpdate={(values) => {
                editor.update(() => {
                    const node = $getNodeByKey(nodeKey) as GenerateNode | null;
                    if (!node) return;
                    const writable = node.getWritable();
                    writable.__length = Number(values.length);
                    writable.__characters = String(values.characters);
                });
            }}
        />;
    }

    createDOM(): HTMLElement { return document.createElement('span'); }
    updateDOM(): false { return false; }
}

export function $createGenerateNode(length: number, characters: string): GenerateNode {
    return $applyNodeReplacement(new GenerateNode(length, characters));
}

export function $isGenerateNode(node: LexicalNode | null | undefined): node is GenerateNode {
    return node instanceof GenerateNode;
}
