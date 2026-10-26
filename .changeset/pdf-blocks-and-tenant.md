---
"herp-app-pdf": minor
---
admin: 🧱 Templates use herp's shared block model: the preview names what is wrong with a template — an unknown block, a missing spacer height, a style the template does not define — above the document, and the PDF still renders.
admin: 🎨 A style token's `background` fills its block, and a spacer takes its style and CSS class like every other block.
admin: 🏢 A tenant without a template of its own uses the default tenant's, with its letterhead and images, also when the workflow does not pass a tenant.
dev: 🧱 Block types, bindings and formats come from the herp-blocks package; the renderer is a map typed by the registry's pdf target.
