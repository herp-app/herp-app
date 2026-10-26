import type { IEntity, IValues } from 'herp-types';
import { parseContentType } from 'herp-types';
import type { ContextData } from 'herp-context';
import { hasExpressions } from 'herp-expressions';
import { get } from 'lodash';
import { getLabel, getLabelKey } from './helper';
import { resolveTemplate } from './referenceTemplate';
import useConfiguration from './useConfiguration';
import { QUIET_FORBIDDEN } from './quietStatuses';

/**
 * @file Labels of referenced documents: the entity's default reference label, the effective label
 * template and the resolution order (widget template, label fields, entity default, heuristic).
 */

/**
 * How a referenced document is labelled.
 *
 * The label used to be decided per widget instance (`template` / `labelField`)
 * with a generic title/label/name guess underneath, so a type with a meaningful
 * composite label had to be configured again at every place it is referenced.
 * The referenced entity's `defaultReferenceLabel` sits between the two: set it
 * once, and every reference to that type follows it.
 */

/** The label template configured on the referenced entity. Only content
 *  references resolve to an entity — config references (Menu, Display, …) carry
 *  their own `label` and yield undefined. Callers pass no type while there is
 *  nothing to label (an empty field), so no entity is read for it; a user without
 *  any content right on the entity gets a quiet 403 and the generic label. */
export function useEntityReferenceLabel(referenceType?: string): string | undefined {
    const ref = parseContentType(referenceType ?? '');
    const { data: entity } = useConfiguration<IEntity>(
        ref?.bundle && ref.entity ? `/entities/${ref.bundle}/${ref.entity}` : undefined,
        { staleTime: 1000 * 60 * 5, ...QUIET_FORBIDDEN },
    );
    return entity?.defaultReferenceLabel;
}

/**
 * The template that will actually decide the label — the widget's own wins, the
 * entity default fills in. Callers need it before the fetch, to derive the
 * reference chains the template walks (`derivePopulatePaths`). Plain text is
 * ignored on purpose: it would label every document the same.
 */
export function effectiveLabelTemplate(widgetTemplate?: string, entityTemplate?: string): string | undefined {
    if (widgetTemplate && hasExpressions(widgetTemplate)) return widgetTemplate;
    if (entityTemplate && hasExpressions(entityTemplate)) return entityTemplate;
    return undefined;
}

/** Value of the first configured label field the document actually carries, ''
 *  when none matches. `getLabel` would fall through to its own heuristic here,
 *  which would skip the entity default. */
function byLabelFields(content: IValues, labelField?: string): string {
    if (!labelField) return '';
    return labelField.split(',')
        .map((part) => getLabelKey(content, part.trim()))
        .filter((key): key is string => !!key)
        .map((key) => String(get(content, key)))
        .join(', ');
}

/**
 * Resolve the label of a referenced document. Order, most specific first:
 * widget `template` → widget `labelField` → entity `defaultReferenceLabel` →
 * the generic title/label/name heuristic.
 */
export function resolveReferenceLabel(options: {
    content?: IValues;
    widgetTemplate?: string;
    labelField?: string;
    entityTemplate?: string;
    contextData?: ContextData;
}): string {
    const { content, widgetTemplate, labelField, entityTemplate, contextData } = options;
    if (!content) return '';
    if (widgetTemplate && hasExpressions(widgetTemplate)) return resolveTemplate(widgetTemplate, content, contextData);
    const fromLabelField = byLabelFields(content, labelField);
    if (fromLabelField) return fromLabelField;
    if (entityTemplate && hasExpressions(entityTemplate)) return resolveTemplate(entityTemplate, content, contextData);
    return getLabel(content);
}
