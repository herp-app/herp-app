import type { IListResponse, IValues, RestApiQueryString } from "herp-types";
import { getHid, parseContentHid } from "herp-types";
import type { ResolutionContext } from "./resolve.js";
import { conditionMatches } from "./conditions.js";
import { taxSchemeOf, type TaxSchemeFacts } from "./tax.js";
import {
    appliesTo, entryLevel, entryRef, entryTiers, hasCondition, isCustomerEntry, isOffered, linkedEntry, providedPricesOf, rankEntries, resolveTiers,
    type EntryLevel, type ProviderRanking,
} from "./providedPrices.js";
import type { InlinePosition, Measure, PriceDocument, PriceRule, PriceTable, ProvidedPrice, ResolveRequest, TableLevel, TaxDocument, TaxRate, TaxScheme } from "./types.js";

/**
 * @file Loads what the price resolution needs for one position: the position with its order or
 * inquiry, customer, variant, product and product type, the article with its price levels, the
 * provided prices of position and article, the active rules and the tax matrix — through
 * herp-connect. Which provided prices are offered and how providers rank on a tie comes in as a
 * ProviderRanking (providerDirectory.ts). Each record is read
 * on its own and unpopulated: populating would also expand the virtual backwards lists a record
 * carries (an order's positions, each with its own references), so loading one position would cost
 * in proportion to the size of its order. What the resolution reads, compares, hashes and filters on
 * is taken in the stored shape (`asStored`), so a populated shape that reaches the loader anyway
 * never changes its outcome. References are read and content hids recognised with the herp-types
 * hid module (`getHid`, `parseContentHid`).
 */

/** The slice of herp-connect's content client the loader needs (mockable in specs). */
export interface PricingClient {
    getRaw<T extends IValues>(id: string, params?: RestApiQueryString): Promise<T>;
    listRaw<T extends IValues>(bundle: string, entity: string, params?: RestApiQueryString): Promise<IListResponse<T>>;
    /** Replaces content hids in a message with the records' labels (herp-connect). */
    labelize(text: string): Promise<string>;
}

type Ref = string | { _hid?: string } | null | undefined;

interface ArticleRecord extends IValues {
    priceTable?: PriceTable;
    /** What other apps provide for the article, next to its set tiers. */
    providedPrices?: unknown;
    tax?: Ref;
    product?: Ref | ProductRecord;
    productType?: Ref;
    unit?: string;
}
interface ProductRecord extends ArticleRecord {
    productType?: Ref;
}
interface CustomerRecord extends IValues {
    taxScheme?: TaxScheme;
}
interface OrderRecord extends IValues {
    customer?: Ref | CustomerRecord;
    status?: string;
    createdAt?: string;
}
/** An inquiry names its customer inside a block: an existing record, or details of a new one. */
interface InquiryRecord extends IValues {
    customer?: { existingCustomer?: Ref | CustomerRecord; customerDetails?: TaxSchemeFacts | null } | null;
    createdAt?: string;
}
interface PositionRecord extends IValues {
    order?: Ref | OrderRecord;
    inquiry?: Ref | InquiryRecord;
    variant?: Ref | ArticleRecord;
    product?: Ref | ProductRecord;
    qty?: Measure | number;
    price?: Partial<PriceDocument> | null;
    tax?: Partial<TaxDocument> | null;
    providedPrices?: unknown;
    /** The plain numbers an order position keeps next to its price. */
    unitPrice?: unknown;
    totalPrice?: unknown;
}
interface CustomerArticleInfo extends IValues {
    product?: Ref;
    variant?: Ref;
    customer?: Ref;
    priceTable?: PriceTable;
}

/** The hid of a reference: the hid string, or the `_hid` of a populated record (`getHid`). */
export function hidOf(value: Ref | IValues): string | undefined {
    return getHid(value) || undefined;
}

function isPopulated<T extends IValues>(value: Ref | T): value is T {
    return typeof value === "object" && value !== null && "_hid" in value && Object.keys(value).length > 1;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
    const prototype: unknown = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
}

/**
 * Whether an object inside a record is a content record the core populated in place of its
 * reference. Embedded values keep their own `_hid` without being one: legacy documents and blocks
 * (`Field_document_…`, `Field_block_…`) and the field definitions an article embeds
 * (`Field__reference.…`, `FieldWidget.…`) — content hids are the only `Content__` ones.
 */
function isContentRecord(value: Record<string, unknown>): value is Record<string, unknown> & { _hid: string } {
    return typeof value._hid === "string" && parseContentHid(value._hid) !== undefined;
}

function referencesAsHids(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(referencesAsHids);
    if (!isPlainObject(value)) return value;
    if (isContentRecord(value)) return hidOf(value);
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) out[key] = referencesAsHids(entry);
    return out;
}

