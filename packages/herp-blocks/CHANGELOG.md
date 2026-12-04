# herp-blocks

## 0.1.0

### Minor Changes

- 3c40dcf: 🧾 A PDF template can draw a QR code, for example the code of a ticket or a link.
  🧩 New block type `qrCode` for PDF templates: `{ "type": "qrCode", "value": "{{context(record:/token;)}}", "size": 40 }`. `value` is the text the code holds, `size` the edge length in mm (30 without one). An empty value draws nothing. Mail templates cannot draw it yet.

## 0.0.2

### Patch Changes

- Updated dependencies [58b3e4b]
  - herp-expressions@0.1.0
