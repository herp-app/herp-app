import { defineContext } from './registry.js';
import { REFERENCE_CACHE_KEY } from './resolveContextValue.js';

/**
 * @file The code-origin contracts that wrap today's context keys. Importing any of
 * these named consts registers its definition (via `defineContext`), so the
 * registry is populated by use — no side-effect-only import required.
 * `referenceCache` is the records a path may follow from a hid (see resolveContextValue).
 * `contentValues` falls back to `formValues` (a context alias, see ContextContract).
 * `record` is the record being created, read by a serial format on the server.
 */

/** The authenticated user, published at the app root. Client-owned like
 *  `currentTenant`: the browser publishes it from its session and never uploads
 *  it into the shared root document (an arriving server document must not wipe
 *  it); the backend fills its own `currentUser` from the executing user. */
export const currentUser = defineContext({
    key: 'currentUser',
    availability: 'root',
    schemaSource: 'static',
    valueSource: 'session',
    side: 'both',
    synced: false,
    description: 'The authenticated user (reference + real name).',
});

/** The tenant currently selected in the UI, published at the app root. */
export const currentTenant = defineContext({
    key: 'currentTenant',
    availability: 'root',
    schemaSource: 'static',
    valueSource: 'session',
    side: 'fe',
    synced: false,
    description: 'The tenant currently selected in the UI (reference).',
});

/** The content record a Display / Section is showing. Inside a form it is the live form values
 *  (alias of `formValues`), so a pill of the record shows the same data in forms and displays. */
export const contentValues = defineContext({
    key: 'contentValues',
    availability: { hostScope: 'display' },
    schemaSource: 'from-host-field',
    valueSource: 'props',
    side: 'both',
    synced: false,
    description: 'The content record currently displayed (in a form: the live form values).',
    fallbackKeys: ['formValues'],
});

/** The hid of the host record (display / form / section / profile). */
export const contentId = defineContext({
    key: 'contentId',
    availability: { hostScope: 'display' },
    schemaSource: 'static',
    valueSource: 'props',
    side: 'both',
    synced: false,
    description: 'The hid of the host record.',
});

/** The current field values of the enclosing live form. FE-only. */
export const formValues = defineContext({
    key: 'formValues',
    availability: { hostScope: 'form' },
    schemaSource: 'from-host-field',
    valueSource: 'props',
    side: 'fe',
    synced: false,
    description: 'The current values of the enclosing form.',
});

/** How the enclosing host presents its record (`PresentationMode` from herp-types):
 *  displays publish `read`, forms `edit` or `create`. FE-only; layout visibility
 *  (conditions, visibility groups) reads it as the `ctx_presentation` pseudo field.
 *  Value shape `{ _hid: '', mode }`. */
export const presentation = defineContext({
    key: 'presentation',
    availability: { hostScope: 'host' },
    schemaSource: 'static',
    valueSource: 'props',
    side: 'fe',
    synced: false,
    description: 'How the enclosing host presents its record: read (display) | edit | create (form).',
});

/** A Document/Block field's own resolved sub-field values. Replaces the
 *  off-chain `field`-only resolver of the "Subfields as String" widget. */
export const documentValues = defineContext({
    key: 'documentValues',
    availability: { hostScope: 'document' },
    schemaSource: 'from-host-field',
    valueSource: 'props',
    side: 'both',
    synced: false,
    description: "A document/block field's own sub-field values.",
});

/** A host's config-declared extra context (its `contextSchema`), bundled under
 *  one key per host (form/display). Schema comes from the host config; values
 *  are filled at runtime by a workflow/app (absent ⇒ undefined ⇒ falsy). */
export const hostContext = defineContext({
    key: 'hostContext',
    availability: { hostScope: 'host' },
    schemaSource: 'from-config',
    valueSource: 'collaboration',
    side: 'both',
    synced: true,
    description: "A host's config-declared extra context (contextSchema), bundled under one key.",
});

/** The active menu/navigation action of the current tab. FE-only. */
export const action = defineContext({
    key: 'action',
    availability: 'root',
    schemaSource: 'static',
    valueSource: 'props',
    side: 'fe',
    synced: false,
    description: 'The active menu/navigation action of the current tab.',
});

/** The entity referenced by a reference field — designer preview today. */
export const referencedContent = defineContext({
    key: 'referencedContent',
    availability: { hostScope: 'reference' },
    schemaSource: 'from-host-field',
    valueSource: 'props',
    side: 'fe',
    synced: false,
    description: 'The entity referenced by a reference field.',
});

/** The record being created, read by the format of a serial field on the server
 *  (`{{context(record:/product.productType.code)}}-{{index(productSku;5)}}`, FieldSerial).
 *  The designer offers it for that format only. */
export const record = defineContext({
    key: 'record',
    availability: { hostScope: 'serialFormat' },
    schemaSource: 'from-host-field',
    valueSource: 'api',
    side: 'be',
    synced: false,
    description: 'The record being created, read by a serial format on the server.',
});

/** The reference cache: hid → the record of that hid, filled by the web loader. A
 *  path that meets a hid continues there (see resolveContextValue). Client-owned,
 *  so it never syncs into a shared document. Not a key to pick in a pill. */
export const referenceCache = defineContext({
    key: REFERENCE_CACHE_KEY,
    availability: 'root',
    schemaSource: 'static',
    valueSource: 'api',
    side: 'fe',
    synced: false,
    description: 'Records loaded for hids a context path follows (hid → record).',
});
