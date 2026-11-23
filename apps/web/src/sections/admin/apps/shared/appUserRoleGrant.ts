import type { ISchema, IValues } from "herp-types";
import { localFieldHid } from "../../../../utils/localFieldHid";
import { APP_FORM_BUNDLE } from "./appFormBundle";

/**
 * @file Pure helpers for the one choice an install has about the default user role: whether every
 * user gets the permissions the app asks for it (`userRolePermissions` of its manifest). The
 * install wizard shows it as a checkbox in the review step, checked by default.
 */

/** The key of the checkbox in the form. */
const GRANT_FIELD = "grant";

/** The form schema: one boolean, shown as a checkbox. The label and description arrive translated. */
export function userRoleGrantSchema(label: string, description: string): ISchema {
    return {
        [GRANT_FIELD]: {
            _hid: localFieldHid("boolean", "appUserRoleGrant"),
            type: "field",
            fieldType: "boolean",
            bundle: APP_FORM_BUNDLE,
            name: GRANT_FIELD,
            label,
            description,
            // Unchecked is an answer too. The checkbox never has to be filled in.
            optional: true,
        } as unknown as ISchema[string],
    };
}

/** The start values of the form: the grant is on unless the operator unchecked it before. */
export function userRoleGrantValues(grant: boolean): IValues {
    return { _hid: "", [GRANT_FIELD]: grant } as unknown as IValues;
}

/** The form answer: whether the default user role gets the permissions. */
export function userRoleGrantFromForm(submitted: Record<string, unknown>): boolean {
    return submitted[GRANT_FIELD] === true;
}
