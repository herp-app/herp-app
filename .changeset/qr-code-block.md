---
"herp-blocks": minor
"herp-app-pdf": minor
---

user: 🧾 A PDF template can draw a QR code, for example the code of a ticket or a link.
dev: 🧩 New block type `qrCode` for PDF templates: `{ "type": "qrCode", "value": "{{context(record:/token;)}}", "size": 40 }`. `value` is the text the code holds, `size` the edge length in mm (30 without one). An empty value draws nothing. Mail templates cannot draw it yet.
