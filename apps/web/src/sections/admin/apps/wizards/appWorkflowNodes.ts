import type { IApp, IAppNodeEndpoint } from "herp-types";

/**
 * @file The workflow nodes an app offers.
 */

/** The nodes among the endpoints the app registered. They are not part of the review data. */
export const workflowNodesOf = (app: IApp): Array<IAppNodeEndpoint> =>
    (app.endpoints ?? [])
        .map((endpoint) => endpoint.node)
        .filter((node): node is IAppNodeEndpoint => node !== undefined);
