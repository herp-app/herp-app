import type { IListResponse, IValues, RestApiQueryString } from "herp-types";
import { getHid, parseContentHid } from "herp-types";
import type { ResolutionContext } from "./resolve.js";
import { taxSchemeOf, type TaxSchemeFacts } from "./tax.js";
import type { CalculatedPrice, InlinePosition, Measure, PriceDocument, PriceRule, PriceTable, ResolveRequest, TableLevel, TaxDocument, TaxRate, TaxScheme } from "./types.js";

/**
 * @file Loads what the price resolution needs for one position: the position with its order or
 * inquiry, customer, variant, product and product type, the article with its price levels and its
 * calculated price, the active rules and the tax matrix — through herp-connect. Each record is read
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
    /** What another app computed for the article, next to its set tiers. */
    calculatedPrice?: CalculatedPrice | null;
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
    calculatedPrice?: CalculatedPrice | null;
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

/**
 * The calculated price an article stores next to its price table (field `calculatedPrice`) as a
 * level of its own: the article's price when it has no set tiers, a visible alternative when it has.
 */
function storedCalculation(source: "variantCalculated" | "productCalculated", ref: string | undefined, calculated: CalculatedPrice | null | undefined): TableLevel {
    const tiers = Array.isArray(calculated?.tiers) && calculated.tiers.length > 0 ? calculated.tiers : undefined;
    return {
        source,
        ref: calculated?.basis?.ref ?? ref ?? "",
        table: tiers ? { tiers, origin: "calculated" } : undefined,
        basis: calculated?.basis,
    };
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
 * unsaved one) with the records it names, the four table levels, the active rules, the tax matrix
 * rows of the article's class. Read-only; the workflow writes.
 *
 * The rule filters run against the contract the priceRule filter field names: the position as
 * stored, with its order (and the order's customer), its inquiry (and the inquiry's existing
 * customer), the customer, its variant (with the variant's product and product type) and its
 * product (with its product type) as records — every other reference, at any depth, as its hid.
 */
export async function loadContext(client: PricingClient, request: ResolveRequest, now = new Date()): Promise<ResolutionContext> {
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
    // The form's computed tiers win over the record's (undefined = not sent, null = cleared).
    if (inline.calculatedPrice !== undefined) {
        position = { ...position, calculatedPrice: inline.calculatedPrice };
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

    // A provider's tiers for this very position, ranked by what they were computed from: the
    // position's own calculation beats everything, an article's calculation ranks behind that
    // article's set tiers. Their identity goes into the context hash: a recomputation (new
    // quantity, new attributes, another calculation) is a new price even when nothing else moved.
    const calculated = stored.calculatedPrice;
    let calculatedHash: string | null = null;
    let calculatedLevel: TableLevel | undefined;
    if (calculated?.tiers?.length) {
        calculatedLevel = {
            source: "calculated",
            ref: calculated.basis?.ref ?? calculated.providerRef ?? calculated.provider ?? "",
            table: { tiers: calculated.tiers, origin: "calculated" },
            basis: calculated.basis,
        };
        calculatedHash = calculated.inputHash ?? calculated.calculatedAt ?? JSON.stringify(calculated.tiers);
    }
    const calculatedAt = (level: "position" | "variant" | "product"): Array<TableLevel> => {
        if (!calculatedLevel) return [];
        const basisLevel = calculatedLevel.basis?.level;
        // A computation without a known basis (an older provider) counts as the position's own.
        const own = basisLevel === undefined || basisLevel === "position" || basisLevel === "calculation";
        return (level === "position" ? own : basisLevel === level) ? [calculatedLevel] : [];
    };

    const levels: Array<TableLevel> = [...calculatedAt("position")];
    if (productHid) {
        const infos = await customerArticleInfos(client, productHid);
        const forCustomer = infos.filter((info) => customerHid && hidOf(info.customer) === customerHid);
        const variantInfo = forCustomer.find((info) => variantHid && hidOf(info.variant) === variantHid);
        const productInfo = forCustomer.find((info) => !hidOf(info.variant));
        levels.push({ source: "customerVariantTable", ref: hidOf(variantInfo) ?? "", table: variantInfo?.priceTable });
        levels.push({ source: "customerProductTable", ref: hidOf(productInfo) ?? "", table: productInfo?.priceTable });
    }
    // Per article level: the set tiers, then the level's calculation — computed for this position
    // when the provider did, else as stored at the article by the last article run.
    levels.push({ source: "variantTable", ref: variantHid ?? "", table: variant?.priceTable });
    levels.push(...calculatedAt("variant"), storedCalculation("variantCalculated", variantHid, variant?.calculatedPrice));
    levels.push({ source: "productTable", ref: productHid ?? "", table: product?.priceTable });
    levels.push(...calculatedAt("product"), storedCalculation("productCalculated", productHid, product?.calculatedPrice));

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

    const documentDate = order?.createdAt ? new Date(order.createdAt) : inquiry?.createdAt ? new Date(inquiry.createdAt) : now;
    const productInContext = product ? { ...product, productType: productType ?? product.productType } : undefined;

    return {
        variant: variantHid,
        product: productHid,
        customer: customerHid,
        qty: qtyOf(stored.qty),
        documentDate,
        today: now,
        levels,
        calculatedHash,
        rules,
        filterContext: {
            ...stored,
            qty: stored.qty,
            order: order ? { ...order, customer: customer ?? order.customer } : stored.order,
            inquiry: inquiry ? { ...inquiry, customer: { ...(inquiry.customer ?? {}), existingCustomer: customer ?? inquiry.customer?.existingCustomer } } : stored.inquiry,
            customer,
            variant: variant ? { ...variant, product: productInContext ?? variant.product } : stored.variant,
            product: productInContext ?? stored.product,
        },
        taxClass,
        taxScheme,
        taxRates,
        existing: stored.price ?? undefined,
        existingTax: stored.tax ?? undefined,
        warnings,
    };
}
