import type { IUser } from "herp-types";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Provider, createStore } from "jotai";

/**
 * @file Unit tests of the host runtime a widget gets as `herp-widget`. The display zone hook must
 * be the real one of the web, so a widget shows dates in the zone of the user and never in the
 * zone of the browser. The type check only sees the signature, this spec sees the value. Run it
 * under a process zone like TZ=Pacific/Auckland, so the browser zone differs from the user zone.
 */

// No cookie refresh at import: the test signs the user in itself.
window.history.replaceState(null, "", "/install");

const runtime = await import("./herp-widget");
const { useDisplayTimeZone } = await import("../utils/displayTimeZone");
const { userAtom } = await import("../components/user/UserContext");

/** A zone that is not the process zone in any of the runs. */
const USER_ZONE = "America/New_York";

const USER: IUser = {
    _hid: "Content__system__users.6add8df531ab275702ae3b9f",
    username: "gina",
    realName: "",
    email: "",
    language: "en",
    password: "",
    roles: [],
    timezone: USER_ZONE,
};

/** Shows the zone the widget runtime gives. */
function WidgetZone() {
    return <span data-testid="zone">{runtime.useDisplayTimeZone()}</span>;
}

describe("herp-widget host runtime", () => {
    afterEach(() => cleanup());

    it("gives widgets the display zone hook of the web", () => {
        expect(runtime.useDisplayTimeZone).toBe(useDisplayTimeZone);
    });

    it("gives the zone of the user, not the zone of the browser", () => {
        // The guard: the test means nothing when the process zone is the user zone.
        expect(Intl.DateTimeFormat().resolvedOptions().timeZone).not.toBe(USER_ZONE);
        const store = createStore();
        store.set(userAtom, USER);
        render(
            <Provider store={store}>
                <WidgetZone />
            </Provider>,
        );
        expect(screen.getByTestId("zone").textContent).toBe(USER_ZONE);
    });
});
