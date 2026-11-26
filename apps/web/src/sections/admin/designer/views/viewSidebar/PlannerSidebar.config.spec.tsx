import type { IView } from "herp-types";
import { contentId, contentValues, currentUser, formValues, hostContext } from "herp-context";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "../../../../../../test/util/test-utils";
import { useAvailableContracts } from "../../../../../app/dataContext/ConfigContext";
import { PlannerSidebar } from "./PlannerSidebar";

/**
 * @file Tests that the planner editor tells the pill picker which context keys a planner has at
 * runtime. The limit filter offers these keys and not the keys of the designer. The form is
 * replaced by a probe that reads the keys where the form would read them.
 */

const seenKeys: Array<string[] | undefined> = [];

vi.mock("../../../../../components/forms/Form", () => ({
    default: function FormProbe() {
        const available = useAvailableContracts();
        seenKeys.push(available ? Array.from(available.keys).sort() : undefined);
        return null;
    },
}));

describe("PlannerSidebar: the context keys of the pill picker", () => {
    afterEach(() => {
        cleanup();
        seenKeys.length = 0;
    });

    it("offers the runtime keys of a planner to the form", () => {
        const view = {
            _hid: "View.6b05436dfc87322cb201d174",
            type: "view",
            name: "jobs",
            entity: { _hid: "Entity.6b05436e8b0af105ad7a5846", type: "entity", name: "job", fields: {} },
            viewType: { planner: { settings: {} } },
        } as unknown as IView;

        render(<PlannerSidebar view={view} onViewTypeChange={vi.fn()} />);

        const expected = [contentId, contentValues, formValues, currentUser, hostContext].map((contract) => contract.key).sort();
        expect(seenKeys.length).toBeGreaterThan(0);
        expect(seenKeys.at(-1)).toEqual(expected);
    });
});
