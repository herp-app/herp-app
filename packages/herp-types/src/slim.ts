export * from "./hid/index.js";
export { TENANT_HEADER } from "./utils/appCaller.js";
export * from "./utils/workflowTask.js";
export * from "./utils/workflowTaskCapture.js";

/**
 * @file `herp-types/slim`: a narrow entry with no runtime dependencies, for code that must not pull
 * in the `./utils` barrel (herp-expressions, date-fns), such as the phone shell. It holds the hid
 * helpers, the tenant header and the workflow task readers. `slim.test.ts` guards its module graph.
 */
