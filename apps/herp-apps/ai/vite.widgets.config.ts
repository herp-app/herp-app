import { defineWidgetConfig } from "herp-widget/vite";

/**
 * @file Widget bundle build of the AI app: one bundle, the panel of the assistant's entry in the
 * search palette (src/palette/assistantPalette.ts). Served by the app under /widgets and reached by
 * the web app through the core's app proxy as /apps/ai-herp-app/ui/widgets/palette.js.
 */
export default defineWidgetConfig({
    entry: { palette: "src/widgets/palette.tsx" },
    outDir: "build/ui/widgets",
});