/**
 * A read record in its stored shape: every content record populated below it — at any depth,
 * inside documents, blocks and lists too — back to its hid. What the resolution compares and
 * hashes are hids (the frozen tax class, the frozen price's rules), and the rule filters were
 * written against the stored record. The loader does not ask for population; this guards against
 * a populated shape reaching it anyway. The core populates a reference wherever it sits (the
 * frozen price's rules already at level 0), so such a shape would make every frozen position look
 * changed, lose the optional rules chosen on it and let filters on a hid stop matching.
 */
export function asStored<T extends IValues>(record: T): T;
export function asStored<T extends IValues>(record: T | undefined): T | undefined;
export function asStored<T extends IValues>(record: T | undefined): T | undefined {
    if (!record) return undefined;
    const out: IValues = { _hid: record._hid };
    for (const [key, entry] of Object.entries(record)) {
        if (key !== "_hid") out[key] = referencesAsHids(entry);
    }
    return out as T;
}

function filterOf(fields: Record<string, unknown>): string {
    return JSON.stringify({ _hid: "", fields: { deleted: { $ne: true }, ...fields } });
}

/** A provided price as a level of its own; the frozen basis carries the entry's quantity mode. */
function providedLevel(entry: ProvidedPrice, byChoice = false): TableLevel {
    const basis = entry.basis || entry.mode ? { ...entry.basis, ...(entry.mode ? { mode: entry.mode } : {}) } : undefined;
    return { source: "provided", ref: entryRef(entry), table: { tiers: entry.tiers }, basis, label: entry.label, providerRef: entry.providerRef, ...(byChoice ? { byChoice: true } : {}) };
}

