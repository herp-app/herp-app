import { Query } from "mingo";
import { eur, round4, type PriceRule, type RuleApplied } from "./types.js";

/** The category key of promotion rules (vocabulary `priceRuleCategories`). */
export const PROMOTION_CATEGORY = "promotion";

/** The stored filter's `fields` — a JSON string in the record, an object when already parsed. */
export function ruleFilterFields(rule: Pick<PriceRule, "filter">): Record<string, unknown> | undefined {
    const raw = rule.filter;
    if (!raw) {
        return undefined;
    }
    const parsed = typeof raw === "string" ? (JSON.parse(raw) as { fields?: Record<string, unknown> }) : raw;
    const fields = parsed?.fields;
    return fields && Object.keys(fields).length > 0 ? fields : undefined;
}

function dateOnly(value: Date): string {
    return value.toISOString().slice(0, 10);
}

/**
 * Whether a rule applies to a position context on a given day: active, inside its validity, and
 * its filter matches the context (a rule without filter matches everything). The context is the
 * populated position (`order.customer.*`, `variant.product.*`, `qty`, …).
 */
export function ruleApplies(rule: PriceRule, context: Record<string, unknown>, today: Date): boolean {
    if (rule.active === false) {
        return false;
    }
    const day = dateOnly(today);
    if (rule.validFrom && rule.validFrom.slice(0, 10) > day) {
        return false;
    }
    if (rule.validTo && rule.validTo.slice(0, 10) < day) {
        return false;
    }
    const fields = ruleFilterFields(rule);
    if (!fields) {
        return true;
    }
    return new Query(fields).test(context);
}

export function applicableRules(rules: ReadonlyArray<PriceRule>, context: Record<string, unknown>, today: Date): Array<PriceRule> {
    return rules
        .filter((rule) => ruleApplies(rule, context, today))
        .sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100) || a.label.localeCompare(b.label));
}

function applyOne(unitPrice: number, rule: PriceRule): number {
    switch (rule.operation) {
        case "fixedPrice":
            return rule.value;
        case "amount":
            return unitPrice + rule.value;
        case "percent":
            return unitPrice * (1 + rule.value / 100);
        default:
            return unitPrice;
    }
}

/**
 * Stacks rules on the list unit price in priority order. No minimum, no "cheapest wins":
 * `fixedPrice` replaces, `percent`/`amount` continue from the current price, `stop` ends the
 * chain, and a rule that says `allowPromotions: false` keeps every later promotion out.
 *
 * `rules` are the already applicable ones (see {@link applicableRules}) that should be applied:
 * the automatic ones plus the optional ones the user picked.
 */
export function applyRules(listUnitPrice: number, rules: ReadonlyArray<PriceRule>): { unitPrice: number; applied: Array<RuleApplied> } {
    let unitPrice = listUnitPrice;
    let promotionsAllowed = true;
    const applied: Array<RuleApplied> = [];
    for (const rule of rules) {
        if (!promotionsAllowed && rule.category === PROMOTION_CATEGORY) {
            continue;
        }
        const next = round4(applyOne(unitPrice, rule));
        applied.push({
            rule: rule._hid,
            label: rule.label,
            operation: rule.operation,
            value: rule.value,
            amount: eur(round4(next - unitPrice)),
        });
        unitPrice = next;
        if (rule.allowPromotions === false) {
            promotionsAllowed = false;
        }
        if (rule.stop) {
            break;
        }
    }
    return { unitPrice, applied };
}

/**
 * Hard conflicts the widget and the log must show: more than one automatic `fixedPrice` rule or
 * more than one `stop` rule matching the same context makes the result order-dependent.
 */
export function ruleConflicts(rules: ReadonlyArray<PriceRule>): Array<string> {
    const automatic = rules.filter((rule) => (rule.mode ?? "automatic") === "automatic");
    const conflicts: Array<string> = [];
    const fixed = automatic.filter((rule) => rule.operation === "fixedPrice");
    if (fixed.length > 1) {
        conflicts.push(`${fixed.length} fixed-price rules apply: ${fixed.map((rule) => rule.label).join(", ")}`);
    }
    const stops = automatic.filter((rule) => rule.stop);
    if (stops.length > 1) {
        conflicts.push(`${stops.length} stop rules apply: ${stops.map((rule) => rule.label).join(", ")}`);
    }
    return conflicts;
}
