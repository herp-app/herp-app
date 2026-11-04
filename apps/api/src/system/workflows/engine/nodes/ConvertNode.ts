import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import { WorkflowNodeType } from "../NodeType.js";
import { field } from "./nodeFields.js";
import { WORKFLOW_NODE_TYPES } from "herp-types";
import { getListServiceInstance } from "../../../lists/listServiceAccessor.js";

/** @file The Convert workflow node: converts a measure value into another unit of the same dimension. */

interface IUnitItem {
    key: string;
    label: string;
    active?: boolean;
    dimension?: unknown;
    factor?: unknown;
}

/**
 * Converts a measure value into another unit of the SAME dimension, using the
 * factors of the `units` list — the single place conversion knowledge lives.
 * No dimensional algebra. No currency conversion either, because exchange rates
 * change over time. A unit without a factor cannot be converted.
 */
export class ConvertNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.convert,
        group: "utility",
        label: "Convert",
        description: "Convert a measure value into another unit of the same dimension",
        icon: "swap_horiz",
    };

    public override readonly summary = ["→ {inputs.to}"];

    public override readonly inputSchema = {
        value: field("value", "unknown", "Value", {
            description: "A measure value ({ amount, unit }) — e.g. a measure field picked from a record",
        }),
        to: field("to", "enumeration", "Target unit", {
            items: this._unitItems(),
        }),
    };

    public override readonly outputSchema = {
        value: field("value", "unknown", "Converted value", { description: "{ amount, unit, baseAmount } in the target unit" }),
        amount: field("amount", "number", "Amount"),
    };

    /** Convertible units (factor present), for the designer's target select. */
    private _unitItems(): { [key: string]: string } {
        try {
            const items = getListServiceInstance().getItems("units") as Array<IUnitItem>;
            return Object.fromEntries(
                items
                    .filter((item) => item.active !== false && typeof item.factor === "number")
                    .map((item) => [item.key, item.label]),
            );
        } catch {
            return {};
        }
    }

    public async execute({ inputs }: INodeExecuteArgs): Promise<INodeOutcome> {
        const to = String(inputs.to ?? "");
        if (!to) {
            throw new Error("Convert node requires a target unit (`to`)");
        }

        const raw = inputs.value as { amount?: unknown; unit?: unknown } | null | undefined;
        if (!raw || typeof raw !== "object" || typeof raw.amount !== "number" || typeof raw.unit !== "string") {
            throw new Error("Convert node requires a measure value ({ amount, unit })");
        }

        const items = getListServiceInstance().getItems("units") as Array<IUnitItem>;
        const from = items.find((item) => item.key === raw.unit);
        const target = items.find((item) => item.key === to);

        if (!from || !target) {
            throw new Error(`Convert node: unknown unit "${!from ? raw.unit : to}"`);
        }
        if (from.dimension !== target.dimension) {
            throw new Error(`Convert node: "${raw.unit}" (${String(from.dimension)}) cannot be converted to "${to}" (${String(target.dimension)})`);
        }
        if (typeof from.factor !== "number" || typeof target.factor !== "number") {
            throw new Error(`Convert node: "${typeof from.factor !== "number" ? raw.unit : to}" has no conversion factor`);
        }

        // toPrecision kills binary-float noise from the division.
        const amount = parseFloat(((raw.amount * from.factor) / target.factor).toPrecision(12));
        const baseAmount = amount * target.factor;

        return { outputs: { value: { amount, unit: to, baseAmount }, amount } };
    }
}
