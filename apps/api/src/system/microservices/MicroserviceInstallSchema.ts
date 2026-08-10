import Joi from "joi";

// @todo remove joi and create an own Schema for it instead
export const MicroserviceInstallSchema = Joi.object().keys({
    /**
     * What the service says it is — the same manifest whichever way the core obtained it.
     *
     * A managed service is read out of its image before it runs, and there the manifest is the only
     * thing that can name it; a service answering on an endpoint sends the same file along, so the
     * core never has to know which of the two it is talking to. Optional because a service built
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
     * The service's icon — identity, not installation: it is stripped alongside the manifest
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
    permissions: Joi.array().items(
        Joi.object().keys({
            label: Joi.string().required(),
            type: Joi.string().valid('allow', 'disallow').required(),
            schema: Joi.string().required(),
            actions: Joi.array().items(Joi.string()).min(1).required(),
            fields: Joi.array().items(Joi.string()).optional(),
            // Singular, matching IPermission.filter — the SDK deliberately forwards that field, and
            // the plural key this schema once carried rejected every row-scoped permission shipped.
            filter: Joi.string().optional(),
        }),
    ),
    migrations: Joi.array().items(
        Joi.object().keys({
            bundle: Joi.string().required(),
            // The version this migration belongs to — it is what places the migration in the
            // update path. Joi rejects unknown keys, so leaving it out here would refuse every
            // service that ships versioned migrations at all.
            version: Joi.string().required(),
            label: Joi.string().required(),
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
    // service must never fail to install over the prose it wrote.
    releases: Joi.array().items(
        Joi.object().keys({
            version: Joi.string().required(),
            notes: Joi.string().allow('').required(),
        }),
    ).optional(),
});