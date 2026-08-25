import type { IList, IListItem } from "herp-types";
import type { IValues } from "../fields/BaseCollection.js";
import _ from "lodash";
import ConfigurationService from "../configurations/ConfigurationService.js";
import { consoleError } from "../utils/helper.js";
import List from "./List.js";
import ListSchema from "./ListSchema.js";
import { registerListService } from "./listServiceAccessor.js";
import seedLists from "./seeds/index.js";

interface IListEntry {
    list: List;
    /** The merged raw configuration the current `list` was built from. */
    raw: IList;
    /** Keys owned by the core seed — extensions may only deactivate these. */
    seededKeys: Set<string>;
}

/**
 * Registry for `list` configurations: core-seeded structural lists (units,
 * currencies, countries, languages, timezones — one seed file each, registered
 * in `seeds/index.ts`), additively extended by admin yml configs.
 *
 * MERGE, not replace (unlike other config types): a config with a seeded
 * list's name adds items by key. The sharp rule: a seeded item may only be
 * deactivated (`active: false`); redefining it, duplicating a key or changing
 * `itemFields` rejects the WHOLE config with a load error.
 *
 * Must init BEFORE FieldService: enumeration fields with `options.itemsSource`
 * resolve their items from here at construction time.
 */
class ListService {
    private static instance: ListService;

    private _entries = new Map<string, IListEntry>();
    private readonly _schema = new ListSchema();

    public static getInstance(): ListService {
        if (!ListService.instance) {
            ListService.instance = new ListService();
            registerListService(ListService.instance);
        }
        return ListService.instance;
    }

    private constructor() {}

    public async init() {
        this._entries.clear();

        // Seeds are code — a broken seed must fail the boot loudly.
        for (const seed of seedLists()) {
            const list = this._schema.build(seed as unknown as IValues);
            this._entries.set(list.name, {
                list,
                raw: seed,
                seededKeys: new Set(seed.items.map((item) => item.key)),
            });
        }

        const configurations = await ConfigurationService.getInstance().getConfigurationsByType("list");
        for (const configuration of configurations) {
            this._applyConfiguration(configuration as unknown as IList);
        }
    }

    /**
     * Rebuild the lists from the configuration files, without a restart.
     * Restores the previous registry if the rebuild fails.
     */
    public async reload(): Promise<void> {
        const backup = new Map(this._entries);
        try {
            await this.init();
        } catch (e) {
            this._entries = backup;
            throw e;
        }
    }

    /** Merge one yml config into the registry; rejects the whole config on any rule violation. */
    private _applyConfiguration(configuration: IList): void {
        try {
            const existing = this._entries.get(configuration.name);

            if (!existing) {
                const list = this._schema.build(configuration as unknown as IValues);
                this._entries.set(list.name, { list, raw: configuration, seededKeys: new Set() });
                return;
            }

            if (configuration.itemFields !== undefined && !_.isEqual(configuration.itemFields, existing.raw.itemFields)) {
                throw new Error(`itemFields of list "${configuration.name}" are owned by its seed and cannot be changed.`);
            }

            const mergedItems: Array<IListItem> = existing.raw.items.map((item) => ({ ...item }));
            for (const item of configuration.items ?? []) {
                const index = mergedItems.findIndex((existingItem) => existingItem.key === item.key);

                if (index < 0) {
                    mergedItems.push(item);
                    continue;
                }

                if (!existing.seededKeys.has(item.key)) {
                    throw new Error(`Item "${item.key}" of list "${configuration.name}" is already defined by another configuration.`);
                }

                // A seeded item may ONLY be deactivated.
                const extraKeys = Object.keys(item).filter((key) => key !== "key" && key !== "active");
                if (extraKeys.length > 0 || item.active !== false) {
                    throw new Error(`Seeded item "${item.key}" of list "${configuration.name}" can only be deactivated (active: false), not redefined.`);
                }
                mergedItems[index].active = false;
            }

            const mergedRaw: IList = { ...existing.raw, items: mergedItems };
            const list = this._schema.build(mergedRaw as unknown as IValues);
            this._entries.set(configuration.name, { list, raw: mergedRaw, seededKeys: existing.seededKeys });
        } catch (e) {
            consoleError(`List configuration "${configuration?.name}" rejected`, e);
        }
    }

    public getList(name: string): List | undefined {
        return this._entries.get(name)?.list;
    }

    public getLists(): Array<List> {
        return Array.from(this._entries.values()).map((entry) => entry.list);
    }

    /**
     * Items of a list, optionally narrowed by a subset match on item fields
     * (e.g. `{ dimension: "area" }`). Includes INACTIVE items — consumers that
     * gate authoring (e.g. enumeration validation) need them to keep stored
     * values readable; filter on `active` yourself where only offerable items
     * are wanted.
     */
    public getItems(name: string, filter?: { [itemField: string]: unknown }): Array<IListItem> {
        const list = this._entries.get(name)?.list;
        if (!list) {
            throw new Error(`List "${name}" does not exist.`);
        }
        if (!filter) {
            return list.items;
        }
        return list.items.filter((item) => Object.entries(filter).every(([key, value]) => item[key] === value));
    }
}

export default ListService;
