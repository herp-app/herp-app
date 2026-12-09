import type { HerpAppNode } from "herp-app";
import type { INodeHost } from "../nodes/host.js";
import { asRecord, asString, measureAmount, measureUnit, nodeField } from "../nodes/host.js";
import type { IGiroCodeResult } from "./girocode.js";
import { giroCode } from "./girocode.js";

/**
 * @file Workflow node "paymentQr": the GiroCode text of an invoice for the invoice template. Pure:
 * the workflow fetched the invoice, whose document states the seller's bank, the payment terms and
 * the amount due; the text goes out and the template's qrCode block draws it. An invoice that is not paid by credit transfer gets an empty text and the reason.
 */

export const NODE_NAME = "paymentQr";

/** Payment means that are paid by a credit transfer the payer starts. */
const TRANSFER_MEANS = new Set(["sepaCreditTransfer", "creditTransfer"]);

export interface IPaymentQrInputs {
    /** The invoice record with its document. */
    invoice?: unknown;
    /** What the transfer shall say. Default: the invoice number. */
    remittance?: unknown;
}

export interface IPaymentQrOutputs extends Record<string, unknown> {
    text: string;
    reason: string;
}

/** The GiroCode of an invoice, or an empty text and why there is none. */
export function paymentQrOf(invoice: Record<string, unknown>, remittance?: string): IGiroCodeResult {
    const document = asRecord(invoice.document) ?? {};
    const seller = asRecord(document.seller);
    if (!seller) {
        return { text: "", reason: "no seller" };
    }
    if (invoice.invoiceType === "creditNote") {
        return { text: "", reason: "a credit note is not paid by the buyer" };
    }
    const means = asString(asRecord(document.paymentTerms)?.paymentMeans);
    if (means && !TRANSFER_MEANS.has(means)) {
        return { text: "", reason: `the invoice is paid by ${means}` };
    }
    const totals = asRecord(document.totals) ?? {};
    const payable = measureAmount(totals.payableAmount);
    const amount = payable ?? (measureAmount(totals.grossTotal) ?? 0) - (measureAmount(totals.prepaidAmount) ?? 0);
    return giroCode({
        beneficiary: asString(seller.bankAccountHolder) ?? asString(seller.partyName) ?? "",
        iban: asString(seller.bankIban) ?? "",
        bic: asString(seller.bankBic),
        amount,
        currency: measureUnit(totals.payableAmount) ?? asString(document.currency) ?? "EUR",
        remittance: remittance ?? asString(invoice.invoiceNumber) ?? "",
    });
}

export function registerPaymentQrNode(host: INodeHost): HerpAppNode<IPaymentQrInputs, IPaymentQrOutputs, Record<string, unknown>> {
    const node = host.node<IPaymentQrInputs, IPaymentQrOutputs, Record<string, unknown>>({
        name: NODE_NAME,
        label: "Payment QR code",
        description: "The GiroCode text of an invoice (EPC QR code for a SEPA credit transfer), for the qrCode block of the "
            + "invoice template. Empty for a credit note, a direct debit or nothing to pay, with the reason",
        icon: "qr_code_2",
        inputs: {
            invoice: nodeField("invoice", "unknown", "Invoice"),
            remittance: nodeField("remittance", "string", "Remittance text", true, {
                description: "What the payer's transfer says. Empty means the invoice number",
            }),
        },
        outputs: {
            text: nodeField("text", "string", "Code text"),
            reason: nodeField("reason", "string", "Why there is no code", true),
        },
    });

    node.onExecute(async ({ inputs }) => {
        const invoice = asRecord(inputs.invoice);
        if (!invoice) {
            throw new Error(`Node "${NODE_NAME}": input "invoice" must be the invoice record`);
        }
        const result = paymentQrOf(invoice, asString(inputs.remittance));
        return { outputs: { text: result.text, reason: result.reason ?? "" } };
    });

    return node;
}
