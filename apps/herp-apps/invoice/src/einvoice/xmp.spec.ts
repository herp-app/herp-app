import { describe, expect, it } from "@jest/globals";
import { readXml, textAt, type IReadElement } from "./testing/readXml.js";
import { buildFacturXXmp, eInvoiceAttachment, facturXXmpOptions, FACTURX_NAMESPACE } from "./xmp.js";

/**
 * @file Specs for the Factur-X XMP descriptions and the attachment metadata the pdf app embeds.
 */

const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";

/** Wraps the descriptions into the packet the pdf app writes around them. */
function inPacket(descriptions: string): IReadElement {
    return readXml(`<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="${RDF}">${descriptions}</rdf:RDF></x:xmpmeta>`);
}

function descriptions(xmp: string): IReadElement[] {
    const rdf = inPacket(xmp).children[0];
    expect(rdf.name).toBe("rdf:RDF");
    return rdf.children;
}

describe("buildFacturXXmp", () => {
    it("returns only rdf:Description elements, no packet, no rdf:RDF and no XML declaration", () => {
        const xmp = buildFacturXXmp({ conformanceLevel: "EN 16931", documentFileName: "factur-x.xml", documentType: "INVOICE" });
        expect(xmp).not.toContain("<?xpacket");
        expect(xmp).not.toContain("<?xml");
        expect(xmp).not.toContain("rdf:RDF");
        expect(xmp).not.toContain("x:xmpmeta");
        expect(descriptions(xmp).map((element) => element.name)).toEqual(["rdf:Description", "rdf:Description"]);
    });

    it("declares the Factur-X extension schema as PDF/A-3 requires", () => {
        const [, schema] = descriptions(buildFacturXXmp({ conformanceLevel: "EN 16931", documentFileName: "factur-x.xml", documentType: "INVOICE" }));
        expect(schema.attributes["rdf:about"]).toBe("");
        expect(schema.attributes["xmlns:pdfaExtension"]).toBe("http://www.aiim.org/pdfa/ns/extension/");
        expect(schema.attributes["xmlns:pdfaSchema"]).toBe("http://www.aiim.org/pdfa/ns/schema#");
        expect(schema.attributes["xmlns:pdfaProperty"]).toBe("http://www.aiim.org/pdfa/ns/property#");
        const entry = "pdfaExtension:schemas/rdf:Bag/rdf:li";
        expect(textAt(schema, `${entry}/pdfaSchema:schema`)).toBe("Factur-X PDFA Extension Schema");
        expect(textAt(schema, `${entry}/pdfaSchema:namespaceURI`)).toBe(FACTURX_NAMESPACE);
        expect(FACTURX_NAMESPACE).toBe("urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#");
        expect(textAt(schema, `${entry}/pdfaSchema:prefix`)).toBe("fx");
        const li = readProperties(schema);
        expect(li.map((property) => property.name)).toEqual(["DocumentFileName", "DocumentType", "Version", "ConformanceLevel"]);
        for (const property of li) {
            expect(property.valueType).toBe("Text");
            expect(property.category).toBe("external");
            expect(property.description.length).toBeGreaterThan(0);
        }
    });

    it("writes the Factur-X values for EN 16931", () => {
        const [values] = descriptions(buildFacturXXmp({ conformanceLevel: "EN 16931", documentFileName: "factur-x.xml", documentType: "INVOICE" }));
        expect(values.attributes["rdf:about"]).toBe("");
        expect(values.attributes["xmlns:fx"]).toBe(FACTURX_NAMESPACE);
        expect(textAt(values, "fx:DocumentType")).toBe("INVOICE");
        expect(textAt(values, "fx:DocumentFileName")).toBe("factur-x.xml");
        expect(textAt(values, "fx:Version")).toBe("1.0");
        expect(textAt(values, "fx:ConformanceLevel")).toBe("EN 16931");
    });

    it("writes the values for XRechnung", () => {
        const [values] = descriptions(buildFacturXXmp({ conformanceLevel: "XRECHNUNG", documentFileName: "xrechnung.xml", documentType: "INVOICE" }));
        expect(textAt(values, "fx:DocumentFileName")).toBe("xrechnung.xml");
        expect(textAt(values, "fx:ConformanceLevel")).toBe("XRECHNUNG");
    });
});

