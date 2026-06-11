import { $applyNodeReplacement, DecoratorNode } from 'lexical';
import type { DOMConversionMap, DOMConversionOutput, DOMExportOutput, EditorConfig, LexicalEditor, LexicalNode, NodeKey, SerializedLexicalNode, Spread } from 'lexical';
import PillComponent from './PillComponent';

/**
 * A user mention pill (`@username`). `userId` is the mentioned user's hid (or the
 * literal `"all"` for `@all`); `label` is the username captured at insert time.
 * Serializes to `{{mention(<userId>;<label>)}}`; the backend extracts `userId`
 * to create notifications. Read-only (no editable params) — re-pick to change.
 */
function convertMentionElement(domNode: HTMLSpanElement): DOMConversionOutput | null {
    const userId = domNode.getAttribute('data-lexical-mention-userId');
    const label = domNode.getAttribute('data-lexical-mention-label');
    if (userId) {
        return { node: $createMentionNode(userId, label ?? '') };
    }
    return null;
}

export type SerializedMentionNode = Spread<
    {
        userId: string;
        label: string;
        type: 'mention';
    },
    SerializedLexicalNode
>;

export class MentionNode extends DecoratorNode<JSX.Element> {
    __userId: string;
    __label: string;

    static getType(): string {
        return 'mention';
    }

    static clone(node: MentionNode): MentionNode {
        return new MentionNode(node.__userId, node.__label, node.__key);
    }

    afterCloneFrom(prevNode: this): void {
        super.afterCloneFrom(prevNode);
        this.__userId = prevNode.__userId;
        this.__label = prevNode.__label;
    }

    static importJSON(serializedNode: SerializedMentionNode): MentionNode {
        return $createMentionNode(serializedNode.userId, serializedNode.label);
    }

    updateFromJSON(serializedNode: SerializedMentionNode): this {
        return super.updateFromJSON(serializedNode);
    }

    exportJSON(): SerializedMentionNode {
        return {
            ...super.exportJSON(),
            userId: this.__userId,
            label: this.__label,
            type: 'mention',
        };
    }

    static importDOM(): DOMConversionMap<HTMLSpanElement> | null {
        return {
            span: (domNode: HTMLSpanElement) => {
                if (!domNode.hasAttribute('data-lexical-mention-userId')) {
                    return null;
                }
                return { conversion: convertMentionElement, priority: 0 };
            },
        };
    }

    exportDOM(): DOMExportOutput {
        const element = document.createElement('span');
        element.setAttribute('data-lexical-mention-userId', this.__userId);
        element.setAttribute('data-lexical-mention-label', this.__label);
        return { element };
    }

    constructor(userId: string, label: string, key?: NodeKey) {
        super(key);
        this.__userId = userId;
        this.__label = label;
    }

    getUserId(): string { return this.__userId; }
    getLabel(): string { return this.__label; }

    decorate(_editor: LexicalEditor, _config: EditorConfig): JSX.Element {
        return (
            <PillComponent
                expressionType="mention"
                label={this.__label || this.__userId}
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

export function $createMentionNode(userId: string, label: string): MentionNode {
    return $applyNodeReplacement(new MentionNode(userId, label));
}

export function $isMentionNode(
    node: MentionNode | LexicalNode | null | undefined,
): node is MentionNode {
    return node instanceof MentionNode;
}
