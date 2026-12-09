import { roundHalfUp, toCents } from "./format.js";

/**
 * @file Helpers for invoices whose prices include VAT. EN 16931 only knows net amounts, so the caller
 * takes the tax of each rate group out of the group's gross sum once (taxFromGross, the same formula as
 * the gross mode of ordermanagement: round2(G x r / (100 + r))), and spreads the group net over its lines
 * and charges with distributeNet. The line nets then add up to the group net exactly (BR-CO-10, BR-CO-13,
 * BR-S-08), and netPriceFromLine gives each line the unit price that matches its net. The group tax may differ by a cent from taxable x rate (BR-CO-17); the official schematron
 * tolerates that, see check.ts.
 */

/** The rate in hundredths of a percent, e.g. 19 -> 1900, 7.7 -> 770. */
function rateBasisPoints(rate: number): number {
    const points = Math.round(rate * 100);
    if (!Number.isFinite(rate) || rate < 0 || Math.abs(points - rate * 100) > 1e-6) {
        throw new Error(`The VAT rate ${String(rate)} must be a number >= 0 with at most two decimals`);
    }
    return points;
}

/** Integer division rounded half away from zero. */
function divideRounded(numerator: number, denominator: number): number {
    const sign = Math.sign(numerator) * Math.sign(denominator);
    const absNumerator = Math.abs(numerator);
    const absDenominator = Math.abs(denominator);
    const quotient = Math.floor(absNumerator / absDenominator);
    const remainder = absNumerator - quotient * absDenominator;
    return sign * (remainder * 2 >= absDenominator ? quotient + 1 : quotient);
}

/** The VAT contained in a gross amount of one rate group, rounded once to cents. */
export function taxFromGross(grossTotal: number, rate: number): number {
    const points = rateBasisPoints(rate);
    return divideRounded(toCents(grossTotal) * points, 10000 + points) / 100;
}

/** The net unit price of a gross unit price, with four decimals. */
export function netPriceFromGross(grossUnitPrice: number, rate: number): number {
    return roundHalfUp((grossUnitPrice * 100) / (100 + rate), 4);
}

/**
 * The net unit price (BT-146) of a line whose net amount came from distributeNet: line net / quantity x
 * base quantity, with four decimals. Unlike netPriceFromGross it keeps quantity x price equal to the line
 * net, which receivers and Mustang recompute without slack (PEPPOL-EN16931-R120 allows 0.02).
 */
export function netPriceFromLine(lineNet: number, quantity: number, baseQuantity = 1): number {
    if (!Number.isFinite(quantity) || quantity === 0) {
        throw new Error(`The quantity ${String(quantity)} cannot carry a unit price`);
    }
    return roundHalfUp((lineNet * baseQuantity) / quantity, 4);
}

/**
 * Spreads the net amount of one rate group over its gross amounts (lines and charges of the group, in
 * order). Each amount gets its own rounded net; the cents that are left over go, one each, to the amounts
 * that rounding moved the most, so the result adds up to targetNet exactly. Throws when that would move
 * an amount by more than one cent: then the target does not belong to these gross amounts.
 */
export function distributeNet(grossAmounts: number[], rate: number, targetNet: number): number[] {
    const points = rateBasisPoints(rate);
    const exact = grossAmounts.map((gross) => (toCents(gross) * 10000) / (10000 + points));
    const rounded = grossAmounts.map((gross) => divideRounded(toCents(gross) * 10000, 10000 + points));
    let remaining = toCents(targetNet) - rounded.reduce((sum, cents) => sum + cents, 0);
    if (Math.abs(remaining) > grossAmounts.length) {
        throw new Error(`The net ${String(targetNet)} cannot be spread over the gross amounts ${grossAmounts.join(", ")} at ${String(rate)} %`);
    }
    // exact - rounded: positive when rounding cut the amount down, negative when it pushed it up.
    const order = rounded.map((cents, index) => ({ index, cut: exact[index] - cents }));
    order.sort((a, b) => (remaining > 0 ? b.cut - a.cut : a.cut - b.cut) || a.index - b.index);
    const step = Math.sign(remaining);
    for (const entry of order) {
        if (remaining === 0) {
            break;
        }
        rounded[entry.index] += step;
        remaining -= step;
    }
    return rounded.map((cents) => cents / 100);
}
