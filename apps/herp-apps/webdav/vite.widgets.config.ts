import { defineWidgetConfig } from "herp-widget/vite";

/**
 * @file Widget bundle build of the WebDAV app: one bundle with the folder editor of the app settings
 * (see config/fieldWidgetTypes/), served by the app under /widgets (src/index.ts) and reached by the
 * web app through the core's app proxy as /apps/webdav/ui/widgets/widgets.js.
 */
export default defineWidgetConfig({
    entry: { widgets: "src/widgets/widgets.tsx" },
    outDir: "build/ui/widgets",
});
