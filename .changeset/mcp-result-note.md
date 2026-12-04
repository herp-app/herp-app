---
"herp-app-mcp": minor
---
admin: ✨ A search or list tool now tells the model when it shows fewer records than it found, for example "Showing the 3 best of 16 matches. Do not load the rest. Use a more specific search term if you need another record." Before, many models searched again with other terms to get the rest, which took long and could end in a loop.
admin: ✨ AI Tasks of the kinds Search and List have a new field "Result Note" to write this text yourself. `{{shown}}`, `{{total}}` and `{{limit}}` are filled in, other placeholders stay as they are. An empty field uses the default text. The note is not sent when every match is shown.
dev: The answer of a search is `{ total, results, note? }`, the answer of a list `{ count, total, results, note? }`. The defaults are `DEFAULT_RESULT_NOTES` in `taskRunner.ts`.
