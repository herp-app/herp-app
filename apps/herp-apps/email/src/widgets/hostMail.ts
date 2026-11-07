import type { IDataContextState } from "herp-types";
import { contentTypeOf, getHid, isHidOfType } from "herp-types";

/**
 * @file The mail a widget's field belongs to, and its tenant, read from the display's data
 * context — shared by the widgets that ask the app about their mail (attachments, html body).
 */

/** A mail's hid and tenant, as far as the data context names them. */
export interface IHostMail {
    hid?: string;
    tenant?: string;
}

/** The type of a mail hid. */
const MAIL_TYPE = contentTypeOf("email", "mail");

/** The mail this field belongs to, and its tenant, from the display's data context. */
export function hostMail(state: IDataContextState | undefined): IHostMail {
    for (const key of ["contentValues", "contentId"]) {
        const values = state?.data?.[key]?.values as Record<string, unknown> | undefined;
        const hid = isHidOfType(values?._hid, MAIL_TYPE) ? values._hid
            : typeof values?.contentId === "string" ? values.contentId : undefined;
        if (!hid) continue;
        return { hid, tenant: getHid(values?.tenant) || undefined };
    }
    return {};
}
