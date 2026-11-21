import type { ISchema, IValues } from "herp-types";
import { localFieldHid } from "../../../../utils/localFieldHid";
import { APP_FORM_BUNDLE } from "./appFormBundle";

/**
 * @file Pure helpers for the one choice an install has about the default user role: whether every
 * user gets the permissions the app asks for it (`userRolePermissions` of its manifest). The
 * install wizard shows it as a switch in the review step, on by default.
 */

/** The key of the switch in the form. */
const GRANT_FIELD = "grant";

/** The form schema: one switch. The label and description arrive translated. */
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
            // Off is an answer too. The switch never has to be filled in.
            optional: true,
        } as unknown as ISchema[string],
    };
}

/** The start values of the form: the grant is on unless the operator switched it off before. */
export function userRoleGrantValues(grant: boolean): IValues {
    return { _hid: "", [GRANT_FIELD]: grant } as unknown as IValues;
}

/** The form answer: whether the default user role gets the permissions. */
export function userRoleGrantFromForm(submitted: Record<string, unknown>): boolean {
    return submitted[GRANT_FIELD] === true;
}
