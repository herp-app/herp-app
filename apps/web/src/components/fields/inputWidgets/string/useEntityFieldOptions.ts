import type { IEntity, IValues } from "herp-types";
import { useMemo } from "react";
import { useFormField } from "../../../forms/formContext/FormContext";
import useConfiguration from "../../../../utils/useConfiguration";
import { getHid, isHidOrTempId } from "../../../../utils/helper";
import { entityPathOf, fieldOptionsOf } from "./fieldSelectorPath";
import type { IFieldOption } from "./fieldSelectorPath";

/**
 * @file The fields the field selector widgets offer: the entity named by a reference field of the
 * same form (see entityPathOf), loaded, and its top-level fields. `hasEntity` is false while no
 * entity is chosen, so a widget stays locked until then.
 */
export default function useEntityFieldOptions(entityField: string, fieldPath: ReadonlyArray<string | number>): { options: IFieldOption[]; hasEntity: boolean } {
    const entityState = useFormField(entityPathOf(entityField, fieldPath.map(String)));
    const entityHid = getHid(entityState?.value as IValues | string | undefined);
    const hasEntity = isHidOrTempId(entityHid);
    const { data: entity } = useConfiguration<IEntity>(hasEntity ? `/entities/${entityHid}` : undefined);
    const options = useMemo(() => fieldOptionsOf(entity), [entity]);
    return { options, hasEntity };
}
