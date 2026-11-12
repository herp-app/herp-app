import SystemConfigurationService from "../configurations/SystemConfigurationService.js";

/**
 * @file The system configurations of vocabularies: the content entity that holds one record per
 * vocabulary and its fields, including the term document with label, active and colour.
 */

const SYSTEM_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/**
 * System configurations for vocabularies — the shared, extensible value lists
 * behind `fieldType: "vocabulary"`.
 *
 * `system__vocabularies` is a regular content entity: one record per
 * vocabulary, holding its terms as DATA. That is the whole point of the field
 * type — a new colour or finish appears during daily work, and requiring a
 * configuration change (which an `enumeration` would) for each of them is
 * absurd. Being content also means permissions, versions and the timeline
 * apply to term changes; the VocabularyResolver writes through ContentService
 * (so `extend` needs no record update rights) and emits the content-change
 * events itself.
 *
 *   - `name`  — machine name; fields reference a vocabulary by it, so several
 *               fields can share one list.
 *   - `label` — what people see.
 *   - `terms` — key -> { label, active, color? }. The KEY is what records
 *               store: a slug minted from the label at creation and immutable
 *               afterwards, while the label stays editable. Deactivating a term
 *               keeps existing values readable but stops offering it for new
 *               input. The optional colour is what tag displays fill the chip
 *               with; a term without one shows the default chip.
 */
export default function vocabularySystemConfiguration() {

    const sysConf = SystemConfigurationService.getInstance();

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__string.6a87d7ca6f4705a8bc0028f2",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "vocabularyName",
            fieldType: "string",
            label: "Name",
            description: "Machine name a field references this vocabulary by.",
        },
        protectedFields: [],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__string.6a87d7caff2e272ec52ba11b",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "vocabularyLabel",
            fieldType: "string",
            label: "Label",
        },
        protectedFields: [],
    });

    // One term: the readable label, whether it is still offered for input and
    // an optional chip colour.
    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__document.6a87d7cb5b26f4b6e4836f51",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "vocabularyTerm",
            fieldType: "document",
            label: "Term",
            fields: {
                label: {
                    _hid: "Field__string.6a87d7cbdea79436734e8e52",
                    type: "field",
                    bundle: SYSTEM_BUNDLE,
                    name: "vocabularyTermLabel",
                    fieldType: "string",
                    label: "Label",
                },
                active: {
                    _hid: "Field__boolean.6a87d7cbeffc1676baafd9ae",
                    type: "field",
                    bundle: SYSTEM_BUNDLE,
                    name: "vocabularyTermActive",
                    fieldType: "boolean",
                    label: "Active",
                    description: "Inactive terms stay readable on existing records but are no longer offered.",
                    defaultValue: true,
                },
                // Optional, so terms stored before colours existed stay valid:
                // no colour simply means the default chip.
                color: {
                    _hid: "Field__string.6af5e72b7f529ea11ecc4ff8",
                    type: "field",
                    bundle: SYSTEM_BUNDLE,
                    name: "vocabularyTermColor",
                    fieldType: "string",
                    label: "Color",
                    description: "Chip color of the term: #rrggbb, primary, secondary or a MUI color name.",
                    optional: true,
                    // Checked on every write, also through the generic content routes.
                    options: { format: "color" },
                },
            },
        },
        protectedFields: [],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Field__keyValue.6a87d7cc52c6d3295a671fc5",
            type: "field",
            bundle: SYSTEM_BUNDLE,
            name: "vocabularyTerms",
            fieldType: "keyValue",
            label: "Terms",
            description: "Stable key -> term. The key is what records store.",
            optional: true,
            items: sysConf.getHid("field", "system", "vocabularyTerm"),
        },
        protectedFields: [],
    });

    sysConf.setConfiguration({
        configuration: {
            _hid: "Entity.6a87d7cc524043544ee0521a",
            type: "entity",
            bundle: SYSTEM_BUNDLE,
            name: "vocabularies",
            label: "Vocabulary",
            description: "A shared, extensible list of values used by vocabulary fields.",
            // Vocabularies describe values, not a tenant's business data: the same
            // colour list serves every tenant, exactly like the article definitions.
            disableTenantScope: true,
            fields: {
                name: sysConf.getHid("field", "system", "vocabularyName"),
                label: sysConf.getHid("field", "system", "vocabularyLabel"),
                terms: sysConf.getHid("field", "system", "vocabularyTerms"),
            },
        },
        protectedFields: ["type", "bundle", "name"],
    });
}
