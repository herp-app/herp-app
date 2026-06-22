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

// ── Relative date (dynamic offset) ────────────────────────────────────
// A relative date is a `date` whose type is `now±<n><unit>` (resolved at
// render). It renders as its OWN pill variant — structured direction / amount /
// unit inputs instead of the format-string select — but serializes through the
// same `{{date(now-7d)}}` expression, so it round-trips with no new node type.

const RELATIVE_DATE_RE = /^now([+-])(\d+)([smhdwMy])$/;

const RELATIVE_UNIT_OPTIONS = [
    { label: 'seconds', value: 's' },
    { label: 'minutes', value: 'm' },
    { label: 'hours', value: 'h' },
    { label: 'days', value: 'd' },
    { label: 'weeks', value: 'w' },
    { label: 'months', value: 'M' },
    { label: 'years', value: 'y' },
];

const RELATIVE_PARAM_DEFS: PillParamDef[] = [
    { key: 'direction', type: 'select', tooltip: 'Past or future', options: [
        { label: 'ago', value: '-' },
        { label: 'from now', value: '+' },
    ]},
    { key: 'amount', type: 'number', tooltip: 'Amount', min: 0, width: 7 },
    { key: 'unit', type: 'select', tooltip: 'Unit', options: RELATIVE_UNIT_OPTIONS },
];

/** The default a fresh "Relative date" pill inserts. */
export const DEFAULT_RELATIVE_DATE = 'now-7d';

function parseRelativeDate(dateType: string): { direction: string; amount: number; unit: string } | null {
    const m = dateType.match(RELATIVE_DATE_RE);
    if (!m) return null;
    return { direction: m[1], amount: parseInt(m[2], 10), unit: m[3] };
}

function composeRelativeDate(p: Record<string, string | number>): string {
    const direction = String(p.direction) === '+' ? '+' : '-';
    const amount = Math.max(0, Math.trunc(Number(p.amount)) || 0);
    const unit = RELATIVE_UNIT_OPTIONS.some((u) => u.value === p.unit) ? String(p.unit) : 'd';
    return `now${direction}${amount}${unit}`;
}

function relativeDateLabel(p: { direction: string; amount: number; unit: string }): string {
    const unitLabel = RELATIVE_UNIT_OPTIONS.find((u) => u.value === p.unit)?.label ?? p.unit;
    return p.direction === '+' ? `in ${p.amount} ${unitLabel}` : `${p.amount} ${unitLabel} ago`;
}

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

    // Relative date → its own pill variant with structured direction / amount /
    // unit inputs (not the format-string select).
    const relative = parseRelativeDate(this.__dateType);
    if (relative) {
        return (
            <PillComponent
                expressionType="date"
                label={relativeDateLabel(relative)}
                paramDefs={RELATIVE_PARAM_DEFS}
                params={{ direction: relative.direction, amount: relative.amount, unit: relative.unit }}
                onUpdate={(values) => {
                    editor.update(() => {
                        const node = $getNodeByKey(nodeKey) as DateNode | null;
                        if (!node) return;
                        node.getWritable().__dateType = composeRelativeDate(values) as DateTypes;
                    });
                }}
            />
        );
    }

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
