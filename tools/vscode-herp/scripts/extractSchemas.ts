/**
 * Walks every `<Type>Schema.ts` under apps/api/src/system, parses it with the
 * TypeScript compiler API, and extracts a flat record of fields per config type.
 *
 * Output: tools/vscode-herp/src/schema/schemas.generated.json — consumed at
 * runtime by references.ts and requiredFields.ts.
 *
 * The extractor follows imports for FieldBlock-style nested fields: when a
 * Schema declares `fields: { table: tableSchema }`, the identifier `tableSchema`
 * is resolved through the file's imports, the source file is parsed, and the
 * exported object literal's own `fields:` are pulled in recursively. This way
 * any new view-type variant (or any other nested document schema split into a
 * separate file) is picked up automatically.
 *
 * Usage: npx tsx tools/vscode-herp/scripts/extractSchemas.ts
 */
import * as fs from "fs";
import * as path from "path";
import * as ts from "typescript";

const REPO_ROOT = path.resolve(__dirname, "../../..");
const SYSTEM_DIR = path.join(REPO_ROOT, "apps/api/src/system");
const OUT_PATH = path.join(__dirname, "../src/schema/schemas.generated.json");

interface FieldDef {
    key: string;
    optional: boolean;
    references?: string[];   // possible target type prefixes
    fieldType?: string;      // for nested fields whose fieldType is a literal
    label?: string;
    description?: string;
    nested?: FieldDef[];     // for FieldBlock / FieldDocument fields with sub-fields
    /** True if this field can hold a list (fieldType=multiple) — child schema is in `nested[0]` keyed "items". */
    isList?: boolean;
}

interface SchemaDef {
    schemaName: string;       // CamelCase (matches `super("Name")`)
    yamlType: string;         // lowercase (first char lowered)
    sourceFile: string;       // relative to repo root
    fields: FieldDef[];
}

function camelCase(name: string): string {
    return name.charAt(0).toLowerCase() + name.slice(1);
}

function findSchemaFiles(dir: string, out: string[] = []): string[] {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, entry.name);
        if (entry.isDirectory()) findSchemaFiles(p, out);
        else if (entry.isFile() && /Schema\.ts$/.test(entry.name) && !/\.spec\.ts$/.test(entry.name)) out.push(p);
    }
    return out;
}

/**
 * Builds a map identifier → resolved absolute file path for `import { foo } from "./relative.js"`.
 * Drops the trailing `.js` (project uses .ts source) when resolving.
 */
function buildImportMap(sf: ts.SourceFile, currentFile: string): Map<string, string> {
    const out = new Map<string, string>();
    sf.forEachChild((node) => {
        if (!ts.isImportDeclaration(node)) return;
        if (!node.importClause) return;
        const moduleSpec = node.moduleSpecifier;
        if (!ts.isStringLiteral(moduleSpec)) return;
        const spec = moduleSpec.text;
        if (!spec.startsWith(".")) return; // skip third-party packages
        const resolved = resolveImport(currentFile, spec);
        if (!resolved) return;
        // Default import: `import Foo from "./Foo.js"` — bound name is in `name`, exported name is "default".
        if (node.importClause.name) {
            out.set(node.importClause.name.text, `${resolved}::default`);
        }
        // Named imports: `import { foo, bar as baz } from "./mod.js"`.
        if (node.importClause.namedBindings && ts.isNamedImports(node.importClause.namedBindings)) {
            for (const el of node.importClause.namedBindings.elements) {
                const localName = el.name.text;
                const importedName = el.propertyName?.text ?? localName;
                out.set(localName, `${resolved}::${importedName}`);
            }
        }
    });
    return out;
}

function resolveImport(currentFile: string, spec: string): string | undefined {
    const dir = path.dirname(currentFile);
    let candidate = path.resolve(dir, spec);
    if (candidate.endsWith(".js")) candidate = candidate.slice(0, -3);
    for (const ext of [".ts", ".tsx", "/index.ts"]) {
        const full = candidate + ext;
        if (fs.existsSync(full)) return full;
    }
    if (fs.existsSync(candidate)) return candidate;
    return undefined;
}

