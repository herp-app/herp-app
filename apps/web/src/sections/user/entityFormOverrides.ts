import type { ComponentType } from "react";
import type { IFormOverrides } from "../../components/forms/FormInterfaces";
import FieldPermissionMatrix from "../../components/fields/inputWidgets/permission/FieldPermissionMatrix";

/** The system role entity (RoleSystemConfigurations). */
const ROLE_ENTITY_HID = "Entity.60225c9b8f3aa8490fd94884";

/**
 * Form overrides the generic content form applies per entity: system entities
 * whose fields deserve a dedicated widget the configuration cannot express
 * (the role's permission matrix reads the server's permission catalogue).
 */
const ENTITY_FORM_OVERRIDES: Record<string, IFormOverrides> = {
    [ROLE_ENTITY_HID]: {
        // Cast: the matrix is typed for the permission list, narrower than the
        // override registry's IFieldsInputWidgetProps<any>.
        componentByPath: [[/^permissions$/, FieldPermissionMatrix as unknown as ComponentType<any>]],
    },
};

export function getEntityFormOverrides(entityHid: string | undefined): IFormOverrides | undefined {
    return entityHid ? ENTITY_FORM_OVERRIDES[entityHid] : undefined;
}
