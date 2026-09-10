import type { IEntity } from "herp-types";
import useConfiguration from "../../utils/useConfiguration";
import { t } from "../translation/Translation";
import { fallbackTypeLabel, splitTypeKey } from "./typeChips";

/**
 * Human label of a content type key (`bundle__entity`): the entity's own
 * label, translated, as soon as it is loaded — the capitalized entity name
 * until then (and for keys that are no content type).
 */
export default function useTypeLabel(type: string): string {
    const parts = splitTypeKey(type);
    const { data: entity } = useConfiguration<IEntity>(
        parts ? `/entities/${parts.bundle}/${parts.entity}` : undefined,
        { staleTime: 1000 * 60 * 5 },
    );
    return entity?.label ? t(entity.label) : t(fallbackTypeLabel(type));
}
