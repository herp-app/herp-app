import type { IFormDesignerFieldConfiguration } from "./FormDesignerContext";
import type { IField } from "herp-types";
import { useFormDesignerState } from "./FormDesignerContext";
import { useDrag } from "react-dnd";
import { Box, Card, CardContent, Typography } from "@mui/material";
import { getUntrackedObject } from "react-tracked";
import T from "../../../../components/translation/Translation";
import useConfiguration from "../../../../utils/useConfiguration";

const HIDDEN_FIELD_NAMES = ["deleted"];
export const SYSTEM_FIELD_NAMES = ["createdBy", "createdAt", "updatedBy", "updatedAt"];

export default function FormDesignerSidebarExistingField() {
    const {formConfiguration, elements} = useFormDesignerState();

    // Entity fields (existing behavior)
    const entityFieldNames = new Set(Object.keys(formConfiguration.entity?.fields ?? {}));
    const existingFields = Object.entries(formConfiguration.entity?.fields ?? {}).map(([key, field]) => {
        const untracked = getUntrackedObject(field);
        return {
            id: field.name,
            configuration: untracked ? untracked : field,
        }
    });
    const availableEntityFields = existingFields
        .filter(field => !HIDDEN_FIELD_NAMES.includes(field.id))
        .filter(field => !elements.find(element => element.id === field.id));

    // Bundle fields
    const bundleFilter = JSON.stringify({fields: {bundle: {$eq: formConfiguration.bundle}}});
    const {data: bundleFieldsResponse} = useConfiguration<{data: Array<IField>; length: number}>(
        `/fields?filter=${encodeURIComponent(bundleFilter)}`
    );

    const bundleFields = (bundleFieldsResponse?.data ?? [])
        .filter(field => !entityFieldNames.has(field.name))
        .filter(field => !HIDDEN_FIELD_NAMES.includes(field.name))
        .filter(field => !SYSTEM_FIELD_NAMES.includes(field.name))
        .filter(field => !elements.find(element => element.id === field.name));

    return <Box>
        <Typography variant="overline" sx={{px: 1, pt: 1, display: "block"}}>
            <T>Entity Fields</T>
        </Typography>
        {availableEntityFields.length === 0 && <Box sx={{ p: 1, color: "text.secondary" }}>
            <T>All fields are used in the form. No existing fields left.</T>
        </Box>}
        {availableEntityFields.map(field => (
            <FieldDraggable field={field} key={field.id} />
        ))}

        <Typography variant="overline" sx={{px: 1, pt: 2, display: "block"}}>
            <T>Fields in Bundle</T>
        </Typography>
        {bundleFields.length === 0 && <Box sx={{ p: 1, color: "text.secondary" }}>
            <T>No additional fields available in this bundle.</T>
        </Box>}
        {bundleFields.map(field => (
            <FieldDraggable
                field={{id: field.name, configuration: field, isReused: true}}
                key={field._hid.toString()}
            />
        ))}
    </Box>
}


type FieldDraggableProps = {
    field: Omit<IFormDesignerFieldConfiguration, "region" | "component" | "layoutHid" | "parent">
}

function FieldDraggable(props: FieldDraggableProps) {
    const {field} = props;

    const [, drag] = useDrag(
        () => ({
          type: "field",
          item: {...field},
          collect: (monitor) => ({
            opacity: !!monitor.isDragging() ? 0.2 : 1,
            dragging: !!monitor.isDragging(),
          })
        })
    );

    return <Card ref={drag} sx={{mb: 1}}>
        <CardContent>
            <Typography variant="subtitle2">{field.configuration.label}</Typography>
            <Typography variant="body2" color="text.secondary">{field.configuration.fieldType}</Typography>
        </CardContent>
    </Card>
}
