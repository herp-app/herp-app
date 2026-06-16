/**
 * How a single field path of an entity is treated by the search index.
 *
 * Search is entity-specific, so these configs live on the entity (keyed by
 * field path via {@link ISchemaSearchConfig.fields}), not on the reusable field
 * definition. Opt-out model: within an indexed schema every field is indexed
 * with sensible defaults; an entry here is only needed to tune a path or to
 * exclude it (`{ indexed: false }`).
 */
export interface IFieldSearchConfig {
    /** Field path within the entity (dot notation) this config applies to. */
    path: string;
    /** Set false to exclude this field path from the index entirely. Default: true. */
    indexed?: boolean;
    /** Include in the engine's full-text searchable attributes. Default: true for text-like fields. */
    searchable?: boolean;
    /** Include in the engine's filterable attributes. Default: true. */
    filterable?: boolean;
    /** Include in the engine's sortable attributes. Default: false. */
    sortable?: boolean;
    /** Optional ranking weight; higher ranks matches in this field above others. */
    boost?: number;
    /** Matching mode hint for the engine. */
    as?: "exact" | "fulltext" | "autocomplete";
}

/**
 * Entity-level search configuration. Lives on `IEntity`.
 *
 * `enabled` is the opt-in gate for the whole type; without it the entity is not
 * indexed at all. Once enabled, fields follow the opt-out model above, tuned by
 * the per-path entries in `fields`.
 */
export interface ISchemaSearchConfig {
    /** Opt-in: index this entity's content. Absent/false = not indexed. */
    enabled?: boolean;
    /**
     * Resolve N reference levels into the index document so nested fields
     * (e.g. `customer.name`) become searchable/filterable. Default: 1.
     */
    populateByLevel?: number;
    /**
     * Additionally resolve these explicit reference paths (dot notation),
     * to reach selected deeper references without raising the level globally.
     */
    populateByPath?: string[];
    /**
     * Per-field-path indexing overrides. Paths not listed are indexed with
     * defaults; list a path to tune or exclude it.
     */
    fields?: IFieldSearchConfig[];
    /**
     * Optional Display (hid) used to render a search-result row for this type.
     * When set, the UI renders each hit through this (compact) display instead
     * of an auto-detected label.
     */
    resultDisplay?: string;
}
