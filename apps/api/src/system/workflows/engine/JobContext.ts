import type { ContextData } from "herp-context";
import type { ResolverContext } from "herp-expressions";
import { resolveContextValue } from "herp-context";
import { hasExpressions, resolve } from "herp-expressions";
import type { IJobContext } from "./types.js";
import ContextService from "../../contexts/ContextService.js";

/**
 * @file The job context of a workflow run: resolves node inputs (`{{context(…)}}` against the
 * layers trigger, nodes, vars, workflow and currentUser), keeps node outputs and variables, and
 * opens loop scopes: `loop` is the innermost loop, `loops.<containerId>` every enclosing loop, and
 * a nested scope overlays its parent scope.
 */

/** Resolve every {{...}} expression in a value tree against the given
 *  resolver context. Strings that are a single expression keep their raw
 *  type (object/array); mixed text coerces to string — herp-expressions
 *  semantics. Walks nested arrays and PLAIN objects only — rebuilding class
 *  instances (Date from yml literals, hids, …) via Object.entries would
 *  destroy them. Shared by JobContext.resolveInputs and the scheduled-query
 *  trigger's condition resolution. */
export function resolveExpressionsDeep(value: unknown, resolverContext: ResolverContext): unknown {
    if (typeof value === "string") {
        return hasExpressions(value) ? resolve(value, resolverContext) : value;
    }
    if (Array.isArray(value)) {
        return value.map(item => resolveExpressionsDeep(item, resolverContext));
    }
    if (value !== null && typeof value === "object"
        && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
        const out: Record<string, unknown> = {};
        for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
            out[key] = resolveExpressionsDeep(item, resolverContext);
        }
        return out;
    }
    return value;
}

/**
 * The layered job context — the workflow's "scope". Nodes read from it via
 * {{context(<key>:<path>)}} expressions; published keys:
 *
 *   trigger      outputs of the trigger occurrence
 *   nodes        node outputs by node id (immutable once written)
 *   vars         mutable variables (written only by the Variables node)
 *   workflow     job/workflow meta (name, jobId, startedAt …)
 *   currentUser  the execution identity
 *
 * The same layering model as the UI data context; resolution shares
 * herp-context's resolveContextValue, so expressions behave identically to
 * the designer pills.
 */
export class JobContext {

    private readonly _data: IJobContext;

    /** Execution identity values (runAs or triggering user), attached by the
     *  engine per execution — NOT part of the persisted job context (the user
     *  is re-resolved fresh on every claim so role changes apply). Feeds the
     *  `currentUser` context layer for expressions and condition snapshots. */
    private _executionUserValues?: Record<string, unknown>;

    constructor(data: IJobContext) {
        this._data = data;
    }

    public get data(): IJobContext {
        return this._data;
    }

    /** Attach the execution user's values so `{{context(currentUser:…)}}`
     *  expressions and condition snapshots read the real identity (child
     *  scopes inherit through the parent's context layers). */
    public attachExecutionUser(values: Record<string, unknown>): void {
        this._executionUserValues = values;
    }

    /** Publish a node's outputs. Immutable: a second write for the same node
     *  id is a programming error (resume must never re-run completed nodes). */
    public publishNodeOutputs(nodeId: string, outputs: Record<string, unknown>): void {
        if (this._data.nodes[nodeId] !== undefined) {
            throw new Error(`Node outputs for "${nodeId}" are immutable and already published`);
        }
        this._data.nodes[nodeId] = outputs;
    }

    public setVar(name: string, value: unknown): void {
        this._data.vars[name] = value;
    }

    /** The layered context data map the resolver reads. Public (engine
     *  internal) so child scopes can overlay their parent's layers. */
    public toContextData(): ContextData {
        return {
            trigger: { values: this._data.trigger },
            nodes: { values: this._data.nodes },
            vars: { values: this._data.vars },
            workflow: { values: this._data.workflow },
            currentUser: { values: this._executionUserValues ?? (this._data.currentUser ? { ...this._data.currentUser } : {}) },
        };
    }

    /**
     * Plain evaluation snapshot of the context root for THIS scope — the
     * object condition queries evaluate against (mingo resolves dotted paths
     * like `trigger.content.amount` natively). Same shape the designer
     * contracts promise: trigger/nodes/vars/workflow/currentUser, plus `loop`
     * and `loops` inside a loop-iteration scope (child contexts overlay their
     * parent).
     */
    public buildEvaluationSnapshot(): Record<string, unknown> {
        const snapshot: Record<string, unknown> = {};
        for (const [key, entry] of Object.entries(this.toContextData())) {
            snapshot[key] = entry?.values ?? {};
        }
        return snapshot;
    }

