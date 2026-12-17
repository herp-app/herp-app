<p align="center">
  <a href="https://herp.app"><img src="https://raw.githubusercontent.com/herp-app/herp-app/main/docs/assets/herp-logo.png" alt="herp" width="96" height="96"></a>
</p>

# herp-blocks

The block model of [herp](https://herp.app) documents. A PDF, a mail or a web page is a list of
blocks stored as JSON. One designer edits them, and every app that prints or sends something draws
them in its own way.

The package holds the block types, the values bound to your data, the number and date formats and
the check of a document. It does not draw anything itself.

## Install

```bash
npm install herp-blocks
```

## Use

```ts
import { bindInline, defineDocumentType, formatValue, renderBlock, blockTypes, validateBlocks, type IBlock } from "herp-blocks";

const blocks: IBlock[] = [
    { type: "text", value: [{ text: "Offer from " }, { text: "{{context(record:/date;)}}", format: "date" }] },
    { type: "spacer", height: 12 },
];

// Check a document. An empty list means it is fine.
validateBlocks(blocks);

// The blocks your app can draw.
const note = defineDocumentType()({
    _hid: "BlockDocumentType.6b23245cd6e3d683c935ea67",
    name: "notes.example.com/note",
    label: "Note",
    capabilities: [],
    blocks: { text: blockTypes.text, spacer: blockTypes.spacer },
});

// One function per block. TypeScript tells you when one is missing.
const data = { record: { date: "2026-07-01" } };
const html = blocks.map((block) => renderBlock(note, {
    text: (text) => `<p>${bindInline(text.value, data, text.format, { locale: "en-GB", currency: "EUR" })}</p>`,
    spacer: (spacer) => `<div style="height: ${spacer.height}mm"></div>`,
}, block)).join("");

formatValue(1234.5, "currency", "en-GB", "EUR");   // "€1,234.50"
```

## Blocks

`text`, `address`, `table`, `totals`, `columns`, `image`, `qrCode`, `markdown`, `button` and `spacer`.
An app can add blocks of its own. They are named after the app, like `notes.example.com/hero`, and
come with a description of their settings, so the designer in herp can edit them.

A label whose value is empty prints nothing. A document never shows "Customer number:" without a number.

## License

Apache License 2.0, see [LICENSE](https://github.com/herp-app/herp-app/blob/main/packages/herp-blocks/LICENSE).
It gives no right to use the names and logos "herp" and "hERP" for your own product or service.
