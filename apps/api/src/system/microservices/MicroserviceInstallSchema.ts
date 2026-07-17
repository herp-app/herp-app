import Joi from "joi";

// @todo remove joi and create an own Schema for it instead
export const MicroserviceInstallSchema = Joi.object().keys({
    configurations: Joi.array().items(
        Joi.object().keys({
            type: Joi.string().required(),
            name: Joi.string().required(),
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
            label: Joi.string().required(),
            operations: Joi.array().items(
                Joi.object().keys({
                    action: Joi.string().required(),
                    params: Joi.object().unknown().required(),
                }),
            ).min(1).required(),
        }),
    ).optional(),
});