/**
 * The build configuration an app keeps next to its package.json. Build with
 * `vite build -c vite.widgets.config.ts` (add `--watch` while developing) and serve the output
 * folder with `service.static({ root: "build/ui/widgets" })` from herp-app.
 */
import { defineWidgetConfig } from "herp-widget/vite";

export default defineWidgetConfig({
    entry: { widgets: "examples/widgets.tsx" },
    outDir: "build/ui/widgets",
});
