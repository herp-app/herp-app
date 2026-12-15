import { getHid } from "herp-types";
import { deviationPercent, selectTier } from "./tiers.js";
import type { PriceTable, PriceTier, ProvidedPrice } from "./types.js";

/**
 * @file The provided prices of a record (field `providedPrices`): the identity of an entry
 * (`<provider>:<key>`), which entries are offered (their app is installed) and in which order
 * providers win a tie (the app setting "Price providers in order", else the app hid), the level an
 * entry ranks on, the tiers an article shows, the deviation of a table from the entry it is
 * compared with, whose provided prices a record without any of its own is compared with (those of
 * its article), the tiers that follow a provided price (a link per tier, `resolveTiers`), and the
 * upsert and removal behind the node "Set provided price". Pure and free of
 * node APIs, so the widgets use it too.
 */

/** The levels a provided price ranks on. */
export type EntryLevel = "position" | "variant" | "product";

/** An installed app as the core lists it. */
export interface InstalledApp {
    hid: string;
    name?: string;
    label?: string;
}

/** The installed apps and the order in which their entries win a tie on the same level. */
export interface ProviderRanking {
    /** The hids of the installed apps, the one that wins a tie first. */
    order: ReadonlyArray<string>;
    /** The label of each installed app, by hid. */
    labels?: Readonly<Record<string, string>>;
}

