import type { ISchema, IValues } from "herp-types";
import { REVEAL_ONCE_KEY } from "herp-types";
import { act, fireEvent, render, screen, waitFor } from "../../../test/util/test-utils";
import ModalRoot from "../../app/modal/ModalRoot";
import { Modal } from "../../app/modal/Modal";
import SensitiveValueRevealDialog, { useRevealOnce } from "./SensitiveValueRevealDialog";

// Translated as is: the real hook reports every unknown string to the backend.
vi.mock("../translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const secret = "Ab3$kL9%mN2&pQ7/rS4?tU8!vW5xYz01";
const values = [
    { label: "ID", value: "6526b7e0f1c2a3b4c5d6e7f8" },
    { label: "Secret", value: secret },
    { label: "{{t(ID)}}.{{t(Secret)}}", value: `6526b7e0f1c2a3b4c5d6e7f8.${secret}` },
];

/** Lets pending close guards and state updates settle. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));

describe("SensitiveValueRevealDialog", () => {
    it("shows every revealed value read-only, copies one and closes on Done", async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
        const onClose = vi.fn();

        render(<>
            <ModalRoot />
            <SensitiveValueRevealDialog open title="API Keys" values={values} onClose={onClose} />
        </>);

        expect(await screen.findByText("Copy this now — it cannot be shown again.")).toBeTruthy();
        const secretInput = screen.getByDisplayValue(secret) as HTMLInputElement;
        expect(secretInput.readOnly).toBe(true);
        expect(screen.getByDisplayValue(`6526b7e0f1c2a3b4c5d6e7f8.${secret}`)).toBeTruthy();

        fireEvent.click(screen.getAllByLabelText("Copy")[1]);
        await waitFor(() => expect(writeText).toHaveBeenCalledWith(secret));

        fireEvent.click(screen.getByText("Done"));
        expect(onClose).toHaveBeenCalled();
    });

    it("closes on Done only: no close button, and Escape or a crumb below leave it open", async () => {
        const onClose = vi.fn();
        const onParentClose = vi.fn();

        render(<>
            <ModalRoot />
            <Modal open label="Parent" onClose={onParentClose}>
                <SensitiveValueRevealDialog open title="API Keys" values={values} onClose={onClose} />
            </Modal>
        </>);

        const secretInput = await screen.findByDisplayValue(secret);
        expect(screen.queryByTestId("CloseIcon")).toBeNull();

        fireEvent.keyDown(secretInput, { key: "Escape", code: "Escape" });
        await settle();
        fireEvent.click(screen.getByText("Parent"));
        await settle();

        expect(onClose).not.toHaveBeenCalled();
        expect(onParentClose).not.toHaveBeenCalled();
        expect(screen.getByDisplayValue(secret)).toBeTruthy();
    });
});

describe("useRevealOnce", () => {
    const fields = {
        secret: { _hid: "Field__serial.000000000000000000000002", label: "Secret", fieldType: "serial", sensitive: true },
    } as unknown as ISchema;

    function CreateFlow({ response, onContinue }: { response: IValues; onContinue: () => void }) {
        const { reveal, revealDialog } = useRevealOnce();
        return <>
            <button onClick={() => { void reveal(response, fields, "API Keys").then(onContinue); }}>Create</button>
            {revealDialog}
        </>;
    }

    it("holds the create flow until the revealed values are closed", async () => {
        const onContinue = vi.fn();
        const response: IValues = {
            _hid: "Content__system__userApiKeys.6526b7e0f1c2a3b4c5d6e7f8",
            secret,
            [REVEAL_ONCE_KEY]: ["secret"],
        };
        render(<>
            <ModalRoot />
            <CreateFlow response={response} onContinue={onContinue} />
        </>);

        fireEvent.click(screen.getByText("Create"));
        expect(await screen.findByDisplayValue(`6526b7e0f1c2a3b4c5d6e7f8.${secret}`)).toBeTruthy();
        await settle();
        expect(onContinue).not.toHaveBeenCalled();

        fireEvent.click(screen.getByText("Done"));
        await waitFor(() => expect(onContinue).toHaveBeenCalledTimes(1));
        expect(screen.queryByDisplayValue(secret)).toBeNull();
    });

    it("continues at once when the response reveals nothing", async () => {
        const onContinue = vi.fn();
        render(<>
            <ModalRoot />
            <CreateFlow response={{ _hid: "Content__his__thing.6526b7e0f1c2a3b4c5d6e7f8", secret }} onContinue={onContinue} />
        </>);

        fireEvent.click(screen.getByText("Create"));
        await waitFor(() => expect(onContinue).toHaveBeenCalledTimes(1));
        expect(screen.queryByText("Done")).toBeNull();
    });
});