const sourceCache = new Map<string, ts.SourceFile>();
function loadSourceFile(filePath: string): ts.SourceFile | undefined {
    const hit = sourceCache.get(filePath);
    if (hit) return hit;
    if (!fs.existsSync(filePath)) return undefined;
    const text = fs.readFileSync(filePath, "utf8");
    const sf = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true);
    sourceCache.set(filePath, sf);
    return sf;
}

/**
 * Finds an exported `const <name> = { ... }` (or unexported, top-level) declaration in a source file
 * and returns its object literal initializer.
 */
function findExportedObjectLiteral(sf: ts.SourceFile, name: string): ts.ObjectLiteralExpression | undefined {
    for (const stmt of sf.statements) {
        if (ts.isVariableStatement(stmt)) {
            for (const decl of stmt.declarationList.declarations) {
                if (ts.isIdentifier(decl.name) && decl.name.text === name && decl.initializer) {
                    if (ts.isObjectLiteralExpression(decl.initializer)) return decl.initializer;
                }
            }
        }
        // Bare `export {tableSchema};` re-exports — already covered by the const declarations above.
    }
    return undefined;
}

interface ResolverContext {
    currentFile: string;
    importMap: Map<string, string>;
}

function extractFromFile(filePath: string): SchemaDef | undefined {
    const sf = loadSourceFile(filePath);
    if (!sf) return undefined;
    const importMap = buildImportMap(sf, filePath);
    const ctx: ResolverContext = { currentFile: filePath, importMap };

    let schemaDef: SchemaDef | undefined;

    sf.forEachChild((node) => {
        if (!ts.isClassDeclaration(node)) return;
        const ctor = node.members.find(ts.isConstructorDeclaration);
        if (!ctor || !ctor.body) return;

        const superCall = findSuperCall(ctor.body);
        if (!superCall || superCall.arguments.length === 0) return;
        const first = superCall.arguments[0];
        if (!ts.isStringLiteral(first)) return;
        const schemaName = first.text;
        if (!isConfigSchema(schemaName)) return;

        const fields: FieldDef[] = [];
        const fieldsByKey = new Map<string, FieldDef>();
        const recordField = (def: FieldDef) => {
            // Last writer wins (mirrors the runtime's mutable schema construction).
            const prev = fieldsByKey.get(def.key);
            if (prev) {
                Object.assign(prev, def);
            } else {
                fieldsByKey.set(def.key, def);
                fields.push(def);
            }
        };

        ctor.body.statements.forEach((stmt) => {
            if (!ts.isExpressionStatement(stmt)) return;
            const inner = stmt.expression;

            // `this.setField("<key>", <expr>)`
            if (ts.isCallExpression(inner)) {
                const expr = inner.expression;
                if (
                    ts.isPropertyAccessExpression(expr)
                    && expr.expression.kind === ts.SyntaxKind.ThisKeyword
                    && expr.name.text === "setField"
                    && inner.arguments.length >= 2
                ) {
                    const keyArg = inner.arguments[0];
                    const valueArg = inner.arguments[1];
                    if (ts.isStringLiteral(keyArg)) {
                        const fd = analyzeFieldExpression(keyArg.text, valueArg, ctx);
                        if (fd) recordField(fd);
                    }
                }
            }

            // `this._fields = this.load(<expr>).fields` — bulk-load pattern (BundleSchema).
            // Handles any RHS shape that ends with `.fields` referring to an object literal we can resolve.
            if (ts.isBinaryExpression(inner) && inner.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
                if (
                    ts.isPropertyAccessExpression(inner.left)
                    && inner.left.expression.kind === ts.SyntaxKind.ThisKeyword
                    && inner.left.name.text === "_fields"
                ) {
                    const loaded = resolveLoadFieldsExpression(inner.right, ctx);
                    if (loaded) {
                        for (const def of loaded) recordField(def);
                    }
                }
            }
        });

        schemaDef = {
            schemaName,
            yamlType: camelCase(schemaName),
            sourceFile: path.relative(REPO_ROOT, filePath),
            fields,
        };
    });

    return schemaDef;
}