/** The identity of an entry, `<provider>:<key>`: what a frozen price and a linked table name. */
export function entryRef(entry: Pick<ProvidedPrice, "provider" | "key">): string {
    return `${entry.provider}:${entry.key}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
    return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

/** An entry as it is compared and hashed: its customers as hids, even when they came populated. */
function normalised(entry: Record<string, unknown> & { provider: string; key: string }): ProvidedPrice {
    const customers = Array.isArray(entry.customers)
        ? entry.customers.map((customer) => getHid(customer as Parameters<typeof getHid>[0])).filter((hid): hid is string => Boolean(hid))
        : undefined;
    return { ...entry, ...(customers ? { customers } : {}) } as ProvidedPrice;
}

/** The entries of a stored or form value of `providedPrices`; anything without provider and key is left out. */
export function providedPricesOf(value: unknown): Array<ProvidedPrice> {
    if (!Array.isArray(value)) return [];
    return value
        .filter((entry): entry is Record<string, unknown> & { provider: string; key: string } =>
            isRecord(entry) && text(entry.provider) !== undefined && text(entry.key) !== undefined)
        .map(normalised);
}

/**
 * The order in which providers win a tie: the apps the setting names (by hid or by name), then
 * every other installed app by its hid. An app hid starts with the time it was made, so without
 * the setting the older app comes first. A name of an app that is not installed is skipped.
 */
export function rankProviders(installed: ReadonlyArray<InstalledApp>, setting: ReadonlyArray<string> | undefined): ProviderRanking {
    const order: Array<string> = [];
    for (const wanted of setting ?? []) {
        const name = typeof wanted === "string" ? wanted.trim() : "";
        const app = name ? installed.find((candidate) => candidate.hid === name || candidate.name === name) : undefined;
        if (app && !order.includes(app.hid)) order.push(app.hid);
    }
    const rest = installed.map((app) => app.hid).filter((hid) => !order.includes(hid)).sort();
    const labels: Record<string, string> = {};
    for (const app of installed) {
        if (app.label) labels[app.hid] = app.label;
    }
    return { order: [...order, ...rest], labels };
}

/** Whether an entry is offered: its app is installed. Without a ranking nothing is known, and every entry is. */
export function isOffered(entry: Pick<ProvidedPrice, "provider">, ranking: ProviderRanking | undefined): boolean {
    return ranking === undefined || ranking.order.includes(entry.provider);
}

function rankOf(provider: string, ranking: ProviderRanking | undefined): number {
    const index = ranking?.order.indexOf(provider) ?? -1;
    return index < 0 ? Number.MAX_SAFE_INTEGER : index;
}

/**
 * The entries of one level in the order they win: the record the entry sits on first (the groups
 * come most specific first: position, variant, product), then the provider order, then the list
 * order. Without a ranking the providers rank by their hid.
 */
export function rankEntries(groups: ReadonlyArray<ReadonlyArray<ProvidedPrice>>, ranking: ProviderRanking | undefined): Array<ProvidedPrice> {
    const flat = groups.flatMap((group, groupIndex) => group.map((entry, index) => ({ entry, groupIndex, index })));
    return flat
        .sort((a, b) => a.groupIndex - b.groupIndex
            || (ranking ? rankOf(a.entry.provider, ranking) - rankOf(b.entry.provider, ranking) : a.entry.provider.localeCompare(b.entry.provider))
            || a.index - b.index)
        .map((item) => item.entry);
}

/**
 * The level an entry ranks on: the variant or product level its basis names, else the level of
 * the record it sits on. An entry of a position without a level, or with the level of an older
 * provider's own record (`calculation`), is the position's own.
 */
export function entryLevel(entry: Pick<ProvidedPrice, "basis">, home: EntryLevel): EntryLevel {
    const level = entry.basis?.level;
    return level === "variant" || level === "product" ? level : home;
}

/** Whether an entry names customers: then it applies to them only and ranks on their customer level. */
export function isCustomerEntry(entry: Pick<ProvidedPrice, "customers">): boolean {
    return Array.isArray(entry.customers) && entry.customers.length > 0;
}

/** Whether an entry applies to a customer: an entry without customers applies to everybody. */
export function appliesTo(entry: Pick<ProvidedPrice, "customers">, customer: string | undefined): boolean {
    return !isCustomerEntry(entry) || (customer !== undefined && (entry.customers ?? []).includes(customer));
}

/** The tiers of an entry; undefined when it has none. */
export function entryTiers(entry: Pick<ProvidedPrice, "tiers"> | undefined): Array<PriceTier> | undefined {
    return Array.isArray(entry?.tiers) && entry.tiers.length > 0 ? entry.tiers : undefined;
}

/** The entry a linked table (origin `provided`) follows, while it is among the entries and offered. */
export function linkedEntry(table: PriceTable | undefined, entries: ReadonlyArray<ProvidedPrice>, ranking?: ProviderRanking): ProvidedPrice | undefined {
    if (table?.origin !== "provided" || !table.sourceRef) return undefined;
    return entries.find((entry) => entryRef(entry) === table.sourceRef && isOffered(entry, ranking));
}

/**
 * The entries a table can link to and is compared with, in the order they win: offered entries
 * with tiers that apply to every customer and every position (no customers, no condition).
 */
export function linkableEntries(entries: ReadonlyArray<ProvidedPrice>, ranking?: ProviderRanking): Array<ProvidedPrice> {
    return rankEntries([entries.filter((entry) => !isCustomerEntry(entry) && !hasCondition(entry) && isOffered(entry, ranking) && entryTiers(entry))], ranking);
}

/**
 * The tiers an article shows as its price: the tiers of the entry a table linked as a whole follows,
 * else the set tiers (a linked tier with the price it follows, see `resolveTiers`), else the tiers
 * of the first offered entry of the article that applies to every customer. (The position's resolution keeps the levels
 * apart, see `loadContext`.)
 */
export function articleTiers(table: PriceTable | undefined, entries: ReadonlyArray<ProvidedPrice>, ranking?: ProviderRanking): Array<PriceTier> | undefined {
    const linked = entryTiers(linkedEntry(table, entries, ranking));
    if (linked) return linked;
    const set = resolveTiers(table, entries, ranking).tiers;
    if (set) return set;
    return entryTiers(linkableEntries(entries, ranking)[0]);
}

/** The provided price a table's set tiers are compared with: the entry a linked table follows, else the first one it can link to. */
export function referenceEntry(table: PriceTable | undefined, entries: ReadonlyArray<ProvidedPrice>, ranking?: ProviderRanking): ProvidedPrice | undefined {
    return linkedEntry(table, entries, ranking) ?? linkableEntries(entries, ranking)[0];
}

/**
 * How far a table's set tiers deviate from the provided price they are compared with (see
 * `deviationPercent`), read live from the entry, so it follows when the provider recalculates. A
 * stored `deviationPercent` is never read. Undefined for a linked table (it sells at the tiers of
 * its entry, with the entry gone at the tiers it kept), without set tiers and without an entry to
 * compare with.
 */
export function tableDeviation(table: PriceTable | undefined, entries: ReadonlyArray<ProvidedPrice>, ranking?: ProviderRanking): number | undefined {
    if (!table || table.origin === "provided") return undefined;
    // A linked tier sells at the provided price itself: only the tiers set by hand can deviate.
    const byHand = (table.tiers ?? []).filter((tier) => !tier.linked);
    return deviationPercent(byHand, entryTiers(referenceEntry(table, entries, ranking)));
}

/** What the app says about one provider app a widget asked for. */
export interface ProviderState {
    app: string;
    label?: string;
    installed: boolean;
    /** Where the app stands in the provider order, 0 first; absent when it is not installed. */
    rank?: number;
}

/** The answer of the route `POST /api/price/providers`. `known` is false when the core did not list the apps. */
export interface ProviderStates {
    known: boolean;
    providers: Array<ProviderState>;
}

/**
 * The state of each app a widget names (the providers of the entries it shows), from the ranking
 * the app read. Only the named apps: a widget learns nothing about apps it does not show. Without a
 * ranking every app counts as installed, so no widget offers to remove an entry.
 */
export function providerStates(requested: unknown, ranking: ProviderRanking | undefined): ProviderStates {
    const apps = Array.isArray(requested) ? requested.filter((app): app is string => typeof app === "string" && app !== "") : [];
    const providers = [...new Set(apps)].map((app): ProviderState => {
        if (!ranking) return { app, installed: true };
        const rank = ranking.order.indexOf(app);
        const label = ranking.labels?.[app];
        return rank < 0 ? { app, installed: false } : { app, ...(label ? { label } : {}), installed: true, rank };
    });
    return { known: ranking !== undefined, providers };
}

/** A ranking of the apps a widget asked for, from the route's answer; undefined while nothing is known. */
export function rankingOfStates(states: ProviderStates | undefined): ProviderRanking | undefined {
    if (!states?.known) return undefined;
    const installed = states.providers.filter((state) => state.installed).sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
    const labels: Record<string, string> = {};
    for (const state of installed) {
        if (state.label) labels[state.app] = state.label;
    }
    return { order: installed.map((state) => state.app), labels };
}

/** What the node "Set provided price" answers: the new list and whether it differs from the given one. */
export interface SetProvidedPriceResult {
    providedPrices: Array<ProvidedPrice>;
    changed: boolean;
}

/** An entry without its item id, for comparing. */
function content(entry: ProvidedPrice): string {
    const { _hid: _ignored, ...rest } = normalised(entry as unknown as Record<string, unknown> & { provider: string; key: string });
    return JSON.stringify(Object.keys(rest).sort().map((key) => [key, (rest as Record<string, unknown>)[key]]));
}

/**
 * Sets one entry in a list of provided prices, or removes it: the entry of the same provider and
 * key is rewritten in place and keeps its item id, a new one is appended without an item id (the
 * core gives it one). `changed` is false when the list stays as it was, so a workflow writes only
 * then and its write does not start the next run.
 */
export function setProvidedPrice(list: unknown, entry: unknown, remove = false): SetProvidedPriceResult {
    if (!isRecord(entry) || text(entry.provider) === undefined || text(entry.key) === undefined) {
        throw new Error("the entry needs a provider and key");
    }
    const ref = entryRef(entry as { provider: string; key: string });
    const entries = Array.isArray(list) ? (list.filter(isRecord) as unknown as Array<ProvidedPrice>) : [];
    const index = entries.findIndex((stored) => text(stored.provider) && text(stored.key) && entryRef(stored) === ref);
    if (remove) {
        return index < 0
            ? { providedPrices: entries, changed: false }
            : { providedPrices: entries.filter((_, position) => position !== index), changed: true };
    }
    const { _hid: _dropped, ...given } = entry as unknown as ProvidedPrice;
    if (index < 0) {
        return { providedPrices: [...entries, given], changed: true };
    }
    const stored = entries[index];
    if (content(stored) === content(given)) {
        return { providedPrices: entries, changed: false };
    }
    const next = stored._hid ? { ...given, _hid: stored._hid } : given;
    return { providedPrices: entries.map((current, position) => (position === index ? next : current)), changed: true };
}

/** The field of a record that holds the prices other apps provide for it. */
export const PROVIDED_FIELD = "providedPrices";

/**
 * Whether a record keeps provided prices of its own: its type has the field (`schema`, by field
 * key), or the record carries the list. A variant, a product and a position do. A customer price
 * (a record that names a customer: a customer article info, a contract price of another app) keeps
 * its own only while it has entries (another app's price for its customer, with surcharges, say); without
 * any it is compared with, and linked to, the provided prices of its article. The customer is told
 * by the schema or by the record (`record.customer`), for a form whose schema at hand has no customer.
 */
export function keepsProvidedPrices(schema: unknown, own: unknown, record?: { customer?: unknown }): boolean {
    if (Array.isArray(own) && own.length > 0) return true;
    const customerPrice = (isRecord(schema) && "customer" in schema) || (record?.customer !== undefined && record.customer !== null && record.customer !== "");
    if (customerPrice) return false;
    return (isRecord(schema) && PROVIDED_FIELD in schema) || Array.isArray(own);
}

/** Where the provided prices of an article are found: the core path of the record, or the list a populated reference carries. */
export interface ComparisonArticle {
    path: string;
    /** The article's provided prices, when the reference came populated: no read needed. Absent for a bare hid. */
    provided?: unknown;
}

const ARTICLE_PATHS = { variant: "/content/masterdata/productVariant", product: "/content/masterdata/product" } as const;

/**
 * The article whose provided prices the price tables of a record are compared with, when the record
 * keeps none of its own (`keepsProvidedPrices`): its variant, else its product. So the own prices of
 * a customer and the prices of a contract are checked against what the article's provider computes.
 * They are compared only: such a table never links to these entries and is never priced by them.
 * A populated reference (the article with its fields, as the rows of a list carry it) answers with
 * the list it holds, an empty one when it holds none, so a list of records reads no article each.
 * A bare hid is read by its path. Undefined when the record names no article.
 */
export function comparisonArticle(record: { variant?: unknown; product?: unknown } | undefined): ComparisonArticle | undefined {
    for (const key of ["variant", "product"] as const) {
        const reference = record?.[key];
        const hid = getHid(reference as Parameters<typeof getHid>[0]);
        if (!hid) continue;
        const path = `${ARTICLE_PATHS[key]}/${hid}`;
        const populated = isRecord(reference) && Object.keys(reference).some((field) => field !== "_hid");
        if (!populated) return { path };
        const list = (reference as Record<string, unknown>)[PROVIDED_FIELD];
        return { path, provided: Array.isArray(list) ? list : [] };
    }
    return undefined;
}

/**
 * The entry the linked tiers of a table follow: the one its `sourceRef` names, else the first it
 * can link to. Only an offered entry with tiers that applies to every customer is followed. A named
 * entry that is gone is not replaced by another one.
 */
export function followedEntry(table: PriceTable | undefined, entries: ReadonlyArray<ProvidedPrice>, ranking?: ProviderRanking): ProvidedPrice | undefined {
    const linkable = linkableEntries(entries, ranking);
    return table?.sourceRef ? linkable.find((entry) => entryRef(entry) === table.sourceRef) : linkable[0];
}

/** The tiers of a table as they price, and how many linked ones found no provided price. */
export interface ResolvedTiers {
    tiers?: Array<PriceTier>;
    /** Linked tiers whose provided price is gone (or prices nothing): they keep the price they were linked with. */
    unresolved: number;
}

/**
 * The set tiers of a table as they price: a linked tier (`linked`) takes the price of the provided
 * tier that applies at its quantity (`selectTier`, as a position of that quantity is priced), the
 * others stay as set. The quantities are always the table's own. `entries` are the provided prices
 * the table can follow: the record's own, or those of its article for a record that keeps none.
 */
export function resolveTiers(table: PriceTable | undefined, entries: ReadonlyArray<ProvidedPrice>, ranking?: ProviderRanking): ResolvedTiers {
    const tiers = Array.isArray(table?.tiers) && table.tiers.length > 0 ? table.tiers : undefined;
    if (!tiers || !tiers.some((tier) => tier.linked)) return { tiers, unresolved: 0 };
    const provided = entryTiers(followedEntry(table, entries, ranking));
    let unresolved = 0;
    const resolved = tiers.map((tier) => {
        if (!tier.linked) return tier;
        const applying = selectTier(provided, tier.qty);
        if (!applying) {
            unresolved++;
            return tier;
        }
        return { ...tier, price: applying.price };
    });
    return { tiers: resolved, unresolved };
}

/**
 * A table linked as a whole (origin `provided`, how an older version linked) as one linked tier by
 * tier: the tiers of its entry, each linked, or the tiers it kept while the entry is gone. Any other
 * table is answered as it is. The widget edits this shape; the price resolution reads both.
 */
export function perTierLinks(table: PriceTable, entries: ReadonlyArray<ProvidedPrice>, ranking?: ProviderRanking): PriceTable {
    if (table.origin !== "provided") return table;
    const { deviationPercent: _stale, ...rest } = table;
    const tiers = entryTiers(linkedEntry(table, entries, ranking)) ?? table.tiers ?? [];
    return { ...rest, origin: "manual", tiers: tiers.map((tier) => ({ ...tier, linked: true })) };
}

/**
 * A table with some of its tiers linked to a provided price, or unlinked: `which` are the positions
 * of the tiers in the table, or all of them. A linked tier takes the price it follows now, and the
 * table names the entry (`sourceRef`), so it keeps following that one when another app provides too.
 * An unlinked tier keeps the price it followed last, so its price does not jump back to an old one.
 * Without an entry to follow nothing is linked. A table priced by the product's table becomes the
 * article's own, and the deviation an older version stored is dropped.
 */
export function withTierLinks(table: PriceTable, which: ReadonlyArray<number> | "all", link: boolean, followed: ProvidedPrice | undefined): PriceTable {
    if (link && !followed) return table;
    const provided = entryTiers(followed);
    const { deviationPercent: _stale, ...rest } = table;
    const tiers = (table.tiers ?? []).map((tier, index): PriceTier => {
        if (which !== "all" && !which.includes(index)) return tier;
        const price = selectTier(provided, tier.qty)?.price ?? tier.price;
        return link ? { qty: tier.qty, price, linked: true } : { qty: tier.qty, price: tier.linked ? price : tier.price };
    });
    return {
        ...rest,
        ...(table.origin === "product" || table.origin === "provided" || table.origin === "calculated" ? { origin: "manual" as const } : {}),
        ...(link && followed ? { sourceRef: entryRef(followed) } : {}),
        tiers,
    };
}

/**
 * The offered entries for every customer that have no tiers: a provider that could not price the
 * article keeps its entry and says why in its messages (a calculation with an error). They price
 * nothing and nothing links to them; the widgets show their reasons.
 */
export function pricelessEntries(entries: ReadonlyArray<ProvidedPrice>, ranking?: ProviderRanking): Array<ProvidedPrice> {
    return entries.filter((entry) => !isCustomerEntry(entry) && isOffered(entry, ranking) && !entryTiers(entry));
}

/**
 * The fields of an entry's condition (`filter`, the filter of a price rule: a JSON string
 * `{ fields }` or parsed). Undefined without a condition, null when it cannot be read.
 */
export function conditionFields(entry: Pick<ProvidedPrice, "filter">): Record<string, unknown> | null | undefined {
    const raw = entry.filter;
    if (raw === undefined || raw === null || raw === "") return undefined;
    let parsed: unknown = raw;
    if (typeof raw === "string") {
        try {
            parsed = JSON.parse(raw);
        } catch {
            return null;
        }
    }
    if (!isRecord(parsed)) return null;
    const fields = parsed.fields;
    if (fields === undefined || fields === null) return undefined;
    if (!isRecord(fields)) return null;
    return Object.keys(fields).length > 0 ? fields : undefined;
}

/** Whether an entry has a condition: it prices by itself only the positions that meet it. */
export function hasCondition(entry: Pick<ProvidedPrice, "filter">): boolean {
    return conditionFields(entry) !== undefined;
}
