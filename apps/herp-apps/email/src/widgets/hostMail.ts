import type { IDataContextState } from "herp-types";

/**
 * @file The mail a widget's field belongs to, and its tenant, read from the display's data
 * context — shared by the widgets that ask the app about their mail (attachments, html body).
 */

/** A mail's hid and tenant, as far as the data context names them. */
export interface IHostMail {
    hid?: string;
    tenant?: string;
}

const MAIL_PREFIX = "Content__email__mail.";

/** The mail this field belongs to, and its tenant, from the display's data context. */
export function hostMail(state: IDataContextState | undefined): IHostMail {
    for (const key of ["contentValues", "contentId"]) {
        const values = state?.data?.[key]?.values as Record<string, unknown> | undefined;
        const hid = typeof values?._hid === "string" && values._hid.startsWith(MAIL_PREFIX) ? values._hid
            : typeof values?.contentId === "string" ? values.contentId : undefined;
        if (!hid) continue;
        const tenant = values?.tenant;
        const tenantHid = typeof tenant === "string" ? tenant
            : tenant && typeof tenant === "object" && typeof (tenant as { _hid?: unknown })._hid === "string" ? (tenant as { _hid: string })._hid : undefined;
        return { hid, tenant: tenantHid };
    }
    return {};
}
