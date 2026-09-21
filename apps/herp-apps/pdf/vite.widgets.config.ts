import { defineWidgetConfig } from "herp-widget/vite";

// One bundle: `documentPreview` (see config/fieldWidgetTypes/). Served by the app under /widgets
// (src/index.ts), reached by the web app through the core's app proxy as
// /apps/pdf-herp-app/ui/widgets/widgets.js.
export default defineWidgetConfig({
    entry: { widgets: "src/widgets/widgets.tsx" },
    outDir: "build/ui/widgets",
});
