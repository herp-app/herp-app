---
"herp-blocks": minor
"herp-app-pdf": minor
"herp-app-email": minor
---
user: 📅 Dates in PDF documents and e-mails now read like on herp's screens. They follow the date format of the template's language, the translation key `dateInputFormat` (for German `dd.MM.yyyy`, so 03.12.2026). A language without that key prints `dd.MM.yyyy`, the built-in reply in English too.
user: 📅 A date-only value, such as an invoice date, always prints as that day. It no longer moves to the day before on a server west of Greenwich.
dev: 📅 herp-blocks: `IFormatting` takes `datePattern` (date-fns tokens, as `formatInZone` of herp-times reads them) and `timeZone` for instants. `formatValue` takes them as a fifth argument. The format `date` uses the pattern, `dateLong` stays with the locale. A pattern with a token herp-times does not know falls back to the locale's short date. herp-blocks now depends on herp-times.
dev: 📅 PDF and e-mail app: the document service reads `GET /translations/:language` for the template's language and hands `datePattern` to the renderer (`IRenderOptions.datePattern`, `IMailRenderOptions.datePattern`).
