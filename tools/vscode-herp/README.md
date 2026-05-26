# Herp Config Tools (VSCode extension)

Tools for working with Herp configuration YAML files.

## Features

### Hover & navigation
- **Hover popover** on any `_hid` (e.g. `FieldWidget.69c12ac2fac5d8a0cfedd30a`) shows the linked config's label, name, bundle, and a YAML preview.
- **Go to definition** (`Cmd+Click` / `F12`) on an `_hid` jumps to the file where it is declared.
- **Reveal by `_hid`** command (`Cmd+Alt+R`) opens any config from a copied or selected `_hid`.

### Authoring
- **Generate `_hid`** command (`Cmd+Alt+H`) inserts a fresh `Type.<ObjectId>` into the active YAML, derived from the file's `type:` (and `fieldType:` for fields).
- **Create new config** command — pick a config type, pick the bundle, name it, and the file is scaffolded into the right folder with a fresh `_hid` and the bundle reference filled in.
- **Snippet completion** in empty YAML files: typing `herp:` (or just starting an empty file) suggests scaffolds for every config type. Typing on a value position after `type:` suggests valid config types.
- **Reference autocomplete** — typing after `bundle:`, `entity:`, `widgetType:`, `forField:`, `parent:`, `link:`, `element:`, etc. suggests `_hid`s of the right target type, with same-bundle entries first.
- **Key completion (Ctrl+Space)** — at any indent inside any config, suggests the keys still available at the cursor's YAML path, derived from the runtime schema. Required keys come first, then optional. Container keys (block / document / list) auto-insert a newline + indent so the user can keep typing children. Example: inside a view, after typing `viewType:` and indenting, Ctrl+Space offers `table` and `kanban`; inside `kanban:`, it offers `columns`, `weight`, `cardDisplay`, `itemActions`, `editForm`. New view-type variants added as separate `*.ts` files in `apps/api/src/system/views/types/` are picked up automatically the next time `pnpm extract-schemas` runs.

### Diagnostics
- **Dangling references**: warns on any `_hid` value that isn't in the index (filtered to types we'd realistically expect to see in YAML — system-managed types like `FieldWidgetType` are skipped).
- **Wrong target type**: warns when an `entity:` references a `Bundle.*`, etc.
- **Duplicate `_hid`**: errors on every file that declares an `_hid` already used elsewhere.
- **Missing required field**: warns on top-level fields the runtime schema marks as required (e.g. `entity:` missing on a form, `viewType:` missing on a view).

## Development

```sh
cd tools/vscode-herp
pnpm install   # use the root pnpm install — tools/* is part of the workspace
pnpm extract-schemas   # one-time: regenerates schemas.generated.json
pnpm build             # tsc → ./out
```

To launch a dev host: open `tools/vscode-herp` in VSCode and press F5. The included [.vscode/launch.json](.vscode/launch.json) compiles first, then opens the herp-app repo as the dev host workspace.

To install as a real extension:
```sh
pnpm dlx @vscode/vsce package --no-dependencies
code --install-extension vscode-herp-0.1.0.vsix
```

### Configuration

| Setting | Default | Purpose |
|---|---|---|
| `herp.configurationsRoot` | `apps/api/configurations` | Workspace-relative path to scan for configs. |
| `herp.maxPreviewLines` | `12` | Lines of YAML embedded in hover preview. |

### Smoke testing

Two helper scripts in `scripts/` exercise the parser and index against the real configuration tree without launching VSCode:

```sh
pnpm smoke         # parse + cross-ref resolution stats (current: 88.8 % resolved)
pnpm extract-schemas  # rerun the schema extractor and overwrite schemas.generated.json
```

## How it works

### `_hid` parsing

`_hid` strings come in three encodings, all parsed by [src/index/HidParser.ts](src/index/HidParser.ts):

| Form | Example | Notes |
|---|---|---|
| Standard | `Bundle.6179165c20b32aa362bfba11` | One CamelCase prefix + 24-hex ObjectId. |
| Field subtype | `Field__number.640708fe558ee1e18d8e0dce` | Double-underscore encodes the field's `fieldType`. |
| Content | `Content__bundle__entity.<hex>` | Triple-segmented for content references. |

### Multi-document YAML

Many config files (e.g. `*.block.yml`) bundle several configs into one file separated by `---`. The index ([src/index/ConfigIndex.ts](src/index/ConfigIndex.ts)) uses `yaml.loadAll`, registers every doc with both `type:` and `_hid:`, and locates each entry's declaration line by exact-match search against the file text.

### Schema metadata

Per-type metadata (required fields, valid keys, reference target types) is produced by **runtime introspection**: [apps/api/src/scripts/dumpSchemas.ts](../../apps/api/src/scripts/dumpSchemas.ts) boots a minimal slice of the API (`SystemConfigurationService` + `FieldService.fields` populated from system + external configurations), then constructs every config-level Schema class (`BundleSchema`, `EntitySchema`, `FormSchema`, `ViewSchema`, …) and calls `getDefinition()` on it. The resulting `ISchema` tree — the same shape the runtime uses to validate uploads — is converted into the plugin's `FieldDef` format and committed to [src/schema/schemas.generated.json](src/schema/schemas.generated.json).

Going through `getDefinition()` rather than parsing the source means we capture every construction style (`setField`, `this._fields = this.load(...).fields`, FieldBlock with imported sub-schemas, FieldMultiple items, …) without reverse-engineering each one. New view-type variants, new menu actions, and any other field rearrangement are picked up the next time `pnpm extract-schemas` runs.

The runtime registry [src/schema/registry.ts](src/schema/registry.ts) exposes:
- `fieldsAt(yamlType, path[])` — used by the key-completion provider, with optional `{fieldType}` context for `type=field` configs
- `referenceTargetsFor(yamlType, key)` — used to filter `_hid` autocomplete to plausible targets
- `requiredFieldsFromSchema(yamlType)` — used by the diagnostics provider

For `type=field` the dump emits the common base; the per-fieldType conditional keys (`fields:` for block/document, `items:` for multiple/keyValue/enumeration, `reference:` / `references:` for the reference variants) are merged in by [src/schema/fallbackSchemas.ts](src/schema/fallbackSchemas.ts).

The hand-curated rules in [src/schema/references.ts](src/schema/references.ts) and [src/schema/requiredFields.ts](src/schema/requiredFields.ts) act as fallbacks for YAML positions outside the runtime schemas (e.g. layout `slots[].element`).

A standalone AST-based extractor [scripts/extractSchemas.ts](scripts/extractSchemas.ts) is kept as a backup (`pnpm extract-schemas:ast`) for situations where the API can't be booted (e.g. on CI without `apps/api` dependencies installed). It produces a thinner version of the same JSON.

Re-run `pnpm extract-schemas` whenever a `*Schema.ts` file changes.

## Roadmap

- Filename / `name:` / folder consistency diagnostics.
- Snippet templates for nested FieldBlock structures (e.g. menu `action.link`).
- Translation-aware completion for `label:` / `description:` once the translation index is exposed.
