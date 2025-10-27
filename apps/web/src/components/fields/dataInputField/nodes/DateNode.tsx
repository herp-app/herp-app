import { Box } from '@mui/material';
import { amber } from '@mui/material/colors';
import { $applyNodeReplacement, DecoratorNode } from 'lexical';
import type { DOMConversionMap, DOMConversionOutput, DOMExportOutput, EditorConfig, LexicalEditor, LexicalNode, NodeKey, SerializedLexicalNode, Spread } from 'lexical';

export type DateTypes = "now" | "yesterday" | "tomorrow";

export type DateComponentProps = Readonly<{
    nodeKey: NodeKey;
    dateType: DateTypes;
}>;

function convertDateElement(
    domNode: HTMLSpanElement,
): DOMConversionOutput | null {
    const dateType = domNode.getAttribute('date-lexical-date-dateType') as DateTypes;
    if (dateType) {
        const node = $createDateNode(dateType);
        return {node};
    }
    return null;
}

function DateComponent({
    dateType
}: DateComponentProps) {
  return (
    <Box
        component={"span"}
        sx={{
            display: "inline-block",
            backgroundColor: amber[400],
            borderRadius: 2,
            padding: 0.35,
            userSelect: "text",
            caretColor: "purple",
            cursor: "default",
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
        }}
    >
        {dateType}
    </Box>
  );
}

export type SerializedDateNode = Spread<
  {
    dateType: DateTypes;
    type: 'date';
    version: 1;
  },
  SerializedLexicalNode
>;

export class DateNode extends DecoratorNode<JSX.Element> {
    __dateType: DateTypes;

    static getType(): string {
        return 'date';
    }

    static clone(node: DateNode): DateNode {
        return new DateNode(node.__dateType);
    }

    static importJSON(serializedNode: SerializedDateNode): DateNode {
        const node = $createDateNode(serializedNode.dateType);
        return node;
    }

    exportJSON(): SerializedDateNode {
        return {
            dateType: this.getDateType(),
            type: 'date',
            version: 1,
        };
    }

    static importDOM(): DOMConversionMap<HTMLSpanElement> | null {
        return {
        span: (domNode: HTMLSpanElement) => {
            if (!domNode.hasAttribute('date-lexical-date-dateType')) {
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
    element.setAttribute('date-lexical-date-dateType', this.__dateType);
    return {element};
  }

  constructor(dateType: DateTypes, key?: NodeKey) {
    super(key);
    this.__dateType = dateType;
  }

  getDateType(): DateTypes {
    return this.__dateType;
  }


  decorate(editor: LexicalEditor, config: EditorConfig): JSX.Element {
    return (
      <DateComponent
        nodeKey={this.getKey()}
        dateType={this.getDateType()}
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