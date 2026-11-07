import type { IEntity } from 'herp-types';
import { parseContentType } from 'herp-types';
import useConfiguration from '../../../../utils/useConfiguration';
import { QUIET_FORBIDDEN } from '../../../../utils/quietStatuses';
import { useT } from '../../../translation/Translation';
import { fallbackReferenceTypeLabel } from './referenceMultipleTargets';

/**
 * @file The human label of a reference target type, for the referenceMultiple widgets: a content
 * type shows its entity's label, a config type (`Entity`, `View`, …) its name. As a hook
 * (`useReferenceTypeLabel`) and as a component for places that render one label per type (group
 * headers, type lists).
 */

/**
 * Label of `type` (`Content__<bundle>__<entity>` or a config type), translated. A content type
 * reads its entity (cached, the same read the reference label template uses); until it is loaded,
 * and for an entity the user holds no content right on (a quiet 403), the capitalized entity name
 * stands in. Empty for no type.
 */
export function useReferenceTypeLabel(type: string | undefined): string {
    const t = useT();
    const ref = type ? parseContentType(type) : undefined;
    const { data: entity } = useConfiguration<IEntity>(
        ref ? `/entities/${ref.bundle}/${ref.entity}` : undefined,
        { staleTime: 1000 * 60 * 5, ...QUIET_FORBIDDEN },
    );
    if (!type) return '';
    return entity?.label ? t(entity.label) : t(fallbackReferenceTypeLabel(type));
}

/** Renders the label of one reference target type (see `useReferenceTypeLabel`). */
export default function ReferenceTypeLabel({ type }: { type: string }) {
    const label = useReferenceTypeLabel(type);
    return <>{label}</>;
}
