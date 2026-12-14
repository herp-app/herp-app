import { useMemo, useState } from "react";
import { Autocomplete, Button, Checkbox, Select, Stack, Text, TextField, type SelectOption } from "herp-ui";
import { useConfiguration, useT } from "herp-widget";
import { mountChildPlaceOf, mountNodeAt, mountNodeKindOf, validateMounts, type MountNodeKind, type MountPlace } from "../mounts/mountTree.js";
import type { IMountChild } from "../types.js";
import {
    assetPatchOf,
    assetTypeOptions,
    entityOptions,
    fieldChoices,
    itemFieldsOf,
    recordFieldChoices,
    schemaSourceOf,
    sortFieldChoices,
    targetEntityOf,
    type FieldMap,
    type FieldNodeKind,
    type IAssetTypeSummary,
    type IBundleSummary,
    type IEntitySummary,
    type IPickerOption,
} from "./fieldChoices.js";
import { KIND_INFO } from "./kinds.js";
import { RecordContext, useEntityFields, type IRecordContext } from "./RecordContext.js";
import { patchMountNode, replaceMountNode } from "./treeOps.js";
import styles from "./MountTree.module.css";

/**
 * @file The editor of the chosen folder: the settings of its kind, with pickers that read the herp
 * configuration as the admin (the entities, the fields of the record above the folder, the asset
 * types), so references resolve without typing names. A name template gets a picker that inserts a
 * field of the record. A list of records is sorted by one field picked from its entity. Filter and
 * loop entries are JSON drafts that are only taken when they parse.
 * "Edit as JSON" replaces the folder, its subfolders included, with pasted JSON.
 */

type Patch = (values: Partial<IMountChild>) => void;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

/** A list answer of the api: a plain array or the list envelope. */
function listOf<T>(data: unknown): Array<T> {
    if (Array.isArray(data)) return data as Array<T>;
    return isPlainObject(data) && Array.isArray(data.data) ? (data.data as Array<T>) : [];
}

/** An empty text removes the setting. */
const orUndefined = (text: string): string | undefined => (text === "" ? undefined : text);

/** The options with the current value kept, also when the herp configuration does not offer it. */
function withCurrent(options: Array<IPickerOption>, current: string | undefined): Array<IPickerOption> {
    return current && !options.some((option) => option.value === current) ? [...options, { value: current, label: current }] : options;
}

function NameFields({ node, place, patch }: { node: IMountChild; place: MountPlace; patch: Patch }) {
    const t = useT();
    return (
        <>
            <TextField size="small" label={t("Folder name")} value={node.label ?? ""} onValueChange={(text) => patch({ label: orUndefined(text) })} />
            <TextField
                size="small"
                label={t("Technical name")}
                value={node.name ?? ""}
                helperText={place === "top"
                    ? t("Needed at the top. A path with this name keeps working when the folder name changes.")
                    : t("Optional. A path with this name keeps working when the folder name changes.")}
                onValueChange={(text) => patch({ name: orUndefined(text) })}
            />
        </>
    );
}

/** A name template with a picker that appends a field of the record. */
function TemplateField({ label, value, fields, helperText, onValueChange }: {
    label: string;
    value: string | undefined;
    fields: FieldMap | undefined;
    helperText: string;
    onValueChange: (text: string) => void;
}) {
    const t = useT();
    const options = useMemo<Array<SelectOption>>(() => recordFieldChoices(fields).map((choice) => ({ value: choice.key, label: choice.label })), [fields]);
    return (
        <Stack spacing={0.5}>
            <TextField size="small" label={label} value={value ?? ""} helperText={helperText} onValueChange={onValueChange} />
            {options.length > 0 && (
                <Select
                    size="small"
                    label={t("Insert a field")}
                    value={null}
                    options={options}
                    onValueChange={(key) => { if (key) onValueChange(`${value ?? ""}{{context(record:/${key})}}`); }}
                />
            )}
        </Stack>
    );
}

/** A JSON value typed as text: taken only while it parses and has the right shape. */
function JsonDraftField({ label, value, helperText, accept, onAccept }: {
    label: string;
    value: unknown;
    helperText: string;
    accept: (parsed: unknown) => boolean;
    onAccept: (parsed: unknown) => void;
}) {
    const t = useT();
    const [draft, setDraft] = useState(() => (value === undefined ? "" : JSON.stringify(value, null, 2)));
    const [invalid, setInvalid] = useState(false);
    const change = (text: string) => {
        setDraft(text);
        if (text.trim() === "") {
            setInvalid(false);
            onAccept(undefined);
            return;
        }
        try {
            const parsed: unknown = JSON.parse(text);
            if (accept(parsed)) {
                setInvalid(false);
                onAccept(parsed);
                return;
            }
        } catch {
            // Shown below the field until the text parses.
        }
        setInvalid(true);
    };
    return (
        <TextField
            size="small"
            multiline
            rows={3}
            autoResize
            label={label}
            value={draft}
            error={invalid}
            helperText={invalid ? t("Not taken yet: this is no valid JSON of the right shape.") : helperText}
            onValueChange={change}
        />
    );
}

