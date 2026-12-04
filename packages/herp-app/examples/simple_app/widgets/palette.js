import { useEffect, useState } from "react";
import { jsx, jsxs } from "react/jsx-runtime";
import { Button, Stack, Text } from "herp-ui";

/**
 * @file The panel of the example's palette entry, written as a plain ES module so the example
 * needs no build: `react`, `react/jsx-runtime` and `herp-ui` come from the host's import map.
 * It shows the typed question and how long it has been mounted, which keeps counting while the
 * palette is closed. One button tells the host "something new" after three seconds, so there is
 * time to close the palette and see the dot on the search field. "Hide" closes the palette and keeps
 * the panel, "Done" closes the panel.
 */

/** The widget API this panel was written against (see HERP_WIDGET_API_VERSION in herp-widget). */
export const widgetApiVersion = "1.6.0";

/** @param {import("herp-widget").PalettePanelProps} props */
export default function ExamplePalettePanel(props) {
    const [seconds, setSeconds] = useState(0);

    useEffect(() => {
        const timer = setInterval(() => setSeconds((value) => value + 1), 1000);
        return () => clearInterval(timer);
    }, []);

    return jsxs(Stack, {
        spacing: 2,
        children: [
            jsx(Text, { variant: "body1", children: `You asked: ${props.question}` }),
            jsx(Text, { variant: "caption", color: "muted", children: `Mounted for ${seconds} s, ${props.visible ? "visible" : "hidden"}.` }),
            jsxs(Stack, {
                direction: "row",
                spacing: 1,
                children: [
                    jsx(Button, { variant: "outlined", onClick: () => setTimeout(props.notify, 3000), children: "Something new in 3 s" }),
                    jsx(Button, { variant: "text", onClick: props.hide, children: "Hide" }),
                    jsx(Button, { variant: "text", onClick: props.close, children: "Done" }),
                ],
            }),
        ],
    });
}
