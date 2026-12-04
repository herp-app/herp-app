/**
 * @file Entry of herp-mcp, the plumbing shared by the herp apps that serve MCP: the stateless HTTP
 * handling with the check for a caller that is already gone, the key header caller and its route,
 * and the tool results.
 */

export { handleMcpRequest, isCallerGone, jsonRpcError, rejectStatefulMethods } from "./statelessHttp.js";
export {
    API_KEY_HEADER,
    API_SECRET_HEADER,
    MISSING_KEY_HEADERS,
    CallerRefused,
    callerConnector,
    registerKeyHeaderRoute,
    type IApiTarget,
} from "./callerConnector.js";
export { errorResult, textResult, type ToolResult } from "./toolResults.js";
