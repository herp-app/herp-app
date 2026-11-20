import { useMemo } from "react";
import { atom, useAtomValue } from "jotai";
import { useFormFieldPaths, useFormId } from "../../../../forms/formContext/FormContext";
import { fieldKey, fieldStateAtomFamily } from "../../../../forms/formContext/atoms";
import type { IBindingStructure, IBindingUnitState } from "./bindingStructure";
import { unitsOf } from "./bindingStructure";

/**
 * @file The units of a bindings widget's target structure as the form holds them now: found in
 * the form's field paths, with each item's stable id (`<item>._hid`) and a block's selected key
 * read from their field states. Subscribes to the path list and to those few states only, so
 * typing anywhere else in the form does not re-render the widget.
 */

/** The values of the given field states, subscribed to exactly those states. */
function useFormFieldValues(paths: Array<string>): Record<string, unknown> {
    const formId = useFormId();
    const pathsKey = paths.join("\u0000");
    const valuesAtom = useMemo(() => {
        const list = pathsKey ? pathsKey.split("\u0000") : [];
        return atom((get) => {
            const out: Record<string, unknown> = {};
            if (!formId) return out;
            for (const path of list) out[path] = get(fieldStateAtomFamily(fieldKey(formId, path)))?.value;
            return out;
        });
    }, [formId, pathsKey]);
    return useAtomValue(valuesAtom);
}

function textOf(value: unknown): string | undefined {
    return typeof value === "string" && value.length > 0 ? value : undefined;
}

/** The structure's units with their ids and selected blocks, in list order. */
export function useBindingUnits(structure: IBindingStructure | undefined): Array<IBindingUnitState> {
    const fieldPaths = useFormFieldPaths();
    const units = useMemo(() => (structure ? unitsOf(structure, fieldPaths) : []), [structure, fieldPaths]);
    const isBlock = structure?.unit.fieldType === "block";
    const statePaths = useMemo(() => {
        const out: Array<string> = [];
        for (const unit of units) {
            if (unit.itemPath) out.push(`${unit.itemPath}._hid`);
            if (isBlock) out.push(unit.path);
        }
        return out;
    }, [units, isBlock]);
    const values = useFormFieldValues(statePaths);
    return useMemo(() => units.map((unit) => ({
        ...unit,
        itemId: unit.itemPath ? textOf(values[`${unit.itemPath}._hid`]) : undefined,
        blockKey: isBlock ? textOf(values[unit.path]) : undefined,
    })), [units, values, isBlock]);
}
