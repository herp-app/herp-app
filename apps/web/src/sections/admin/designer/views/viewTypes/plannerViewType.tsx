import type { IViewTypeDesigner } from "../viewTypeDesigner";
import { getHid } from "../../../../../utils/helper";

/**
 * @file The planner view type in the view designer. It has the texts of the planner, the picture
 * of its tile, its action list, its references and the shared switches it hides. The planner editor
 * is viewSidebar/PlannerSidebar.tsx. Keep this file free of editors and of the save store, see
 * viewTypeDesigner.ts.
 */

function PlannerSchematic() {
    // A backlog column on the left, then four day columns. Every day has a bar on top and cards below.
    const dayXs = [42, 70, 98, 126];
    const barWidths = [18, 24, 12, 22];
    const cardCounts = [3, 2, 4, 1];
    return (
        <>
            <rect x="4" y="4" width="152" height="92" rx="3" fill="none" stroke="currentColor" strokeOpacity="0.25" />
            <rect x="8" y="10" width="28" height="80" rx="2" fill="currentColor" fillOpacity="0.06" stroke="currentColor" strokeOpacity="0.2" />
            {[16, 32, 48].map((y) => (
                <rect key={`backlog-${y}`} x="11" y={y} width="22" height="12" rx="2" fill="currentColor" fillOpacity="0.18" />
            ))}
            {dayXs.map((x, index) => (
                <g key={`day-${x}`}>
                    <rect x={x} y="10" width="26" height="80" rx="2" fill="none" stroke="currentColor" strokeOpacity="0.15" />
                    <rect x={x + 3} y="14" width="20" height="3" rx="1" fill="currentColor" fillOpacity="0.15" />
                    <rect x={x + 3} y="14" width={barWidths[index]} height="3" rx="1" fill="currentColor" fillOpacity="0.5" />
                    {Array.from({ length: cardCounts[index] }, (_, card) => (
                        <rect key={`card-${x}-${card}`} x={x + 3} y={22 + card * 16} width="20" height="12" rx="2" fill="currentColor" fillOpacity="0.18" />
                    ))}
                </g>
            ))}
        </>
    );
}

/** Makes a hid of a loaded reference. A hid and an empty value stay as they are. */
function flatten(value: unknown): unknown {
    return value === undefined || value === null || typeof value === "string"
        ? value
        : getHid(value as Parameters<typeof getHid>[0]);
}

/** Makes hids of the loaded references inside the limit block of a capacity. */
function normalizeLimit(limit: unknown): unknown {
    const fromEntity = (limit as { fromEntity?: Record<string, unknown> } | undefined)?.fromEntity;
    if (!fromEntity) return limit;
    return {
        ...(limit as Record<string, unknown>),
        fromEntity: {
            ...fromEntity,
            entity: flatten(fromEntity.entity),
            dateField: flatten(fromEntity.dateField),
            valueField: flatten(fromEntity.valueField),
        },
    };
}

function normalizePlanner(raw: unknown): unknown {
    const planner = raw as Record<string, unknown>;
    const itemActions = Array.isArray(planner.itemActions) ? planner.itemActions.map(flatten) : planner.itemActions;
    const capacities = Array.isArray(planner.capacities)
        ? planner.capacities.map((capacity: Record<string, unknown>) => ({
            ...capacity,
            sumField: flatten(capacity.sumField),
            limit: normalizeLimit(capacity.limit),
        }))
        : planner.capacities;
    // A key without a value stays undefined. The save drops it, like the kanban does.
    return {
        ...planner,
        dateField: flatten(planner.dateField),
        rankField: flatten(planner.rankField),
        pinField: flatten(planner.pinField),
        groupField: flatten(planner.groupField),
        cardDisplay: flatten(planner.cardDisplay),
        editForm: flatten(planner.editForm),
        itemActions,
        capacities,
    };
}

export const plannerViewType: IViewTypeDesigner<"planner"> = {
    label: "Planner",
    description: "Cards on days over several weeks, with a backlog. Drag to plan; a bar per day shows the sum against a limit.",
    Schematic: PlannerSchematic,
    actionLists: [
        { key: "itemActions", title: "Item actions", subtitle: "Per-card buttons shown on each planner card." },
    ],
    // The planner sorts by its rank and shows all days of its window, so it has no sorting and no pages.
    hiddenSharedSwitches: ["disableSorting", "disablePagination"],
    normalize: normalizePlanner,
    // The fields of the entity, the card display, the edit form, the item actions, and the sum field
    // and limit entity of every capacity. The runtime reads the fields, the display, the edit form and
    // the limit entity as objects, so the preview swaps them. Without a loaded edit form the planner shows no rail.
    references: [
        { path: "dateField", refType: "field", swapInPreview: true },
        { path: "rankField", refType: "field", swapInPreview: true },
        { path: "pinField", refType: "field", swapInPreview: true },
        { path: "groupField", refType: "field", swapInPreview: true },
        { path: "cardDisplay", refType: "display", swapInPreview: true },
        { path: "editForm", refType: "form", swapInPreview: true },
        { path: "itemActions[]", refType: "menu", swapInPreview: true },
        { path: "capacities[].sumField", refType: "field", swapInPreview: true },
        { path: "capacities[].limit.fromEntity.entity", refType: "entity", swapInPreview: true },
        { path: "capacities[].limit.fromEntity.dateField", refType: "field", swapInPreview: true },
        { path: "capacities[].limit.fromEntity.valueField", refType: "field", swapInPreview: true },
    ],
};
