/**
 * @file eslint rule `herp/no-module-state`: no mutable state at the top level of a module.
 *
 * A `let` or `var` at the top level, or a `const` that starts as an empty container (`new Map()`,
 * `new Set()`, `[]`, `{}`), is state that lives once per process. As soon as one process serves
 * more than one herp instance, such state is shared between them by accident. State belongs into a
 * service, where it can become one per instance.
 *
 * A container that is filled where it is declared (`new Set(['a', 'b'])`) is a constant table and
 * is fine. So is an empty one that is typed read-only (`ReadonlyMap`, `ReadonlySet`,
 * `ReadonlyArray`, `readonly X[]`, `Readonly<...>`) or marked `as const`.
 */

const CONTAINER_CLASSES = new Set(['Map', 'Set', 'WeakMap', 'WeakSet']);

/** The expression without the TypeScript wrappers around it (`x as T`, `x satisfies T`, `x!`). */
function unwrap(node) {
    let current = node;
    while (current && (current.type === 'TSAsExpression' || current.type === 'TSSatisfiesExpression' || current.type === 'TSNonNullExpression')) {
        current = current.expression;
    }
    return current;
}

/** True for `x as const`. */
function isConstAssertion(node) {
    return node?.type === 'TSAsExpression'
        && node.typeAnnotation?.type === 'TSTypeReference'
        && node.typeAnnotation.typeName?.name === 'const';
}

/** True when the initial value is a container with nothing in it. */
function isEmptyContainer(init) {
    const value = unwrap(init);
    if (!value) {
        return false;
    }
    if (value.type === 'NewExpression') {
        return value.callee.type === 'Identifier' && CONTAINER_CLASSES.has(value.callee.name) && value.arguments.length === 0;
    }
    if (value.type === 'ArrayExpression') {
        return value.elements.length === 0;
    }
    if (value.type === 'ObjectExpression') {
        return value.properties.length === 0;
    }
    return false;
}

/** True when the declared type says the container is never written. */
function isTypedReadonly(sourceCode, id) {
    const annotation = id.typeAnnotation?.typeAnnotation;
    if (!annotation) {
        return false;
    }
    const text = sourceCode.getText(annotation);
    return text.startsWith('Readonly') || text.startsWith('readonly ');
}

export default {
    meta: {
        type: 'problem',
        docs: { description: 'No mutable state at the top level of a module. State lives in a service.' },
        schema: [],
        messages: {
            mutableBinding: '"{{kind}} {{name}}" at module level is state shared by the whole process. Keep it in a service (plan rule 1).',
            emptyContainer: '"{{name}}" starts empty at module level, so it is filled later and is state shared by the whole process. Keep it in a service, or type it read-only when it is a constant (plan rule 1).',
        },
    },
    create(context) {
        const sourceCode = context.sourceCode;

        function check(declaration) {
            if (declaration.declare) {
                return;
            }
            for (const declarator of declaration.declarations) {
                const name = sourceCode.getText(declarator.id).split(':')[0].trim();
                if (declaration.kind === 'let' || declaration.kind === 'var') {
                    context.report({ node: declarator, messageId: 'mutableBinding', data: { kind: declaration.kind, name } });
                    continue;
                }
                if (declaration.kind !== 'const' || isConstAssertion(declarator.init)) {
                    continue;
                }
                if (isEmptyContainer(declarator.init) && !isTypedReadonly(sourceCode, declarator.id)) {
                    context.report({ node: declarator, messageId: 'emptyContainer', data: { name } });
                }
            }
        }

        return {
            'Program > VariableDeclaration': check,
            'Program > ExportNamedDeclaration > VariableDeclaration': check,
        };
    },
};
