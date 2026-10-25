/**
 * @file The headers the core sets when it calls or proxies to an app: the user it authenticated
 * (`x-herp-caller`) and the tenant the request acts in (`x-tenant`), with their readers.
 */

/**
 * The header the core's app proxy sets on a request it forwards to an app: the hid of the user
 * the core authenticated for it. An app that writes on the user's behalf (a calculation result
 * the user asked for, say) names that user as the author instead of itself. The proxy strips
 * whatever a client sent under this name, so an app may trust it.
 */
export const APP_CALLER_HEADER = "x-herp-caller";

/** The user hid the core forwarded with a request, or nothing when no user was authenticated. */
export function callerOf(headers: Record<string, string | Array<string> | undefined>): string | undefined {
    const value = headers[APP_CALLER_HEADER];
    const single = Array.isArray(value) ? value[0] : value;
    return typeof single === "string" && single !== "" ? single : undefined;
}

/** Header naming the tenant a request reads or writes in; absent = the installation's default. */
export const TENANT_HEADER = "x-tenant";

/** The tenant a request names (the core sends the job's tenant to an app node), or nothing. */
export function tenantOf(headers: Record<string, string | Array<string> | undefined>): string | undefined {
    const value = headers[TENANT_HEADER];
    const single = Array.isArray(value) ? value[0] : value;
    return typeof single === "string" && single.trim() !== "" ? single.trim() : undefined;
}
