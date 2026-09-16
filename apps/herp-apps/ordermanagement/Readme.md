<img src="https://herp.app/herp-logo.svg" width="200">

# Ordermanagement

Resolves the price of an order position — price tables, price rules, tax matrix — and provides the
price widgets. The model is described in `notes/PRICING_MODEL.md` (in the herp-app repository).

## What it does

- **Workflow node `resolvePrice`** (`workflow/app/ordermanagement.herp.app/nodes/resolvePrice`):
  loads the position with its four price table levels (product, variant, customer × product,
  customer × variant), the active price rules and the tax rows of the article's class, and
  answers the frozen `price` and `tax` documents plus the legacy unit/total numbers. It never
  writes; the shipped workflows do.
- **Workflows** (shipped in `config/workflows/`): *Resolve position price* runs on every
  create/update of an order position and writes only when the context hash changed (variant,
  quantity, customer, document date, rule state, manual choice) — which is also what stops the
  write from triggering a second resolution. *Recalculate position price* is a menu action that
  drops a manual choice.
- **Widgets** (`src/widgets/`, built to `build/ui/widgets/widgets.js`): the input widget shows the
  frozen price and, on request, the candidates, optional rules and a manual price; applying writes
  into the form. The display widget shows the frozen price. Declared in `config/fieldWidgetTypes/`.
- **Route** `POST /api/price/resolve` — the widget's dry run, same resolution as the node.

## Develop

```
pnpm install
pnpm --filter herp-app-ordermanagement build:widgets   # once, or `dev:widgets` to watch
pnpm --filter herp-app-ordermanagement dev             # runs against a local core on :5050
pnpm --filter herp-app-ordermanagement test
```

Then install the app under Apps in herp: its widget types, workflows and the recalculate menu are
applied with the installation. The his configuration (fields `priceTable`, `price`, `tax`, the
`priceRule` entity) must be in place first, and migration 0023 moves `fixedPrices` into
`priceTable`.

## Layout

```
manifest.yml       identity, version, permissions
config/            widget types, workflows, the recalculate menu
src/pricing/       the pure pricing logic (tiers, rules, tax, hash, resolve) + the context loader
src/routes/        the dry-run route
src/widgets/       the React widgets (herp-widget)
releases/          one markdown note per version
```
