import { $applyNodeReplacement, $getNodeByKey, DecoratorNode } from 'lexical';
import type { DOMConversionMap, DOMConversionOutput, DOMExportOutput, EditorConfig, LexicalEditor, LexicalNode, NodeKey, SerializedLexicalNode, Spread } from 'lexical';
import { useMemo, useState } from 'react';
import { useDataContextSchemaById } from '../../../../app/dataContext/DataContext';
import PillComponent from './PillComponent';
import type { PillParamDef, PillParams } from './PillComponent';

const NEW_INDEX = '__new__';
const LENGTH_PARAM_DEF: PillParamDef = { key: 'length', type: 'number', tooltip: 'Digits (zero-padded)', placeholder: '4', min: 1, max: 20, width: 5 };

type IndexPillProps = {
    params: PillParams;
    onUpdate: (values: PillParams) => void;
};

function IndexPill({ params, onUpdate }: IndexPillProps) {
    const schema = useDataContextSchemaById('_indexes');
    const [isNew, setIsNew] = useState(false);

    const indexOptions = useMemo(() => {
        const keys = schema
            ? Object.keys(schema).filter(k => k !== '_hid' && k !== 'type').map(k => ({ label: k, value: k }))
            : [];
        keys.push({ label: '+ New...', value: NEW_INDEX });
        return keys;
    }, [schema]);

    const paramDefs = useMemo<PillParamDef[]>(() => {
        if (isNew || indexOptions.length === 1) {
            return [
                { key: 'indexName', type: 'text' as const, tooltip: 'New counter name', placeholder: 'name', width: 10 },
                LENGTH_PARAM_DEF,
            ];
        }
        return [
            { key: 'indexName', type: 'select' as const, tooltip: 'Counter name', options: indexOptions },
            LENGTH_PARAM_DEF,
        ];
    }, [isNew, indexOptions]);

    const handleUpdate = (values: PillParams) => {
        if (String(values.indexName) === NEW_INDEX) {
            setIsNew(true);
            return;
        }
        if (isNew && String(values.indexName).length > 0) {
            setIsNew(false);
        }
        onUpdate(values);
    };

    return <PillComponent
        expressionType="index"
        label={`${params.indexName};${params.length}`}
        paramDefs={paramDefs}
        params={isNew ? { ...params, indexName: '' } : params}
        onUpdate={handleUpdate}
    />;
}

function convertIndexElement(domNode: HTMLSpanElement): DOMConversionOutput | null {
    const indexName = domNode.getAttribute('data-lexical-index-name');
    const length = domNode.getAttribute('data-lexical-index-length');
    if (indexName && length) {
        return { node: $createIndexNode(indexName, Number(length)) };
    }
    return null;
}

export type SerializedIndexNode = Spread<
    { indexName: string; length: number; type: 'index' },
    SerializedLexicalNode
>;

export class IndexNode extends DecoratorNode<JSX.Element> {
    __indexName: string;
    __length: number;

    static getType(): string { return 'index'; }

    static clone(node: IndexNode): IndexNode {
        return new IndexNode(node.__indexName, node.__length, node.__key);
    }

    afterCloneFrom(prevNode: this): void {
        super.afterCloneFrom(prevNode);
        this.__indexName = prevNode.__indexName;
        this.__length = prevNode.__length;
    }

    static importJSON(serializedNode: SerializedIndexNode): IndexNode {
        return $createIndexNode(serializedNode.indexName, serializedNode.length);
    }

    exportJSON(): SerializedIndexNode {
        return { ...super.exportJSON(), indexName: this.__indexName, length: this.__length, type: 'index' };
    }

    static importDOM(): DOMConversionMap<HTMLSpanElement> | null {
        return {
            span: (domNode: HTMLSpanElement) => {
                if (!domNode.hasAttribute('data-lexical-index-name')) return null;
                return { conversion: convertIndexElement, priority: 0 };
            },
        };
    }

    exportDOM(): DOMExportOutput {
        const element = document.createElement('span');
        element.setAttribute('data-lexical-index-name', this.__indexName);
        element.setAttribute('data-lexical-index-length', String(this.__length));
        return { element };
    }

    constructor(indexName: string, length: number, key?: NodeKey) {
        super(key);
        this.__indexName = indexName;
        this.__length = length;
    }

    getIndexName(): string { return this.__indexName; }
    getLength(): number { return this.__length; }

    decorate(editor: LexicalEditor, _config: EditorConfig): JSX.Element {
        const nodeKey = this.getKey();
        return <IndexPill
            params={{ indexName: this.__indexName, length: this.__length }}
            onUpdate={(values) => {
                editor.update(() => {
                    const node = $getNodeByKey(nodeKey) as IndexNode | null;
                    if (!node) return;
                    const writable = node.getWritable();
                    writable.__indexName = String(values.indexName);
                    writable.__length = Number(values.length);
                });
            }}
        />;
    }

    createDOM(): HTMLElement { return document.createElement('span'); }
    updateDOM(): false { return false; }
}

export function $createIndexNode(indexName: string, length: number): IndexNode {
    return $applyNodeReplacement(new IndexNode(indexName, length));
}

export function $isIndexNode(node: LexicalNode | null | undefined): node is IndexNode {
    return node instanceof IndexNode;
}
