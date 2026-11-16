import type { IAppDocPage } from "herp-types";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "../../../../../../test/util/test-utils";
import AppManageDocs from "./AppManageDocs";

/**
 * @file Spec of the Documentation tab on the page of one app: a list of the pages (by title, else
 * by name) and the open page, `index.md` first. A page opens from the list or from a relative link
 * on another page. Images resolve relative to the open page.
 */

vi.mock("../../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const PAGES: Array<IAppDocPage> = [
    { name: "index.md", title: "Start", body: "Read the [setup](guide/setup.md) first." },
    { name: "guide/setup.md", title: "Setup", body: "Setup text ![shot](../images/shot.png) [back](../index.md)" },
    { name: "guide/faq.md", body: "Faq text" },
];

const IMAGES = [{ path: "docs/images/shot.png", mimeType: "image/png", content: "AAAA" }];

describe("AppManageDocs", () => {
    it("lists the pages and opens index.md first", () => {
        render(<AppManageDocs pages={PAGES} images={IMAGES} />);

        expect(screen.getAllByRole("button").map((item) => item.textContent)).toEqual(expect.arrayContaining(["Start", "Setup", "guide/faq.md"]));
        expect(screen.getByText(/Read the/)).toBeTruthy();
    });

    it("opens a page from the list", () => {
        render(<AppManageDocs pages={PAGES} images={IMAGES} />);

        fireEvent.click(screen.getByRole("button", { name: "guide/faq.md" }));
        expect(screen.getByText("Faq text")).toBeTruthy();
    });

    it("follows a relative link to another page, and back", () => {
        render(<AppManageDocs pages={PAGES} images={IMAGES} />);

        fireEvent.click(screen.getByRole("button", { name: "setup" }));
        expect(screen.getByText(/Setup text/)).toBeTruthy();
        expect(screen.getByAltText("shot").getAttribute("src")).toBe("data:image/png;base64,AAAA");

        fireEvent.click(screen.getByRole("button", { name: "back" }));
        expect(screen.getByText(/Read the/)).toBeTruthy();
    });
});
