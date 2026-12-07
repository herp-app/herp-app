<!-- @file How the app icons of apps/herp-apps are made, and how to change or add one. -->

# App icons

All apps in `apps/herp-apps` share one icon style: a rounded tile in the colour of the app's
category with a white outline glyph from Material Symbols Rounded (weight 500). `icons.mjs` writes
the `icon.svg` next to each app's `manifest.yml`, where the core finds it by convention.

| File | What it is |
| --- | --- |
| `icons.mjs` | The style tokens (`STYLE`), the category colours (`CATEGORIES`), the app list (`APPS`) and the generator. |
| `icons.spec.mjs` | Tests: `node --test apps/herp-apps/_icons/icons.spec.mjs` |
| `render.sh` | Runs the generator and renders `out/preview.png` (light and dark, 128/64/40/28 px) with headless Chrome. |
| `glyphs/` | The Material Symbols svgs in use. A missing one is fetched from Google Fonts on the next run. |

## Change or add an icon

1. Add or change the app's line in `APPS`: folder, glyph name (as on fonts.google.com/icons, in
   snake_case), category, and `marketplace`.
2. Run `./render.sh` and look at `out/preview.png`.
3. The new icon reaches a herp with the next version of the app, because it travels in the image.

A new colour is a new category in `CATEGORIES`, not a colour on one app.

## Licence

The glyphs in `glyphs/` are Material Symbols by Google, licensed under the Apache License 2.0
(https://www.apache.org/licenses/LICENSE-2.0).
