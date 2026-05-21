import { $applyNodeReplacement, $getNodeByKey, DecoratorNode } from 'lexical';
import type { DOMConversionMap, DOMConversionOutput, DOMExportOutput, EditorConfig, LexicalEditor, LexicalNode, NodeKey, SerializedLexicalNode, Spread } from 'lexical';
import PillComponent from './PillComponent';
import type { PillParamDef, PillParams } from './PillComponent';

type MenuLinkStyle = 'link' | 'button';

const STYLE_DEF: PillParamDef = {
    key: 'style',
    type: 'select',
    tooltip: 'How the menu link renders at runtime',
    options: [
        { label: 'Link',   value: 'link' },
        { label: 'Button', value: 'button' },
    ],
};

const TEXT_DEF: PillParamDef = {
    key: 'text',
    type: 'text',
    tooltip: 'Override text shown in place of the menu label',
    placeholder: 'label',
    width: 14,
};

function convertMenuLinkElement(
    domNode: HTMLSpanElement,
): DOMConversionOutput | null {
    const menuHid = domNode.getAttribute('data-lexical-menuLink-menuHid');
    const text = domNode.getAttribute('data-lexical-menuLink-text');
    const style = domNode.getAttribute('data-lexical-menuLink-style') as MenuLinkStyle | null;
    if (menuHid && style) {
        const node = $createMenuLinkNode(menuHid, text ?? '', style);
        return { node };
    }
    return null;
}

export type SerializedMenuLinkNode = Spread<
    {
        menuHid: string;
        text: string;
        style: MenuLinkStyle;
        type: 'menuLink';
    },
    SerializedLexicalNode
>;

export class MenuLinkNode extends DecoratorNode<JSX.Element> {
    __menuHid: string;
    __text: string;
    __style: MenuLinkStyle;

    static getType(): string {
        return 'menuLink';
    }

    static clone(node: MenuLinkNode): MenuLinkNode {
        return new MenuLinkNode(node.__menuHid, node.__text, node.__style, node.__key);
    }

    afterCloneFrom(prevNode: this): void {
        super.afterCloneFrom(prevNode);
        this.__menuHid = prevNode.__menuHid;
        this.__text = prevNode.__text;
        this.__style = prevNode.__style;
    }

    static importJSON(serializedNode: SerializedMenuLinkNode): MenuLinkNode {
        return $createMenuLinkNode(serializedNode.menuHid, serializedNode.text, serializedNode.style);
    }

    updateFromJSON(serializedNode: SerializedMenuLinkNode): this {
        return super.updateFromJSON(serializedNode);
    }

    exportJSON(): SerializedMenuLinkNode {
        return {
            ...super.exportJSON(),
            menuHid: this.__menuHid,
            text: this.__text,
            style: this.__style,
            type: 'menuLink',
        };
    }

    static importDOM(): DOMConversionMap<HTMLSpanElement> | null {
        return {
            span: (domNode: HTMLSpanElement) => {
                if (!domNode.hasAttribute('data-lexical-menuLink-menuHid')) {
                    return null;
                }
                return {
                    conversion: convertMenuLinkElement,
                    priority: 0,
                };
            },
        };
    }

    exportDOM(): DOMExportOutput {
        const element = document.createElement('span');
        element.setAttribute('data-lexical-menuLink-menuHid', this.__menuHid);
        element.setAttribute('data-lexical-menuLink-text', this.__text);
        element.setAttribute('data-lexical-menuLink-style', this.__style);
        return { element };
    }

    constructor(menuHid: string, text: string, style: MenuLinkStyle, key?: NodeKey) {
        super(key);
        this.__menuHid = menuHid;
        this.__text = text;
        this.__style = style;
    }

    getMenuHid(): string { return this.__menuHid; }
    getText(): string { return this.__text; }
    getStyle(): MenuLinkStyle { return this.__style; }

    decorate(editor: LexicalEditor, _config: EditorConfig): JSX.Element {
        const nodeKey = this.getKey();
        const label = this.__text || this.__menuHid;
        const params: PillParams = { text: this.__text, style: this.__style };
        return (
            <PillComponent
                expressionType="menuLink"
                label={label}
                paramDefs={[TEXT_DEF, STYLE_DEF]}
                params={params}
                collapsible
                onUpdate={(next) => {
                    editor.update(() => {
                        const node = $getNodeByKey(nodeKey) as MenuLinkNode | null;
                        if (!node) return;
                        const writable = node.getWritable();
                        writable.__text = String(next.text ?? '');
                        const styleNext = String(next.style ?? '');
                        writable.__style = styleNext === 'button' ? 'button' : 'link';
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

export function $createMenuLinkNode(menuHid: string, text: string, style: MenuLinkStyle): MenuLinkNode {
    return $applyNodeReplacement(new MenuLinkNode(menuHid, text, style));
}

export function $isMenuLinkNode(
    node: MenuLinkNode | LexicalNode | null | undefined,
): node is MenuLinkNode {
    return node instanceof MenuLinkNode;
}