/**
 * Handles the BundleSchema-style RHS `this.load(<source>).fields`. Walks back through
 * the property access chain and the call expression, finds the argument that
 * references an object literal (possibly via `<Class>.schemaDefinition` or a
 * direct identifier import), and converts each entry into a FieldDef.
 */
function resolveLoadFieldsExpression(rhs: ts.Expression, ctx: ResolverContext): FieldDef[] | undefined {
    // Strip trailing `.fields`.
    let candidate: ts.Expression = rhs;
    if (ts.isPropertyAccessExpression(candidate) && candidate.name.text === "fields") {
        candidate = candidate.expression;
    }
    // Expect a call to `this.load(<arg>)` (or any call); take its first arg.
    if (!ts.isCallExpression(candidate)) return undefined;
    if (candidate.arguments.length === 0) return undefined;
    const arg = candidate.arguments[0];

    let literal: ts.ObjectLiteralExpression | undefined;
    let useCtx = ctx;

    if (ts.isObjectLiteralExpression(arg)) {
        literal = arg;
    } else if (ts.isPropertyAccessExpression(arg) && ts.isIdentifier(arg.expression)) {
        // `Bundle.schemaDefinition` — follow the import for `Bundle`, find the static prop.
        const className = arg.expression.text;
        const propName = arg.name.text;
        const importEntry = ctx.importMap.get(className);
        if (importEntry) {
            const [filePath] = importEntry.split("::");
            const target = loadSourceFile(filePath);
            if (target) {
                useCtx = { currentFile: filePath, importMap: buildImportMap(target, filePath) };
                literal = findStaticPropertyLiteral(target, className, propName);
                // Also try same name as the imported class (for default exports).
                if (!literal) literal = findStaticPropertyLiteral(target, importEntry.split("::")[1], propName);
            }
        }
    } else if (ts.isIdentifier(arg)) {
        const resolved = resolveIdentifier(arg.text, ctx);
        if (resolved) {
            literal = resolved.literal;
            useCtx = resolved.ctx;
        }
    }
    if (!literal) return undefined;
    return extractNestedFromObject(literal, useCtx);
}

/**
 * Locates `static <propName> = <ObjectLiteral>` (or the public/readonly variant)
 * inside the named class declaration of the source file.
 */
function findStaticPropertyLiteral(sf: ts.SourceFile, _className: string, propName: string): ts.ObjectLiteralExpression | undefined {
    let result: ts.ObjectLiteralExpression | undefined;
    sf.forEachChild((node) => {
        if (result) return;
        if (!ts.isClassDeclaration(node)) return;
        for (const member of node.members) {
            if (!ts.isPropertyDeclaration(member)) continue;
            if (!member.modifiers?.some((m) => m.kind === ts.SyntaxKind.StaticKeyword)) continue;
            const name = member.name;
            const memberName = ts.isIdentifier(name) ? name.text : ts.isStringLiteral(name) ? name.text : undefined;
            if (memberName !== propName) continue;
            if (member.initializer && ts.isObjectLiteralExpression(member.initializer)) {
                result = member.initializer;
            }
            break;
        }
    });
    return result;
}

function isConfigSchema(name: string): boolean {
    const known = new Set([
        "Bundle", "Entity", "Field", "FieldWidget", "FieldWidgetType",
        "Form", "View", "Display", "Menu", "Layout", "LayoutEmbedded",
        "Persona", "Microservice",
    ]);
    return known.has(name);
}

function findSuperCall(body: ts.Block): ts.CallExpression | undefined {
    for (const stmt of body.statements) {
        if (ts.isExpressionStatement(stmt) && ts.isCallExpression(stmt.expression)) {
            const ce = stmt.expression;
            if (ce.expression.kind === ts.SyntaxKind.SuperKeyword) return ce;
        }
    }
    return undefined;
}

function analyzeFieldExpression(key: string, expr: ts.Expression, ctx: ResolverContext): FieldDef {
    const def: FieldDef = { key, optional: false };
    const newExpr = unwrapNew(expr);
    const opts = newExpr?.firstObjectArg;
    if (opts) populateFromObjectLiteral(def, opts, ctx);
    return def;
}

/**
 * Takes a FieldDef and an object literal (the FieldX constructor argument or a nested fields entry)
 * and fills in optional, fieldType, references, label, description, nested.
 */