function numberOrNull(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function qtyOf(qty: Measure | number | undefined): number {
    if (typeof qty === "number") return qty;
    if (qty && typeof qty.amount === "number") return qty.amount;
    return 0;
}

/**
 * A referenced record, read unpopulated (see @file) — or taken as it is when the parent already
 * holds it populated. A reference that cannot be loaded (deleted, no permission) becomes a
 * warning, not a failed resolution — the price is then resolved with what is there.
 */
async function record<T extends IValues>(client: PricingClient, value: Ref | T, warnings: Array<string>): Promise<T | undefined> {
    if (isPopulated<T>(value)) return value;
    const hid = hidOf(value);
    if (!hid) return undefined;
    try {
        return await client.getRaw<T>(hid);
    } catch (error) {
        warnings.push(`could not load ${hid}: ${error instanceof Error ? error.message : String(error)}`);
        return undefined;
    }
}

/**
 * The customer article infos of a product, or none on an instance that runs without the entity
 * `customerArticleInfo`: the price then comes from the article tables. The core answers a listing
 * of an entity it does not have with a plain 500, so any failure of this one listing counts as
 * "no infos". A core that is down or refuses the app still fails the resolution, at the listing of
 * the price rules right after.
 */
async function customerArticleInfos(client: PricingClient, productHid: string): Promise<Array<CustomerArticleInfo>> {
    try {
        return (await client.listRaw<CustomerArticleInfo>("ordermanagement", "customerArticleInfo", {
            filter: filterOf({ product: { $eq: productHid } }),
            limit: 200,
        })).data;
    } catch {
        return [];
    }
}

/**
 * Loads everything `resolvePrice` needs for one position: the position (or the inline shape of an
 * unsaved one) with the records it names, the table levels and the provided prices between them,
 * the active rules, the tax matrix rows of the article's class. Read-only; the workflow writes.
 *
 * `providers` names the installed apps and their order on a tie. Without it nothing is known about
 * the apps: every entry is offered and providers rank by their app hid.
 *
 * The rule filters run against the contract the priceRule filter field names: the position as
 * stored, with its order (and the order's customer), its inquiry (and the inquiry's existing
 * customer), the customer, its variant (with the variant's product and product type) and its
 * product (with its product type) as records — every other reference, at any depth, as its hid.
 */
export async function loadContext(client: PricingClient, request: ResolveRequest, now = new Date(), providers?: ProviderRanking): Promise<ResolutionContext> {
    const warnings: Array<string> = [];

    // The record when saved, the inline shape for a new position — and for a saved one the form
    // may hold newer values than the record (the user is editing), so inline values win.
    const inline: InlinePosition = request.position ?? {};
    let position: PositionRecord = request.positionHid
        ? await client.getRaw<PositionRecord>(request.positionHid)
        : { _hid: "" };
    for (const key of ["order", "inquiry", "variant", "product", "qty"] as const) {
        if (inline[key] !== undefined && inline[key] !== null && inline[key] !== "") {
            position = { ...position, [key]: inline[key] };
        }
    }
    // The form's provided prices win over the record's (undefined = not sent, null = cleared).
    if (inline.providedPrices !== undefined) {
        position = { ...position, providedPrices: inline.providedPrices };
    }

    // The records as read, one request each (see `record`). An order position belongs to an order,
    // an inquiry position to an inquiry; the customer comes from whichever document there is (an
    // inquiry with a new, unsaved customer has none).
    const readOrder = await record<OrderRecord>(client, position.order, warnings);
    const readInquiry = readOrder ? undefined : await record<InquiryRecord>(client, position.inquiry, warnings);
    const readCustomer = await record<CustomerRecord>(client, readOrder?.customer ?? readInquiry?.customer?.existingCustomer, warnings);
    const readVariant = await record<ArticleRecord>(client, position.variant, warnings);
    const readProduct = await record<ProductRecord>(client, readVariant?.product ?? position.product, warnings);
    const readProductType = readProduct ? await record<IValues>(client, readProduct.productType, warnings) : undefined;

    // From here on every record in its stored shape (see `asStored`).
    const stored = asStored(position);
    const order = asStored(readOrder);
    const inquiry = asStored(readInquiry);
    const customer = asStored(readCustomer);
    const variant = asStored(readVariant);
    const product = asStored(readProduct);
    const productType = asStored(readProductType);

    // An inquiry for a customer who is not a record yet: the scheme follows from the details the
    // same way the customer workflow will derive it once the record exists.
    const details = customer ? undefined : inquiry?.customer?.customerDetails ?? undefined;
    const taxScheme = customer?.taxScheme ?? (details ? taxSchemeOf(details) : undefined);

    const variantHid = hidOf(variant);
    const productHid = hidOf(product);
    const customerHid = hidOf(customer);

    // The provided prices of the position and of its article. An entry of an app that is no longer
    // installed is not offered, an entry with customers only to them, an entry without tiers is no
    // source at all.
    const positionEntries = providedPricesOf(stored.providedPrices);
    const variantEntries = providedPricesOf(variant?.providedPrices);
    const productEntries = providedPricesOf(product?.providedPrices);
    for (const entry of [...positionEntries, ...variantEntries, ...productEntries]) {
        if (!isOffered(entry, providers)) {
            warnings.push(`the provided price "${entry.label ?? entry.key}" of ${entry.provider} is not offered: the app is not installed`);
        }
    }
    // What a filter is tested against: the position with its order, customer and article populated.
    // The rules use it, and the provided prices that carry a condition.
    const documentDate = order?.createdAt ? new Date(order.createdAt) : inquiry?.createdAt ? new Date(inquiry.createdAt) : now;
    const productInContext = product ? { ...product, productType: productType ?? product.productType } : undefined;
    const filterContext: Record<string, unknown> = {
        ...stored,
        qty: stored.qty,
        order: order ? { ...order, customer: customer ?? order.customer } : stored.order,
        inquiry: inquiry ? { ...inquiry, customer: { ...(inquiry.customer ?? {}), existingCustomer: customer ?? inquiry.customer?.existingCustomer } } : stored.inquiry,
        customer,
        variant: variant ? { ...variant, product: productInContext ?? variant.product } : stored.variant,
        product: productInContext ?? stored.product,
    };
    const usable = (entries: Array<ProvidedPrice>) => entries.filter((entry) => isOffered(entry, providers) && appliesTo(entry, customerHid) && entryTiers(entry));
    const sources: Array<[Array<ProvidedPrice>, EntryLevel]> = [[usable(positionEntries), "position"], [usable(variantEntries), "variant"], [usable(productEntries), "product"]];
    // One entry is one source: the first place it ranks on (the position's own copy) wins.
    const seen = new Set<string>();
    /** The entries of a level, the customer entries apart from the others (the position's own are one level). */
    const providedAt = (level: EntryLevel, customers: boolean): Array<TableLevel> => {
        const groups = sources.map(([entries, home]) => entries.filter((entry) => entryLevel(entry, home) === level && (level === "position" || isCustomerEntry(entry) === customers)));
        return rankEntries(groups, providers)
            .filter((entry) => !seen.has(entryRef(entry)) && Boolean(seen.add(entryRef(entry))))
            // An entry whose condition the position does not meet is a candidate for a choice only.
            .map((entry) => providedLevel(entry, !conditionMatches(entry, filterContext)));
    };

    // A customer's table follows its own provided prices while it has any (see `keepsProvidedPrices`),
    // else those of its article.
    const ownOr = (list: unknown, article: Array<ProvidedPrice>): Array<ProvidedPrice> => {
        const own = providedPricesOf(list);
        return own.length > 0 ? own : article;
    };
    // A linked tier follows the provided price of the article (`entries`): it sells at the provided
    // tier that applies at its quantity, and keeps the price it was linked with while that entry is
    // gone. A table linked as a whole (an older version) follows the tiers of its entry.
    const linkedTable = (table: PriceTable | undefined, entries: Array<ProvidedPrice>, recordHid: string | undefined): PriceTable | undefined => {
        if (!table) return table;
        if (table.origin === "provided" && table.sourceRef) {
            const tiers = entryTiers(linkedEntry(table, entries, providers));
            if (tiers) return { ...table, tiers };
            warnings.push(`the price table of ${recordHid ?? "the article"} is linked to the provided price ${table.sourceRef}, which is not there`);
            return table;
        }
        const resolved = resolveTiers(table, entries, providers);
        if (resolved.unresolved > 0) {
            const one = resolved.unresolved === 1;
            warnings.push(`${resolved.unresolved} linked ${one ? "tier" : "tiers"} of the price table of ${recordHid ?? "the article"} `
                + `${one ? "follows" : "follow"} a provided price that is not there and ${one ? "keeps" : "keep"} the price ${one ? "it was" : "they were"} linked with`);
        }
        return resolved.tiers && resolved.tiers !== table.tiers ? { ...table, tiers: resolved.tiers } : table;
    };

    // The position's own provided prices belong to it like its quantity: a new computation (other
    // tiers, another input hash) is a new price even when nothing else moved.
    const identity = sources[0][0].map((entry) => `${entryRef(entry)}=${entry.inputHash ?? entry.calculatedAt ?? JSON.stringify(entry.tiers)}`).sort();
    const providedHash = identity.length > 0 ? identity.join("|") : null;
    // The provided prices with a condition that this position meets: starting or stopping to meet one
    // (a changed category) is a new price. Without any the hash stays the one of before.
    const met = sources.flatMap(([entries]) => entries).filter((entry) => hasCondition(entry) && conditionMatches(entry, filterContext)).map(entryRef);
    const conditionalHash = met.length > 0 ? [...new Set(met)].sort().join("|") : null;

    // Most specific first: the position's own provided prices, the customer's tables each followed
    // by the customer's provided prices of that article level, then per article level the set
    // tiers before the provided prices of the level.
    const levels: Array<TableLevel> = [...providedAt("position", false)];
    if (productHid) {
        const infos = await customerArticleInfos(client, productHid);
        const forCustomer = infos.filter((info) => customerHid && hidOf(info.customer) === customerHid);
        const variantInfo = forCustomer.find((info) => variantHid && hidOf(info.variant) === variantHid);
        const productInfo = forCustomer.find((info) => !hidOf(info.variant));
        // A customer's table follows the provided prices of its article: the variant's, or the product's.
        levels.push({ source: "customerVariantTable", ref: hidOf(variantInfo) ?? "", table: linkedTable(variantInfo?.priceTable, ownOr(variantInfo?.providedPrices, variantEntries), hidOf(variantInfo)) });
        levels.push(...providedAt("variant", true));
        levels.push({ source: "customerProductTable", ref: hidOf(productInfo) ?? "", table: linkedTable(productInfo?.priceTable, ownOr(productInfo?.providedPrices, productEntries), hidOf(productInfo)) });
        levels.push(...providedAt("product", true));
    } else {
        levels.push(...providedAt("variant", true), ...providedAt("product", true));
    }
    levels.push({ source: "variantTable", ref: variantHid ?? "", table: linkedTable(variant?.priceTable, variantEntries, variantHid) });
    levels.push(...providedAt("variant", false));
    levels.push({ source: "productTable", ref: productHid ?? "", table: linkedTable(product?.priceTable, productEntries, productHid) });
    levels.push(...providedAt("product", false));

    const rules = (await client.listRaw<PriceRule & IValues>("ordermanagement", "priceRule", {
        filter: filterOf({ active: { $ne: false } }),
        limit: 500,
    })).data;

    const taxClass = hidOf(variant?.tax) ?? hidOf(product?.tax);
    // The whole matrix: rows for this class and rows for every class (no class named) both count,
    // and it is a handful of records.
    const taxRates = (await client.listRaw<TaxRate & IValues>("ordermanagement", "taxRate", { limit: 500 })).data;
    if (!taxClass && (variantHid || productHid)) {
        warnings.push("article has no tax class");
    }

    return {
        variant: variantHid,
        product: productHid,
        customer: customerHid,
        qty: qtyOf(stored.qty),
        documentDate,
        today: now,
        levels,
        providedHash,
        rules,
        conditionalHash,
        filterContext,
        taxClass,
        taxScheme,
        taxRates,
        existing: stored.price ?? undefined,
        existingTax: stored.tax ?? undefined,
        // Only an order position keeps the plain numbers, and only a saved one has them.
        existingNumbers: request.positionHid && stored.order ? { unitPrice: numberOrNull(stored.unitPrice), totalPrice: numberOrNull(stored.totalPrice) } : undefined,
        warnings,
    };
}
