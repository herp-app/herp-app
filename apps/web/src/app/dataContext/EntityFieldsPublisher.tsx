import type { IEntity, ISchema } from "herp-types";
import type { ContextContract } from "herp-context";
import { referencedContent } from "herp-context";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { usePublishContext } from "./usePublishContext";
import { expandReferenceSchema, REFERENCE_EXPAND_DEPTH } from "../../utils/expandReferenceSchema";

/**
 * @file Publishes the fields of an entity as `referencedContent`, schema only, for a pill picker
 * that edits a template with pills of a record, e.g. `{{context(referencedContent:/title)}}`.
 * The reference display widgets and the calendar title resolve such a template against the record
 * under that key. Reference fields are expanded a few levels deep, so the picker also offers chained
 * paths (`/customer/name`), like the widget config does. Used by the entity form (the default
 * reference label) and the calendar editor of the view designer (the title). A caller may publish
 * the fields under another key (`contract`): the field settings publish the record of the designer
 * as formValues or contentValues, for the pills of a prefix or suffix.
 */

export function EntityFieldsPublisher({ fields, contract = referencedContent }: { fields?: ISchema; contract?: ContextContract }) {
    // `setContext`, not `setSchema`: the latter only patches a key that already
    // exists in the instance, so a schema-only publish would silently do
    // nothing. There is no example document here — the picker offers the paths
    // from the schema alone.
    const { setContext } = usePublishContext(contract);
    const queryClient = useQueryClient();

    useEffect(() => {
        if (!fields || Object.keys(fields).length === 0) return;
        let cancelled = false;
        const fetchEntity = async (bundle: string, entity: string): Promise<IEntity | undefined> => {
            try {
                return await queryClient.fetchQuery<IEntity>({
                    queryKey: [`/entities/${bundle}/${entity}`],
                    staleTime: 1000 * 60 * 5,
                });
            } catch {
                return undefined;
            }
        };
        (async () => {
            const expanded = await expandReferenceSchema(fields, REFERENCE_EXPAND_DEPTH, new Set(), fetchEntity);
            if (!cancelled) setContext({}, expanded);
        })();
        return () => { cancelled = true; };
    }, [fields, queryClient, setContext]);

    return null;
}
