import Joi from "joi";
import { FEATURE_HID_PREFIX, hidPattern } from "herp-types";
import { isCloudAppPrefix } from "herp-types/cloud";

/**
 * @file The gate an app's installation answer passes, from its endpoint or read out of its image:
 * manifest, icon and note images (identity and illustration) next to what the consent covers —
 * configuration, permissions, what the default user role gets, migrations (each may name the
 * Feature hid it belongs to), release notes, the sidecars and volumes, and the ask to act as the user.
 */

/** One permission entry, of the app's own role or of what it gives the default user role. */
const PERMISSION = Joi.object().keys({
    label: Joi.string().required(),
    type: Joi.string().valid('allow', 'disallow').required(),
    schema: Joi.string().required(),
    actions: Joi.array().items(Joi.string()).min(1).required(),
    fields: Joi.array().items(Joi.string()).optional(),
    // Singular, matching IPermission.filter — the SDK deliberately forwards that field, and
    // the plural key this schema once carried rejected every row-scoped permission shipped.
    filter: Joi.string().optional(),
});

// @todo remove joi and create an own Schema for it instead
export const AppInstallSchema = Joi.object().keys({
    /**
     * What the app says it is — the same manifest whichever way the core obtained it.
     *
     * A managed app is read out of its image before it runs, and there the manifest is the only
     * thing that can name it; an app answering on an endpoint sends the same file along, so the
     * core never has to know which of the two it is talking to. Optional because an app built
     * before the manifest existed still installs — it is only identified by its registration then.
     */
    manifest: Joi.object().keys({
        name: Joi.string().required(),
        label: Joi.string().required(),
        description: Joi.string().allow('').optional(),
        hid: Joi.string().required(),
        bundle: Joi.string().required(),
        version: Joi.string().required(),
    }).unknown().optional(),
    /**
     * The app's icon — identity, not installation: it is stripped alongside the manifest
     * before the consent checksum, and its content is re-validated (type, size, no svg script)
     * by the shared gate.
     */
    icon: Joi.object().keys({
        filename: Joi.string().required(),
        mimeType: Joi.string().required(),
        content: Joi.string().required(),
    }).optional(),
    /**
     * Images the release notes reference — illustration, not installation: stripped alongside the
     * icon before the consent checksum, each one re-validated by the shared gate.
     */
    releaseImages: Joi.array().items(
        Joi.object().keys({
            path: Joi.string().required(),
            mimeType: Joi.string().required(),
            content: Joi.string().required(),
        }),
    ).optional(),
    configurations: Joi.array().items(
        Joi.object().keys({
            type: Joi.string().required(),
            // Every config carries a hid, but not every type has a name — a translation is
            // identified by bundle and language.
            _hid: Joi.string().required(),
            name: Joi.string().optional(),
        }).unknown()
    ).optional(),
    permissions: Joi.array().items(PERMISSION),
    // What every user gets on the app's content: the first install adds these to the default user
    // role. The same shape as a permission; whose content they may open is checked by the install
    // (install/userRolePermissions).
    userRolePermissions: Joi.array().items(PERMISSION).optional(),
    migrations: Joi.array().items(
        Joi.object().keys({
            bundle: Joi.string().required(),
            // The version this migration belongs to — it is what places the migration in the
            // update path. Joi rejects unknown keys, so leaving it out here would refuse every
            // app that ships versioned migrations at all.
            version: Joi.string().required(),
            label: Joi.string().required(),
            // The feature this migration belongs to, as a Feature hid. Left out, it belongs to the
            // core of its bundle. validateAppMigrations checks that the package delivers it.
            feature: Joi.string().pattern(hidPattern(FEATURE_HID_PREFIX)).optional(),
            operations: Joi.array().items(
                Joi.object().keys({
                    action: Joi.string().required(),
                    params: Joi.object().unknown().required(),
                }),
            ).min(1).required(),
        }),
    ).optional(),
    // Release notes as shipped: raw markdown per version. Deliberately unvalidated beyond being
    // two strings — the core parses the content and degrades on anything it cannot read, so a
    // app must never fail to install over the prose it wrote.
    releases: Joi.array().items(
        Joi.object().keys({
            version: Joi.string().required(),
            notes: Joi.string().allow('').required(),
        }),
    ).optional(),
    // The manifest's ask to act as the user it works for. Strict: a boolean only — a string
    // "true" is refused rather than coerced, the same rule the manifest itself is read under.
    actAsUser: Joi.boolean().strict().optional(),
    // The manifest's ask for a public api through herp Cloud, under a prefix herp Cloud can route
    // and that is not reserved for herp (isCloudAppPrefix).
    publicApi: Joi.object({
        prefix: Joi.string().required().custom((value: string, helpers) => (isCloudAppPrefix(value) ? value : helpers.error('any.invalid'))),
    }).optional(),
    // The manifest's sidecars and volumes. Only the outer shape here: the strict rules (no
    // privileges, only named volumes, a pinned image) are checked by assertSidecarBlock of
    // herp-types, the same code that reads a manifest.
    sidecars: Joi.array().items(Joi.object().unknown()).optional(),
    volumes: Joi.array().items(Joi.object().unknown()).optional(),
});