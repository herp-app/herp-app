import { describe, expect, it } from "@jest/globals";
import { checkXmpFragment, pdfDate, xmpDate, xmpPacket } from "./xmp.js";

/**
 * @file Specs of the XMP packet the app writes (PDF/A identification, title,
 * dates, producer, the caller's descriptions unchanged) and of the check that
 * the caller's fragment is something the packet can carry.
 */

/** A Factur-X fragment as the invoice app hands it in: the fx schema and its extension schema. */
const FACTUR_X = `<rdf:Description rdf:about="" xmlns:fx="urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#">
  <fx:DocumentType>INVOICE</fx:DocumentType>
  <fx:DocumentFileName>factur-x.xml</fx:DocumentFileName>
  <fx:Version>1.0</fx:Version>
  <fx:ConformanceLevel>EN 16931</fx:ConformanceLevel>
</rdf:Description>
<!-- the extension schema PDF/A needs for fx -->
<rdf:Description rdf:about="" xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/"
    xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#" xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#">
  <pdfaExtension:schemas>
    <rdf:Bag>
      <rdf:li rdf:parseType="Resource">
        <pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema>
        <pdfaSchema:namespaceURI>urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#</pdfaSchema:namespaceURI>
        <pdfaSchema:prefix>fx</pdfaSchema:prefix>
        <pdfaSchema:property>
          <rdf:Seq>
            <rdf:li rdf:parseType="Resource">
              <pdfaProperty:name>DocumentFileName</pdfaProperty:name>
              <pdfaProperty:valueType>Text</pdfaProperty:valueType>
              <pdfaProperty:category>external</pdfaProperty:category>
              <pdfaProperty:description>The name of the embedded XML &amp; its file</pdfaProperty:description>
            </rdf:li>
          </rdf:Seq>
        </pdfaSchema:property>
      </rdf:li>
    </rdf:Bag>
  </pdfaExtension:schemas>
</rdf:Description>`;

const DATE = new Date("2026-12-07T08:46:53.123Z");

describe("xmpPacket", () => {

    const packet = (extra: Partial<Parameters<typeof xmpPacket>[0]> = {}) => xmpPacket({
        title: "Invoice RE-1",
        producer: "pdf.herp.app",
        date: DATE,
        ...extra,
    });

    it("is a packet with a header and a writable trailer, without bytes or encoding attributes", () => {
        const xmp = packet();

        expect(xmp.startsWith(`<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>`)).toBe(true);
        expect(xmp.trimEnd().endsWith(`<?xpacket end="w"?>`)).toBe(true);
        expect(xmp).not.toMatch(/bytes=|encoding=/);
        expect(xmp).toContain(`<x:xmpmeta xmlns:x="adobe:ns:meta/">`);
        expect(xmp).toContain(`<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">`);
    });

    it("names the PDF/A part and conformance when the document is PDF/A", () => {
        const xmp = packet({ pdfa: { part: 3, conformance: "B" } });

        expect(xmp).toContain(`xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"`);
        expect(xmp).toContain("<pdfaid:part>3</pdfaid:part>");
        expect(xmp).toContain("<pdfaid:conformance>B</pdfaid:conformance>");
    });

    it("leaves the PDF/A identification out otherwise", () => {
        expect(packet()).not.toContain("pdfaid");
    });

    it("writes title, dates and producer to the second", () => {
        const xmp = packet();

        expect(xmp).toContain(`<dc:title><rdf:Alt><rdf:li xml:lang="x-default">Invoice RE-1</rdf:li></rdf:Alt></dc:title>`);
        expect(xmp).toContain("<xmp:CreateDate>2026-12-07T08:46:53+00:00</xmp:CreateDate>");
        expect(xmp).toContain("<xmp:ModifyDate>2026-12-07T08:46:53+00:00</xmp:ModifyDate>");
        expect(xmp).toContain("<xmp:MetadataDate>2026-12-07T08:46:53+00:00</xmp:MetadataDate>");
        expect(xmp).toContain("<pdf:Producer>pdf.herp.app</pdf:Producer>");
    });

    it("escapes the title", () => {
        expect(packet({ title: `Müller & Söhne <"A">` })).toContain(`x-default">Müller &amp; Söhne &lt;&quot;A&quot;&gt;</rdf:li>`);
    });

    it("puts the caller's descriptions unchanged inside rdf:RDF", () => {
        const xmp = packet({ fragment: FACTUR_X });

        const start = xmp.indexOf(FACTUR_X);
        expect(start).toBeGreaterThan(xmp.indexOf("<rdf:RDF"));
        expect(start + FACTUR_X.length).toBeLessThan(xmp.indexOf("</rdf:RDF>"));
    });

    it("gives the same description subject to every description", () => {
        const abouts = packet({ pdfa: { part: 3, conformance: "B" } }).match(/rdf:about="[^"]*"/g) ?? [];

        expect(abouts.length).toBeGreaterThan(0);
        expect(new Set(abouts)).toEqual(new Set([`rdf:about=""`]));
    });
});

