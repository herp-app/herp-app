import type { Hid } from "../hid/index.js";
import type { IField, IFieldOptions } from "../IFields.js";

/**
 * @file The vocabulary field contract: a field that stores a stable term key from a shared vocabulary.
 */

export interface IFieldVocabularyOptions extends IFieldOptions {
    /**
     * Whether the input offers "add new" at all. Even then a user needs the
     * `vocabulary:extend` permission — this only decides if the affordance is
     * shown for this field.
     */
    allowExtend?: boolean;
    /**
     * Term KEYS this field accepts — a curated subset of the vocabulary.
     * Absent or EMPTY = every term (an untouched settings picker emits an
     * empty list, which must not lock the field). The keys stay the SHARED
     * vocabulary keys, so values remain comparable across records; an
     * inheriting schema entry may only NARROW a set restriction further
     * (subset), never widen or drop it.
     */
    allowedTerms?: Array<string>;
}

/**
 * One term of a vocabulary as it is stored and read. Older records carry no
 * `color`; a missing colour means "no colour".
 */
export interface IVocabularyTerm {
    label?: string;
    /** False once a curator retired the term. Missing means active. */
    active?: boolean;
    /** Chip colour: a herp-ui colour, a semantic name or `#rrggbb` (see `isColorValue`). */
    color?: string;
}

/**
 * A value picked from a SHARED, named list whose entries are DATA, not
 * configuration — and which permitted users may extend while entering values.
 *
 * Sits between the two neighbours: `enumeration` is a closed list defined in
 * config, `reference` points at a record with fields of its own. A vocabulary
 * is for labels that carry no data behind them — colour, finish, print
 * placement, manufacturer — where new values appear during daily work and
 * changing a config for each of them would be absurd.
 *
 * The stored value is a stable key (a slug minted from the label when the term
 * is created, immutable afterwards while the label stays editable). Keys, not
 * hids: portable across adapters, groupable in reports, and readable in an
 * export.
 */
export interface IFieldVocabulary extends IField<IFieldVocabularyOptions> {
    fieldType: "vocabulary";
    /**
     * The vocabulary record's hid (picked via reference). The brand is soft, so
     * a plain legacy NAME from configs written before the switch still assigns
     * and resolves. Fields sharing the vocabulary share the terms.
     */
    vocabulary: Hid<"Content__system__vocabularies">;
}
