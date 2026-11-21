import type BaseCollection from "../fields/BaseCollection.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { ISchemaValidationOptions } from "../schemas/ISchema.js";
import { getHid } from "../utils/helper.js";
import { populateByPath } from "../schemas/SchemaUtils.js";
import { deriveLabelPopulatePaths, resolveLabelTemplate } from "./referenceLabelTemplate.js";
import { defaultLabelOf } from "herp-types/utils";

/**
 * @file Labels a document (`_label`) by its schema's reference label template, resolved against
 * what the reader may read: the resolver hands in its read mask (see LabelProjection), and the
 * records the template walks are resolved through it. A label takes no share of the populate
 * budgets, also in a list: it is bounded by its template, which comes from configuration, so a
 * document gets the same label alone and in a list of any size.
 */

type Labelled = { _hid?: unknown; _label?: string };

/**
 * What the reader may see of a document: the read mask of the resolver that returns it (a content
 * reader's `project`, a config checker's `applyPermissionOnContent`). A template that walks a
 * reference resolves against what this leaves of the populated document, so a path through a
 * record or a field the reader may not read resolves to nothing and the label falls back.
 */
export type LabelProjection = (values: IValues) => Record<string, unknown>;

/**
 * Labels any BaseCollection the way every reference to it is labelled: through
 * its schema's reference label template (see `SchemaBase.getReferenceLabel`).
 * The resolvers attach the result as `_label` to every document they return,
 * so clients read one consistent label instead of resolving templates (and
 * populating the paths they walk) on their own. A schema without a template —
 * or a template that resolves to nothing for this document — falls back to the
 * title/label/name heuristic (`defaultLabelOf`), so every document carries a
 * label and no client has to guess one.
 */
export default class LabelService {
    private static instance: LabelService;

    public static getInstance(): LabelService {
        if (!LabelService.instance) {
            LabelService.instance = new LabelService();
        }
        return LabelService.instance;
    }

    /**
     * The label of one collection. `values` is what the client receives
     * (already permission-filtered; defaults to the collection's own values);
     * the collection itself is only consulted to populate the reference paths
     * the template walks, and what it populates is read through `project`, the
     * reader's mask, never as stored. The populate has the whole budgets.
     */
    public async labelOf(collection: BaseCollection, project: LabelProjection, values?: Record<string, unknown>, validationOptions?: ISchemaValidationOptions): Promise<string | undefined> {
        const output = values ?? collection.values;
        const template = collection.schema.getReferenceLabel();
        if (!template) { return defaultLabelOf(output); }

        const paths = deriveLabelPopulatePaths(template);
        let populated: Record<string, unknown> | undefined;
        if (paths.length > 0) {
            let resolved: IValues | undefined;
            try {
                resolved = await populateByPath({ populate: paths, data: collection, validationOptions });
            } catch {
                resolved = undefined; // an unresolvable reference falls back to the plain values
            }
            populated = resolved ? project(resolved) : undefined;
        }
        const label = resolveLabelTemplate(template, output, populated);
        return label || defaultLabelOf(output);
    }

    /** Attach `_label` to the output values of one collection, read through the reader's mask `project`; returns the same object. */
    public async attach<T extends object>(values: T | undefined, collection: BaseCollection | undefined, project: LabelProjection, validationOptions?: ISchemaValidationOptions): Promise<T | undefined> {
        if (!values || !collection) { return values; }
        const label = await this.labelOf(collection, project, values as Record<string, unknown>, validationOptions);
        if (label) { (values as Labelled)._label = label; }
        return values;
    }

    /**
     * Attach `_label` to a list of output values, matched to their collections
     * by hid (the list may be filtered or reordered in between), each read
     * through the reader's mask `project`. Sequential on purpose: labels of a
     * page are cheap, and a page must not flood the pool. Each label has the
     * whole populate budgets, as a single read has: a label is bounded by its
     * template, so the labels of a page cost at most rows times one template,
     * and a document's label does not depend on the size of the page.
     */
    public async attachAll<T extends object>(values: Array<T>, collections: Array<BaseCollection>, project: LabelProjection, validationOptions?: ISchemaValidationOptions): Promise<Array<T>> {
        if (values.length === 0 || collections.length === 0) { return values; }
        // A collection's hid is a HerpId instance — stringify it for the lookup.
        const byHid = new Map(collections.map((collection) => [collection._hid ? String(collection._hid) : "", collection]));
        for (const item of values) {
            const collection = byHid.get(getHid((item as Labelled)._hid));
            if (collection) { await this.attach(item, collection, project, validationOptions); }
        }
        return values;
    }
}
