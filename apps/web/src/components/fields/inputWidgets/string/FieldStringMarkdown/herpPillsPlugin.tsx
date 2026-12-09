import {
    realmPlugin,
    addLexicalNode$,
    addImportVisitor$,
    addExportVisitor$,
    createRootEditorSubscription$,
} from '@mdxeditor/editor';
import type { LexicalExportVisitor } from '@mdxeditor/editor';
import {
    $createTextNode,
    $insertNodes,
    COMMAND_PRIORITY_EDITOR,
    type LexicalNode,
    type KlassConstructor,
} from 'lexical';
import { parse, stringify } from 'herp-expressions';
import type { Expression } from 'herp-expressions';
import { INSERT_DATA_COMMAND } from '../../../dataInputField/plugins/DataPlugin';
import { INSERT_DATE_COMMAND } from '../../../dataInputField/plugins/DatePlugin';
import { INSERT_INDEX_COMMAND } from '../../../dataInputField/plugins/IndexPlugin';
import { INSERT_CONFIG_COMMAND } from '../../../dataInputField/plugins/ConfigPlugin';
import { INSERT_GENERATE_COMMAND } from '../../../dataInputField/plugins/GeneratePlugin';
import { INSERT_PARENT_INDEX_COMMAND } from '../../../dataInputField/plugins/ParentIndexPlugin';
import { INSERT_MENU_LINK_COMMAND } from '../../../dataInputField/plugins/MenuLinkPlugin';
import { INSERT_MENTION_COMMAND } from '../../../dataInputField/plugins/MentionPlugin';
import { INSERT_TRANSLATE_COMMAND } from '../../../dataInputField/plugins/TranslatePlugin';

import { $createDataNode, $isDataNode, DataNode } from '../../../dataInputField/nodes/DataNode';
import { $createTranslateNode, $isTranslateNode, TranslateNode } from '../../../dataInputField/nodes/TranslateNode';
import { $createDateNode, $isDateNode, DateNode } from '../../../dataInputField/nodes/DateNode';
import { $createIndexNode, $isIndexNode, IndexNode } from '../../../dataInputField/nodes/IndexNode';
import { $createConfigNode, $isConfigNode, ConfigNode } from '../../../dataInputField/nodes/ConfigNode';
import { $createGenerateNode, $isGenerateNode, GenerateNode } from '../../../dataInputField/nodes/GenerateNode';
import { $createParentIndexNode, $isParentIndexNode, ParentIndexNode } from '../../../dataInputField/nodes/ParentIndexNode';
import { $createMenuLinkNode, $isMenuLinkNode, MenuLinkNode } from '../../../dataInputField/nodes/MenuLinkNode';
import { $createMentionNode, $isMentionNode, MentionNode } from '../../../dataInputField/nodes/MentionNode';
import { dataPillExpression } from '../../../dataInputField/utils/dataPillTransform';

/**
 * @file MDXEditor plugin that renders herp-expression pills inside the markdown editor and
 * round-trips their `{{...}}` syntax (a context pill with its value transform) through markdown.
 */

/**
 * MDXEditor plugin that teaches the editor about the herp expression
 * pills. After installing it the editor can:
 *
 *   - Render pill nodes inline (`DataNode`, `MenuLinkNode`, …) just like
 *     the standalone `DataInput` field does.
 *   - Round-trip `{{context(...)}}` / `{{menuLink(...)}}` / … syntax
 *     through markdown: incoming text containing those patterns becomes
 *     pill nodes on import, pill nodes on export are written back as
 *     `{{...}}` text in the markdown.
 *
 * This lets a markdown-typed field act as the *single* surface for both
 * narrative text and embedded data references — no need to flip the
 * DataInput toggle on a separate widget. The host widget can advertise
 * `hasDataInput = true` so the `Field` renderer skips its
 * `DataInputWrapper`.
 */
