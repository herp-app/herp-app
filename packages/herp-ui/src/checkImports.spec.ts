import { describe, expect, it } from "vitest";
import { importViolations } from "../scripts/check-imports";

/**
 * @file Specs of the import guard's rules (scripts/check-imports.ts): an area on the MUI-free list
 * may import neither MUI nor Emotion (MUI's styling base), other areas may; only herp-ui imports
 * Base UI; herp-ui itself imports neither MUI nor Emotion.
 */

const FILE = "apps/web/src/components/inbox/InboxButton.tsx";
const specifiers = (text: string, muiFree: boolean) =>
    importViolations(FILE, text, { kit: false, muiFree }).map((violation) => violation.specifier);

describe("check-imports rules", () => {
    it("refuses MUI and Emotion in a MUI-free area", () => {
        const text = 'import { Box } from "@mui/material";\nimport styled from "@emotion/styled";\n';
        expect(specifiers(text, true)).toEqual(["@mui/material", "@emotion/styled"]);
    });

    it("lets MUI and Emotion through outside the MUI-free areas", () => {
        const text = 'import { Box } from "@mui/material";\nimport styled from "@emotion/styled";\n';
        expect(specifiers(text, false)).toEqual([]);
    });

    it("refuses Base UI outside herp-ui and MUI inside it", () => {
        expect(specifiers('import { Menu } from "@base-ui/react/menu";\n', false)).toEqual(["@base-ui/react/menu"]);
        const kit = importViolations("packages/herp-ui/src/x.tsx", 'import { css } from "@emotion/react";\n', { kit: true });
        expect(kit.map((violation) => violation.specifier)).toEqual(["@emotion/react"]);
    });
});
