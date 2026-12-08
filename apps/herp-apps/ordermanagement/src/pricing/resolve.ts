import { contextHash } from "./contextHash.js";
import { applicableRules, applyRules, ruleConflicts } from "./rules.js";
import { chooseTable, selectTier, setTiers } from "./tiers.js";
import { DEFAULT_TAX_SCHEME, lookupTaxRate, taxDocument } from "./tax.js";
import {
    eur, round2, round4,
    type PriceCandidate, type PriceChoice, type PriceDocument, type PriceRule, type ResolveResult,
    type TableLevel, type TaxDocument, type TaxRate, type TaxScheme,
} from "./types.js";

/**
 * @file The resolution of one position's price: the source, the tier, the rules, the tax and
 * whether anything changed against what is frozen. Pure: `loadContext` loads, the workflow writes.
 */

/** Everything a resolution needs, loaded by `loadContext` or built from an inline position. */
export interface ResolutionContext {
    variant?: string;
    product?: string;
    customer?: string;
    qty: number;
    /** Order date (createdAt) or today for an unsaved position. */
    documentDate: Date;
    today: Date;
    /** The price levels, most specific first (see `PriceSource` for the order). */
    levels: Array<TableLevel>;
    /** Identity of the position's own provided prices (provider, key, input hash); a new computation re-prices. */
    providedHash?: string | null;
    /** The provided prices with a condition that the position meets, by `<provider>:<key>`; a change re-prices. */
    conditionalHash?: string | null;
    /** Every active rule; applicability is decided here. */
    rules: Array<PriceRule>;
    /** The populated position the rule filters run against. */
    filterContext: Record<string, unknown>;
    taxClass?: string;
    taxScheme?: TaxScheme;
    taxRates: Array<TaxRate>;
    /** The position's current frozen price, if any. */
    existing?: Partial<PriceDocument> | null;
    /** The position's current frozen tax, if any. */
    existingTax?: Partial<TaxDocument> | null;
    /**
     * The plain unit and total numbers an order position keeps next to its price (`unitPrice`,
     * `totalPrice`), as stored. Absent for a record without them (an inquiry position).
     */
    existingNumbers?: { unitPrice: number | null; totalPrice: number | null };
    /** Names of what the log should know about (conflicts, missing matrix rows). */
    warnings?: Array<string>;
}

/** Whether the frozen tax is the one just resolved — both absent counts as the same. */
function sameTax(frozen: Partial<TaxDocument> | null | undefined, resolved: TaxDocument | null): boolean {
    // No frozen tax, or an empty document: the same only while none is resolved either.
    if (!frozen || typeof frozen.rate !== "number") return resolved === null;
    if (!resolved) return false;
    return frozen.taxClass === resolved.taxClass
        && frozen.taxScheme === resolved.taxScheme
        && frozen.rate === resolved.rate
        && frozen.taxKey === resolved.taxKey
        && frozen.amount?.amount === resolved.amount.amount;
}

function existingChoice(existing: Partial<PriceDocument> | null | undefined): PriceChoice | undefined {
    if (!existing?.manual || !existing.source) {
        return undefined;
    }
    return {
        source: existing.source,
        sourceRef: existing.sourceRef,
        optionalRules: existing.rulesApplied?.map((applied) => applied.rule) ?? [],
        manualUnitPrice: existing.source === "manual" ? existing.unitPrice?.amount : undefined,
        note: existing.note,
    };
}

/**
 * Resolves the price of one position. Pure: the caller loads the context and writes the result.
 *
 * - The most specific level with tiers is the source; all levels stay visible as candidates.
 * - Automatic rules stack on the list price; optional ones are offered (and applied when chosen).
 * - A manual choice (`existing.manual` or `choice`) wins as long as its source is still a
 *   candidate; `force` drops it.
 * - `changed` compares the context hash with the existing one, so the workflow writes only when
 *   variant, quantity, customer, document date, rule state, the position's provided prices or the
 *   choice moved — or when the TAX came out different from the frozen one (see `sameTax`), or the
 *   plain unit and total numbers of an order position differ from the price.
 */