export const herpPillsPlugin = realmPlugin({
    init(realm) {
        // `addLexicalNode$` is the Appender for `usedLexicalNodes$`.
        // Using `usedLexicalNodes$` directly would OVERWRITE the list
        // — wiping out HeadingNode / ListNode / etc. that the core
        // plugins registered before us.
        const pillNodes = [
            DataNode, DateNode, IndexNode, ConfigNode,
            GenerateNode, ParentIndexNode, MenuLinkNode, MentionNode, TranslateNode,
        ];
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        realm.pub(addLexicalNode$, pillNodes as unknown as KlassConstructor<typeof LexicalNode>[] as any);

        // Register the INSERT_*_COMMAND handlers on the root Lexical
        // editor inside MDXEditor. The standalone DataInput's plugin
        // files (`DataPlugin.tsx`, `MenuLinkPlugin.tsx`, …) register
        // these on a different LexicalComposer instance, so the
        // PillSelector's dispatch wouldn't find a handler here without
        // this bridge.
        realm.pub(createRootEditorSubscription$, (editor) => {
            const unregisters = [
                editor.registerCommand(
                    INSERT_DATA_COMMAND,
                    (payload) => {
                        $insertNodes([$createDataNode(payload.contextKey, payload.path, payload.fallback)]);
                        return true;
                    },
                    COMMAND_PRIORITY_EDITOR,
                ),
                editor.registerCommand(
                    INSERT_DATE_COMMAND,
                    (payload) => {
                        $insertNodes([$createDateNode(payload.dateType)]);
                        return true;
                    },
                    COMMAND_PRIORITY_EDITOR,
                ),
                editor.registerCommand(
                    INSERT_INDEX_COMMAND,
                    (payload) => {
                        $insertNodes([$createIndexNode(payload.indexName, payload.length)]);
                        return true;
                    },
                    COMMAND_PRIORITY_EDITOR,
                ),
                editor.registerCommand(
                    INSERT_CONFIG_COMMAND,
                    (payload) => {
                        $insertNodes([$createConfigNode(payload.path)]);
                        return true;
                    },
                    COMMAND_PRIORITY_EDITOR,
                ),
                editor.registerCommand(
                    INSERT_GENERATE_COMMAND,
                    (payload) => {
                        $insertNodes([$createGenerateNode(payload.length, payload.characters)]);
                        return true;
                    },
                    COMMAND_PRIORITY_EDITOR,
                ),
                editor.registerCommand(
                    INSERT_PARENT_INDEX_COMMAND,
                    (payload) => {
                        $insertNodes([$createParentIndexNode(payload.length)]);
                        return true;
                    },
                    COMMAND_PRIORITY_EDITOR,
                ),
                editor.registerCommand(
                    INSERT_MENU_LINK_COMMAND,
                    (payload) => {
                        $insertNodes([$createMenuLinkNode(payload.menuHid, payload.text, payload.style)]);
                        return true;
                    },
                    COMMAND_PRIORITY_EDITOR,
                ),
                editor.registerCommand(
                    INSERT_MENTION_COMMAND,
                    (payload) => {
                        $insertNodes([$createMentionNode(payload.userId, payload.label)]);
                        return true;
                    },
                    COMMAND_PRIORITY_EDITOR,
                ),
                editor.registerCommand(
                    INSERT_TRANSLATE_COMMAND,
                    (payload) => {
                        $insertNodes([$createTranslateNode(payload.text, payload.replacer ?? {})]);
                        return true;
                    },
                    COMMAND_PRIORITY_EDITOR,
                ),
            ];
            return () => { for (const u of unregisters) u(); };
        });

        // ── Import: split mdast Text on `{{...}}` patterns ────────────
        // The default text visitor in MDXEditor just creates a Lexical
        // TextNode. We take over with a higher priority and instead use
        // `herp-expressions.parse` to split the text into a sequence of
        // text + expression fragments, creating the appropriate Lexical
        // node for each one. When the text has no expressions the
        // resulting sequence is a single text fragment and the behaviour
        // matches the default visitor.
        realm.pub(addImportVisitor$, {
            testNode: 'text',
            priority: 100,
            visitNode({ mdastNode, actions }) {
                const raw = (mdastNode as { value?: string }).value ?? '';
                const expressions = parse(raw);
                for (const expr of expressions) {
                    const node = expressionToLexicalNode(expr);
                    // See the cast comment on `usedLexicalNodes$` above — same
                    // dual-`lexical` instance issue. Runtime types match.
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    if (node) actions.addAndStepInto(node as any);
                }
            },
        });

        // ── Export: pill node → mdast text fragment ────────────────────
        // Each pill node is serialised as plain text in the parent mdast
        // node, using the herp-expressions stringification convention.
        // The default mdast → markdown writer then emits the `{{...}}`
        // verbatim — no escaping needed.
        // Pill node → mdast text. The visitor functions are typed loosely
        // here because MDXEditor's pinned `lexical` types (0.35) are
        // nominally distinct from ours (0.42); runtime is identical so
        // the visitor functions still execute against the right instance.
        const exportVisitors = [
            makeExportVisitor<DataNode>((n) => $isDataNode(n as never), dataNodeToMarkdown),
            makeExportVisitor<DateNode>((n) => $isDateNode(n as never), (n) => `{{date(${n.getDateType()})}}`),
            makeExportVisitor<IndexNode>((n) => $isIndexNode(n as never), (n) => stringify([{ type: 'index', indexName: n.getIndexName(), length: n.getLength(), ...(n.getScope() ? { scope: n.getScope() } : {}) }])),
            makeExportVisitor<ConfigNode>((n) => $isConfigNode(n as never), (n) => `{{config(${n.getPath()})}}`),
            makeExportVisitor<GenerateNode>((n) => $isGenerateNode(n as never), (n) => `{{generate(${n.getLength()};${n.getCharacters()})}}`),
            makeExportVisitor<ParentIndexNode>((n) => $isParentIndexNode(n as never), (n) => `{{parentIndex(${n.getLength()})}}`),
            makeExportVisitor<MenuLinkNode>((n) => $isMenuLinkNode(n as never), (n) => `{{menuLink(${n.getMenuHid()};${n.getText()};${n.getStyle()})}}`),
            makeExportVisitor<MentionNode>((n) => $isMentionNode(n as never), (n) => `{{mention(${n.getUserId()};${n.getLabel()})}}`),
            makeExportVisitor<TranslateNode>((n) => $isTranslateNode(n as never), (n) => stringify([{ type: 'translate', text: n.getTextValue(), replacer: n.getReplacer() }])),
        ];
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        realm.pub(addExportVisitor$, exportVisitors as unknown as LexicalExportVisitor<any, any>[] as any);
    },
});

