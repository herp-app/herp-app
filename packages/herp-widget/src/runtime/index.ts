/**
 * @file The runtime pieces that are real code rather than host-provided: the app API client and the
 * app query hook. The host re-exports them under `herp-widget`; `herp-app/ui` uses them for pages
 * embedded in an iframe.
 */
export { appFetch, createAppApi } from "./appClient.js";
export { useAppApi, useAppQuery } from "./useAppQuery.js";
export type { AppQueryOptions } from "./useAppQuery.js";
