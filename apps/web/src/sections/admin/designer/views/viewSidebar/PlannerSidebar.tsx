import type { IValues, IViewPlanner } from "herp-types";
import { FormValidationModes } from "herp-types";
import { contentId, contentValues, currentUser, formValues, hostContext } from "herp-context";
import { useCallback, useMemo } from "react";
import Form from "../../../../../components/forms/Form";
import { DataContextProvider } from "../../../../../app/dataContext/DataContext";
import { ConfigContext } from "../../../../../app/dataContext/ConfigContext";
import { getHid } from "../../../../../utils/helper";
import type { IViewTypeEditorProps } from "../viewTypeEditors";
import { PLANNER_FORM_SCHEMA } from "./plannerFormSchema";
import { plannerFromFormValues, plannerToFormValues } from "./plannerFormValues";

/**
 * @file The planner editor of the view designer: a form with a hard coded schema over
 * viewType.planner (plannerFormSchema.ts). The form publishes its values as formValues in its own
 * data context, so the pickers can filter by the view entity and by the limit entity of a capacity,
 * and nothing of it reaches the preview. A change goes up as the new planner. The item actions are
 * edited in the menu part of the sidebar.
 */

/** The context keys a planner has at runtime. The pill picker of the limit filter offers these. */
const RUNTIME_CONTEXT = [contentId, contentValues, formValues, currentUser, hostContext];

export function PlannerSidebar({ view, onViewTypeChange }: IViewTypeEditorProps) {
    const planner = view.viewType?.planner as unknown as Record<string, unknown> | undefined;
    const entity = view.entity;
    const entityHid = getHid(entity);
    const values = useMemo(() => plannerToFormValues(planner, entity), [planner, entity]);

    const handleChange = useCallback((changed: IValues) => {
        if (!planner) return;
        const next = plannerFromFormValues(changed, planner, entity);
        if (!next) return;
        onViewTypeChange({ ...view.viewType, planner: next as unknown as IViewPlanner });
    }, [planner, entity, view.viewType, onViewTypeChange]);

    if (!planner) return null;
    return (
        <DataContextProvider contextName="plannerSettings">
            <ConfigContext provides={RUNTIME_CONTEXT}>
                <Form
                    // A new entity starts a new form, the fields below belong to it.
                    key={entityHid}
                    hid="plannerSettings"
                    name="plannerSettings"
                    schema={PLANNER_FORM_SCHEMA}
                    values={values}
                    onChange={handleChange}
                    showSaveButton={false}
                    // The pickers read the live values, also the limit entity of a capacity.
                    contextKey="formValues"
                    configuration={{ mode: FormValidationModes.edit }}
                />
            </ConfigContext>
        </DataContextProvider>
    );
}
