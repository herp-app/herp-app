// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { Provider, createStore } from "jotai";
import { afterEach, describe, expect, it, vi } from "vitest";
import Section from "../../../../../ui/section/Section";
import ModalRoot from "../../../../../app/modal/ModalRoot";
import ReferenceSelectionModal from "./ReferenceSelectionModal";

/**
 * @file Spec of a reference field's record window: opened from one of the field's buttons it says
 * what it does with the referenced record ("New Address", "Edit Address", "Choose Address") and shows
 * no tabs to switch (the field's buttons do that); without a starting action it keeps its chooser.
 */

vi.mock("../../../../translation/Translation", () => {
    const t = (input: string, replace?: Record<string, unknown>) => Object.entries(replace ?? {}).reduce((text, [key, value]) => text.replace(key, String(value)), input);
    return { default: ({ children }: { children: string }) => <>{children}</>, t, useT: () => t };
});

vi.mock("./ReferenceSelectionForm", () => ({ default: () => <p>record form</p> }));
vi.mock("./ReferenceSelectionView", () => ({ default: () => <p>record list</p> }));

afterEach(cleanup);

const CONFIGURATION = { _hid: "", createForm: "Form.1", editForm: "Form.2", selectView: "View.1" };

function renderWindow(initialAction?: "createForm" | "editForm" | "selectView") {
    render(
        <Provider store={createStore()}>
            <Section rail={<div />}>
                <ReferenceSelectionModal
                    open
                    title="Select a Address"
                    recordLabel="Address"
                    initialAction={initialAction}
                    handleClose={() => undefined}
                    configuration={CONFIGURATION}
                    onChange={() => undefined}
                    value="Content.7"
                />
            </Section>
            <ModalRoot />
        </Provider>,
    );
}

const path = () => document.querySelector("[data-record-dock-path]")?.textContent;

describe("ReferenceSelectionModal opened from a field's button", () => {
    it.each([
        ["createForm", "New Address"],
        ["editForm", "Edit Address"],
        ["selectView", "Choose Address"],
    ] as const)("on %s is titled %s and shows no tabs", (action, title) => {
        renderWindow(action);
        expect(path()).toBe(title);
        expect(screen.queryByRole("tablist")).toBeNull();
    });

    it("keeps its title and its chooser without a starting action", () => {
        renderWindow();
        expect(path()).toBe("Select a Address");
        expect(screen.getByRole("tablist")).toBeTruthy();
    });
});
