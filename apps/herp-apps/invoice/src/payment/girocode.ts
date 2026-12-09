/**
 * @file The GiroCode: the QR code of the European Payments Council (EPC069-12, version 002) that a
 * banking app scans to fill in a SEPA credit transfer. This file builds its text from the
 * beneficiary, the IBAN, the amount and the remittance text, or says why an invoice gets no code.
 * The pdf app draws the text with its qrCode block (error correction M, as the standard asks).
 */

/** What the code is made of. */
export interface IGiroCodeInput {
    /** The account holder, at most 70 characters. */
    beneficiary: string;
    iban: string;
    /** Optional in version 002 inside the EEA. A malformed BIC is left out. */
    bic?: string;
    /** The amount to pay. Rounded to cents. */
    amount: number;
    currency: string;
    /** What the payer's transfer says, at most 140 characters. Usually the invoice number. */
    remittance: string;
}

/** The text of the code, or an empty text and why there is none. */
export interface IGiroCodeResult {
    text: string;
    reason?: string;
}

const MAX_BYTES = 331;
const MAX_AMOUNT = 999_999_999.99;

/** Whether an IBAN has the right shape and its mod 97 check digits are right. Spaces are ignored. */
export function isValidIban(raw: string): boolean {
    const iban = normalizeIban(raw);
    if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(iban)) {
        return false;
    }
    const rearranged = iban.slice(4) + iban.slice(0, 4);
    let remainder = 0;
    for (const char of rearranged) {
        const digits = /[A-Z]/.test(char) ? String(char.charCodeAt(0) - 55) : char;
        for (const digit of digits) {
            remainder = (remainder * 10 + Number(digit)) % 97;
        }
    }
    return remainder === 1;
}

function normalizeIban(raw: string): string {
    return raw.replace(/\s+/g, "").toUpperCase();
}

function validBic(raw: string | undefined): string {
    const bic = (raw ?? "").replace(/\s+/g, "").toUpperCase();
    return /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(bic) ? bic : "";
}

/** The first `max` characters (code points, so a character is never cut in half). */
function cut(text: string, max: number): string {
    return Array.from(text).slice(0, max).join("");
}

function lines(beneficiary: string, iban: string, bic: string, amount: string, remittance: string): string {
    // Purpose (line 9) and structured reference (line 10) stay empty: the remittance is unstructured.
    return ["BCD", "002", "1", "SCT", bic, beneficiary, iban, amount, "", "", remittance].join("\n");
}

/** The GiroCode of a credit transfer, or an empty text and the reason when there is none. */
export function giroCode(input: IGiroCodeInput): IGiroCodeResult {
    const cents = Math.round((input.amount + Number.EPSILON) * 100);
    if (!(cents > 0)) {
        return { text: "", reason: "nothing to pay" };
    }
    if (cents / 100 > MAX_AMOUNT) {
        return { text: "", reason: "the amount is above 999999999.99" };
    }
    if (input.currency.trim().toUpperCase() !== "EUR") {
        return { text: "", reason: "the currency is not EUR" };
    }
    const beneficiary = input.beneficiary.replace(/\s+/g, " ").trim();
    if (!beneficiary) {
        return { text: "", reason: "the seller has no name" };
    }
    if (!input.iban.trim()) {
        return { text: "", reason: "the seller has no IBAN" };
    }
    if (!isValidIban(input.iban)) {
        return { text: "", reason: "the IBAN of the seller is not valid" };
    }

    const amount = `EUR${(cents / 100).toFixed(2)}`;
    const iban = normalizeIban(input.iban);
    const bic = validBic(input.bic);
    let name = cut(beneficiary, 70);
    let remittance = cut(input.remittance.replace(/\s+/g, " ").trim(), 140);
    // Multi-byte characters can push the payload over the limit: the remittance gives way first,
    // then the name.
    while (Buffer.byteLength(lines(name, iban, bic, amount, remittance), "utf8") > MAX_BYTES) {
        if (remittance.length > 0) {
            remittance = cut(remittance, Array.from(remittance).length - 1);
        } else {
            name = cut(name, Array.from(name).length - 1);
        }
    }
    return { text: lines(name, iban, bic, amount, remittance) };
}
