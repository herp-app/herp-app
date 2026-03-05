import type { IFormDesignerFieldConfiguration } from "./FormDesignerContext";
import type { FieldTypes } from "../../fields/fieldsEmptyData";
import type { IField, IFieldTypeInformation } from "herp-types";
import { useFormDesignerState } from "./FormDesignerContext";
import { useDrag } from "react-dnd";
import { Box, Card, CardContent, Typography } from "@mui/material";
import getFieldDataEmpty from "../../fields/fieldsEmptyData";

export default function FormDesignerSidebarNewField() {
    const {fieldTypes} = useFormDesignerState();

    return  <Box>
        {fieldTypes.map(ft => (<NewFieldDraggable
            fieldTypeInfo={ft}
            key={ft.fieldType}
        />))}
    </Box>
}


function NewFieldDraggable({fieldTypeInfo}: {fieldTypeInfo: IFieldTypeInformation}) {
    const {formConfiguration, elements} = useFormDesignerState();

    const baseConfig = getFieldDataEmpty(fieldTypeInfo.fieldType as FieldTypes, formConfiguration.bundle);

    // Skip field types that getFieldDataEmpty doesn't support (e.g. referenceBackwards, filter)
    if (!baseConfig) return null;

    // Generate unique label/name by counting existing "newField" elements
    const existingCount = elements.filter(e => e.configuration.name.startsWith("newField")).length;
    const fieldNumber = existingCount + 1;
    const configuration: IField = {
        ...baseConfig,
        label: `${baseConfig.label} ${fieldNumber}`,
        name: `newField${fieldNumber}`,
    };

    const item: Omit<IFormDesignerFieldConfiguration, "region" | "component" | "layoutHid" | "parent"> = {
        id: configuration._hid.toString(),
        configuration,
        isNew: true,
    }

    const [, drag] = useDrag(
        () => ({
          type: "field",
          item,
          collect: (monitor) => ({
            opacity: !!monitor.isDragging() ? 0.2 : 1,
            dragging: !!monitor.isDragging(),
          })
        })
    );

    return <Card ref={drag} sx={{mb: 1}}>
        <CardContent>
            <Typography variant="subtitle2">{fieldTypeInfo.label}</Typography>
            <Typography variant="body2" color="text.secondary">{fieldTypeInfo.description}</Typography>
        </CardContent>
    </Card>
}