describe("dates", () => {

    it("are written the same way in XMP and in the info dictionary", () => {
        expect(xmpDate(DATE)).toBe("2026-12-07T08:46:53+00:00");
        expect(pdfDate(DATE)).toBe("D:20261207084653+00'00'");
    });
});

describe("checkXmpFragment", () => {

    it("takes one or more rdf:Description elements with comments between them", () => {
        expect(checkXmpFragment(FACTUR_X)).toBeUndefined();
    });

    it("takes a description written as one empty element with properties as attributes", () => {
        expect(checkXmpFragment(`<rdf:Description rdf:about="" xmlns:my="urn:my#" my:Kind="a &gt; b"/>`)).toBeUndefined();
    });

    it("refuses an empty fragment", () => {
        expect(checkXmpFragment("  ")).toMatch(/empty/);
    });

    it("refuses a whole packet, because the app writes the packet around the descriptions", () => {
        expect(checkXmpFragment(`<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"></x:xmpmeta>`))
            .toMatch(/only rdf:Description elements/);
        expect(checkXmpFragment(`<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">${FACTUR_X}</rdf:RDF>`))
            .toMatch(/only rdf:Description elements/);
    });

    it("refuses other elements and text next to the descriptions", () => {
        expect(checkXmpFragment(`<fx:Version xmlns:fx="urn:fx#">1.0</fx:Version>`)).toMatch(/only rdf:Description elements/);
        expect(checkXmpFragment(`${FACTUR_X} trailing text`)).toMatch(/only rdf:Description elements/);
    });

    it("refuses xml that is not well-formed", () => {
        expect(checkXmpFragment(`<rdf:Description rdf:about=""><a:x xmlns:a="urn:a#">1</a:y></rdf:Description>`)).toMatch(/not well-formed/);
        expect(checkXmpFragment(`<rdf:Description rdf:about="">`)).toMatch(/not well-formed/);
        expect(checkXmpFragment(`<rdf:Description rdf:about="" xmlns:a="urn:a#"><a:x>Tom & Jerry</a:x></rdf:Description>`)).toMatch(/not well-formed/);
        expect(checkXmpFragment(`<rdf:Description rdf:about="" xmlns:a="urn:a#"><a:x>1 < 2</a:x></rdf:Description>`)).toMatch(/not well-formed/);
    });

    it("refuses a doctype, entities and processing instructions", () => {
        expect(checkXmpFragment(`<!DOCTYPE x [<!ENTITY e "x">]>${FACTUR_X}`)).toMatch(/doctype|processing instruction/i);
        expect(checkXmpFragment(`<rdf:Description rdf:about=""><?php echo 1; ?></rdf:Description>`)).toMatch(/processing instruction/);
    });

    it("refuses the properties the app writes itself, under any prefix", () => {
        expect(checkXmpFragment(`<rdf:Description rdf:about="" xmlns:id="http://www.aiim.org/pdfa/ns/id/"><id:part>2</id:part></rdf:Description>`))
            .toMatch(/pdfaid:part.*the app writes it itself/);
        expect(checkXmpFragment(`<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>x</dc:title></rdf:Description>`))
            .toMatch(/dc:title/);
        expect(checkXmpFragment(`<rdf:Description rdf:about="" xmlns:p="http://ns.adobe.com/pdf/1.3/" p:Producer="x"/>`))
            .toMatch(/pdf:Producer/);
        expect(checkXmpFragment(`<rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/"><xmp:ModifyDate>2026-01-01</xmp:ModifyDate></rdf:Description>`))
            .toMatch(/xmp:ModifyDate/);
    });

    it("takes other properties of the same schemas", () => {
        expect(checkXmpFragment(`<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator><rdf:Seq><rdf:li>herp</rdf:li></rdf:Seq></dc:creator></rdf:Description>`))
            .toBeUndefined();
    });

    it("refuses a description about another subject than the document", () => {
        expect(checkXmpFragment(`<rdf:Description rdf:about="uuid:1" xmlns:a="urn:a#"><a:x>1</a:x></rdf:Description>`))
            .toMatch(/rdf:about/);
    });

    it("refuses a description without rdf:about, which XMP requires", () => {
        expect(checkXmpFragment(`<rdf:Description xmlns:a="urn:a#"><a:x>1</a:x></rdf:Description>`))
            .toMatch(/rdf:about=""/);
    });
});
