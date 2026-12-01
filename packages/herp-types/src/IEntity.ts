import type { HerpId, IValues } from "./general.js";
import type { IBundle } from "./IBundle.js";
import type { ISchema } from "./ISchema.js";
import type { ISchemaSearchConfig } from "./ISearch.js";

/**
 * @file The entity configuration: its fields, its opt-outs, its default menu and display, the
 * default reference label that names its records, and its search settings.
 */

export interface IEntity extends IValues {
    _hid: HerpId;
    type: "entity";
    bundle: string | IBundle;
    name: string;
    label: string;
    description?: string;
    fields: ISchema;
    /**
     * The opt-outs an entity can declare, all phrased as "disable": absent and `false` mean the
     * ordinary behaviour, so what is stored, what the code does and what a checkbox shows can
     * never drift apart.
     */
    /** No `tenant` reference field in this entity's content schema — its records belong to the
     *  installation, not to a tenant. */
    disableTenantScope?: boolean;
    /** Changes are recorded as light history only, without storing the full values. */
    disableVersionSnapshot?: boolean;
    /** Changes are not recorded at all — for content that IS the record of something that
     *  happened (a job, a log), where a version per write is a copy nobody reads. */
    disableVersion?: boolean;
    /**
     * Autosave squashing window in minutes (the unit the AssetType versioning policy uses):
     * consecutive updates by the SAME user within the window replace the previous version instead
     * of appending, so one editing session yields one version. Absent falls back to the system-wide
     * default (`app.versions.squashWindowMinutes`, 10); `0` never squashes this entity's changes.
     */
    versionSquashWindowMinutes?: number;
    /** Canonical view for a single document of this entity, used by menu-less
     *  deep-links (e.g. opening a notification's source content). Prefer
     *  `defaultMenu` (full navigation context); fall back to `defaultDisplay`
     *  (rendered in a synthetic tab). If neither is set, the first Display
     *  registered for the entity is used. Stored as a hid. */
    defaultMenu?: string;
    defaultDisplay?: string;
    /** How a document of this entity is labelled wherever it appears as a
     *  reference. A herp-expressions template over the referenced document, e.g.
     *  `{{context(referencedContent:./number)}} — {{context(referencedContent:./name)}}`.
     *  The api resolves it into the `_label` of every record of this entity, which
     *  every reference widget shows when it has no label override (`template`) of
     *  its own; unset keeps the generic title/label/name heuristic. */
    defaultReferenceLabel?: string;
    /** Search indexing for this entity's content. `enabled` opts the whole type
     *  in; absent = not indexed. See {@link ISchemaSearchConfig}. */
    search?: ISchemaSearchConfig;
}
