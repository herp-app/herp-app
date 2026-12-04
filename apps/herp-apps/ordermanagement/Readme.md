<img src="https://herp.app/herp-logo.svg" width="200">

# Ordermanagement

Orders and their positions for herp, with price tables, price rules and the tax matrix.
The app builds on the masterdata app: it uses its customers, products, variants and tax classes and
adds its own fields to them. The most specific price table that has prices wins, not the cheapest one.

## What it does

- **Configuration** (`config/`): the entities order, order position, price rule, payment and
  delivery conditions and tax rate, with their fields, forms, displays, views, menus and timelines.
  `config/docks/masterdata/` holds what the app adds to masterdata: the fields `priceTable` and
  `calculatedPrice` at product and variant, `taxScheme` at the customer, and placements in their
  forms and displays. Inquiries, complaints and customer article infos are not part of the app for
  now.
- **Workflow node `resolvePrice`** (`workflow/app/ordermanagement.herp.app/nodes/resolvePrice`):
  loads the position with its price levels (variant, product — and customer × variant, customer ×
  product on an instance that has the entity `customerArticleInfo`), the active price rules and the tax rows of the article's class, and answers the frozen
  `price` and `tax` documents plus the plain unit and total numbers. It never writes, the shipped
  workflows do.
- **Workflows** (`config/workflows/`): *Resolve position price* runs on every create and update of
  a position and writes only when the context hash changed (variant, quantity, customer, document
  date, rule state, manual choice). That also stops the write from starting a second resolution.
  *Recalculate position price* is a menu action that drops a manual choice. The totals workflow
  sums up an order, the tax scheme workflows derive the tax scheme of a customer.
- **Widgets** (`src/widgets/`, built to `build/ui/widgets/widgets.js`, on herp-ui): the price input
  shows the frozen price and, on request, the candidates, optional rules and a manual price. The
  price table input edits the tiers of an article. Declared in `config/fieldWidgetTypes/`.
- **Route** `POST /api/price/resolve`: the dry run of the price widget, same resolution as the node.

## Calculated prices

The app never computes a price from costs. The field `calculatedPrice` (at product, variant
and at a position) is the place where another app stores tiers it computed.
Ordermanagement reads it as one more price source: at a position it is the most specific one, at an
article it ranks behind the set tiers of the same article. The default widgets of the field only
show it. An app that computes prices brings its own widgets for the field and places them itself.

## Develop

```
pnpm install
pnpm --filter herp-app-ordermanagement build:widgets   # once, or `dev:widgets` to watch
pnpm --filter herp-app-ordermanagement dev             # runs against a local core on :5050
pnpm --filter herp-app-ordermanagement test
```

Then install the masterdata app and this app under Apps in herp. The configuration is applied
with the installation.

## Layout

```
manifest.yml       identity, version, permissions
config/            the configuration of the ordermanagement bundle
config/docks/      what the app adds to the bundles of other apps (masterdata)
src/pricing/       the pure pricing logic (tiers, rules, tax, hash, resolve) + the context loader
src/routes/        the dry-run route
src/widgets/       the React widgets (herp-widget)
releases/          one markdown note per version
```