function LimitField({ value, patch }: { value: number | undefined; patch: Patch }) {
    const t = useT();
    const [draft, setDraft] = useState(value === undefined ? "" : String(value));
    const number = Number(draft);
    const invalid = draft !== "" && !(Number.isInteger(number) && number > 0);
    const change = (text: string) => {
        setDraft(text);
        const next = Number(text);
        if (text === "") patch({ listLimit: undefined });
        else if (Number.isInteger(next) && next > 0) patch({ listLimit: next });
    };
    return (
        <TextField
            size="small"
            label={t("Records per folder")}
            value={draft}
            error={invalid}
            helperText={invalid ? t("A whole number above 0.") : t("Empty takes the limit of the folder above, else of the app settings.")}
            onValueChange={change}
        />
    );
}

/** The times every record carries, offered before the fields of the entity. */
const SYSTEM_SORT_FIELDS: ReadonlyArray<IPickerOption> = [
    { value: "updatedAt", label: "Last changed" },
    { value: "createdAt", label: "Created" },
];

/**
 * The order of the records: one field and its direction. A new field keeps the direction chosen
 * before. A sort by several fields (written as JSON) is only shown, so the editor never drops a key.
 */
function SortFields({ sort, fields, patch }: { sort: IMountChild["sort"]; fields: FieldMap | undefined; patch: Patch }) {
    const t = useT();
    const keys = Object.keys(sort ?? {});
    const field = keys.length === 1 ? keys[0] : undefined;
    const options = useMemo(
        () => withCurrent([
            ...SYSTEM_SORT_FIELDS.map((option) => ({ value: option.value, label: t(option.label) })),
            ...sortFieldChoices(fields).map((choice) => ({ value: choice.key, label: choice.label })),
        ], field),
        [fields, field, t],
    );
    if (keys.length > 1) {
        return <Text variant="caption" color="muted">{t("Sorted by {fields}. Edit as JSON to change it.", { "{fields}": keys.join(", ") })}</Text>;
    }
    const direction = field ? sort?.[field] ?? 1 : 1;
    return (
        <>
            <Select
                size="small"
                label={t("Sort by")}
                value={field ?? null}
                options={options}
                emptyOption={t("Last changed first")}
                helperText={t("Which records come first, and so which get a folder when there are more than the limit. The file manager orders the folders it shows itself.")}
                onValueChange={(key) => patch({ sort: key ? { [key]: direction } : undefined })}
            />
            {field && (
                <Select
                    size="small"
                    label={t("Order")}
                    value={direction === -1 ? "desc" : "asc"}
                    options={[{ value: "asc", label: t("Ascending") }, { value: "desc", label: t("Descending") }]}
                    onValueChange={(value) => patch({ sort: { [field]: value === "desc" ? -1 : 1 } })}
                />
            )}
        </>
    );
}

function EntityPicker({ value, onPick }: { value: IMountChild["entity"]; onPick: (entity: string) => void }) {
    const t = useT();
    const entities = useConfiguration<unknown>("/entities", { refetchOnWindowFocus: false });
    const bundles = useConfiguration<unknown>("/bundles", { refetchOnWindowFocus: false });
    const current = typeof value === "string" ? value : isPlainObject(value) ? `${value.bundle}__${value.entity}` : "";
    const options = useMemo(
        () => withCurrent(entityOptions(listOf<IEntitySummary>(entities.data), listOf<IBundleSummary>(bundles.data)), current),
        [entities.data, bundles.data, current],
    );
    return (
        <Autocomplete<IPickerOption>
            size="small"
            label={t("Entity")}
            options={options}
            value={options.find((option) => option.value === current) ?? null}
            getOptionLabel={(option) => option.label}
            getOptionKey={(option) => option.value}
            isOptionEqualToValue={(option, selected) => option.value === selected.value}
            onChange={(option) => onPick(option?.value ?? "")}
            loading={entities.isLoading}
            openLabel={t("Open")}
            clearLabel={t("Clear")}
        />
    );
}

/** The fields of the record above that fit a kind. */
function FieldPicker({ kind, context, value, onPick }: { kind: FieldNodeKind; context: IRecordContext; value: string | undefined; onPick: (key: string) => void }) {
    const t = useT();
    const options = withCurrent(fieldChoices(context.fields, kind).map((choice) => ({ value: choice.key, label: choice.label })), value);
    return (
        <Select
            size="small"
            label={t("Field")}
            value={value || null}
            options={options}
            helperText={context.fields ? undefined : t("The fields of the record above are not known yet. Choose the entity of the folder above first.")}
            onValueChange={(key) => onPick(key ?? "")}
        />
    );
}

