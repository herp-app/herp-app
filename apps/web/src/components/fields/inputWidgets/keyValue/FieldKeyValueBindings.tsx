import type { IBindingsInputConfiguration, IField, IFieldKeyValue, IFieldsInputWidgetProps, IFieldWidget } from "herp-types";
import { bindingEntriesOf } from "herp-types/utils";
import { Alert, Autocomplete, Box, Button, FormHelperText, Grid, IconButton, Stack, TextField, Tooltip, Typography, useTheme } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/Delete";
import AdsClickIcon from "@mui/icons-material/AdsClick";
import { useEffect, useMemo, useRef, useState } from "react";
import OutlinedFieldset from "../../../forms/fieldsLayer/OutlinedFieldset";
import T, { useT } from "../../../translation/Translation";
import { useFormSchema } from "../../../forms/formContext/FormContext";
import HtmlComment from "../../../../utils/HtmlComment";
import { getHid } from "../../../../utils/helper";
import DataInput from "../../dataInputField/DataInput";
import { isFieldInputDisabled } from "../../FieldUtils";
import type { IBindingOption } from "./bindings/bindingStructure";
import { locateBinding, locateOption, resolveBindingStructure, targetOfFieldPath, targetOptionsOf } from "./bindings/bindingStructure";
import type { IBindingRowValue } from "./bindings/bindingValues";
import { bindingsUpdate, pickerScopeOf, sameExpression, withoutDebugFallbacks } from "./bindings/bindingValues";
import { useBindingUnits } from "./bindings/useBindingUnits";

/**
 * @file The core bindings input for `keyValue` fields (FieldWidgetType.6adbdc9282f4ab741b4cd837).
 * Each row binds a field inside a sibling structure — the configured `targetField`: a list of
 * blocks such as `steps`, a list inside list items such as `calculationBlocks.blocks`, or a single
 * block — to an expression edited with the standard pill picker. The target is chosen from the
 * structure's bindable leaves or picked by clicking the field in the form (`data-field-path`);
 * keys follow the bindings key format of `herp-types/utils`. One field is bound by one row only
 * (a key by position and its id twin count as the same field). The picker gets the form's
 * `dataInputScope` narrowed by the widget's own scope.
 *
 * Who uses it: templates whose blocks need values that depend on where the template is applied,
 * because the typed fields of a block do not accept expressions themselves. The manufacturing app
 * uses it for its `routing` templates and for `manufacturingStep.bindings` (the values of a work
 * step that depend on the order position). The calculator app still has its own
 * `TemplateBindingsInput` for its calculation templates and moves to this widget later. A field
 * gets it by naming it as its input widget in its yml; the core itself has no such field yet.
 */

type BindingsMap = Record<string, unknown>;
type Props = IFieldsInputWidgetProps<BindingsMap, IFieldKeyValue, IFieldWidget<IBindingsInputConfiguration>>;

/** A row as the widget edits it; `revision` remounts its editor when the widget rewrote the expression. */
interface IRow extends IBindingRowValue {
    id: number;
    revision: number;
}

/** What the target selection lists: an offered target, or a stored one that is not available. */
interface ITargetChoice {
    key: string;
    group: string;
    label: string;
    optionLabel: string;
    byPosition: boolean;
}

/** The picker accepts every context type: the consumer converts the resolved value for its field. */
const ANY_VALUE: IField = {
    _hid: "Field__unknown.bindingExpression",
    type: "field",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    fieldType: "unknown",
    name: "bindingExpression",
    label: "Expression",
};

function isComplete(row: IBindingRowValue | undefined): boolean {
    return !!row && row.target !== "" && row.expression.trim() !== "";
}

function choiceOf(option: IBindingOption): ITargetChoice {
    return {
        key: option.key,
        group: option.unitLabel,
        label: option.unitLabel ? `${option.unitLabel} · ${option.fieldLabel}` : option.fieldLabel,
        optionLabel: option.fieldLabel,
        byPosition: option.byPosition,
    };
}

/** The row's choices with its own selection placed next to the field it names (or first). */
function withSelection(choices: Array<ITargetChoice>, selected: ITargetChoice, fieldKey: string): Array<ITargetChoice> {
    const at = choices.findIndex((choice) => choice.key === fieldKey);
    return at < 0 ? [selected, ...choices] : [...choices.slice(0, at), selected, ...choices.slice(at)];
}

