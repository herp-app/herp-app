import type { IField } from "herp-types";

/**
 * @file The owner field of the api key form. It is the audit field `createdBy`, locked in every form;
 * only on a new api key, and only for a viewer who may issue keys for other users (an
 * administrator, as `GET /api/users/api-keys/issue-info` says), is it unlocked, so the
 * administrator picks the user the key is issued for. The content api judges the create again.
 */

/** Where the key form stands: a new key or a saved one, and what the server allows the viewer. */
export interface IApiKeyOwnerState {
    isNew: boolean;
    issueForOthers: boolean;
}

/** The owner field as the api key form shows it: unlocked for an administrator's new key, else as it is. */
export function ownerFieldFor<F extends IField>(field: F, state: IApiKeyOwnerState): F {
    if (!state.isNew || !state.issueForOthers) return field;
    return { ...field, options: { ...(field.options ?? {}), disabled: false } };
}
