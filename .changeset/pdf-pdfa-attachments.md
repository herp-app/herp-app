---
"herp-app-pdf": minor
---

user: 🗄️ A document can be an archivable PDF/A-3b file, and it can carry files inside it, for example the XML of an e-invoice.
admin: 🗄️ The node "Create PDF" has a new choice **PDF/A**. With `PDF/A-3b` the document is written as PDF/A-3b: an sRGB output intent, XMP metadata and an info dictionary that agree, and a file identifier. The pages stay as Chromium printed them, also with a letterhead.
admin: 📎 New input `attachments`: files embedded into the PDF, each with `filename`, `content` (text) or `contentBase64`, `mimeType`, and optionally `description`, `relationship` (`Data`, `Source`, `Alternative`, `Supplement`, `Unspecified`) and `modDate`. They are listed in the catalog's `/AF` array, as PDF/A-3 wants. They also work without PDF/A.
admin: 🏷️ New input `xmp`: `rdf:Description` elements that go unchanged into the XMP metadata, for example the Factur-X schema with its PDF/A extension schema. The app writes the PDF/A identification, title, dates and producer itself.
admin: 🛑 A wrong input fails the node with a message that names it, before anything is printed. A stationery PDF with a font it does not embed fails a PDF/A document with the font's name.
admin: ✅ Without PDF/A, attachments and XMP a document is the same as before.
dev: 🗄️ The app adds what Chromium's PDF lacks for PDF/A-3b with pdf-lib after the letterhead: an sRGB output intent (an ICC v2 profile built in code), an uncompressed XMP packet (pdfaid part 3 and conformance B, dc:title, xmp:CreateDate, ModifyDate and MetadataDate, pdf:Producer), an info dictionary with the same values, a file identifier and a PDF 1.7 header. The pages are not printed again. Gotenberg's PDF/A conversion runs through LibreOffice, which loses transparency and makes the file bigger, so it is not used.
dev: 📎 Attachments are embedded as files with `/Subtype` (mime type), `/Params` (`ModDate`, `Size`), `/F`, `/UF`, `/Desc` and `/AFRelationship`. The name tree is sorted.
dev: 🏷️ The `xmp` input is checked first: well-formed XML, only descriptions with `rdf:about=""`, no doctype or processing instruction, and none of the properties the app writes itself.
dev: 🧪 `scripts/check-pdfa.sh` (dev only) starts Gotenberg in Docker, renders a sample invoice with a letterhead, a factur-x.xml and the Factur-X XMP through the node, and validates it with veraPDF (PDF/A-3b) and Mustangproject (ZUGFeRD / Factur-X). The downloads stay in the git-ignored `.validators/`, and the Docker build drops that folder.