function populateFromObjectLiteral(def: FieldDef, obj: ts.ObjectLiteralExpression, ctx: ResolverContext): void {
    const props = collectObjectProps(obj);
    if (literalEquals(props.get("optional"), true)) def.optional = true;
    const ft = props.get("fieldType");
    if (ft && ts.isStringLiteral(ft)) def.fieldType = ft.text;
    const label = props.get("label");
    if (label && ts.isStringLiteral(label)) def.label = label.text;
    const desc = props.get("description");
    if (desc && ts.isStringLiteral(desc)) def.description = desc.text;

    // single reference
    const ref = props.get("reference");
    if (ref && ts.isObjectLiteralExpression(ref)) {
        const t = collectObjectProps(ref).get("type");
        if (t && ts.isStringLiteral(t)) def.references = [t.text];
    }
    // multiple references
    const refs = props.get("references");
    if (refs && ts.isArrayLiteralExpression(refs)) {
        const targets: string[] = [];
        for (const el of refs.elements) {
            if (ts.isObjectLiteralExpression(el)) {
                const t = collectObjectProps(el).get("type");
                if (t && ts.isStringLiteral(t)) targets.push(t.text);
            }
        }
        if (targets.length) def.references = targets;
    }

    // nested fields (FieldBlock / FieldDocument)
    const nestedFields = props.get("fields");
    if (nestedFields) {
        const list = extractNestedFields(nestedFields, ctx);
        if (list.length) def.nested = list;
    }

    // multiple/array container: `items: { ... }` or `items: <identifier>`
    const items = props.get("items");
    if (items) {
        def.isList = true;
        // Try to capture the item structure as a synthetic "items" nested entry.
        if (ts.isObjectLiteralExpression(items)) {
            const itemDef: FieldDef = { key: "items", optional: false };
            populateFromObjectLiteral(itemDef, items, ctx);
            def.nested = [itemDef, ...(def.nested ?? [])];
        } else if (ts.isStringLiteral(items)) {
            // "Field__block.<hex>" style — record reference target from the prefix.
            const m = /^([A-Z][A-Za-z0-9_]*)\./.exec(items.text);
            if (m) {
                def.nested = [
                    { key: "items", optional: false, references: [m[1]] },
                    ...(def.nested ?? []),
                ];
            }
        } else if (ts.isIdentifier(items)) {
            const resolved = resolveIdentifier(items.text, ctx);
            if (resolved) {
                const itemDef: FieldDef = { key: "items", optional: false };
                populateFromObjectLiteral(itemDef, resolved.literal, resolved.ctx);
                def.nested = [itemDef, ...(def.nested ?? [])];
            }
        }
    }
}

function extractNestedFields(node: ts.Expression, ctx: ResolverContext): FieldDef[] {
    if (ts.isObjectLiteralExpression(node)) {
        return extractNestedFromObject(node, ctx);
    }
    if (ts.isIdentifier(node)) {
        const resolved = resolveIdentifier(node.text, ctx);
        if (resolved && ts.isObjectLiteralExpression(resolved.literal)) {
            return extractNestedFromObject(resolved.literal, resolved.ctx);
        }
    }
    return [];
}

function extractNestedFromObject(obj: ts.ObjectLiteralExpression, ctx: ResolverContext): FieldDef[] {
    const out: FieldDef[] = [];
    for (const child of obj.properties) {
        if (!ts.isPropertyAssignment(child)) continue;
        const nameNode = child.name;
        const childKey = ts.isIdentifier(nameNode) ? nameNode.text
            : ts.isStringLiteral(nameNode) ? nameNode.text
            : undefined;
        if (!childKey) continue;
        const childDef: FieldDef = { key: childKey, optional: false };
        const init = child.initializer;
        if (ts.isObjectLiteralExpression(init)) {
            populateFromObjectLiteral(childDef, init, ctx);
        } else if (ts.isIdentifier(init)) {
            const resolved = resolveIdentifier(init.text, ctx);
            if (resolved) populateFromObjectLiteral(childDef, resolved.literal, resolved.ctx);
        } else if (ts.isStringLiteral(init)) {
            // `field: "Field__referenceMultiple.<hex>"` — record reference target.
            const m = /^([A-Z][A-Za-z0-9_]*)\./.exec(init.text);
            if (m) childDef.references = [m[1]];
        }
        out.push(childDef);
    }
    return out;
}

