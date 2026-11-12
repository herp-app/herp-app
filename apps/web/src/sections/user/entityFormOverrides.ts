import type { ComponentType } from "react";
import type { IFieldsInputWidgetProps } from "herp-types";
import type { IFormOverrides } from "../../components/forms/FormInterfaces";
import FieldPermissionMatrix from "../../components/fields/inputWidgets/permission/FieldPermissionMatrix";
import ApiKeyOwnerField from "./apiKeyOwner/ApiKeyOwnerField";

/**
 * @file Form overrides of the generic content form per entity: the role's permission matrix and the
 * owner field of the api key form.
 */

/** The system role entity (RoleSystemConfigurations). */
const ROLE_ENTITY_HID = "Entity.60225c9b8f3aa8490fd94884";
/** The system api key entity (UserApiKeysSystemConfigurations). */
const API_KEY_ENTITY_HID = "Entity.660d1a3ee2fea024cf17f468";

/**
 * Form overrides the generic content form applies per entity: system entities
 * whose fields deserve a dedicated widget the configuration cannot express
 * (the role's permission matrix reads the server's permission catalogue; an api key's owner can be
 * picked by an administrator on a new key, while the owner stays locked in every other form).
 */
const ENTITY_FORM_OVERRIDES: Record<string, IFormOverrides> = {
    [ROLE_ENTITY_HID]: {
        // Cast: the matrix is typed for the permission list, narrower than the
        // override registry's IFieldsInputWidgetProps<any>.
        componentByPath: [[/^permissions$/, FieldPermissionMatrix as unknown as ComponentType<any>]],
    },
    [API_KEY_ENTITY_HID]: {
        componentByPath: [[/^createdBy$/, ApiKeyOwnerField as unknown as ComponentType<IFieldsInputWidgetProps<unknown>>]],
    },
};

export function getEntityFormOverrides(entityHid: string | undefined): IFormOverrides | undefined {
    return entityHid ? ENTITY_FORM_OVERRIDES[entityHid] : undefined;
}
