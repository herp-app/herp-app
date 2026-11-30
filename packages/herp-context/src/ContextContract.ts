/**
 * @file Types of a Context Contract, the shared declaration of one data-context key.
 *
 * A **Context Contract** is a single declaration consumed by BOTH sides of the
 * data-context layer: the designer's pill picker (the SCHEMA side — "what keys
 * may I offer") and the runtime / backend resolver (the VALUE side — "what fills
 * the key"). Tying both into one declaration is what keeps the picker and the
 * runtime from drifting.
 *
 * A contract can also name **fallback keys** (`fallbackKeys`): a context alias. A data-context
 * scope that does not publish the key itself serves the first fallback key it publishes under the
 * key too. Example: `contentValues` falls back to `formValues`, so inside a form a pill of the
 * record (`contentValues:/article/code`) shows the live form values, the same data a display shows.
 * The alias works per scope and only when the data is read (see `withContextAliases`), so an inner
 * scope still wins and the alias never reaches a synced document.
 */

/** WHERE a contract is live. */
export type ContextAvailability =
    | 'root'                       // app-wide, published at the root
    | 'workflow-scope'             // a workflow run / node scope
    | { hostScope: string };       // a host type/hid (e.g. 'display', 'form', 'document')

/** The SHAPE source the picker autocompletes against. */
export type SchemaSource =
    | 'static'                     // fixed schema baked into the contract
    | 'from-host-field'            // the host field's own schema (per instance)
    | 'from-config'               // a host's UI-authored `contextSchema`
    | 'from-node-output';          // a workflow node's declared output spec

/** The runtime VALUE channel that fills the key. */
export type ValueSource =
    | 'session'                    // auth/session (e.g. currentUser)
    | 'props'                      // a React prop / host record value
    | 'config-default'             // a config-declared default
    | 'collaboration'              // a SharedDocument collaboration write
    | 'workflow'                   // a workflow node output
    | 'api';                       // a server-side API mutation

/** Which side consumes the contract. */
export type ContextSide = 'fe' | 'be' | 'both';

export interface ContextContract {
    /** The context key, e.g. `currentUser` | `contentValues` | `documentValues`. */
    key: string;
    /** Where the contract is live. */
    availability: ContextAvailability;
    /** How the picker learns the shape. */
    schemaSource: SchemaSource;
    /** How the runtime fills the value. */
    valueSource: ValueSource;
    /** Optional fallback the picker pre-fills when the key has no value yet. */
    defaultWhenAbsent?: unknown;
    /** Where the contract is consumed. */
    side: ContextSide;
    /** Whether its VALUES replicate across the FE/BE boundary. */
    synced: boolean;
    /** Human-readable description for tooling. */
    description?: string;
    /** Context alias: keys whose entry a scope serves under this key when it does not publish
     *  this key itself. The first published one wins. Read-only, never written into a scope. */
    fallbackKeys?: string[];
}
