import type { FieldPath, ISchema, IValues, IViewCalendar } from "herp-types";
import type { ReactElement } from "react";
import type { IFormOverrides } from "../../../../../components/forms/FormInterfaces";
import { FormValidationModes } from "herp-types";
import { contentId, contentValues, currentUser, formValues, hostContext, referencedContent } from "herp-context";
import { useCallback, useMemo } from "react";
import Form from "../../../../../components/forms/Form";
import { DataContextProvider } from "../../../../../app/dataContext/DataContext";
import { ConfigContext } from "../../../../../app/dataContext/ConfigContext";
import { EntityFieldsPublisher } from "../../../../../app/dataContext/EntityFieldsPublisher";
import { getHid } from "../../../../../utils/helper";
import type { IViewTypeEditorProps } from "../viewTypeEditors";
import { CALENDAR_FORM_SCHEMA } from "./calendarFormSchema";
import { calendarFromFormValues, calendarToFormValues } from "./calendarFormValues";

/**
 * @file The calendar editor of the view designer (stage F4): a form with a hard coded schema over
 * viewType.calendar (calendarFormSchema.ts), like the planner editor. The form publishes its values
 * as formValues in its own data context, so the pickers can filter by the view entity and nothing
 * of it reaches the preview. A change goes up as the new calendar (calendarFormValues.ts). The item
 * actions are edited in the menu part of the sidebar. The title is a text with pills of the record,
 * like the default reference label of an entity: its picker offers only `referencedContent`, the
 * fields of the view entity. The background filter offers the keys a calendar has at runtime.
 */

/** The context keys a calendar has at runtime. The pill picker of the background filter offers these. */
const RUNTIME_CONTEXT = [contentId, contentValues, formValues, currentUser, hostContext];
/** The title is resolved against the record only, so its picker hides the runtime keys. */
const RECORD_CONTEXT = [referencedContent];
const NOT_IN_TITLE = RUNTIME_CONTEXT.map((contract) => new RegExp(`^${contract.key}$`));

/** The title takes pills of the record. The other fields take none, the filter has its own. */
const OVERRIDES: IFormOverrides = {
    dataInputByPath: [[/^title$/, { allowDataInput: true, scope: { pillTypes: ["context"] } }]],
};

/** Gives the title field its own context keys: the record and nothing of the runtime. */
function wrapField({ children, path }: { children: ReactElement; path: FieldPath }): ReactElement {
    if (path.join(".") !== "title") return children;
    return <ConfigContext provides={RECORD_CONTEXT} exclude={NOT_IN_TITLE}>{children}</ConfigContext>;
}

export function CalendarSidebar({ view, onViewTypeChange }: IViewTypeEditorProps) {
    const calendar = view.viewType?.calendar as unknown as Record<string, unknown> | undefined;
    const entity = view.entity;
    const entityHid = getHid(entity);
    const values = useMemo(() => calendarToFormValues(calendar, entity), [calendar, entity]);

    const handleChange = useCallback((changed: IValues) => {
        if (!calendar) return;
        const next = calendarFromFormValues(changed, calendar, entity);
        if (!next) return;
        onViewTypeChange({ ...view.viewType, calendar: next as unknown as IViewCalendar });
    }, [calendar, entity, view.viewType, onViewTypeChange]);

    if (!calendar) return null;
    return (
        <DataContextProvider contextName="calendarSettings">
            <ConfigContext provides={RUNTIME_CONTEXT}>
                <EntityFieldsPublisher fields={entity?.fields as ISchema | undefined} />
                <Form
                    // A new entity starts a new form, the fields below belong to it.
                    key={entityHid}
                    hid="calendarSettings"
                    name="calendarSettings"
                    schema={CALENDAR_FORM_SCHEMA}
                    values={values}
                    onChange={handleChange}
                    showSaveButton={false}
                    // The pickers read the live values, the entity of the view.
                    contextKey="formValues"
                    configuration={{ mode: FormValidationModes.edit }}
                    overrides={OVERRIDES}
                    fieldWrapper={wrapField}
                />
            </ConfigContext>
        </DataContextProvider>
    );
}