/** Build a Lexical → mdast visitor that converts a single pill node
 *  into an inline text fragment. The herp-expressions `{{...}}` syntax
 *  round-trips through plain markdown text — no escaping needed. */
function makeExportVisitor<T>(
    isNode: (n: unknown) => boolean,
    toText: (node: T) => string,
) {
    return {
        testLexicalNode: (node: unknown) => isNode(node),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        visitLexicalNode({ lexicalNode, mdastParent, actions }: any) {
            actions.appendToParent(mdastParent, { type: 'text', value: toText(lexicalNode as T) });
        },
    };
}

/** The markdown text of a context pill: its `{{context(...)}}` with the
 *  value transform, in the two-parameter form when it has none. */
export function dataNodeToMarkdown(node: DataNode): string {
    return stringify([dataPillExpression(node.getContextKey(), node.getPath(), node.getError(), node.getTransform())]);
}

/** Map a parsed `herp-expressions` `Expression` onto the matching Lexical
 *  node. Falls back to a plain TextNode for the `text` case so the import
 *  visitor can drive the full split-and-replace from one switch. */
export function expressionToLexicalNode(expr: Expression) {
    switch (expr.type) {
        case 'text':
            return $createTextNode(expr.text);
        case 'context':
            return $createDataNode(expr.contextKey, expr.path, expr.fallback, expr.transform ?? '');
        case 'date':
            return $createDateNode(expr.dateType);
        case 'index':
            return $createIndexNode(expr.indexName, expr.length, expr.scope);
        case 'config':
            return $createConfigNode(expr.path);
        case 'generate':
            return $createGenerateNode(expr.length, expr.characters);
        case 'parentIndex':
            return $createParentIndexNode(expr.length);
        case 'menuLink':
            return $createMenuLinkNode(expr.menuHid, expr.text, expr.style);
        case 'mention':
            return $createMentionNode(expr.userId, expr.label);
        case 'translate':
            return $createTranslateNode(expr.text, expr.replacer ?? {});
        // Expression types without a dedicated pill node fall back to text
        // so the syntax round-trips even if we don't render a pill for it.
        default:
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            return $createTextNode('text' in expr ? (expr as any).text : '');
    }
}