function AssetTypePicker({ value, patch }: { value: string | undefined; patch: Patch }) {
    const t = useT();
    const { data } = useConfiguration<unknown>("/asset-types", { refetchOnWindowFocus: false });
    const options = useMemo(() => withCurrent(assetTypeOptions(listOf<IAssetTypeSummary>(data)), value), [data, value]);
    return (
        <Select
            size="small"
            label={t("Asset type")}
            value={value ?? null}
            options={options}
            emptyOption={t("Any asset type")}
            helperText={t("A file put into this folder must be of this type.")}
            onValueChange={(assetType) => patch({ assetType: assetType ?? undefined })}
        />
    );
}

function EntityNodeFields({ node, place, patch }: { node: IMountChild; place: MountPlace; patch: Patch }) {
    const t = useT();
    const fields = useEntityFields(node.entity);
    return (
        <>
            <NameFields node={node} place={place} patch={patch} />
            <EntityPicker value={node.entity} onPick={(entity) => patch({ entity })} />
            <TemplateField
                label={t("Folder name per record")}
                value={node.recordLabel}
                fields={fields}
                helperText={t("Make it unique, for example with a number: records with the same name get a short id.")}
                onValueChange={(text) => patch({ recordLabel: orUndefined(text) })}
            />
            <JsonDraftField
                label={t("Filter (JSON)")}
                value={node.filter}
                helperText={t("Which records get a folder, like the filter of a list. {{context(parent:/_hid)}} is the record above, {{context(currentUser:/_hid)}} the user.")}
                accept={isPlainObject}
                onAccept={(filter) => patch({ filter: filter as IMountChild["filter"] })}
            />
            <SortFields sort={node.sort} fields={fields} patch={patch} />
            <LimitField value={node.listLimit} patch={patch} />
            {(node.entity === "system__tenants" || node.tenantScope !== undefined) && (
                <Checkbox
                    label={t("Everything below belongs to the tenant of the folder")}
                    checked={!!node.tenantScope}
                    onCheckedChange={(checked) => patch({ tenantScope: checked || undefined })}
                />
            )}
        </>
    );
}

function ReferenceNodeFields({ node, context, patch }: { node: IMountChild; context: IRecordContext; patch: Patch }) {
    const t = useT();
    const fields = useEntityFields(targetEntityOf(context.fields?.[node.reference ?? ""]));
    return (
        <>
            <FieldPicker kind="reference" context={context} value={node.reference} onPick={(reference) => patch({ reference })} />
            <TemplateField
                label={t("Folder name per record")}
                value={node.label}
                fields={fields}
                helperText={t("{{index}} is the position in the list.")}
                onValueChange={(text) => patch({ label: orUndefined(text) })}
            />
        </>
    );
}

function ItemsNodeFields({ node, context, patch }: { node: IMountChild; context: IRecordContext; patch: Patch }) {
    const t = useT();
    return (
        <>
            <FieldPicker kind="items" context={context} value={node.items} onPick={(items) => patch({ items })} />
            <TemplateField
                label={t("Folder name per item")}
                value={node.label}
                fields={itemFieldsOf(context.fields?.[node.items ?? ""])}
                helperText={t("{{index}} is the position of the item.")}
                onValueChange={(text) => patch({ label: orUndefined(text) })}
            />
        </>
    );
}

function AssetNodeFields({ node, context, patch }: { node: IMountChild; context: IRecordContext; patch: Patch }) {
    const t = useT();
    const pick = (asset: string) => {
        const field = context.fields?.[asset];
        // The field tells whether it holds one file or many, and which asset type it takes.
        patch(field ? { asset, multiple: undefined, assetType: undefined, ...assetPatchOf(field) } : { asset });
    };
    return (
        <>
            <FieldPicker kind="asset" context={context} value={node.asset} onPick={pick} />
            <TextField size="small" label={t("Folder name")} value={node.label ?? ""} helperText={t("Empty means the key of the field.")} onValueChange={(text) => patch({ label: orUndefined(text) })} />
            <AssetTypePicker value={node.assetType} patch={patch} />
            <Checkbox label={t("Holds several files")} checked={node.multiple !== false} onCheckedChange={(checked) => patch({ multiple: checked })} />
        </>
    );
}

function DynamicAssetsNodeFields({ node, context, patch }: { node: IMountChild; context: IRecordContext; patch: Patch }) {
    const t = useT();
    return (
        <>
            <FieldPicker
                kind="dynamicAssets"
                context={context}
                value={node.dynamicAssets}
                onPick={(dynamicAssets) => patch({ dynamicAssets, schemaSource: schemaSourceOf(context.fields?.[dynamicAssets]) ?? node.schemaSource })}
            />
            <Text variant="caption" color="muted">{t("Each file entry of the dynamic values becomes a folder of its own.")}</Text>
        </>
    );
}

