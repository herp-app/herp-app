import { createEditor } from 'lexical';
import { parse } from 'herp-expressions';
import { $createDataNode, $isDataNode, DataNode } from '../../../dataInputField/nodes/DataNode';
import { dataNodeToMarkdown, expressionToLexicalNode } from './herpPillsPlugin';

/**
 * @file Tests of the markdown editor's context pill round trip: a `{{context(...)}}` template is
 * imported into a DataNode with its value transform and exported back unchanged, and a pill
 * without a transform keeps the two-parameter form.
 */

/** Runs `fn` inside a Lexical update of an editor that knows the DataNode, and returns its result. */
function inEditor<T>(fn: () => T): T {
    const editor = createEditor({ nodes: [DataNode], onError: (error) => { throw error; } });
    let result: T | undefined;
    editor.update(() => { result = fn(); }, { discrete: true });
    return result as T;
}

/** Imports a single-pill template into its Lexical node. */
function importPill(template: string): DataNode {
    const [expression] = parse(template);
    const node = expressionToLexicalNode(expression);
    if (!$isDataNode(node)) throw new Error(`Expected a data pill for ${template}`);
    return node;
}

describe('herpPillsPlugin context pill', () => {
    it('keeps the value transform on import', () => {
        const transform = inEditor(() => importPill('{{context(contentValues:/body;defaultValue:-;truncate:120)}}').getTransform());
        expect(transform).toBe('truncate:120');
    });

    it.each([
        '{{context(contentValues:/body;defaultValue:-;truncate:120)}}',
        '{{context(record:/tags;;count)}}',
        '{{context(contentValues:/subject;defaultValue:-)}}',
    ])('round-trips %s through import and export unchanged', (template) => {
        expect(inEditor(() => dataNodeToMarkdown(importPill(template)))).toBe(template);
    });

    it('exports a pill without a transform in the two-parameter form', () => {
        const markdown = inEditor(() => dataNodeToMarkdown($createDataNode('contentValues', '/subject', 'defaultValue:-')));
        expect(markdown).toBe('{{context(contentValues:/subject;defaultValue:-)}}');
    });
});
