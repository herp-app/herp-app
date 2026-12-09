import type { IAppFileReference } from "herp-types";
import type { HerpAppNode } from "herp-app";
import type { IEInvoiceAttachment } from "../einvoice/index.js";
import type { IInvoiceCheck, ProfileSetting } from "../mapping/invoiceFromRecords.js";
import { eInvoiceOf } from "../mapping/invoiceFromRecords.js";
import type { INodeHost } from "./host.js";
import { asRecord, nodeField } from "./host.js";

/**
 * @file Workflow node "eInvoice" (ZUGFeRD / XRechnung): turns the invoice the workflow fetched into the
 * EN 16931 e-invoice, from what its document states (the seller included, frozen when the invoice is
 * issued). It checks the business rules first; an invoice with errors is not built, and the workflow
 * blocks it with the findings. A valid invoice goes out as CII
 * XML (also parked as a file for the Add-asset node), with the Factur-X XMP and the attachment the
 * createPdf node of the pdf app embeds. Pure apart from parking the file: it reads nothing itself.
 */

export const NODE_NAME = "eInvoice";

const PROFILES: ReadonlyArray<ProfileSetting> = ["auto", "en16931", "xrechnung"];

export interface IEInvoiceConfig {
    /** auto: XRechnung when the buyer reference is a Leitweg-ID, else EN 16931. */
    profile?: string;
}

export interface IEInvoiceInputs {
    /** The invoice record with its document. */
    invoice?: unknown;
}

export interface IEInvoiceOutputs extends Record<string, unknown> {
    valid: boolean;
    profile: string;
    xml: string;
    /** The XML as a parked file for the core's Add-asset node; null when the invoice is not valid. */
    xmlFile: IAppFileReference | null;
    filename: string;
    xmp: string;
    attachments: IEInvoiceAttachment[];
    /** The findings in the shape of the invoice's field invoiceChecks. */
    checks: IInvoiceCheck[];
}

/** The slices of the app this node needs (mockable in specs). */
export interface IEInvoiceHost extends INodeHost {
    file(data: Buffer, options: { filename: string; contentType?: string; ttlMs?: number }): Promise<IAppFileReference>;
}

export function registerEInvoiceNode(host: IEInvoiceHost): HerpAppNode<IEInvoiceInputs, IEInvoiceOutputs, IEInvoiceConfig> {
    const node = host.node<IEInvoiceInputs, IEInvoiceOutputs, IEInvoiceConfig>({
        name: NODE_NAME,
        label: "E-invoice (ZUGFeRD / XRechnung)",
        description: "Checks an invoice against the EN 16931 rules and builds its e-invoice: CII XML, profile EN 16931 "
            + "(ZUGFeRD / Factur-X) or XRechnung, with the XMP and the attachment for the PDF/A-3 invoice of the pdf app",
        icon: "receipt_long",
        configuration: {
            profile: nodeField("profile", "enumeration", "Profile", true, {
                description: "Automatic: XRechnung when the buyer reference is a Leitweg-ID, EN 16931 otherwise",
                items: { auto: "Automatic", en16931: "EN 16931 (ZUGFeRD / Factur-X)", xrechnung: "XRechnung" },
            } as Record<string, unknown>),
        },
        inputs: {
            invoice: nodeField("invoice", "unknown", "Invoice"),
        },
        outputs: {
            valid: nodeField("valid", "boolean", "Without errors"),
            profile: nodeField("profile", "string", "Profile"),
            xml: nodeField("xml", "string", "XML"),
            xmlFile: nodeField("xmlFile", "unknown", "XML file", true),
            filename: nodeField("filename", "string", "File name"),
            xmp: nodeField("xmp", "string", "XMP"),
            attachments: nodeField("attachments", "unknown", "Attachments for the PDF"),
            checks: nodeField("checks", "unknown", "Findings"),
        },
    });

    node.onExecute(async (request) => {
        const invoice = asRecord(request.inputs.invoice);
        if (!invoice) {
            throw new Error(`Node "${NODE_NAME}": input "invoice" must be the invoice record`);
        }
        const configured = request.config?.profile;
        const setting = PROFILES.find((profile) => profile === configured) ?? "auto";
        const result = eInvoiceOf(invoice, setting);
        const xmlFile = result.valid
            ? await host.file(Buffer.from(result.xml, "utf8"), { filename: result.filename, contentType: "application/xml" })
            : null;
        return { outputs: { ...result, xmlFile } };
    });

    return node;
}
