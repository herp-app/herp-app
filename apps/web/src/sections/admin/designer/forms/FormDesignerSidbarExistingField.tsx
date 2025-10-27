import type { IFormDesignerFieldConfiguration } from "./FormDesignerContext";
import { useFormDesignerState } from "./FormDesignerContext";
import { useDrag } from "react-dnd";
import { Box, Card, CardContent } from "@mui/material";
import { getUntrackedObject } from "react-tracked";

export default function FormDesignerSidebarExistingField() {
    const {formConfiguration, elements} = useFormDesignerState();
    const existingFields = Object.entries(formConfiguration.entity.fields).map(([key, field ]) => {
        const untracked = getUntrackedObject(field);
        return {
            id: field.name,
            configuration: untracked ? untracked : field,
        }
    });
    return  <Box>
        {existingFields.filter(field => !elements.find(element => element.id === field.id)).map(field => {
            
            return <NewFieldDraggable 
                field={field} 
                key={field.id} 
            />
        })}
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