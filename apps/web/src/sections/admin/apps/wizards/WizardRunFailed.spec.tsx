import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { busyLine, deliveryRefusal } from "../../../../../test/util/appReviewFixtures";
import WizardRunFailed from "./WizardRunFailed";

/**
 * @file Spec of the end of a wizard run that failed. A reason of one line shows as one text, and a
 * run the server refused by its plan lists each problem, such as another app that is busy. A hint
 * below the reason shows only when the wizard gives one. Back and Close call the wizard.
 */

vi.mock("../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const HINT = "If the run stopped partway, Reapply configuration on this page puts the rest of a feature in place.";

const mount = (message: string, hint?: string) => {
    const onBack = vi.fn<() => void>();
    const onClose = vi.fn<() => void>();
    render(<WizardRunFailed message={message} hint={hint} onBack={onBack} onClose={onClose} />);
    return { onBack, onClose };
};

describe("WizardRunFailed", () => {
    it("lists the busy app of a refused plan as its own item", () => {
        mount(deliveryRefusal([busyLine("Safety net")]));

        const alert = screen.getByRole("alert");
        expect(within(alert).getByText("The app cannot be delivered as asked:")).toBeTruthy();
        expect(within(alert).getAllByRole("listitem").map((item) => item.textContent)).toEqual([busyLine("Safety net")]);
    });

    it("shows a one-line reason as one text", () => {
        mount("The migration failed.");

        expect(within(screen.getByRole("alert")).getByText("The migration failed.")).toBeTruthy();
        expect(screen.queryByRole("list")).toBeNull();
    });

    it("shows the hint only when the wizard gives one", () => {
        mount("The migration failed.", HINT);
        expect(screen.getByText(HINT)).toBeTruthy();
    });

    it("shows no hint when the wizard gives none", () => {
        const { container } = render(<WizardRunFailed message="The migration failed." onBack={() => undefined} onClose={() => undefined} />);
        expect(screen.queryByText(HINT)).toBeNull();
        // The reason and the buttons, nothing between them.
        expect(container.children).toHaveLength(2);
    });

    it("calls Back and Close", () => {
        const { onBack, onClose } = mount("The migration failed.");

        fireEvent.click(screen.getByRole("button", { name: "Back" }));
        expect(onBack).toHaveBeenCalledTimes(1);
        expect(onClose).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole("button", { name: "Close" }));
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});
