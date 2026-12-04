import type { IDisplay, IEntity } from "herp-types";
import type { IPlannerCardSetup } from "./PlannerCard";
import type { IPlannerDay } from "./plannerDays";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";

/**
 * @file Component tests of one planner day. The day shows a small hint with the count of the cards
 * on hidden days next to it (a hidden weekend), with "card" for one and "cards" for more, and no
 * hint without such cards. The hint is only a text, it is no card and no drop entry.
 */

// the real templating without translations, so the English plural of a key is checked too
vi.mock("../../translation/Translation", async () => {
    const { translateText } = await import("herp-expressions");
    const translate = (text: string, values?: Record<string, unknown>): string => translateText(text, values ?? {}, {});
    return {
        default: ({ children }: { children: string }) => <>{children}</>,
        t: translate,
        useT: () => translate,
        getTranslations: () => ({}),
        reportMissingTranslationKey: () => undefined,
    };
});

const { default: PlannerDay } = await import("./PlannerDay");

const FRIDAY: IPlannerDay = { day: "2026-11-27", weekday: 5, isToday: false, isPast: false, startsWeek: false };
const KEYS = { rankKey: "rank" };
const CARD_SETUP: IPlannerCardSetup = {
    entity: { _hid: "Entity.6179165c20b32aa362bfc001" } as unknown as IEntity,
    cardDisplay: { _hid: "Display.6179165c20b32aa362bfc007" } as unknown as IDisplay,
};
const NO_GROUPS = new Set<string>();

function renderDay(hiddenCount?: number) {
    return render(<PlannerDay
        day={FRIDAY}
        records={[]}
        keys={KEYS}
        capacities={[]}
        filtered={false}
        overflow={false}
        loading={false}
        collapsed={NO_GROUPS}
        onToggleGroup={() => undefined}
        cardSetup={CARD_SETUP}
        locale="en-US"
        hiddenCount={hiddenCount}
    />);
}

describe("PlannerDay", () => {
    afterEach(cleanup);

    it("shows the count of the cards on hidden days", () => {
        const { container } = renderDay(3);
        const hint = container.querySelector("[data-hidden-count]");
        expect(hint?.textContent).toBe("3 cards on hidden days");
        expect(hint?.getAttribute("data-hidden-count")).toBe("3");
        // a text only, no card to drag and no entry of the drop list
        expect(hint?.closest("[data-planner-entry]")).toBeNull();
        expect(hint?.querySelector("button")).toBeNull();
    });

    it("says card for one card and cards for more", () => {
        expect(renderDay(1).container.querySelector("[data-hidden-count]")?.textContent).toBe("1 card on hidden days");
        cleanup();
        expect(renderDay(2).container.querySelector("[data-hidden-count]")?.textContent).toBe("2 cards on hidden days");
    });

    it("shows no hint without cards on hidden days", () => {
        expect(renderDay(0).container.querySelector("[data-hidden-count]")).toBeNull();
        cleanup();
        expect(renderDay().container.querySelector("[data-hidden-count]")).toBeNull();
    });
});