/** Whether the stored bindings are what the complete rows hold (by meaning, see sameExpression). */
function matchesRows(stored: Array<[string, string]>, rows: Array<IRow>): boolean {
    const complete = rows.filter(isComplete);
    if (complete.length !== stored.length) return false;
    const byTarget = new Map(complete.map((row) => [row.target, row.expression]));
    return stored.every(([target, expression]) => {
        const mine = byTarget.get(target);
        return mine !== undefined && sameExpression(mine, expression);
    });
}

function FieldKeyValueBindings(props: Props) {
    const t = useT();
    const theme = useTheme();
    const { field, path, value, onChange, widget, formConfiguration, error, errorShow } = props;
    const configuration = widget?.configuration;
    const targetField = typeof configuration?.targetField === "string" ? configuration.targetField.trim() : "";
    const bindableFields = configuration?.bindableFields;
    const disabled = isFieldInputDisabled(field, formConfiguration);
    const items = typeof field.items === "object" ? field.items : undefined;

    const schema = useFormSchema();
    const structure = useMemo(() => (targetField ? resolveBindingStructure(schema, path, targetField) : undefined), [schema, path, targetField]);
    const units = useBindingUnits(structure);
    const options = useMemo(() => (structure ? targetOptionsOf(structure, units, bindableFields, t) : []), [structure, units, bindableFields, t]);
    const choices = useMemo(() => options.map(choiceOf), [options]);
    const scope = useMemo(() => pickerScopeOf(formConfiguration?.dataInputScope, configuration?.dataInputScope), [formConfiguration?.dataInputScope, configuration?.dataInputScope]);

    // Pick mode (see below): the row whose target the next click on the form sets; removing that
    // row ends it.
    const rootRef = useRef<HTMLDivElement | null>(null);
    const [picking, setPicking] = useState<number | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    // Rows live locally (a row without target or expression is not stored yet) and follow the
    // stored map whenever it changes from outside — another editor, a reset, a reload.
    const nextId = useRef(0);
    const rowsOfValue = (map: unknown): Array<IRow> => bindingEntriesOf(map).map(([target, expression]) => ({ id: nextId.current++, target, expression, revision: 0 }));
    const [rows, setRows] = useState<Array<IRow>>(() => rowsOfValue(value));
    useEffect(() => {
        setRows((current) => (matchesRows(bindingEntriesOf(value), current) ? current : rowsOfValue(value)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [value]);

    const update = (id: number, patch: Partial<IRow>) => {
        const before = rows.find((row) => row.id === id);
        if (!before) return;
        const next = rows.map((row) => (row.id === id ? { ...row, ...patch } : row));
        setRows(next);
        // Only what is stored goes out: a row that neither was nor becomes complete changes nothing.
        if (isComplete(before) || isComplete(next.find((row) => row.id === id))) onChange(bindingsUpdate(value, next), path);
    };
    // The offered target a key names; a key by position and its id twin name the same field.
    const optionOfKey = (key: string) => (structure ? locateOption(key, structure, units, options) : undefined);
    const fieldKeyOf = (key: string): string => optionOfKey(key)?.option.key ?? key;
    /** Sets a row's target; false, changing nothing, when another row already binds that field. */
    const setTarget = (id: number, target: string): boolean => {
        const row = rows.find((candidate) => candidate.id === id);
        if (!row || row.target === target) return true;
        const fieldKey = fieldKeyOf(target);
        if (target && rows.some((other) => other.id !== id && fieldKeyOf(other.target) === fieldKey)) return false;
        update(id, { target });
        return true;
    };
    const setExpression = (id: number, raw: string) => {
        const row = rows.find((candidate) => candidate.id === id);
        if (!row) return;
        const expression = withoutDebugFallbacks(raw);
        if (sameExpression(expression, row.expression)) return;
        update(id, { expression, revision: expression === raw ? row.revision : row.revision + 1 });
    };
    const remove = (id: number) => {
        const row = rows.find((candidate) => candidate.id === id);
        const next = rows.filter((candidate) => candidate.id !== id);
        setRows(next);
        if (picking === id) setPicking(null);
        if (isComplete(row)) onChange(bindingsUpdate(value, next), path);
    };
    const add = () => setRows([...rows, { id: nextId.current++, target: "", expression: "", revision: 0 }]);

    // Pick mode: the next click on a bindable field of the form becomes the row's target.
    const setTargetRef = useRef(setTarget);
    setTargetRef.current = setTarget;
    const highlight = `2px solid ${theme.palette.primary.main}`;
    useEffect(() => {
        if (picking === null || !structure) return;
        let highlighted: HTMLElement | null = null;
        const clear = () => {
            if (highlighted) highlighted.style.outline = "";
            highlighted = null;
        };
        const fieldElementOf = (event: Event): HTMLElement | null => {
            const root = rootRef.current;
            // The widget's own controls (the toggle, the rows, Add binding) keep working while picking.
            if (root && event.target instanceof Node && root.contains(event.target)) return null;
            const element = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-field-path]") : null;
            // Nor is the field around the widget a target: its own wrapper or a document it lies in.
            return element && !(root && element.contains(root)) ? element : null;
        };
        const pick = (element: HTMLElement) => targetOfFieldPath(element.dataset.fieldPath ?? "", structure, units, bindableFields, t);
        const onMove = (event: MouseEvent) => {
            const element = fieldElementOf(event);
            if (element === highlighted) return;
            clear();
            if (element && pick(element)) {
                highlighted = element;
                element.style.outline = highlight;
            }
        };
        const onClick = (event: MouseEvent) => {
            const element = fieldElementOf(event);
            if (!element) return;
            event.preventDefault();
            event.stopPropagation();
            clear();
            const picked = pick(element);
            if (!picked) {
                setNotice("Only a bindable field of the target structure can be picked.");
                return;
            }
            if (!setTargetRef.current(picking, picked.key)) {
                setNotice("This field is already bound in another row.");
                return;
            }
            setNotice(null);
            setPicking(null);
        };
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            clear();
            setPicking(null);
        };
        document.addEventListener("mousemove", onMove, true);
        document.addEventListener("click", onClick, true);
        document.addEventListener("keydown", onKey, true);
        return () => {
            clear();
            document.removeEventListener("mousemove", onMove, true);
            document.removeEventListener("click", onClick, true);
            document.removeEventListener("keydown", onKey, true);
        };
    }, [picking, structure, units, bindableFields, t, highlight]);

    const choiceOfKey = (key: string): ITargetChoice | null => {
        if (!key) return null;
        const found = optionOfKey(key);
        if (found) {
            const choice = choiceOf(found.option);
            if (choice.key === key) return choice;
            // The field under another spelling of its key (by position while its item has an id by
            // now, or with slashes): it still resolves, so it shows as that field.
            const optionLabel = found.byPosition ? `${choice.optionLabel} (${t("by position")})` : choice.optionLabel;
            return { ...choice, key, optionLabel, byPosition: found.byPosition };
        }
        // A stored target that is not on offer (its item is gone, its block changed, or it is no
        // longer bindable) stays visible so it can be retargeted or removed.
        const located = structure ? locateBinding(key, structure, units) : undefined;
        const unitLabel = located?.unit ? options.find((option) => option.unit.path === located.unit?.path)?.unitLabel : undefined;
        const label = `${unitLabel ? `${unitLabel} · ${located?.target.path}` : key} (${t("missing")})`;
        return { key, group: "", label, optionLabel: label, byPosition: false };
    };

    const fieldKeys = new Map(rows.map((row) => [row.id, fieldKeyOf(row.target)]));
    const hideLabel = !!configuration?.hideLabel;

    return (
        <>
            <HtmlComment text="Input Widget: FieldKeyValueBindings" />
            <OutlinedFieldset id={getHid(field._hid) || undefined} error={errorShow && !!error} required={!field.optional} label={hideLabel ? undefined : <T>{field.label}</T>}>
                <Stack spacing={1} ref={rootRef} sx={{ py: 1 }}>
                    {!targetField && <Alert severity="info" variant="outlined"><T>Set the target structure field in the widget configuration.</T></Alert>}
                    {targetField && !structure && (
                        <Alert severity="warning" variant="outlined">
                            <T replace={{ $field: targetField }}>The target structure field $field is not a block, a document or a list of them in this form.</T>
                        </Alert>
                    )}
                    {picking !== null && <Alert severity="info" variant="outlined" sx={{ py: 0 }}><T>Click a field of the target structure in the form. Escape cancels.</T></Alert>}
                    {notice && <Alert severity="warning" variant="outlined" sx={{ py: 0 }} onClose={() => setNotice(null)}><T>{notice}</T></Alert>}
                    {rows.length === 0 && <Typography variant="body2" color="text.secondary"><T>No bindings yet</T></Typography>}
                    {rows.map((row) => {
                        const selected = choiceOfKey(row.target);
                        const usedElsewhere = new Set(rows.filter((other) => other.id !== row.id).map((other) => fieldKeys.get(other.id)));
                        const rowChoices = choices.filter((choice) => !usedElsewhere.has(choice.key));
                        const listed = selected && !rowChoices.some((choice) => choice.key === selected.key) ? withSelection(rowChoices, selected, fieldKeys.get(row.id) ?? selected.key) : rowChoices;
                        return (
                            <Grid container spacing={1} alignItems="flex-start" key={row.id}>
                                <Grid item xs={12} md={5}>
                                    <Stack direction="row" spacing={0.5} alignItems="center">
                                        <Autocomplete
                                            sx={{ flexGrow: 1 }}
                                            size="small"
                                            options={listed}
                                            value={selected}
                                            disabled={disabled}
                                            groupBy={(choice) => choice.group}
                                            getOptionLabel={(choice) => choice.label}
                                            isOptionEqualToValue={(a, b) => a.key === b.key}
                                            onChange={(_event, choice) => setTarget(row.id, choice?.key ?? "")}
                                            renderOption={(optionProps, choice) => <li {...optionProps} key={choice.key}>{choice.optionLabel}</li>}
                                            renderInput={(params) => (
                                                <TextField
                                                    {...params}
                                                    label={t("Target field")}
                                                    margin="normal"
                                                    helperText={selected?.byPosition ? t("Bound by position: reordering the list moves this binding.") : undefined}
                                                />
                                            )}
                                        />
                                        {!disabled && structure && (
                                            <Tooltip title={t("Pick the field in the form")}>
                                                <IconButton size="small" sx={{ mt: 1 }} color={picking === row.id ? "primary" : "default"} onClick={() => setPicking(picking === row.id ? null : row.id)}>
                                                    <AdsClickIcon fontSize="small" />
                                                </IconButton>
                                            </Tooltip>
                                        )}
                                    </Stack>
                                </Grid>
                                <Grid item xs={11} md={6}>
                                    <DataInput
                                        key={`${row.id}.${row.revision}`}
                                        label={t("Expression")}
                                        value={row.expression}
                                        acceptData={ANY_VALUE}
                                        expressions={items?.expressions}
                                        scope={scope}
                                        disabled={disabled}
                                        onChange={(expression) => setExpression(row.id, expression)}
                                    />
                                </Grid>
                                <Grid item xs={1} sx={{ display: "flex", justifyContent: "center", pt: 3 }}>
                                    {!disabled && (
                                        <IconButton size="small" aria-label={t("Remove binding")} onClick={() => remove(row.id)}>
                                            <DeleteIcon fontSize="small" />
                                        </IconButton>
                                    )}
                                </Grid>
                            </Grid>
                        );
                    })}
                    {!disabled && (
                        <Box>
                            <Button size="small" variant="outlined" startIcon={<AddIcon />} onClick={add}><T>Add binding</T></Button>
                        </Box>
                    )}
                    {field.description && <FormHelperText><T>{field.description}</T></FormHelperText>}
                    {errorShow && error && <FormHelperText error>{t(error)}</FormHelperText>}
                </Stack>
            </OutlinedFieldset>
        </>
    );
}

// The rows render their own pill editor; a map-level DataInput (Field.tsx's wrapper) would feed
// the whole object into a string editor.
FieldKeyValueBindings.hasDataInput = true;

export default FieldKeyValueBindings;
