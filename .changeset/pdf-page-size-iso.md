---
"herp-app-pdf": patch
---

user: 🧾 A PDF template on A6 or another small ISO paper is printed on that paper. Before, it came out on US Letter.
dev: 🐛 Chromium only knows a few paper names in `@page { size }` (A3 to A5, B4, B5, Letter, Legal, Ledger). Any other name made the rule invalid and Gotenberg printed on its default paper without a word. `page.size` of a template now takes every ISO paper of the A and B series ("A6", "B6", also "A6 landscape"): the ones Chromium does not know are written as their size in mm.
