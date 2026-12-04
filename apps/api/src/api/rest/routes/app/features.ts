import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import _ from 'lodash';
import AppResolver from '../../../../resolvers/AppResolver.js';
import { authorizedSecurity, idParamsSchema, withAppError } from './shared.js';

/**
 * @file App routes of the choice of features, and the schema parts the install and update routes
 * share for it. A choice is a list of Feature hids to switch on. It cannot switch a feature off:
 * taking a feature out again is manual work.
 * - GET /api/apps/:id/features/review?features=…: what switching on these features of an installed
 *   app would apply. It writes nothing and re-arms no consent.
 * - POST /api/apps/:id/features { features }: switches them on, under the consent on record, with
 *   no migration. Behind the install permission, switching on a feature needs no permission of its
 *   own.
 * A review takes the choice as the query `features`, repeated for each feature. An empty value
 * (`?features=`) is the explicit choice of no feature, and a missing one is no choice. A client
 * sends the list as repeated plain keys (for axios: `paramsSerializer: { indexes: null }`), never
 * as `features[]`, and sends `features=` for no feature.
 * A body or a query that carries a choice is checked before the schema (refuseLooseBody,
 * refuseLooseQuery): Fastify's validator drops an unknown key and turns a single value into a list,
 * and a choice must not change silently. A choice has at most MAX_CHOSEN_FEATURES entries of at
 * most MAX_FEATURE_HID_LENGTH characters, so a wrong list cannot grow the refusal without bound.
 */

/** The most features one choice may name. A bundle has a handful. */
const MAX_CHOSEN_FEATURES = 256;

/** The longest entry of a choice. A Feature hid has 32 characters. */
const MAX_FEATURE_HID_LENGTH = 64;

/** Schema of a choice of features in a body: Feature hids, each once. */
export const featuresSchema = {
    type: 'array',
    items: { type: 'string', minLength: 1, maxLength: MAX_FEATURE_HID_LENGTH },
    uniqueItems: true,
    maxItems: MAX_CHOSEN_FEATURES,
};

/** Schema of the query of a review that takes a choice of features. */
export const featuresQuerySchema = {
    type: 'object',
    properties: {
        features: { type: 'array', items: { type: 'string', maxLength: MAX_FEATURE_HID_LENGTH }, maxItems: MAX_CHOSEN_FEATURES },
    },
    additionalProperties: false,
};

/** The query of a review that takes a choice of features. */
export interface IFeaturesQuery {
    features?: Array<string>;
}

/** The choice of a review query: undefined without the key, the named features otherwise. */
export function chosenFeaturesOf(query: IFeaturesQuery | undefined): Array<string> | undefined {
    const features = query?.features;
    return features === undefined ? undefined : features.filter((feature) => feature !== '');
}

/** Why a body is no exact choice, or undefined when it is one. The schema checks the rest. */
function loosenessOf(body: unknown, allowed: ReadonlyArray<string>): string | undefined {
    if (!_.isPlainObject(body)) {
        return undefined;
    }
    const values = body as Record<string, unknown>;
    const unknown = Object.keys(values).filter((key) => !allowed.includes(key));
    if (unknown.length > 0) {
        return `This route takes no ${unknown.map((key) => `"${key}"`).join(', ')} in its body.`;
    }
    const features = values.features;
    if (features !== undefined && !(Array.isArray(features) && features.every((feature) => typeof feature === 'string'))) {
        return '"features" must be a list of Feature hids.';
    }
    return undefined;
}

/**
 * A preValidation hook that answers 400 for a body with a key outside `allowed`, or with a
 * `features` that is not a list of strings, before the schema would loosen it.
 */
export function refuseLooseBody(allowed: ReadonlyArray<string>) {
    return async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | void> => {
        const problem = loosenessOf(request.body, allowed);
        if (problem !== undefined) {
            // Returning the reply ends the request here: the schema and the handler never run.
            return reply.status(400).send({ message: problem, readableOnUi: false });
        }
    };
}

/** Why a review query is no exact choice, or undefined when it is one. The schema checks the rest. */
function queryLoosenessOf(query: unknown): string | undefined {
    // The query parser builds its object without Object.prototype, so it is no plain object to lodash.
    if (typeof query !== 'object' || query === null) {
        return undefined;
    }
    const values = query as Record<string, unknown>;
    const unknown = Object.keys(values).filter((key) => key !== 'features');
    if (unknown.length > 0) {
        return `This review takes no ${unknown.map((key) => `"${key}"`).join(', ')} in its query, only "features", repeated for each feature.`;
    }
    // One value comes as a string, a repeated key as a list.
    const features: Array<unknown> = Array.isArray(values.features) ? values.features : [values.features];
    const named = features.filter((feature) => feature !== undefined && feature !== '');
    const twice = _.uniq(named.filter((feature, index) => named.indexOf(feature) !== index));
    if (twice.length > 0) {
        return `The query names ${twice.map((feature) => `"${String(feature)}"`).join(', ')} more than once.`;
    }
    return undefined;
}

/**
 * A preValidation hook of a review that answers 400 for a query with a key other than `features`,
 * or with a feature named twice, before the schema would drop or keep it silently.
 */
export function refuseLooseQuery() {
    return async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | void> => {
        const problem = queryLoosenessOf(request.query);
        if (problem !== undefined) {
            // Returning the reply ends the request here: the schema and the handler never run.
            return reply.status(400).send({ message: problem, readableOnUi: false });
        }
    };
}

export function routeAppFeatures(fastify: FastifyInstance) {
    fastify.route<{ Params: { id: string }; Querystring: IFeaturesQuery }>({
        method: 'GET',
        url: '/api/apps/:id/features/review',
        schema: {
            description: 'What switching on features of an installed app would apply: every feature of the package with its state, and the changes of the run. Writes nothing and re-arms no consent. Refused when a newer version waits.',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: idParamsSchema,
            querystring: featuresQuerySchema,
        },
        preValidation: refuseLooseQuery(),
        handler: async function (request, reply) {
            await withAppError(reply, async () => {
                const review = await AppResolver.getInstance().getFeatureInfos(request.params.id, request.User, chosenFeaturesOf(request.query));
                reply.status(200).send(review);
            });
        },
    });

    fastify.route<{ Params: { id: string }; Body: { features: Array<string> } }>({
        method: 'POST',
        url: '/api/apps/:id/features',
        schema: {
            description: 'Switch on features of an installed app: { features: [<Feature hid>, …] }. Runs under the consent on record, without a new version and without migrations. Refused when a newer version waits, or when no chosen feature is off. It may switch on features of other installed apps that the chosen units require: the review lists them under alsoActivates.',
            tags: ['apps'],
            response: 200,
            security: authorizedSecurity,
            params: idParamsSchema,
            body: {
                type: 'object',
                required: ['features'],
                properties: {
                    features: { ...featuresSchema, minItems: 1 },
                },
                additionalProperties: false,
            },
        },
        preValidation: refuseLooseBody(['features']),
        handler: async function (request, reply) {
            await withAppError(reply, async () => {
                const result = await AppResolver.getInstance().activateFeatures(request.params.id, request.User, request.body.features);
                reply.status(200).send(result);
            });
        },
    });
}
