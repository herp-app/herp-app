# herp-expressions

## 0.1.0

### Minor Changes

- 58b3e4b: ✂️ New context transform "truncate": `{{context(contentValues:/body;;truncate:120)}}` shortens a text to at most 120 characters for displays, labels and workflows. Line breaks and repeated spaces become single spaces, a cut prefers the last word end near the limit and ends in "…" (counted within the 120). A missing value takes its default value first (`defaultValue:-;truncate:120`), numbers are shortened as text, lists and records stay as they are. A pill takes one transform: count and truncate together, or a length that is not a positive whole number, leave the value untransformed. In the pill settings, pick "Truncate" next to "Count" and enter the length (an invalid length keeps the last valid one); the markdown editor now keeps a pill's transform as well.
  🧰 herp-expressions exports `readContextTransform`, `normalizeContextTransform` and the types `ContextTransform` (the written form, `count` or `truncate:N`) and `ContextTransformSpec` (decoded); the transforms live in `contextTransforms.ts`.
