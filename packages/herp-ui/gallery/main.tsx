import * as React from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/roboto/300.css";
import "@fontsource/roboto/400.css";
import "@fontsource/roboto/500.css";
import "@fontsource/roboto/700.css";
import "./gallery.css";
import { Gallery } from "./Gallery";

/**
 * @file Entry of the herp-ui component gallery: loads Roboto (the weights the app ships) and the
 * gallery's global stylesheet, then mounts <Gallery/>. herp-ui itself — tokens, layer order and
 * component styles — arrives through the gallery's imports of `src/index.ts`.
 */

const container = document.getElementById("root");
if (!container) {
    throw new Error("herp-ui gallery: #root is missing in index.html");
}

createRoot(container).render(
    <React.StrictMode>
        <Gallery />
    </React.StrictMode>,
);