export function resolvePrice(context: ResolutionContext, choice?: PriceChoice, force = false): ResolveResult {
    const warnings = context.warnings ?? [];
    const effectiveChoice = force ? choice : (choice ?? existingChoice(context.existing));
    const { chosen: automatic, candidates } = chooseTable(context.levels, context.qty);

    const applicable = applicableRules(context.rules, context.filterContext, context.today);
    warnings.push(...ruleConflicts(applicable));
    const offers = applicable
        .filter((rule) => rule.mode === "optional")
        .map((rule) => ({ _hid: rule._hid, label: rule.label, operation: rule.operation, value: rule.value }));

    const hash = contextHash({
        variant: context.variant,
        product: context.product,
        customer: context.customer,
        qty: context.qty,
        documentDate: context.documentDate.toISOString().slice(0, 10),
        rules: applicable,
        choice: effectiveChoice,
        provided: context.providedHash,
        conditional: context.conditionalHash,
    });
    const unchanged = context.existing?.contextHash === hash && !force;

    // The chosen source: the manual choice while it is still a candidate, else the automatic one.
    let chosen: PriceCandidate | undefined = automatic;
    let manual = false;
    let listUnitPrice: number | undefined;
    if (effectiveChoice?.source === "manual" && typeof effectiveChoice.manualUnitPrice === "number") {
        chosen = { source: "manual", sourceRef: "", listUnitPrice: effectiveChoice.manualUnitPrice };
        listUnitPrice = effectiveChoice.manualUnitPrice;
        manual = true;
    } else if (effectiveChoice?.source) {
        const picked = candidates.find((candidate) => candidate.source === effectiveChoice.source && (!effectiveChoice.sourceRef || candidate.sourceRef === effectiveChoice.sourceRef));
        if (picked) {
            chosen = picked;
            manual = true;
        } else if (context.existing?.manual) {
            warnings.push(`manual source ${effectiveChoice.source} is no longer a candidate, fell back to ${automatic?.source ?? "none"}`);
        }
    }
    if (!manual && (effectiveChoice?.optionalRules?.length || effectiveChoice?.note)) {
        manual = true;
    }

    if (!chosen) {
        return {
            changed: !unchanged && context.existing?.source !== undefined,
            price: null, tax: null, candidates, offers, unitPrice: null, totalPrice: null,
            reason: context.variant || context.product ? "no price table on any level" : "position has no variant or product",
        };
    }

    if (listUnitPrice === undefined) {
        const level = context.levels.find((entry) => entry.source === chosen?.source && entry.ref === chosen?.sourceRef);
        const tier = selectTier(setTiers(level?.table), context.qty);
        listUnitPrice = tier?.price.amount ?? chosen.listUnitPrice ?? 0;
        chosen = { ...chosen, tierQty: tier?.qty, listUnitPrice };
    }

    const optional = new Set(effectiveChoice?.optionalRules ?? []);
    const toApply = applicable.filter((rule) => (rule.mode ?? "automatic") === "automatic" || optional.has(rule._hid));
    const { unitPrice, applied } = manual && chosen.source === "manual"
        ? { unitPrice: listUnitPrice, applied: [] }
        : applyRules(listUnitPrice, toApply);

    const total = round2(unitPrice * context.qty);
    const price: PriceDocument = {
        source: chosen.source,
        sourceRef: chosen.sourceRef || undefined,
        basis: chosen.basis,
        sourceLabel: chosen.source === "provided" ? chosen.label : undefined,
        tierQty: chosen.tierQty,
        listUnitPrice: eur(round4(listUnitPrice)),
        rulesApplied: applied,
        unitPrice: eur(round4(unitPrice)),
        totalPrice: eur(total),
        manual,
        note: effectiveChoice?.note ?? (manual ? context.existing?.note : undefined),
        contextHash: hash,
        resolvedAt: context.today.toISOString(),
    };
    if (manual && chosen.source === "manual" && !price.note) {
        warnings.push("manual price without a note");
    }

    // Without a class only a row for every class can match (an EU business stays tax-free whatever
    // the article); the missing class itself is already on the warnings.
    const scheme = context.taxScheme ?? DEFAULT_TAX_SCHEME;
    const rate = lookupTaxRate(context.taxRates, context.taxClass, scheme, context.documentDate);
    const tax: TaxDocument | null = rate ? taxDocument(rate, total, context.taxClass) : null;
    if (!rate) {
        warnings.push(`no tax rate for class ${context.taxClass ?? "(none)"}, scheme ${scheme}`);
    }

    // The plain numbers of an order position follow the price. A form can save a new price without
    // them, and when the tax stays the same (a tax-free customer) nothing else would rewrite them.
    const numbers = context.existingNumbers;
    const staleNumbers = numbers !== undefined && (numbers.unitPrice !== price.unitPrice.amount || numbers.totalPrice !== total);

    return {
        // The hash covers what the PRICE depends on, not the tax: a position frozen before its
        // article had a tax class — or before the matrix had its row, or the customer its scheme —
        // would otherwise keep its missing or stale tax forever. So a tax that comes out
        // different is a change of its own.
        changed: !unchanged || !sameTax(context.existingTax, tax) || staleNumbers,
        price,
        tax,
        candidates,
        offers,
        unitPrice: price.unitPrice.amount,
        totalPrice: total,
    };
}
