import type { IEntity, IValues } from "herp-types";
import { useMemo } from "react";
import { useFormField } from "../../../forms/formContext/FormContext";
import useConfiguration from "../../../../utils/useConfiguration";
import { getHid, isHidOrTempId } from "../../../../utils/helper";
import { entityPathOf, fieldOptionsOf } from "./fieldSelectorPath";
import type { IFieldOption } from "./fieldSelectorPath";

/**
 * @file The fields the field selector widgets offer: the entity named by a reference field of the
 * same form (see entityPathOf), loaded, and its top-level fields, narrowed to `fieldTypes` when the
 * widget names some. `hasEntity` is false while no entity is chosen, so a widget stays locked until
 * then.
 */
export default function useEntityFieldOptions(
    entityField: string,
    fieldPath: ReadonlyArray<string | number>,
    fieldTypes?: ReadonlyArray<string>,
): { options: IFieldOption[]; hasEntity: boolean } {
    const entityState = useFormField(entityPathOf(entityField, fieldPath.map(String)));
    const entityHid = getHid(entityState?.value as IValues | string | undefined);
    const hasEntity = isHidOrTempId(entityHid);
    const { data: entity } = useConfiguration<IEntity>(hasEntity ? `/entities/${entityHid}` : undefined);
    // A widget configuration may hand over a new list on every render, so the memo goes by its content.
    const typesKey = Array.isArray(fieldTypes) ? fieldTypes.join(",") : "";
    const options = useMemo(() => fieldOptionsOf(entity, typesKey === "" ? undefined : typesKey.split(",")), [entity, typesKey]);
    return { options, hasEntity };
}
