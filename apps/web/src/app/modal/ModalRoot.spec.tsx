import { createPortal } from "react-dom";
import { act, render, screen } from "../../../test/util/test-utils";
import ModalRoot from "./ModalRoot";
import { Modal } from "./Modal";

/**
 * @file ModalRoot specs: a popup that a widget inside a modal portals to the body (the list of a
 * herp-ui Select, a menu) keeps the focus it gets, so its items can be chosen.
 */

// Translated as is: the real hook reports every unknown string to the backend.
vi.mock("../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

/** Waits well past the interval of MUI's focus trap (50 ms). */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 150)));

/** A modal whose content portals a popup to the body, as herp-ui's Select does with its list. */
function PopupInModal() {
    return (
        <Modal open label="Calculation">
            <button type="button">Field</button>
            {createPortal(<button type="button">Template</button>, document.body)}
        </Modal>
    );
}

describe("ModalRoot", () => {
    it("leaves the focus in a popup that the modal's content portals to the body", async () => {
        render(<>
            <ModalRoot />
            <PopupInModal />
        </>);

        const option = await screen.findByText("Template");
        act(() => { option.focus(); });
        await settle();

        expect(document.activeElement).toBe(option);
    });
});
