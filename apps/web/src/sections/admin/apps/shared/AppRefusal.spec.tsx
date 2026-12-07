import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { CUSTOMS_LINE, busyLine, deliveryRefusal } from "../../../../../test/util/appReviewFixtures";
import AppRefusal from "./AppRefusal";

/**
 * @file Spec of the alert that shows why the server refused a review or a run. A message of one
 * line reads as one text after its lead. A refusal that lists its problems shows its head after the
 * lead and each problem as its own list item.
 */

describe("AppRefusal", () => {
    it("shows a one-line message after its lead as one text, without a list", () => {
        render(<AppRefusal severity="warning" lead="Installation not possible." message="The package changed since the review." />);

        expect(screen.getByText("Installation not possible. The package changed since the review.")).toBeTruthy();
        expect(screen.queryByRole("list")).toBeNull();
    });

    it("shows the head of a listed refusal after its lead, and each problem as its own item", () => {
        render(<AppRefusal severity="warning" lead="Installation not possible." message={deliveryRefusal([CUSTOMS_LINE, busyLine("Safety net")])} />);

        const alert = screen.getByRole("alert");
        expect(within(alert).getByText("Installation not possible. The app cannot be delivered as asked:")).toBeTruthy();
        const items = within(within(alert).getByRole("list")).getAllByRole("listitem");
        expect(items.map((item) => item.textContent)).toEqual([CUSTOMS_LINE, busyLine("Safety net")]);
    });

    it("shows a message without a lead as it is", () => {
        render(<AppRefusal severity="error" message="The migration failed." />);

        expect(screen.getByRole("alert").getAttribute("data-severity")).toBe("error");
        expect(screen.getByText("The migration failed.")).toBeTruthy();
        expect(screen.queryByRole("list")).toBeNull();
    });

    it("takes the look of its severity", () => {
        render(<AppRefusal severity="info" lead="Switching on not possible." message="Version 1.2.0 waits." />);

        // An info alert is polite: it is no alarm.
        expect(screen.getByRole("status").getAttribute("data-severity")).toBe("info");
        expect(screen.queryByRole("alert")).toBeNull();
    });
});
