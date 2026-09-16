---
"api": minor
"web": minor
---

user: 🖼️ App-provided widgets sit in a form like the built-in ones: the web draws the frame around an app input widget — a card with label and description for a document field, an outlined fieldset for any other — and labels an app display widget like every core display. The frame is configuration, not widget code: a widget type names its default (`frame`), every instance offers `hideLabel` and `frame` (inputs) or `displayLabel` (displays) in the designer, injected into the type's configuration schema by the api. Widget SDK 1.2.0.