interface ResolvedIdentifier { literal: ts.ObjectLiteralExpression; ctx: ResolverContext; }

function resolveIdentifier(name: string, ctx: ResolverContext): ResolvedIdentifier | undefined {
    // First check the current file's local declarations.
    const sf = loadSourceFile(ctx.currentFile);
    if (sf) {
        const local = findExportedObjectLiteral(sf, name);
        if (local) return { literal: local, ctx };
    }
    // Then resolve via imports.
    const importEntry = ctx.importMap.get(name);
    if (!importEntry) return undefined;
    const [filePath, importedName] = importEntry.split("::");
    const target = loadSourceFile(filePath);
    if (!target) return undefined;
    const lit = findExportedObjectLiteral(target, importedName);
    if (!lit) return undefined;
    return {
        literal: lit,
        ctx: { currentFile: filePath, importMap: buildImportMap(target, filePath) },
    };
}

interface NewExprInfo { className: string; firstObjectArg?: ts.ObjectLiteralExpression; }

function unwrapNew(expr: ts.Expression): NewExprInfo | undefined {
    if (!ts.isNewExpression(expr)) return undefined;
    if (!ts.isIdentifier(expr.expression)) return undefined;
    const className = expr.expression.text;
    let firstObjectArg: ts.ObjectLiteralExpression | undefined;
    if (expr.arguments) {
        for (const arg of expr.arguments) {
            if (ts.isObjectLiteralExpression(arg)) {
                firstObjectArg = arg;
                break;
            }
        }
    }
    return { className, firstObjectArg };
}

function collectObjectProps(obj: ts.ObjectLiteralExpression): Map<string, ts.Expression> {
    const out = new Map<string, ts.Expression>();
    for (const p of obj.properties) {
        if (!ts.isPropertyAssignment(p)) continue;
        const name = p.name;
        if (ts.isIdentifier(name)) out.set(name.text, p.initializer);
        else if (ts.isStringLiteral(name)) out.set(name.text, p.initializer);
    }
    return out;
}

function literalEquals(node: ts.Expression | undefined, value: boolean | string | number): boolean {
    if (!node) return false;
    if (typeof value === "boolean") {
        return value
            ? node.kind === ts.SyntaxKind.TrueKeyword
            : node.kind === ts.SyntaxKind.FalseKeyword;
    }
    if (typeof value === "string" && ts.isStringLiteral(node)) return node.text === value;
    if (typeof value === "number" && ts.isNumericLiteral(node)) return Number(node.text) === value;
    return false;
}

function main() {
    const files = findSchemaFiles(SYSTEM_DIR);
    const schemas: Record<string, SchemaDef> = {};
    let extracted = 0;
    for (const f of files) {
        const def = extractFromFile(f);
        if (def) {
            schemas[def.yamlType] = def;
            extracted++;
        }
    }
    fs.writeFileSync(OUT_PATH, JSON.stringify(schemas, null, 2) + "\n", "utf8");

    console.log(`Extracted ${extracted} schemas from ${files.length} files.`);
    console.log(`→ ${path.relative(REPO_ROOT, OUT_PATH)}`);
    for (const [type, def] of Object.entries(schemas)) {
        console.log(`  ${type.padEnd(18)} ${def.fields.length} fields`);
        for (const f of def.fields) {
            const ref = f.references ? ` →${f.references.join("|")}` : "";
            const nested = f.nested?.length ? ` [${f.nested.length} sub]` : "";
            console.log(`    ${f.optional ? "opt" : "req"}  ${f.key}${ref}${nested}`);
            if (f.nested) {
                for (const n of f.nested) {
                    const nref = n.references ? ` →${n.references.join("|")}` : "";
                    const nnested = n.nested?.length ? ` [${n.nested.length} sub]` : "";
                    console.log(`        ${n.optional ? "opt" : "req"}  ${n.key}${nref}${nnested}`);
                }
            }
        }
    }
}

main();
