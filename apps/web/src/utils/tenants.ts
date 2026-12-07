/**
 * @file Shared things about the tenant list. The tenant switcher, the display zone publisher and
 * the login prefetch use the same path, so they share one react-query entry.
 */

/** The path of the tenant list, also its query key. */
export const TENANT_LIST_PATH = "/content/system/tenants";
