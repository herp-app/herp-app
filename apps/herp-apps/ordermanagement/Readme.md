<img src="https://herp.app/herp-logo.svg" width="200">

# Ordermanagement

Orders and their positions for herp, with price tables, price rules and the tax matrix.
The app builds on the masterdata app and needs its features Customers and Articles: it uses its
customers, products, variants and tax classes and adds its own fields to them. The most specific
price table that has prices wins, not the cheapest one.

## What it does

- **Configuration** (`config/`): the entities order, order position, price rule, payment and
  delivery conditions and tax rate, with their fields, forms, displays, views, menus and timelines.
  `config/docks/masterdata/` holds what the app adds to masterdata: the fields `priceTable` and
  `providedPrices` at product and variant, `taxScheme` at the customer, and placements in their
  forms and displays.
- **Features** (`config/features/`), each off at a first install and switched on in the install
  review or later on the app page. A feature brings its own `docks/`: what it adds to the core of
  this app and to masterdata.
  - *Inquiries*: customer inquiries with their positions, a kanban board, totals and prices, and
    the workflow "New Order from Inquiry" that turns an inquiry into an order. It adds the source
    position to the order position and the latest inquiries to the customer. Needs masterdata
    Customers.
  - *Complaints*: complaints about orders, worked through the 8D steps, and their entry on the
    order timeline.
  - *Customer articles*: an end text, an own price table and a minimum order quantity per customer
    and product or variant, shown on customers, products and variants, and the customers a variant
    belongs to. Needs masterdata Customers and Articles.
  - *PDF documents*: the action "Create order confirmation PDF" on an order. It shows the texts
    the template `orderConfirmation` marks as editable in a preview, renders the PDF with the totals
    of the order and files it in the order's documents. Needs the PDF Documents app; the template
    comes from the task "Create default PDF templates".
- **Workflow node `resolvePrice`** (`workflow/app/ordermanagement.herp.app/nodes/resolvePrice`):
  loads the position with its price levels (variant, product — and customer × variant, customer ×
  product when the feature Customer articles is on), the provided prices of position and article,
  the active price rules and the tax rows of the article's class, and answers the frozen `price`
  and `tax` documents plus the plain unit and total numbers. It never writes, the shipped
  workflows do.
- **Workflow node `setProvidedPrice`** ("Set provided price",
  `workflow/app/ordermanagement.herp.app/nodes/setProvidedPrice`): sets the entry of a provider and
  key in a list of provided prices, or removes it, and answers the new list and `changed`. It is
  for the workflows of price provider apps, see below.
