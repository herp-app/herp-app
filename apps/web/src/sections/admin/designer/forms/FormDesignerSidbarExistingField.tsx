import type { IFormDesignerFieldConfiguration } from "./FormDesignerContext";
import { useFormDesignerState } from "./FormDesignerContext";
import { useDrag } from "react-dnd";
import { Box, Card, CardContent } from "@mui/material";
import { getUntrackedObject } from "react-tracked";
import T from "../../../../components/translation/Translation";

const HIDDEN_FIELD_NAMES = ["deleted"];
export const SYSTEM_FIELD_NAMES = ["createdBy", "createdAt", "updatedBy", "updatedAt"];

export default function FormDesignerSidebarExistingField() {
    const {formConfiguration, elements} = useFormDesignerState();
    const existingFields = Object.entries(formConfiguration.entity?.fields ?? {}).map(([key, field ]) => {
        const untracked = getUntrackedObject(field);
        return {
            id: field.name,
            configuration: untracked ? untracked : field,
        }
    });
    const availableFields = existingFields
        .filter(field => !HIDDEN_FIELD_NAMES.includes(field.id))
        .filter(field => !elements.find(element => element.id === field.id));

    return  <Box>
        {availableFields.length === 0 && <Box sx={{ p: 1, color: "text.secondary" }}>
            <T>All fields are used in the form. No existing fields left.</T>
        </Box>}
        {availableFields.map(field => (
            <NewFieldDraggable
                field={field}
                key={field.id}
            />
        ))}
    </Box>
}



type NewFieldDraggableProps = {
    field: Omit<IFormDesignerFieldConfiguration, "region" | "component" | "layoutHid" | "parent">
}

function NewFieldDraggable(props: NewFieldDraggableProps) {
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

    return <Card ref={drag} sx={{mb: 1,}}>
    <CardContent>
        {field.configuration.label}
    </CardContent>
</Card>

}