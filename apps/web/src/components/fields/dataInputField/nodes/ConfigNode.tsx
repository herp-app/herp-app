import { $applyNodeReplacement, $getNodeByKey, DecoratorNode } from 'lexical';
import type { DOMConversionMap, DOMConversionOutput, DOMExportOutput, EditorConfig, LexicalEditor, LexicalNode, NodeKey, SerializedLexicalNode, Spread } from 'lexical';
import { useMemo } from 'react';
import { useDataContextSchemaById } from '../../../../app/dataContext/DataContext';
import PillComponent from './PillComponent';
import type { PillParamDef, PillParams } from './PillComponent';

type ConfigPillProps = {
    params: PillParams;
    onUpdate: (values: PillParams) => void;
};

function ConfigPill({ params, onUpdate }: ConfigPillProps) {
    const schema = useDataContextSchemaById('_config');
    const paramDefs = useMemo<PillParamDef[]>(() => {
        const configOptions = schema
            ? Object.keys(schema).filter(k => k !== '_hid' && k !== 'type').map(k => ({ label: k, value: k }))
            : [];
        return [
            configOptions.length > 0
                ? { key: 'path', type: 'select' as const, tooltip: 'Config key', options: configOptions }
                : { key: 'path', type: 'text' as const, tooltip: 'Config path (e.g. company.name)', placeholder: 'path', width: 14 },
        ];
    }, [schema]);

    return <PillComponent
        expressionType="config"
        label={String(params.path)}
        paramDefs={paramDefs}
        params={params}
        onUpdate={onUpdate}
    />;
}

function convertConfigElement(domNode: HTMLSpanElement): DOMConversionOutput | null {
    const path = domNode.getAttribute('data-lexical-config-path');
    if (path) {
        return { node: $createConfigNode(path) };
    }
    return null;
}

export type SerializedConfigNode = Spread<
    { path: string; type: 'config' },
    SerializedLexicalNode
>;

export class ConfigNode extends DecoratorNode<JSX.Element> {
    __path: string;

    static getType(): string { return 'config'; }

    static clone(node: ConfigNode): ConfigNode {
        return new ConfigNode(node.__path, node.__key);
    }

    afterCloneFrom(prevNode: this): void {
        super.afterCloneFrom(prevNode);
        this.__path = prevNode.__path;
    }

    static importJSON(serializedNode: SerializedConfigNode): ConfigNode {
        return $createConfigNode(serializedNode.path);
    }

    exportJSON(): SerializedConfigNode {
        return { ...super.exportJSON(), path: this.__path, type: 'config' };
    }

    static importDOM(): DOMConversionMap<HTMLSpanElement> | null {
        return {
            span: (domNode: HTMLSpanElement) => {
                if (!domNode.hasAttribute('data-lexical-config-path')) return null;
                return { conversion: convertConfigElement, priority: 0 };
            },
        };
    }

    exportDOM(): DOMExportOutput {
        const element = document.createElement('span');
        element.setAttribute('data-lexical-config-path', this.__path);
        return { element };
    }

    constructor(path: string, key?: NodeKey) {
        super(key);
        this.__path = path;
    }

    getPath(): string { return this.__path; }

    decorate(editor: LexicalEditor, _config: EditorConfig): JSX.Element {
        const nodeKey = this.getKey();
        return <ConfigPill
            params={{ path: this.__path }}
            onUpdate={(values) => {
                editor.update(() => {
                    const node = $getNodeByKey(nodeKey) as ConfigNode | null;
                    if (!node) return;
                    const writable = node.getWritable();
                    writable.__path = String(values.path);
                });
            }}
        />;
    }

    createDOM(): HTMLElement { return document.createElement('span'); }
    updateDOM(): false { return false; }
}

export function $createConfigNode(path: string): ConfigNode {
    return $applyNodeReplacement(new ConfigNode(path));
}

export function $isConfigNode(node: LexicalNode | null | undefined): node is ConfigNode {
    return node instanceof ConfigNode;
}
