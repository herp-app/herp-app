import type { IEntity, IField, IValues } from "herp-types";
import { Button } from "herp-ui";
import { Box, Chip } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import ViewColumnOutlinedIcon from "@mui/icons-material/ViewColumnOutlined";
import { useState } from "react";
import T, { useT } from "../../../components/translation/Translation";
import { getHid } from "../../../utils/helper";
import { queryClient } from "../../../Initializer";
import FieldEditHost from "../designer/_shared/field/FieldEditHost";
import AddFieldDialog from "../designer/_shared/field/AddFieldDialog";
import EntityResourceOverviewCard from "./EntityResourceOverviewCard";

type Props = {
    entity: IEntity;
}

type FieldEntry = [string, IField];

/** Per-entity Fields card. Fields live on `entity.fields` (no separate fetch)
 *  and are edited through the form designer. The field type is shown inline as
 *  a chip (like the Views card); extra metadata appears under "Show Details". */
export default function EntityManageFieldsOverview({ entity }: Props) {
    const t = useT();
    const [showDetails, setShowDetails] = useState(false);
    const [editingFieldHid, setEditingFieldHid] = useState<string | undefined>(undefined);
    const [adding, setAdding] = useState(false);
    const items = Object.entries(entity.fields) as FieldEntry[];

    const refetchEntity = () => {
        // The entity embeds its field configs; refetch it so the list reflects
        // the just-saved / just-added field.
        void queryClient.invalidateQueries({
            predicate: (q) => String(q.queryKey?.[0] ?? "").startsWith("/entities"),
        });
    };

    return <>
        <EntityResourceOverviewCard<FieldEntry>
            title="Fields"
            subheader="Fields can be added via a form"
            icon={<ViewColumnOutlinedIcon />}
            items={items}
            emptyText="No fields were created yet"
            getKey={([name]) => name}
            getPrimary={([, field]) => (
                <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                    <span>{field.label + (field.optional ? "" : "*")}</span>
                    <Chip size="small" label={t(field.fieldType)} variant="outlined" />
                </Box>
            )}
            getSecondary={([name, field]) => showDetails ? <>
                <T>Data key:</T> {name}
                {field.unique ? <> · <T>Unique</T></> : ""}
                {field.defaultInputWidget ? <> · <T>Default Input Widget:</T> {(field.defaultInputWidget as { label?: string })?.label}</> : ""}
            </> : undefined}
            onEditItem={([, field]) => setEditingFieldHid(getHid(field))}
            headerAction={
                <Box sx={{ display: "flex", gap: 1 }}>
                    <Button startIcon={<AddIcon />} onClick={() => setAdding(true)}><T>Add field</T></Button>
                    <Button onClick={() => setShowDetails((s) => !s)}>
                        {showDetails ? <T>Hide Details</T> : <T>Show Details</T>}
                    </Button>
                </Box>
            }
        />
        <FieldEditHost
            fieldHid={editingFieldHid ?? ""}
            open={!!editingFieldHid}
            onClose={() => setEditingFieldHid(undefined)}
            onSaved={refetchEntity}
            entityName={entity.name}
            entityBundle={getHid(entity.bundle)}
        />
        <AddFieldDialog
            parentType="entity"
            parentHid={getHid(entity)}
            parentValues={entity as unknown as IValues}
            open={adding}
            onClose={() => setAdding(false)}
            onAdded={refetchEntity}
        />
    </>;
}
