import type { EInvoiceProfile } from "./model.js";
import { keep, leaf, serializeFragment, type IXmlElement } from "./xml.js";

/**
 * @file The Factur-X / ZUGFeRD metadata for the PDF/A-3 invoice: the XMP descriptions and the data of the
 * embedded XML attachment. Contract with the pdf app: it writes the whole XMP packet (xpacket, x:xmpmeta,
 * rdf:RDF with the rdf namespace, pdfaid part 3 / conformance B, dc, xmp, pdf producer) and inserts the
 * string of buildFacturXXmp() as it is inside rdf:RDF. The descriptions use the rdf prefix of that packet,
 * declare their own namespaces, carry rdf:about="" and hold only the fx values and the PDF/A extension
 * schema: the pdf app refuses pdfaid, dc:title, the xmp dates and pdf:Producer, which it writes itself.
 * The order (fx first) is that of the reference fragment of the pdf app that passed veraPDF and Mustang.
 * eInvoiceAttachment() returns the attachment object the pdf app takes: file name, UTF-8 content, MIME
 * type text/xml and the relationship "Alternative" (profiles EN 16931 and XRECHNUNG).
 */

/** The namespace of the Factur-X XMP properties (prefix fx), shared by Factur-X 1.0 and ZUGFeRD 2.x. */
export const FACTURX_NAMESPACE = "urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#";

export type FacturXConformanceLevel = "EN 16931" | "XRECHNUNG";
export type EInvoiceFileName = "factur-x.xml" | "xrechnung.xml";

export interface IFacturXXmpOptions {
    conformanceLevel: FacturXConformanceLevel;
    documentFileName: EInvoiceFileName;
    documentType: "INVOICE";
}

/** The attachment object of the pdf app that embeds the XML as associated file of the PDF/A-3. */
export interface IEInvoiceAttachment {
    filename: EInvoiceFileName;
    /** the CII XML as UTF-8 text */
    content: string;
    mimeType: "text/xml";
    description: string;
    /** the AFRelationship of the associated file */
    relationship: "Alternative";
    /** ISO date-time of the file's last change, when the caller wants one */
    modDate?: string;
}

const PROPERTIES: Array<[name: string, description: string]> = [
    ["DocumentFileName", "The name of the embedded XML document"],
    ["DocumentType", "The type of the hybrid document in capital letters, e.g. INVOICE or ORDER"],
    ["Version", "The actual version of the standard applying to the embedded XML document"],
    ["ConformanceLevel", "The conformance level of the embedded XML document"],
];

function extensionSchemaDescription(): IXmlElement {
    const description = keep(
        "rdf:Description",
        keep(
            "pdfaExtension:schemas",
            keep(
                "rdf:Bag",
                withAttributes(keep(
                    "rdf:li",
                    leaf("pdfaSchema:schema", "Factur-X PDFA Extension Schema"),
                    leaf("pdfaSchema:namespaceURI", FACTURX_NAMESPACE),
                    leaf("pdfaSchema:prefix", "fx"),
                    keep(
                        "pdfaSchema:property",
                        keep(
                            "rdf:Seq",
                            PROPERTIES.map(([name, text]) => withAttributes(keep(
                                "rdf:li",
                                leaf("pdfaProperty:name", name),
                                leaf("pdfaProperty:valueType", "Text"),
                                leaf("pdfaProperty:category", "external"),
                                leaf("pdfaProperty:description", text),
                            ), [["rdf:parseType", "Resource"]])),
                        ),
                    ),
                ), [["rdf:parseType", "Resource"]]),
            ),
        ),
    );
    return withAttributes(description, [
        ["rdf:about", ""],
        ["xmlns:pdfaExtension", "http://www.aiim.org/pdfa/ns/extension/"],
        ["xmlns:pdfaSchema", "http://www.aiim.org/pdfa/ns/schema#"],
        ["xmlns:pdfaProperty", "http://www.aiim.org/pdfa/ns/property#"],
    ]);
}

function withAttributes(element: IXmlElement, attributes: Array<[string, string]>): IXmlElement {
    element.attributes = attributes;
    return element;
}

/**
 * The XMP descriptions of a Factur-X / ZUGFeRD invoice: the PDF/A extension schema that declares the fx
 * properties, and the fx values. Returns only rdf:Description elements for the pdf app to insert into its
 * rdf:RDF.
 */
export function buildFacturXXmp(options: IFacturXXmpOptions): string {
    const values = withAttributes(keep(
        "rdf:Description",
        leaf("fx:DocumentType", options.documentType),
        leaf("fx:DocumentFileName", options.documentFileName),
        leaf("fx:Version", "1.0"),
        leaf("fx:ConformanceLevel", options.conformanceLevel),
    ), [["rdf:about", ""], ["xmlns:fx", FACTURX_NAMESPACE]]);
    return serializeFragment(values, extensionSchemaDescription());
}

/** The XMP options of a profile: EN 16931 goes as factur-x.xml, XRechnung as xrechnung.xml (ZUGFeRD 2.1+). */
export function facturXXmpOptions(profile: EInvoiceProfile): IFacturXXmpOptions {
    return profile === "xrechnung"
        ? { conformanceLevel: "XRECHNUNG", documentFileName: "xrechnung.xml", documentType: "INVOICE" }
        : { conformanceLevel: "EN 16931", documentFileName: "factur-x.xml", documentType: "INVOICE" };
}

/** The attachment object the pdf app embeds next to the XMP, with the XML of buildCii() as content. */
export function eInvoiceAttachment(profile: EInvoiceProfile, xml: string, modDate?: string): IEInvoiceAttachment {
    const attachment: IEInvoiceAttachment = profile === "xrechnung"
        ? { filename: "xrechnung.xml", content: xml, mimeType: "text/xml", description: "XRechnung invoice (EN 16931 CIUS XRechnung 3.0)", relationship: "Alternative" }
        : { filename: "factur-x.xml", content: xml, mimeType: "text/xml", description: "Factur-X/ZUGFeRD invoice (EN 16931)", relationship: "Alternative" };
    return modDate === undefined ? attachment : { ...attachment, modDate };
}
