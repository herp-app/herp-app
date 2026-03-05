import React from "react";
import { LayoutDesignerProvider } from "./LayoutDesignerContext";
import type { ILayoutDesignerElements } from "./LayoutDesignerContext";
import type { ILayout, ISchema } from "herp-types";
import { DndProvider } from "react-dnd";
import { HTML5Backend } from "react-dnd-html5-backend";
import { render } from "@testing-library/react";
import { ThemeProvider } from "@mui/material/styles";
import herpLightTheme from "../../../../ui/themes/herpLight";
import { getNewLayout } from "./LayoutDataGenerator";
import { vi } from "vitest";

interface RenderOptions {
    layout?: ILayout;
    elements?: ILayoutDesignerElements[];
    onPlace?: ReturnType<typeof vi.fn>;
    onReorder?: ReturnType<typeof vi.fn>;
    disableDrag?: boolean;
    hideLayoutControls?: boolean;
}

function renderWithLayoutDesigner(
    ui: React.ReactElement,
    options?: RenderOptions,
) {
    const layout = options?.layout ?? getNewLayout({ bundle: "B.1", name: "test", label: "Test" });

    return render(
        <ThemeProvider theme={herpLightTheme}>
            <DndProvider backend={HTML5Backend}>
                <LayoutDesignerProvider
                    layout={layout}
                    elements={options?.elements ?? []}
                    schema={{ fields: {} } as unknown as ISchema}
                    onPlace={options?.onPlace ?? vi.fn()}
                    onReorder={options?.onReorder}
                    disableDrag={options?.disableDrag}
                    hideLayoutControls={options?.hideLayoutControls}
                >
                    {ui}
                </LayoutDesignerProvider>
            </DndProvider>
        </ThemeProvider>
    );
}

export { renderWithLayoutDesigner };