describe("profile helpers", () => {
    it("chooses file name and conformance level by profile", () => {
        expect(facturXXmpOptions("en16931")).toEqual({ conformanceLevel: "EN 16931", documentFileName: "factur-x.xml", documentType: "INVOICE" });
        expect(facturXXmpOptions("xrechnung")).toEqual({ conformanceLevel: "XRECHNUNG", documentFileName: "xrechnung.xml", documentType: "INVOICE" });
    });

    it("builds the attachment in the shape the pdf app takes", () => {
        expect(eInvoiceAttachment("en16931", "<xml/>")).toEqual({
            filename: "factur-x.xml",
            content: "<xml/>",
            mimeType: "text/xml",
            description: "Factur-X/ZUGFeRD invoice (EN 16931)",
            relationship: "Alternative",
        });
        expect(eInvoiceAttachment("xrechnung", "<xml/>", "2026-12-07T10:00:00.000Z")).toEqual({
            filename: "xrechnung.xml",
            content: "<xml/>",
            mimeType: "text/xml",
            description: "XRechnung invoice (EN 16931 CIUS XRechnung 3.0)",
            relationship: "Alternative",
            modDate: "2026-12-07T10:00:00.000Z",
        });
    });

    it("uses file names the pdf app accepts", () => {
        for (const profile of ["en16931", "xrechnung"] as const) {
            expect(eInvoiceAttachment(profile, "").filename).toMatch(/^[A-Za-z0-9 ._\-()[\]]{1,127}$/);
        }
    });
});

describe("contract with the pdf app", () => {
    // The pdf app writes these itself and refuses them in the inserted descriptions, under any prefix.
    const FORBIDDEN_LOCAL_NAMES = ["title", "CreateDate", "ModifyDate", "MetadataDate", "Producer"];
    const PDFAID_NAMESPACE = "http://www.aiim.org/pdfa/ns/id/";

    function walk(element: IReadElement, visit: (element: IReadElement) => void): void {
        visit(element);
        for (const child of element.children) {
            walk(child, visit);
        }
    }

    for (const profile of ["en16931", "xrechnung"] as const) {
        it(`gives every top-level description rdf:about="" and writes no property the pdf app owns (${profile})`, () => {
            const xmp = buildFacturXXmp(facturXXmpOptions(profile));
            expect(xmp).not.toMatch(/<!DOCTYPE|<\?/);
            const tops = descriptions(xmp);
            expect(tops.length).toBeGreaterThan(0);
            for (const top of tops) {
                expect(top.name).toBe("rdf:Description");
                expect(top.attributes["rdf:about"]).toBe("");
            }
            const names: string[] = [];
            const namespaces: string[] = [];
            for (const top of tops) {
                walk(top, (element) => {
                    names.push(element.name);
                    for (const [key, value] of Object.entries(element.attributes)) {
                        if (key.startsWith("xmlns")) {
                            namespaces.push(value);
                        } else {
                            names.push(key);
                        }
                    }
                });
            }
            for (const name of names) {
                const [prefix, local] = name.includes(":") ? name.split(":") : ["", name];
                expect(prefix).not.toBe("pdfaid");
                expect(FORBIDDEN_LOCAL_NAMES).not.toContain(local);
            }
            expect(namespaces).not.toContain(PDFAID_NAMESPACE);
        });
    }
});

interface IProperty {
    name: string;
    valueType: string;
    category: string;
    description: string;
}

function readProperties(schema: IReadElement): IProperty[] {
    const sequence = schema.children[0].children[0].children[0].children.find((child) => child.name === "pdfaSchema:property");
    expect(sequence).toBeDefined();
    const items = sequence?.children[0].children ?? [];
    return items.map((item) => ({
        name: textAt(item, "pdfaProperty:name") ?? "",
        valueType: textAt(item, "pdfaProperty:valueType") ?? "",
        category: textAt(item, "pdfaProperty:category") ?? "",
        description: textAt(item, "pdfaProperty:description") ?? "",
    }));
}
