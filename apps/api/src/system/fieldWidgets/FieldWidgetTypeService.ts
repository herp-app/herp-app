import _ from 'lodash';
import type { IListFilter, IListResponse, IListSort } from "../utils/query/IQuery.js";
import { buildQueryParameters } from "../utils/query/QueryUtils.js";
import { Query } from "mingo";
import type { IFieldWidgetType } from "./FieldWidgetType.js";
import FieldWidgetType from "./FieldWidgetType.js";
import FieldWidgetTypeSchema from "./FieldWidgetTypeSchema.js";
import widgetList from './widgetTypes/index.js';
import ConfigurationService from "../configurations/ConfigurationService.js";
import { rebuildRegistry, setConfiguration } from "../configurations/ConfigurationUtils.js";
import { consoleError } from "../utils/helper.js";

/**
 * @file The widget type registry: built-in code types plus the configured `fieldWidgetType`
 * documents apps ship, and the temporary registration of a delivery's types during validation.
 */

/**
 * The widget type registry: what a `fieldWidget` may point at with its `widgetType`.
 *
 * Two sources, kept apart because they live differently:
 * - **code types** — the static `widgetList`, one entry per widget component built into the web
 *   app. Built once in the constructor, never reloaded, never removed.
 * - **configured types** — `fieldWidgetType` configuration documents, shipped by apps (or authored
 *   by hand) and carrying a `source` that tells the web where to load the ESM bundle from. Loaded
 *   in `init()` from the configuration tree and rebuilt on every reload like any other
 *   configuration registry.
 *
 * A configured type can never shadow a code type: a document that reuses a code hid is skipped
 * and reported.
 */
class FieldWidgetTypeService {
    private static instance: FieldWidgetTypeService;

    /** Code types (see class comment). */
    private _widgetTypes: Array<FieldWidgetType> = [];
    /** Configured (app-provided) types; the array instance is stable, see {@link rebuildRegistry}. */
    private _configured: Array<FieldWidgetType> = [];

    public static getInstance(): FieldWidgetTypeService {
        if (!FieldWidgetTypeService.instance) {
            FieldWidgetTypeService.instance = new FieldWidgetTypeService();
        }

        return FieldWidgetTypeService.instance;
    }

    private constructor() {
        // Load system widgetTypes
        for (const configuration of widgetList) {
            const schema = new FieldWidgetTypeSchema();
            let newWidget = schema.build(configuration);
            this._widgetTypes.push(newWidget);
        }
    }

    /**
     * Rebuild the configured half from the configuration files. The code types are untouched:
     * they are not read from anywhere that could put them back, so emptying them would empty them
     * for good.
     */
    public async reload(): Promise<void> {
        await rebuildRegistry([this._configured], () => this.init());
    }

    /** Load every `fieldWidgetType` configuration document into the configured half. */
    public async init(): Promise<void> {
        const documents = await ConfigurationService.getInstance().getConfigurationsByType("fieldWidgetType");
        for (const document of documents) {
            await this._addConfigured(document as IFieldWidgetType);
        }
    }

    /**
     * Run `fn` with the given documents registered as configured types, and restore the registry
     * afterwards, whatever happened. The app installation validates a delivery before writing it,
     * and a `fieldWidget` shipped next to its `fieldWidgetType` must resolve its type during that
     * validation; the real registration follows with the reload after the write.
     *
     * A delivered type that is already registered (an app update, a reapply) replaces the
     * registered one inside `fn` — the delivery is validated against its own version — and the
     * registered one is put back afterwards. Taking it out instead left the app without its widget
     * types until the next reload, and a validation that failed never reloaded.
     */
    public async withPendingTypes<T>(documents: Array<IFieldWidgetType>, fn: () => Promise<T>): Promise<T> {
        const added: Array<{ type: FieldWidgetType; previous?: FieldWidgetType }> = [];
        for (const document of documents) {
            const hid = String(document._hid ?? "");
            const previous = this._configured.find((type) => type._hid.toString() === hid);
            const type = await this._addConfigured(document);
            if (type) {
                added.push({ type, previous });
            }
        }
        try {
            return await fn();
        } finally {
            // Backwards, so a hid delivered twice ends on the instance registered before.
            for (const { type, previous } of added.reverse()) {
                const index = this._configured.indexOf(type);
                if (index < 0) {
                    continue;
                }
                if (previous) {
                    this._configured[index] = previous;
                } else {
                    this._configured.splice(index, 1);
                }
            }
        }
    }

    /**
     * Returns a field widget type with a specific id
     *
     * @return {*}  {Array<FieldWidgetType>}
     * @memberof FieldWidgetService
     */
    getFieldWidgetTypeById(id: string): FieldWidgetType {
        return this._all().find(widget => widget._hid.toString() === id.toString());
    }

    /**
     * Returns all available widgets
     *
     * @return {*}  {Array<FieldWidgetType>}
     * @memberof FieldWidgetService
     */
    getFieldWidgetTypes(args?: {
        limit?: number;
        skip?: number;
        sort?: IListSort;
        filter?: IListFilter;
    }): IListResponse<FieldWidgetType> {
        const all = this._all();
        if (args) {
            const queryParams = buildQueryParameters({
                limit: args.limit,
                skip: args.skip,
                sort: args.sort,
                filter: args.filter,
            });

            let query = new Query(queryParams.filter);
            let cursor = query.find<FieldWidgetType>(all);

            const count = query.find(all).count();

            cursor.sort(queryParams.sort)
                .skip(queryParams.skip)
                .limit(queryParams.limit);

            const list = cursor.all();

            return {
                data: list,
                length: count,
            };
        }

        return {
            data: all,
            length: all.length,
        };
    }

    private _all(): Array<FieldWidgetType> {
        return [...this._widgetTypes, ...this._configured];
    }

    /**
     * Build one configuration document into the configured half. Returns the registered type, or
     * undefined when the document was refused (code hid collision or invalid document — the latter
     * is logged by {@link setConfiguration}).
     */
    private async _addConfigured(document: IFieldWidgetType): Promise<FieldWidgetType | undefined> {
        const hid = String(document._hid ?? "");
        if (this._widgetTypes.some((type) => type._hid.toString() === hid)) {
            consoleError(`Widget type "${document.name}" (${hid}) reuses the hid of a built-in widget type and is ignored`);
            return undefined;
        }
        return setConfiguration<IFieldWidgetType, FieldWidgetTypeSchema, FieldWidgetType>(
            document,
            new FieldWidgetTypeSchema(),
            this._configured,
            (type) => type._hid.toString() === hid,
        );
    }

}

export default FieldWidgetTypeService;
