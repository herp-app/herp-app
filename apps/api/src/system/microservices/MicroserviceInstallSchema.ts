import Joi from "joi";

// @todo remove joi and create an own Schema for it instead
export const MicroserviceInstallSchema = Joi.object().keys({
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
            filters: Joi.string().optional(),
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