function LoopNodeFields({ node, patch }: { node: IMountChild; patch: Patch }) {
    const t = useT();
    return (
        <JsonDraftField
            label={t("Entries (JSON list)")}
            value={node.list}
            helperText={t("The folders below are made once per entry. In them, {{context(list:/item)}} is a text entry and {{context(list:/code)}} the key code of an object entry.")}
            accept={(parsed) => Array.isArray(parsed) && parsed.every((item) => typeof item === "string" || isPlainObject(item))}
            onAccept={(list) => patch({ list: (list as IMountChild["list"]) ?? [] })}
        />
    );
}

function KindFields({ node, kind, place, context, patch }: { node: IMountChild; kind: MountNodeKind; place: MountPlace; context: IRecordContext; patch: Patch }) {
    switch (kind) {
        case "static":
            return <NameFields node={node} place={place} patch={patch} />;
        case "entity":
            return <EntityNodeFields node={node} place={place} patch={patch} />;
        case "reference":
            return <ReferenceNodeFields node={node} context={context} patch={patch} />;
        case "items":
            return <ItemsNodeFields node={node} context={context} patch={patch} />;
        case "asset":
            return <AssetNodeFields node={node} context={context} patch={patch} />;
        case "dynamicAssets":
            return <DynamicAssetsNodeFields node={node} context={context} patch={patch} />;
        case "loop":
            return <LoopNodeFields node={node} patch={patch} />;
    }
}

/** The folder as JSON: pasted JSON replaces it, its subfolders included, when it is well-formed. */
function NodeJson({ mounts, path, node, onChange }: { mounts: ReadonlyArray<IMountChild>; path: Array<number>; node: IMountChild; onChange: (mounts: Array<IMountChild>) => void }) {
    const t = useT();
    const [open, setOpen] = useState(false);
    const [draft, setDraft] = useState("");
    const [error, setError] = useState<string | null>(null);
    const toggle = () => {
        setDraft(JSON.stringify(node, null, 2));
        setError(null);
        setOpen(!open);
    };
    const apply = () => {
        let parsed: unknown;
        try {
            parsed = JSON.parse(draft);
        } catch (err) {
            setError(t("The text is no valid JSON: {error}", { "{error}": err instanceof Error ? err.message : String(err) }));
            return;
        }
        if (!isPlainObject(parsed)) {
            setError(t("Paste one folder here, as a JSON object."));
            return;
        }
        const candidate = replaceMountNode(mounts, path, parsed as IMountChild);
        const key = path.join(".");
        const errors = validateMounts(candidate).filter((problem) => {
            const at = problem.path.join(".");
            return problem.severity === "error" && (at === key || at.startsWith(`${key}.`));
        });
        if (errors.length) {
            setError(errors.map((problem) => t(problem.message, problem.replace)).join(" · "));
            return;
        }
        setError(null);
        setOpen(false);
        onChange(candidate);
    };
    return (
        <Stack spacing={1}>
            <div>
                <Button variant="text" size="small" onClick={toggle}>{open ? t("Close the JSON") : t("Edit as JSON")}</Button>
            </div>
            {open && (
                <>
                    <TextField
                        size="small"
                        multiline
                        rows={8}
                        autoResize
                        label={t("JSON of this folder")}
                        value={draft}
                        error={!!error}
                        helperText={error ?? t("Paste a folder here to replace this one, its subfolders included.")}
                        onValueChange={setDraft}
                    />
                    <div>
                        <Button variant="contained" size="small" onClick={apply}>{t("Apply to this folder")}</Button>
                    </div>
                </>
            )}
        </Stack>
    );
}

export interface INodeEditorProps {
    mounts: ReadonlyArray<IMountChild>;
    path: Array<number>;
    onChange: (mounts: Array<IMountChild>) => void;
}

/** The editor of the folder at `path`. */
export default function NodeEditor({ mounts, path, onChange }: INodeEditorProps) {
    const t = useT();
    const node = mountNodeAt(mounts, path);
    if (!node) {
        return null;
    }
    const kind = mountNodeKindOf(node);
    const place = mountChildPlaceOf(mounts, path.slice(0, -1));
    const key = path.join(".");
    const patch: Patch = (values) => onChange(patchMountNode(mounts, path, values));
    return (
        <Stack spacing={1.5} className={styles.editor}>
            <Text variant="bodyStrong">{t(KIND_INFO[kind].label)}</Text>
            <RecordContext mounts={mounts} path={path}>
                {(context) => <KindFields key={key} node={node} kind={kind} place={place} context={context} patch={patch} />}
            </RecordContext>
            <NodeJson key={`json:${key}`} mounts={mounts} path={path} node={node} onChange={onChange} />
        </Stack>
    );
}
