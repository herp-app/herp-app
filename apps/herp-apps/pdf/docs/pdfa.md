---
title: PDF/A and attachments
---

# PDF/A and attachments

The node **Create PDF** can write a document as an archivable **PDF/A-3b** file, and it can embed
files into the PDF. Together they make a hybrid e-invoice (ZUGFeRD / Factur-X): the invoice app
hands in its XML and its XMP descriptions, and this app writes them into a PDF/A-3b file. The PDF app
itself knows nothing about invoices. It knows PDF/A, embedded files and XMP.

## PDF/A

Set **PDF/A** in the configuration of the node to `PDF/A-3b`. Leave it empty for a plain PDF.

A PDF/A-3b document gets:

- an sRGB output intent, so the colours of the document are defined,
- XMP metadata with the PDF/A identification (part 3, conformance B), the title, the dates and the
  producer,
- an info dictionary with the same title, dates and producer,
- a file identifier.

The title is the filename without `.pdf`. Without a filename it is `document`.

**Stationery.** The letterhead is part of the document, so it has to be fit for PDF/A too. A
stationery that is designed in herp always is. An uploaded stationery PDF must embed all its fonts:
when it does not, a PDF/A document fails with the name of the font. It should also use RGB or grey
colours. Export it from your design tool as PDF/A or with "embed all fonts", in RGB.

## Attachments

The input **Attachments** takes a list of files. Each file has these fields:

| Field | Required | What it is |
| --- | --- | --- |
| `filename` | yes | The name in the PDF, for example `factur-x.xml`. Letters A-Z, digits, space, dot, dash, underscore and brackets, up to 127 characters. Each name only once. |
| `content` | one of the two | The content as text. It is written as UTF-8. |
| `contentBase64` | one of the two | The content as base64, for a file that is no text. |
| `mimeType` | yes | For example `text/xml` or `application/pdf`. |
| `description` | no | A text a PDF viewer shows next to the file. |
| `relationship` | no | How the file relates to the document: `Data`, `Source`, `Alternative`, `Supplement` or `Unspecified` (the default). |
| `modDate` | no | When the file was last changed, as an ISO date. Without it, the date of the document. |

An empty content fails the node: a file without content is nearly always an expression that found
nothing. Attachments also work without PDF/A, then they are plain embedded files.

In a workflow the list can be written with expressions, for example:

```yaml
attachments:
  - filename: "{{context(nodes:/eInvoice/filename;)}}"
    content: "{{context(nodes:/eInvoice/xml;)}}"
    mimeType: text/xml
    description: Factur-X invoice
    relationship: Alternative
```

## XMP metadata

The input **XMP metadata** takes one or more `rdf:Description` elements. They go unchanged into the
`rdf:RDF` of the document's XMP metadata. A schema that PDF/A does not know needs its PDF/A extension
schema next to it (`pdfaExtension:schemas`), as the Factur-X schema does.

The node checks the elements before anything is printed and fails when:

- the XML is not well-formed,
- there is something else than `rdf:Description` elements (a whole packet, `x:xmpmeta`, `rdf:RDF`),
- a description has no `rdf:about=""` (it is required, and it must be empty),
- there is a doctype or a processing instruction,
- a description sets what the app writes itself: `pdfaid:*`, `dc:title`, `xmp:CreateDate`,
  `xmp:ModifyDate`, `xmp:MetadataDate` or `pdf:Producer`.

## How it is made

Chromium (in Gotenberg) prints the document, the stationery is laid under it, and then the app adds
PDF/A, the attachments and the XMP metadata with pdf-lib. The pages stay exactly as Chromium printed
them.

Gotenberg can also make PDF/A itself, but it does this with LibreOffice, which reads the PDF in and
prints it again. In a test that lost the transparency of gradients and SVG shapes and made the file
2.5 times bigger. It can also not take XMP descriptions of a caller. So the app does not use it, and
it needs no second call to Gotenberg: an own Gotenberg works the same.

## Check the output (development)

`scripts/check-pdfa.sh` in the app folder starts Gotenberg in Docker, renders a sample invoice with a
letterhead, a `factur-x.xml` (a FeRD EN 16931 sample) and the Factur-X XMP through the node, and checks
it with veraPDF (PDF/A-3b) and Mustangproject (ZUGFeRD / Factur-X). It needs Docker, pnpm and Node 24.
The downloads stay in the folder `.validators/`, which git ignores.

Back to the [start](index.md).
