import type { IEntity, IFieldFilter, IFieldsInputWidgetProps, IFieldWidget, IFilter, IValues } from "herp-types";
import { IconButton } from "herp-ui";
import { hidPattern } from "herp-types";
import { useMemo, useRef, useState } from "react";
import { Box, Chip } from "@mui/material";
import { Modal } from "../../../../app/modal/Modal";
import { Edit } from "@mui/icons-material";
import FilterWidget from "../../../filter/FilterWidget";
import { getContextFilterFields, getHostContextFilterFields } from "../../../filter/contextFilterFields";
import { useDataContextSchemaById } from "../../../../app/dataContext/DataContext";
import useDataContextResolver from "../../../../app/dataContext/useDataContextResolver";
import T, { useT } from "../../../translation/Translation";
import { getHid, parseContentType } from "../../../../utils/helper";
import useConfiguration from "../../../../utils/useConfiguration";
import useBundleDirectory from "../../../../utils/useBundleDirectory";
import { contentPathOf } from "../../../../utils/bundleDirectory";
import HtmlComment from "../../../../utils/HtmlComment";
import { isFieldInputDisabled } from "../../FieldUtils";
import FieldFrame from "../../FieldFrame";

/**
 * @file Input widget of a filter field. It shows the conditions of the filter as chips in an
 * outlined fieldset with the field's label (hidden with `hideLabel`) and description, like the other
 * composite inputs, and edits the whole filter in a dialog. The filter schema is a content type or
 * the hid of an entity. For an entity, the bundle directory gives the bundle name of its path.
 */

/** The shape of an Entity hid, the second form a filter schema can take. */
const ENTITY_HID_PATTERN = hidPattern("Entity");

interface IFieldFilterChipsConfiguration extends IValues {
    _hid: "";
    hideLabel?: boolean;
}

type Props = IFieldsInputWidgetProps<string | null, IFieldFilter, IFieldWidget<IFieldFilterChipsConfiguration>>;

/**
 * Displays active filter conditions as chips.
 * Edit button opens a dialog with the full FilterWidget.
 * Value is stored as JSON string.
 */
