import type { IListResponse, IValues, RestApiQueryString } from "herp-types";
import type { ResolutionContext } from "./resolve.js";
import { taxSchemeOf, type TaxSchemeFacts } from "./tax.js";
import type { CalculatedPrice, InlinePosition, Measure, PriceDocument, PriceRule, PriceTable, ResolveRequest, TableLevel, TaxDocument, TaxRate, TaxScheme } from "./types.js";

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

export function hidOf(value: Ref | IValues): string | undefined {
    if (!value) return undefined;
    if (typeof value === "string") return value;
    return typeof value._hid === "string" ? value._hid : undefined;
}

function isPopulated<T extends IValues>(value: Ref | T): value is T {
    return typeof value === "object" && value !== null && "_hid" in value && Object.keys(value).length > 1;
}

function filterOf(fields: Record<string, unknown>): string {
    return JSON.stringify({ _hid: "", fields: { deleted: { $ne: true }, ...fields } });
}

/**
 * The calculation an article stores next to its set tiers (`priceTable.calculated`) as a level of
 * its own: the article's price when it has no set tiers, a visible alternative when it has.
 */
function storedCalculation(source: "variantCalculated" | "productCalculated", ref: string | undefined, table: PriceTable | undefined): TableLevel {
    const calculated = table?.calculated;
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
 * A referenced record: the populated object when the parent brought it, else fetched. A reference
 * that cannot be loaded (deleted, no permission) becomes a warning, not a failed resolution —
 * the price is then resolved with what is there.
 */
async function record<T extends IValues>(client: PricingClient, value: Ref | T, populateLevel: number, warnings: Array<string>): Promise<T | undefined> {
    if (isPopulated<T>(value)) return value;
    const hid = hidOf(value);
    if (!hid) return undefined;
    try {
        return await client.getRaw<T>(hid, { populateLevel });
    } catch (error) {
        warnings.push(`could not load ${hid}: ${error instanceof Error ? error.message : String(error)}`);
        return undefined;
    }
}

/**
 * Loads everything `resolvePrice` needs for one position: the populated position (or the inline
 * shape of an unsaved one), the four table levels, the active rules, the tax matrix rows of the
 * article's class. Read-only; the workflow writes.
 */
export async function loadContext(client: PricingClient, request: ResolveRequest, now = new Date()): Promise<ResolutionContext> {
    const warnings: Array<string> = [];

    // The record when saved, the inline shape for a new position — and for a saved one the form
    // may hold newer values than the record (the user is editing), so inline values win.
    const inline: InlinePosition = request.position ?? {};
    let position: PositionRecord = request.positionHid
        ? await client.getRaw<PositionRecord>(request.positionHid, { populateLevel: 3 })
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

    // An order position belongs to an order, an inquiry position to an inquiry; the customer
    // comes from whichever document there is (an inquiry with a new, unsaved customer has none).
    const order = await record<OrderRecord>(client, position.order, 2, warnings);
    const inquiry = order ? undefined : await record<InquiryRecord>(client, position.inquiry, 2, warnings);
    const customer = await record<CustomerRecord>(client, order?.customer ?? inquiry?.customer?.existingCustomer, 1, warnings);
    // An inquiry for a customer who is not a record yet: the scheme follows from the details the
    // same way the customer workflow will derive it once the record exists.
    const details = customer ? undefined : inquiry?.customer?.customerDetails ?? undefined;
    const taxScheme = customer?.taxScheme ?? (details ? taxSchemeOf(details) : undefined);
    const variant = await record<ArticleRecord>(client, position.variant, 2, warnings);
    const product = await record<ProductRecord>(client, variant?.product ?? position.product, 1, warnings);

    const variantHid = hidOf(variant);
    const productHid = hidOf(product);
    const customerHid = hidOf(customer);

    // A provider's tiers for this very position, ranked by what they were computed from: the
    // position's own calculation beats everything, an article's calculation ranks behind that
    // article's set tiers. Their identity goes into the context hash: a recomputation (new
    // quantity, new attributes, another calculation) is a new price even when nothing else moved.
    const calculated = position.calculatedPrice;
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
        const infos = (await client.listRaw<CustomerArticleInfo>("masterdata", "customerArticleInfo", {
            filter: filterOf({ product: { $eq: productHid } }),
            limit: 200,
        })).data;
        const forCustomer = infos.filter((info) => customerHid && hidOf(info.customer) === customerHid);
        const variantInfo = forCustomer.find((info) => variantHid && hidOf(info.variant) === variantHid);
        const productInfo = forCustomer.find((info) => !hidOf(info.variant));
        levels.push({ source: "customerVariantTable", ref: hidOf(variantInfo) ?? "", table: variantInfo?.priceTable });
        levels.push({ source: "customerProductTable", ref: hidOf(productInfo) ?? "", table: productInfo?.priceTable });
    }
    // Per article level: the set tiers, then the level's calculation — computed for this position
    // when the provider did, else as stored at the article by the last article run.
    levels.push({ source: "variantTable", ref: variantHid ?? "", table: variant?.priceTable });
    levels.push(...calculatedAt("variant"), storedCalculation("variantCalculated", variantHid, variant?.priceTable));
    levels.push({ source: "productTable", ref: productHid ?? "", table: product?.priceTable });
    levels.push(...calculatedAt("product"), storedCalculation("productCalculated", productHid, product?.priceTable));

    const rules = (await client.listRaw<PriceRule & IValues>("ordermanagement", "priceRule", {
        filter: filterOf({ active: { $ne: false } }),
        limit: 500,
    })).data;

    const taxClass = hidOf(variant?.tax) ?? hidOf(product?.tax);
    // The whole matrix: rows for this class and rows for every class (no class named) both count,
    // and it is a handful of records.
    const taxRates = (await client.listRaw<TaxRate & IValues>("masterdata", "taxRate", { limit: 500 })).data;
    if (!taxClass && (variantHid || productHid)) {
        warnings.push("article has no tax class");
    }

    const productType = product ? await record<IValues>(client, product.productType, 0, warnings) : undefined;
    const documentDate = order?.createdAt ? new Date(order.createdAt) : inquiry?.createdAt ? new Date(inquiry.createdAt) : now;

    return {
        variant: variantHid,
        product: productHid,
        customer: customerHid,
        qty: qtyOf(position.qty),
        documentDate,
        today: now,
        levels,
        calculatedHash,
        rules,
        filterContext: {
            ...position,
            qty: position.qty,
            order: order ? { ...order, customer: customer ?? order.customer } : position.order,
            inquiry: inquiry ? { ...inquiry, customer: { ...(inquiry.customer ?? {}), existingCustomer: customer ?? inquiry.customer?.existingCustomer } } : position.inquiry,
            customer,
            variant: variant ? { ...variant, product: product ? { ...product, productType: productType ?? product.productType } : variant.product } : position.variant,
            product: product ? { ...product, productType: productType ?? product.productType } : position.product,
        },
        taxClass,
        taxScheme,
        taxRates,
        existing: position.price ?? undefined,
        existingTax: position.tax ?? undefined,
        warnings,
    };
}
