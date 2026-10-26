import type { IEntity } from "herp-types";
import useConfiguration from "../../utils/useConfiguration";
import { t } from "../translation/Translation";
import { fallbackTypeLabel, splitTypeKey } from "./typeChips";
import { QUIET_FORBIDDEN } from "../../utils/quietStatuses";

/**
 * @file `useTypeLabel`: the human label of a content type key in the command palette.
 */

/**
 * Human label of a content type key (`bundle__entity`): the entity's own
 * label, translated, as soon as it is loaded — the capitalized entity name
 * until then (and for keys that are no content type, or an entity the user
 * holds no content right on: a quiet 403).
 */
export default function useTypeLabel(type: string): string {
    const parts = splitTypeKey(type);
    const { data: entity } = useConfiguration<IEntity>(
        parts ? `/entities/${parts.bundle}/${parts.entity}` : undefined,
        { staleTime: 1000 * 60 * 5, ...QUIET_FORBIDDEN },
    );
    return entity?.label ? t(entity.label) : t(fallbackTypeLabel(type));
}