function FieldFilterChips(props: Props) {
    const { value, field, onChange, path, formConfiguration, widget, error, errorShow } = props;
    const disabled = isFieldInputDisabled(field, formConfiguration);
    const t = useT();
    const [dialogOpen, setDialogOpen] = useState(false);

    // `filterSchema` is a herp-expression resolved against `formValues` — a plain
    // `Content__b__e` literal passes through unchanged, an expression like
    // `{{context(formValues:./entity)}}` binds the filter to a dynamic sibling
    // entity (relative paths resolve against this field's position).
    const { resolved } = useDataContextResolver(
        field.filterSchema ? ({ filterSchema: field.filterSchema } as unknown as IValues) : undefined,
        { currentPosition: (path ?? []).slice(0, -1) },
    );
    const resolvedSchema = (typeof resolved?.filterSchema === "string" ? resolved.filterSchema : undefined)
        // A literal (non-expression) filterSchema must work even without a data
        // context (e.g. a view/dashboard filter rendered outside a form scope).
        ?? (field.filterSchema && !field.filterSchema.includes("{{") ? field.filterSchema : undefined);

    // The published `formValues` context can transiently drop a nested sibling
    // right after an unrelated edit (the form republishes a rebuilt value that
    // momentarily lacks it), so an expression like `{{context(formValues:./entity)}}`
    // resolves to undefined and the schema would flap to "loading". The bound
    // entity is stable in form state, so keep the last successfully-resolved
    // schema instead of tearing the widget down on a spurious blank.
    const lastGoodSchema = useRef<string | undefined>(undefined);
    if (resolvedSchema) lastGoodSchema.current = resolvedSchema;
    const schemaValue = resolvedSchema ?? lastGoodSchema.current;

    // The resolved value is either a `Content__b__e` content type, which names the
    // bundle already, or an Entity hid. The entity keeps its bundle as a hid, so
    // the bundle directory gives the name of its content path. The path stays
    // empty until the directory knows it, and carries the hid only when the
    // bundle list is forbidden (the api accepts both).
    const parsedContentType = schemaValue ? parseContentType(schemaValue) : undefined;
    const resolvedEntityHid = !parsedContentType && schemaValue !== undefined && ENTITY_HID_PATTERN.test(schemaValue) ? schemaValue : undefined;
    const { data: resolvedEntity } = useConfiguration<IEntity>(resolvedEntityHid ? `/entities/${resolvedEntityHid}` : undefined);
    const { nameOf } = useBundleDirectory();
    const entityContentPath = resolvedEntity ? contentPathOf(resolvedEntity, nameOf) : "";

    const filterSchemaPath = parsedContentType
        ? `/content/${parsedContentType.bundle}/${parsedContentType.entity}/filter-schema`
        : entityContentPath ? `/${entityContentPath}/filter-schema` : undefined;
    const {data: loadedFilterSchema} = useConfiguration<IFilter>(filterSchemaPath);

    const filter: IFilter | undefined = useMemo(() => {
        if (!value) return undefined;
        try {
            return JSON.parse(value) as IFilter;
        } catch {
            return undefined;
        }
    }, [value]);

    const chips = useMemo(() => {
        if (!filter?.fields) return [];

        const entries: Array<{ key: string; label: string; deletable: boolean }> = [];
        // Walk flat field conditions AND `$and` / `$or` branches so a logical
        // filter still shows its leaf conditions instead of "No filters". Only
        // top-level flat conditions get per-chip delete (`deletable`); leaves
        // nested inside `$and` / `$or` are display-only (structural removal is
        // ambiguous — edit those via the dialog).
        const walk = (fields: Record<string, unknown>, deletable: boolean, prefix: string) => {
            for (const [fieldPath, condition] of Object.entries(fields)) {
                if (fieldPath === "$and" || fieldPath === "$or") {
                    const branches = Array.isArray(condition) ? condition : [];
                    branches.forEach((branch, i) => {
                        if (branch && typeof branch === "object") {
                            walk(branch as Record<string, unknown>, false, `${prefix}${fieldPath}.${i}.`);
                        }
                    });
                    continue;
                }
                if (!condition || typeof condition !== "object") continue;
                for (const [operator, operatorValue] of Object.entries(condition)) {
                    const displayValue = Array.isArray(operatorValue)
                        ? operatorValue.join(", ")
                        : String(operatorValue ?? "");
                    entries.push({
                        key: `${prefix}${fieldPath}.${operator}`,
                        label: `${fieldPath} ${operator} ${displayValue}`,
                        deletable,
                    });
                }
            }
        };
        walk(filter.fields as Record<string, unknown>, true, "");
        return entries;
    }, [filter]);

    const handleFilterChange = (newFilter: IFilter | undefined) => {
        if (!newFilter) {
            onChange(null, path);
            return;
        }
        onChange(JSON.stringify(newFilter), path);
    };

    const handleRemoveChip = (chipKey: string) => {
        if (!filter) return;

        // A nested path has dots itself (range.start.$gte), so the operator
        // is the part after the last dot.
        const operatorStart = chipKey.lastIndexOf(".");
        const fieldPath = chipKey.slice(0, operatorStart);
        const operator = chipKey.slice(operatorStart + 1);
        const newFields = { ...filter.fields };

        if (newFields[fieldPath] && typeof newFields[fieldPath] === "object" && !Array.isArray(newFields[fieldPath])) {
            const fieldConditions = { ...(newFields[fieldPath] as Record<string, unknown>) };
            delete fieldConditions[operator];

            if (Object.keys(fieldConditions).length === 0) {
                delete newFields[fieldPath];
            } else {
                newFields[fieldPath] = fieldConditions;
            }
        }

        if (Object.keys(newFields).length === 0) {
            onChange(null, path);
        } else {
            onChange(JSON.stringify({ ...filter, fields: newFields }), path);
        }
    };

    // Opt-in: merge the app-context pseudo-fields (current user/roles/time) into
    // the schema so visibility conditions can match against them. Gated by the
    // field's `contextFields` flag (set by the visibility editors only — never
    // for server-side view filters, which can't evaluate context).
    //
    // The context fields must be available even when the entity filter-schema is
    // absent or unstructured — e.g. a dashboard targets the users entity and
    // mainly needs the `ctx_*` fields; if its schema hasn't loaded we still want
    // the context fields. So scaffold a minimal schema when needed, then merge.
    // Host-declared context keys (`hostContext`) published by the designer, so a
    // visibility condition can gate on e.g. `duplicate $eq true`. Only present
    // under `contextFields` (designer visibility editors), never server filters.
    const hostContextSchema = useDataContextSchemaById('hostContext');
    const filterSchema = useMemo<IFilter | undefined>(() => {
        if (!(field as { contextFields?: boolean }).contextFields) return loadedFilterSchema;
        const base = (loadedFilterSchema ?? {}) as { filters?: { items?: { fields?: object } } };
        const items = base.filters?.items ?? {};
        const fields = (items as { fields?: object }).fields ?? {};
        return {
            ...base,
            filters: {
                ...base.filters,
                items: { ...items, fields: { ...fields, ...getContextFilterFields(), ...getHostContextFilterFields(hostContextSchema) } },
            },
        } as unknown as IFilter;
    }, [loadedFilterSchema, hostContextSchema, (field as { contextFields?: boolean }).contextFields]);

    return (<FieldFrame
        mode="fieldset"
        id={getHid(field._hid)}
        label={widget?.configuration?.hideLabel ? undefined : field.label}
        description={field.description}
        required={!field.optional}
        error={!!(errorShow && error)}
    >
        <HtmlComment text="Input Widget: FieldFilterChips" />
        <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 0.5, minHeight: 32 }}>
            {chips.map((chip) => (
                <Chip
                    key={chip.key}
                    label={chip.label}
                    size="small"
                    {...(chip.deletable && !disabled ? { onDelete: () => handleRemoveChip(chip.key) } : {})}
                />
            ))}

            {chips.length === 0 && (
                <Chip label={<T>{"No filters"}</T>} size="small" variant="outlined" />
            )}

            {!disabled && <IconButton size="small" onClick={() => setDialogOpen(true)}>
                <Edit fontSize="small" />
            </IconButton>}

            <Modal
                open={dialogOpen}
                label={t(field.label)}
                size="md"
                onApply={() => setDialogOpen(false)}
                onClose={() => setDialogOpen(false)}
            >
                <Box sx={{ p: 2 }}>
                    {filterSchema ? (
                        <FilterWidget
                            filterSchema={filterSchema}
                            value={filter}
                            onChange={handleFilterChange}
                            allowDataInput={field.allowDataInput ?? !!formConfiguration?.allowDataInput}
                            dataInputScope={formConfiguration?.dataInputScope}
                        />
                    ) : (
                        <T>{"Loading filter schema..."}</T>
                    )}
                </Box>
            </Modal>
        </Box>
    </FieldFrame>);
}

FieldFilterChips.hasDataInput = true;

export default FieldFilterChips;
