import type { IEntity, IFieldWidget, IValues } from 'herp-types';
import { parseContentType, typeOfHidOrType } from 'herp-types';
import type { ContextData } from 'herp-context';
import { hasExpressions } from 'herp-expressions';
import { hashQueryKey, useQueries, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { useDataContextHid, useMergedDataContext } from '../app/dataContext/DataContext';
import { getHid, getLabel } from './helper';
import { resolveTemplate, templateContentPaths, usesHostContext } from './referenceTemplate';
import { QUIET_FORBIDDEN, holdsQuietAnswer } from './quietStatuses';

/**
 * @file Labels of referenced records. Order, most specific first: the widget's label override
 * (`labelTemplate`, with pills of the referenced record), then the label the api resolved for the
 * record (`_label`: the entity's default reference label, else its title, label or name), then a
 * guess from the record's values. The entity's default reference label is also read here, because
 * a picker searches the fields its pills name (useReferenceEntities).
 * A widget of a referenceMultiple has one override for records of several types. The override is
 * used only for the types it fits (it names a field of their entity, labelTemplateFits). The other
 * types search and name their records by their own label. A widget labels its records with one
 * hook, useReferenceLabeller.
 */

/** How long a read entity counts as fresh for its reference label. */
const ENTITY_STALE_TIME = 1000 * 60 * 5;

/** The path of the entity of a content type, undefined for a config type (Menu, Display, …). */
function entityPathOf(referenceType?: string): string | undefined {
    const ref = parseContentType(referenceType ?? '');
    return ref?.bundle && ref.entity ? `/entities/${ref.bundle}/${ref.entity}` : undefined;
}

/** What a reference picker or label needs of the entity of a type. */
export interface IReferenceEntityInfo {
    /** The entity's default reference label. */
    template?: string;
    /** The names of the entity's fields. Undefined while the entity is not read, or when the
     *  user may not read it. */
    fieldNames?: string[];
}

/** The names of the fields of an entity: the keys of its schema and the names of its fields. */
function entityFieldNames(entity: IEntity | undefined): string[] | undefined {
    if (!entity?.fields) return undefined;
    const names = new Set<string>();
    for (const [key, field] of Object.entries(entity.fields)) {
        names.add(key);
        if (field && typeof field === 'object' && typeof field.name === 'string') names.add(field.name);
    }
    return [...names];
}

/**
 * The entities of some types, keyed by type: their default reference label and their field names.
 * A reference picker reads the entity of its one type, a referenceMultiple the entities of many.
 * Only content types have an entity; config types (Menu, Display, …) and no types read nothing.
 * The entities are read on the cache of useConfiguration. A user without any content right on an
 * entity gets a quiet 403: it is not asked again, also not by the next mount while the cache holds
 * that answer (QUIET_FORBIDDEN).
 */
export function useReferenceEntities(referenceTypes: ReadonlyArray<string>): Record<string, IReferenceEntityInfo> {
    const contextId = useDataContextHid();
    const client = useQueryClient();
    const results = useQueries({
        queries: referenceTypes.map((type) => {
            const path = entityPathOf(type);
            const queryKey = path ? [path] : [];
            // A cached quiet 403 is not asked again on mount (as in useConfiguration).
            const quietAnswer = !!path && holdsQuietAnswer(client.getQueryCache().get(hashQueryKey(queryKey))?.state, QUIET_FORBIDDEN.meta.quietStatuses);
            return {
                queryKey,
                enabled: !!path,
                cacheTime: 1000 * 60 * 60 * 5,
                staleTime: ENTITY_STALE_TIME,
                retry: QUIET_FORBIDDEN.retry,
                ...(quietAnswer ? { retryOnMount: false, refetchOnMount: false } : {}),
                meta: { ...QUIET_FORBIDDEN.meta, headers: { HerpContextId: contextId } },
            };
        }),
    });
    const entities = results.map((result) => result.data as IEntity | undefined);
    const infos = entities.map((entity): IReferenceEntityInfo => ({
        template: entity?.defaultReferenceLabel,
        fieldNames: entityFieldNames(entity),
    }));
    const key = referenceTypes.map((type, index) => `${type}=${infos[index].template ?? ''}=${infos[index].fieldNames?.join(',') ?? '?'}`).join('\n');
    // Same object while nothing of it changes: callers put it into their memo deps.
    return useMemo(() => {
        const out: Record<string, IReferenceEntityInfo> = {};
        referenceTypes.forEach((type, index) => { out[type] = infos[index]; });
        return out;
    }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * Whether a label override fits the records of an entity with `fieldNames`: it reads no field of
 * the record (only the host context), or at least one field it reads is a field of the entity.
 * True while the fields are not known, so the override applies as before.
 */
export function labelTemplateFits(template: string | undefined, fieldNames: string[] | undefined): boolean {
    if (!fieldNames) return true;
    const roots = templateContentPaths(template).map((path) => path.split('.')[0]);
    if (roots.length === 0) return true;
    return roots.some((root) => fieldNames.includes(root));
}

/**
 * The template that will actually decide the label — the widget's own wins, the
 * entity default fills in. A picker needs it to know the fields to search. Plain
 * text is ignored on purpose: it would label every document the same.
 */
export function effectiveLabelTemplate(widgetTemplate?: string, entityTemplate?: string): string | undefined {
    if (widgetTemplate && hasExpressions(widgetTemplate)) return widgetTemplate;
    if (entityTemplate && hasExpressions(entityTemplate)) return entityTemplate;
    return undefined;
}

/** The label override (`labelTemplate`) of a reference widget; undefined when it has none. */
export function widgetLabelTemplate(widget?: IFieldWidget | null): string | undefined {
    const template: unknown = widget?.configuration?.labelTemplate;
    return typeof template === 'string' && template.trim().length > 0 ? template : undefined;
}

/**
 * Resolve the label of a referenced record. Order, most specific first: the widget's label
 * override (when it has pills and gives a text), the label the api resolved (`_label`), the
 * title/label/name guess. Keys of the host context in the override resolve from `contextData`.
 */
export function resolveReferenceLabel(options: {
    content?: IValues;
    widgetTemplate?: string;
    contextData?: ContextData;
}): string {
    const { content, widgetTemplate, contextData } = options;
    if (!content) return '';
    if (widgetTemplate && hasExpressions(widgetTemplate)) {
        const resolved = resolveTemplate(widgetTemplate, content, contextData).trim();
        if (resolved) return resolved;
    }
    return getLabel(content);
}

const NO_TYPES: ReadonlyArray<string> = [];

/**
 * A stable function that labels a referenced record for a widget: its label override first, then
 * the record's own label (see resolveReferenceLabel). With `referenceTypes` (a referenceMultiple)
 * the override names only the records of a type it fits (labelTemplateFits), the others get their
 * own label; the entities are read only when the override reads fields of the record. The widget
 * listens to the data context only when the override reads a key of it, so typing in a form does
 * not render every reference widget again.
 */
export function useReferenceLabeller(widgetTemplate?: string, referenceTypes: ReadonlyArray<string> = NO_TYPES): (content: IValues | undefined) => string {
    const { data } = useMergedDataContext(usesHostContext(widgetTemplate));
    const contextData = data as ContextData;
    const readsRecord = templateContentPaths(widgetTemplate).length > 0;
    const entities = useReferenceEntities(readsRecord ? referenceTypes : NO_TYPES);
    const typed = referenceTypes.length > 0;
    return useCallback((content: IValues | undefined) => {
        if (!content) return '';
        const type = typeOfHidOrType(getHid(content) ?? '');
        if (typed && !labelTemplateFits(widgetTemplate, entities[type]?.fieldNames)) return getLabel(content);
        return resolveReferenceLabel({ content, widgetTemplate, contextData });
    }, [widgetTemplate, typed, entities, contextData]);
}
