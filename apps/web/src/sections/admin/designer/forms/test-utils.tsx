import React from "react";
import { FormDesignerProvider } from "./FormDesignerContext";
import type { IFormDesignerFieldConfiguration } from "./FormDesignerContext";
import type { IFieldTypeInformation, IForm } from "herp-types";
import { render } from "@testing-library/react";
import { ThemeProvider } from "@mui/material/styles";
import herpLightTheme from "../../../../ui/themes/herpLight";
import DesignerDndContext from "../DesignerDndContext";

interface RenderOptions {
    elements?: IFormDesignerFieldConfiguration[];
    fieldTypes?: IFieldTypeInformation[];
    formConfiguration?: Partial<IForm>;
}

function renderWithFormDesigner(
    ui: React.ReactElement,
    options?: RenderOptions,
) {
    const formConfiguration = {
        _hid: "Form.1",
        name: "testForm",
        label: "Test",
        bundle: "Bundle.1",
        ...options?.formConfiguration,
    } as IForm;

    return render(
        <ThemeProvider theme={herpLightTheme}>
            <DesignerDndContext>
                <FormDesignerProvider
                    elements={options?.elements}
                    fieldTypes={options?.fieldTypes ?? []}
                    formConfiguration={formConfiguration}
                >
                    {ui}
                </FormDesignerProvider>
            </DesignerDndContext>
        </ThemeProvider>
    );
}

export { renderWithFormDesigner };