    /**
     * Create one loop-iteration scope for a loop container:
     * fresh `nodes` area, a `loop` context key (`{{context(loop:item)}}`,
     * `{{context(loop:index)}}`) and own `vars` — writes stay local while
     * reads overlay the parent (trigger/nodes/vars/workflow/currentUser stay
     * readable). Pass a shared `vars` object to persist variables across
     * iterations (While); omit it for a fresh one per iteration (ForEach).
     * Child scopes are never persisted — they live only for the container
     * node's execution.
     *
     * Nested loops: a scope created from a child scope overlays it, so
     * inner nodes read the outer iteration's node outputs and vars. `loop`
     * always means the INNERMOST loop; `loops.<containerId>` keeps every
     * enclosing loop addressable (`{{context(loops:positions/item)}}`,
     * `{{context(loops:positions/index)}}`; conditions:
     * `loops.positions.index`) — the innermost one included.
     */
    public createChildContext(args: {
        containerId: string;
        loop: Record<string, unknown>;
        vars?: Record<string, unknown>;
    }): JobContext {
        return new ChildJobContext(this, args.containerId, args.loop, args.vars ?? {});
    }

    public buildResolverContext(): ResolverContext {
        const data = this.toContextData();
        return {
            ...ContextService.getInstance().getSystemResolverContext(),
            currentUser: this._data.currentUser,
            resolvePath: (contextKey: string, path: string): unknown =>
                resolveContextValue(data, contextKey, path),
        };
    }

    /** Resolve every {{...}} expression in a node's raw inputs against this
     *  context. Strings that are a single expression keep their raw type
     *  (object/array); mixed text coerces to string — herp-expressions
     *  semantics. Walks nested objects/arrays.
     *
     *  The result is DEEP-CLONED: single-expression results are otherwise
     *  live references into the job context, and a node (or anything it
     *  calls) mutating them would corrupt the immutable nodes.<id> outputs
     *  and the persisted trace. Context values are JSON-persisted, so the
     *  structured clone is lossless. */
    public resolveInputs(inputs: Record<string, unknown> | undefined): Record<string, unknown> {
        if (!inputs) { return {}; }
        const resolverContext = this.buildResolverContext();
        const resolved = resolveExpressionsDeep(inputs, resolverContext) as Record<string, unknown>;
        return structuredClone(resolved);
    }

    /** Resolve a single value tree against this context — same semantics and
     *  deep-clone guarantee as resolveInputs (used e.g. for the ForEach
     *  node's per-iteration `collect` expression). */
    public resolveValue(value: unknown): unknown {
        const resolved = resolveExpressionsDeep(value, this.buildResolverContext());
        return structuredClone(resolved);
    }
}

/**
 * One loop-iteration scope. The child overlays the parent (merge layering,
 * same model as the UI data context): its `nodes` publications and `vars`
 * writes stay local; every parent layer remains readable — for a nested
 * loop that includes the enclosing iteration scopes. The extra `loop` key
 * carries the iteration state (item/index) of this loop, `loops` the
 * iteration state of every enclosing loop by container id (this one
 * included).
 */
class ChildJobContext extends JobContext {

    private readonly _parent: JobContext;
    private readonly _containerId: string;
    private readonly _loop: Record<string, unknown>;

    constructor(parent: JobContext, containerId: string, loop: Record<string, unknown>, vars: Record<string, unknown>) {
        super({
            trigger: parent.data.trigger,
            nodes: {},
            vars,
            workflow: parent.data.workflow,
            currentUser: parent.data.currentUser,
        });
        this._parent = parent;
        this._containerId = containerId;
        this._loop = loop;
    }

    public override toContextData(): ContextData {
        const parent = this._parent.toContextData();
        return {
            ...parent,
            nodes: { values: { ...parent.nodes?.values, ...this.data.nodes } },
            vars: { values: { ...parent.vars?.values, ...this.data.vars } },
            loop: { values: this._loop },
            loops: { values: { ...parent.loops?.values, [this._containerId]: this._loop } },
        };
    }
}