- **Workflows** (`config/workflows/`): *Resolve position price* runs on every create and update of
  a position and writes only when the context hash changed (variant, quantity, customer, document
  date, rule state, the position's provided prices, manual choice), when the tax came out
  different, or when the plain unit and total numbers differ from the price. That also stops the
  write from starting a second resolution.
  *Recalculate position price* is a menu action that drops a manual choice. The totals workflow
  sums up an order, the tax scheme workflows derive the tax scheme of a customer. The inquiries
  feature brings the same price and totals workflows for inquiry positions.
- **Widgets** (`src/widgets/`, built to `build/ui/widgets/widgets.js`, on herp-ui): the price input
  shows the frozen price and, on request, the candidates, optional rules and a manual price. The
  price table input edits the tiers of an article or links the table to a provided price. The
  provided prices widgets show every entry. Declared in `config/fieldWidgetTypes/`.
- **Routes** `POST /api/price/resolve`: the dry run of the price widget, same resolution as the
  node. `POST /api/price/providers`: for the provider apps a widget names, whether each is
  installed, its label and its place in the provider order.
- **Setting** *Price providers in order* (app page): see below.
- **Task** *Create default PDF templates* (app page): creates the PDF templates `orderConfirmation`
  and `quote` (with the feature Inquiries) from `src/pdfTemplates/` in the PDF Documents app. It
  never changes a template: when a key is taken, the new version comes inactive as `<key>V<version digits>` (`quoteV030`).

## Provided prices

The app never computes a price from costs. Other apps provide prices: the list field
`providedPrices` at an order position, an inquiry position (feature Inquiries), a variant and a
product holds one entry per app and key. An entry has `provider` (the app hid) and `key`, which
together name it, a `label` for the price chooser, `tiers` per unit of the article, `mode`
(`tiers` or `exact`), `basis` (`level`, `ref`, `label`), `providerRef` (a record "Open source"
opens), `inputHash`, `calculatedAt`, `messages` and optional `customers` and `filter`. The items
carry stable ids.

Ordermanagement reads the entries as price sources and never knows the app behind them. Most
specific first:

1. the entries of the position for the position itself (no `basis.level`, or `position`),
2. the customer's price table of the variant, then the entries for the variant that name the
   customer in `customers`,
3. the customer's price table of the product, then the entries for the product that name the
   customer,
4. the variant's price table, then the entries for the variant,
5. the product's price table, then the entries for the product,
6. a manual price.

An entry ranks on the level of its `basis.level` (`variant`, `product`), else on the level of the
record it sits on. An entry with `customers` applies only to them. An entry with a condition
(`filter`: the filter of a price rule over the populated position, as JSON) prices by itself only
a position that meets it. For any other position it stays in the price chooser and prices it once
someone chooses it, like any choice by hand. So a provider decides when its price comes in by
itself (a position of a certain category, say), and a condition no position meets, like
`{"deleted": true}`, makes a price one for a choice only. Which conditions a position meets is
part of its context hash: a position that starts or stops meeting one is priced again. A
position frozen before keeps its price until it is priced again. Within one level the entries
made for the position come before those stored at the article. When two apps provide on the same
level, the setting **Price providers in order** decides: the apps it names (by name or hid) come
first, in that order, the others after, the older app first (the app hid starts with the time it
was made). The core keeps no install time, so this is the order without the setting.

An entry of an app that is no longer installed is not offered and stays in the record until
someone removes it. The default input widget of `providedPrices` removes only such entries: any
other one its app would write again. While the list is empty the widget shows nothing, and the form
shows no label for the field, so an installation without a provider app sees no trace of it. A frozen price names its source as `provided` with
`sourceRef` `<provider>:<key>` and keeps the entry's label. A tier of a price table can be linked
to a provided price (see "Linking tiers" below). The
context hash of a position takes provider, key and input hash of the position's own entries, so
a new computation is a new price. The entries of an article, like its tables, price later
positions only.

### Checking set prices

The price table widget works the same wherever the field sits: on a product, a variant, a
customer article info, or a record of another app that uses the field, like a contract price. It
shows the tiers, the set price, the provided price that applies and the deviation, and links a
tier to the provided price.

A price table with set tiers is compared with a provided price: the entry the table names
(`priceTable.sourceRef`, `<provider>:<key>`), else the first entry that applies to every customer
and every position (no `customers`, no `filter`).
The widgets show the deviation, per tier in the form and as a chip (the worst tier) on pages,
cards and lists. Each set tier is compared with the provided tier that applies at its quantity, as
a position of that quantity is priced. The form shows that tier muted when the provided price has
no tier of the very quantity. The deviation is never stored: it follows when the provider
recalculates its entry.

A record whose type keeps no `providedPrices` but names an article (fields `variant` or
`product`) uses the provided prices of that article, the variant first: a customer article info,
or a contract price. So the own prices of a customer and the prices of a contract are checked
against what the article's provider computes. Such a table is never priced by these entries when
it has no tiers.

A provider that could not price the article keeps its entry without tiers and says why in its
`messages`. The widgets name it and show the reasons. Such an entry prices nothing and nothing
links to it.

### Linking tiers

A tier follows the provided price when it is linked (`priceTable.tiers[].linked`): it sells at the
provided tier that applies at its quantity. The quantities stay the table's own. In the form a
button per tier links it or sets it by hand again, a button in the head does it for all tiers, and
a typed quantity without a price is a linked tier. A linked tier is green and not typed. Linking
writes the entry into `priceTable.sourceRef`, so the tiers keep following that entry when another
app provides too. The price a linked tier stores is the one it had when it was linked or last
saved. It counts only while the entry is gone or prices nothing: the widgets and the price
resolution then say so. An unlinked tier keeps the price it followed last. A linked tier never
deviates, so the deviation covers the tiers set by hand.

The price resolution (`loadContext`) reads the links: the tables of variant and product follow
their own provided prices, the customer's tables follow those of their article. A table an older
version linked as a whole (origin "Linked to a provided price") still follows the tiers of its
entry; the form shows it linked tier by tier and saves it that way.

An app that keeps price tables of its own and makes provided prices from them (a contract price)
resolves the linked tiers itself, with the provided prices of the article, before it writes its
entries.

### Contract for price providers

An app that provides prices:

- requires ordermanagement (`requires` on the ordermanagement bundle). A workflow writes with the
  identity of the user it runs for; when the app writes an entry itself, its manifest asks for the
  right to update the records (order positions, inquiry positions, variants, products);
- writes only entries whose `provider` is its own app hid, one per `key`, and sets `basis.level`
  and `inputHash`. It removes its own entries that no longer apply. With `filter` it says for which
  positions the entry prices by itself (the hash should cover it);
- writes with the node **Set provided price** in its own workflow: fetch the record, make the
  entry, run "Set provided price", update the record with `providedPrices` only, and only when
  `changed` is true;
- listens to create and update of the record and writes its entry again when it is missing or
  its `inputHash` is stale, and does nothing otherwise. So a lost entry heals with the next
  update, and its own write does not start the next run;
- brings its own field and widget as a dock into the slot `priceProviders` of the price card
  (order position, inquiry position, variant, product), never in place of a widget of
  ordermanagement. Every form with that slot places `providedPrices`;
- lets its widget write only its own entry, with `useFormActions().setValue` on
  `providedPrices` and `silent: true` (or `addValueToMultiple` for a new one), keeping the entry's
  `_hid`. The widget warns when the form does not place `providedPrices`, since a value set there
  would go nowhere;
- lets its widget say when it computes, if it computes live: on the widget channel
  `ordermanagement.price` (herp-widget 1.7.0, `useSetContextChannel`) it sets its entry
  `<app hid>:<key>` to `{ state: "computing" }` as soon as one of its inputs changes, and removes
  it (`null`) when its new entry is in `providedPrices` and when the widget unmounts. Meanwhile the
  price widget shows a spinner and does not resolve; when every provider is done it resolves once.
  So the price never shows a step from a stale entry first. When a run fails, the widget sets
  `{ state: "failed" }` instead and keeps it until its next run: the price then leaves the
  provider's entry of the position out, since it is for other inputs, and warns with the entry's
  label. A provider that does not use the channel changes nothing.

A provider that prices only after the save needs no widget at all.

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
config/docks/      what the core adds to the bundles of other apps (masterdata)
config/features/   the features inquiries, complaints and customerArticles, each with its docks
migrations/        what an update changes on what is installed (0.3.0: calculatedPrice goes)
src/pricing/       the pure pricing logic (tiers, rules, tax, hash, resolve, provided prices),
                   the context loader, the provider directory and the nodes
src/routes/        the dry-run route
src/widgets/       the React widgets (herp-widget)
releases/          one markdown note per version
```
