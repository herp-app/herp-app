import { $applyNodeReplacement, $getNodeByKey, DecoratorNode } from 'lexical';
import type { DOMConversionMap, DOMConversionOutput, DOMExportOutput, EditorConfig, LexicalEditor, LexicalNode, NodeKey, SerializedLexicalNode, Spread } from 'lexical';
import PillComponent from './PillComponent';
import type { PillParamDef } from './PillComponent';

const DATE_PARAM_DEFS: PillParamDef[] = [
    { key: 'dateType', type: 'select', tooltip: 'Date type or date-fns format string', options: [
        { label: 'now', value: 'now' },
        { label: 'yesterday', value: 'yesterday' },
        { label: 'tomorrow', value: 'tomorrow' },
        { label: 'yyyy', value: 'yyyy' },
        { label: 'yy', value: 'yy' },
        { label: 'YY (week year)', value: 'YY' },
        { label: 'MM', value: 'MM' },
        { label: 'dd', value: 'dd' },
        { label: 'ww', value: 'ww' },
        { label: 'HH', value: 'HH' },
        { label: 'mm', value: 'mm' },
        { label: 'yyyy-MM-dd', value: 'yyyy-MM-dd' },
        { label: 'yyyy-MM-dd HH:mm', value: 'yyyy-MM-dd HH:mm' },
    ]},
];

/** Built-in date types + any date-fns format string (e.g. "yyyy-MM-dd", "MM", "ww") */
export type DateTypes = "now" | "yesterday" | "tomorrow" | (string & {});

function convertDateElement(
    domNode: HTMLSpanElement,
): DOMConversionOutput | null {
    const dateType = domNode.getAttribute('data-lexical-date-dateType') as DateTypes;
    if (dateType) {
        const node = $createDateNode(dateType);
        return {node};
    }
    return null;
}

export type SerializedDateNode = Spread<
  {
    dateType: DateTypes;
    type: 'date';
  },
  SerializedLexicalNode
>;

export class DateNode extends DecoratorNode<JSX.Element> {
    __dateType: DateTypes;

    static getType(): string {
        return 'date';
    }

    static clone(node: DateNode): DateNode {
        return new DateNode(node.__dateType, node.__key);
    }

    afterCloneFrom(prevNode: this): void {
        super.afterCloneFrom(prevNode);
        this.__dateType = prevNode.__dateType;
    }

    static importJSON(serializedNode: SerializedDateNode): DateNode {
        return $createDateNode(serializedNode.dateType);
    }

    updateFromJSON(serializedNode: SerializedDateNode): this {
        return super.updateFromJSON(serializedNode);
    }

    exportJSON(): SerializedDateNode {
        return {
            ...super.exportJSON(),
            dateType: this.getDateType(),
            type: 'date',
        };
    }

    static importDOM(): DOMConversionMap<HTMLSpanElement> | null {
        return {
        span: (domNode: HTMLSpanElement) => {
            if (!domNode.hasAttribute('data-lexical-date-dateType')) {
                return null;
            }
            return {
                conversion: convertDateElement,
                priority: 0,
            };
        },
        };
    }

  exportDOM(): DOMExportOutput {
    const element = document.createElement('span');
    element.setAttribute('data-lexical-date-dateType', this.__dateType);
    return {element};
  }

  constructor(dateType: DateTypes, key?: NodeKey) {
    super(key);
    this.__dateType = dateType;
  }

  getDateType(): DateTypes {
    return this.__dateType;
  }

  decorate(editor: LexicalEditor, _config: EditorConfig): JSX.Element {
    const nodeKey = this.getKey();
    return (
      <PillComponent
        expressionType="date"
        label={this.getDateType()}
        paramDefs={DATE_PARAM_DEFS}
        params={{ dateType: this.__dateType }}
        onUpdate={(values) => {
            editor.update(() => {
                const node = $getNodeByKey(nodeKey) as DateNode | null;
                if (!node) return;
                const writable = node.getWritable();
                writable.__dateType = String(values.dateType) as DateTypes;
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

export function $createDateNode(dateType: DateTypes): DateNode {
  return $applyNodeReplacement(new DateNode(dateType));
}

export function $isDateNode(
  node: DateNode | LexicalNode | null | undefined,
): node is DateNode {
  return node instanceof DateNode;
}
