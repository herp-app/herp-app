import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import Axios, { AxiosHeaders } from "axios";
import type { ReactNode } from "react";
import { vi } from "vitest";
import { fireEvent, render, screen } from "../../test/util/test-utils";
import InstallSection from "./InstallSection";

/**
 * @file Render tests of the install wizard: before the first step it shows a notice (early
 * development, updates can break, no right to free support, as is), and the install only goes on
 * once the notice is confirmed.
 */

vi.mock("../components/translation/Translation", () => ({
    TranslationProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
    TranslationLoader: ({ children }: { children: ReactNode }) => <>{children}</>,
    useT: () => (input: string) => input,
}));

vi.mock("../app/dataContext/DataContext", () => ({
    DataContextProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

type FormStubProps = { name: string; showSaveButton?: boolean; onChange?: (values: Record<string, unknown>) => void };

// The herp <Form> is not what these tests look at: the stub names the form and lets the test set
// the confirmation, as a click on the checkbox would.
vi.mock("../components/forms/Form", () => ({
    default: ({ name, showSaveButton, onChange }: FormStubProps) => (
        <div data-testid={`form-${name}`} data-save-button={String(showSaveButton !== false)}>
            {name === "installNoticeForm" && (
                <>
                    <button type="button" onClick={() => onChange?.({ _hid: "", understood: true })}>check</button>
                    <button type="button" onClick={() => onChange?.({ _hid: "", understood: false })}>uncheck</button>
                </>
            )}
        </div>
    ),
}));

function respond(data: unknown): AxiosResponse<unknown> {
    const config: InternalAxiosRequestConfig = { headers: new AxiosHeaders() };
    return { data, status: 200, statusText: "", headers: {}, config };
}

beforeEach(() => {
    vi.spyOn(Axios, "get").mockImplementation((async (url: string) =>
        respond(url.endsWith("/install/languages") ? ["en"] : url.endsWith("/install") ? { installed: false } : {})) as unknown as typeof Axios.get);
});

afterEach(() => {
    vi.restoreAllMocks();
});

const nextButton = () => screen.getByRole("button", { name: "Next" }) as HTMLButtonElement;

describe("InstallSection", () => {
    it("starts with the notice and no administrator form", async () => {
        render(<InstallSection />);

        expect(await screen.findByText("hERP is in early development.")).toBeTruthy();
        expect(screen.getByText(/Updates can break things/)).toBeTruthy();
        expect(screen.getByText(/There is no right to free support/)).toBeTruthy();
        expect(screen.getByText(/provided as is, without any warranty/)).toBeTruthy();
        expect(screen.getByText("Before you start")).toBeTruthy();
        expect(screen.getByTestId("form-installNoticeForm").getAttribute("data-save-button")).toBe("false");
        expect(screen.queryByTestId("form-installUserForm")).toBeNull();
    });

    it("goes on to the administrator only once the notice is confirmed", async () => {
        render(<InstallSection />);
        await screen.findByText("hERP is in early development.");

        expect(nextButton().disabled).toBe(true);
        fireEvent.click(screen.getByRole("button", { name: "check" }));
        expect(nextButton().disabled).toBe(false);
        fireEvent.click(screen.getByRole("button", { name: "uncheck" }));
        expect(nextButton().disabled).toBe(true);

        fireEvent.click(screen.getByRole("button", { name: "check" }));
        fireEvent.click(nextButton());

        expect(screen.getByTestId("form-installUserForm")).toBeTruthy();
        expect(screen.queryByTestId("form-installNoticeForm")).toBeNull();
    });
});
