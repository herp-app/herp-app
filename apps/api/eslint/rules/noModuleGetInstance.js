/**
 * @file eslint rule `herp/no-module-get-instance`: no `X.getInstance()` at the top level of a module.
 *
 * A singleton that is asked at call time (`X.getInstance()` inside a function) can later answer
 * with the service of the instance a request belongs to. One that is asked while the module loads
 * is asked once per process, before any request exists, and the answer is kept for ever.
 *
 * Deferred code is fine: the body of a function or method, and the initial value of a class field
 * that is not static (it runs when the object is made).
 *
 * The option `allow` lists the classes that may be asked at module level. These are the definition
 * registries: what they hold is defined by the code and is the same for every instance.
 */

const DEFERRED = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);

/** True when the code at this node runs while the module loads. */
function runsAtModuleLoad(node) {
    for (let current = node.parent; current; current = current.parent) {
        if (DEFERRED.has(current.type)) {
            return false;
        }
        if ((current.type === 'PropertyDefinition' || current.type === 'AccessorProperty') && !current.static) {
            return false;
        }
    }
    return true;
}

export default {
    meta: {
        type: 'problem',
        docs: { description: 'No getInstance() at the top level of a module, except for definition registries.' },
        schema: [{
            type: 'object',
            properties: { allow: { type: 'array', items: { type: 'string' }, uniqueItems: true } },
            additionalProperties: false,
        }],
        messages: {
            moduleLevel: '"{{name}}.getInstance()" runs while the module loads, once per process. Call it inside the function that needs it (plan rule 2).',
        },
    },
    create(context) {
        const allowed = new Set(context.options[0]?.allow ?? []);
        const sourceCode = context.sourceCode;

        return {
            CallExpression(node) {
                const callee = node.callee;
                if (callee.type !== 'MemberExpression' || callee.computed || callee.property.name !== 'getInstance') {
                    return;
                }
                if (!runsAtModuleLoad(node)) {
                    return;
                }
                const name = sourceCode.getText(callee.object);
                if (allowed.has(name)) {
                    return;
                }
                context.report({ node, messageId: 'moduleLevel', data: { name } });
            },
        };
    },
};
