import { HERP_SHARED_MODULES, sharedImportMap } from "herp-widget/shared";
import { herpSharedInputs, rewriteHerpSharedUrl, sharedEntrySource } from "./herpShared";

describe("herpShared vite plugin", () => {
    it("rewrites shared urls to the module Vite serves for them in dev", () => {
        expect(rewriteHerpSharedUrl("/herp-shared/react.js")).toBe("/@id/__x00__herp-shared:react");
        expect(rewriteHerpSharedUrl("/herp-shared/mui-material.js?v=1")).toBe("/@id/__x00__herp-shared:mui-material?v=1");
        expect(rewriteHerpSharedUrl("/herp-shared/herp-widget.js")).toBe("/src/shared/herp-widget.ts");
    });

    it("leaves every other url alone, including unknown shared names", () => {
        expect(rewriteHerpSharedUrl("/herp-shared/lodash.js")).toBeUndefined();
        expect(rewriteHerpSharedUrl("/assets/index-abc.js")).toBeUndefined();
        expect(rewriteHerpSharedUrl("/api/fieldWidgets/types")).toBeUndefined();
        expect(rewriteHerpSharedUrl("/herp-shared/../react.js")).toBeUndefined();
    });

    it("publishes one import map entry and one rollup input per shared module", () => {
        const map = sharedImportMap().imports;
        const inputs = herpSharedInputs("/web");
        for (const module of HERP_SHARED_MODULES) {
            expect(map[module.specifier]).toBe(`/herp-shared/${module.file}.js`);
            expect(inputs[`herp-shared/${module.file}`]).toBeDefined();
        }
        expect(map["@mui/material/utils"]).toBe("/herp-shared/mui-material-utils.js");
        expect(inputs["herp-shared/herp-widget"]).toBe("/web/src/shared/herp-widget.ts");
        expect(inputs["herp-shared/react"]).toBe("virtual:herp-shared:react");
    });

    it("re-exports ESM packages wholesale and enumerates CommonJS packages", async () => {
        const mui = HERP_SHARED_MODULES.find((module) => module.specifier === "@mui/material");
        const react = HERP_SHARED_MODULES.find((module) => module.specifier === "react");
        const styled = HERP_SHARED_MODULES.find((module) => module.specifier === "@emotion/styled");
        if (!mui || !react || !styled) throw new Error("shared list changed");

        expect(await sharedEntrySource(mui)).toBe('export * from "@mui/material";\n');
        expect(await sharedEntrySource(styled)).toBe('export * from "@emotion/styled";\nexport { default } from "@emotion/styled";\n');

        const reactSource = await sharedEntrySource(react, ["useState", "default", "module.exports", "createElement"]);
        expect(reactSource).toContain('import * as m from "react";');
        expect(reactSource).toContain("export const useState = m.useState;");
        expect(reactSource).toContain("export const createElement = m.createElement;");
        expect(reactSource).toContain("export default m.default ?? m;");
        expect(reactSource).not.toContain("export const default");
        expect(reactSource).not.toContain("module.exports");
    });

    it("finds React's named exports in the installed package", async () => {
        const react = HERP_SHARED_MODULES.find((module) => module.specifier === "react");
        if (!react) throw new Error("shared list changed");
        const source = await sharedEntrySource(react);
        for (const name of ["useState", "useEffect", "useMemo", "lazy", "Suspense", "forwardRef", "memo"]) {
            expect(source).toContain(`export const ${name} = m.${name};`);
        }
    });
});
