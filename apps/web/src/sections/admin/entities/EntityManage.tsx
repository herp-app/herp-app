import type { IEntity } from "herp-types";
import Section from "../../../ui/section/Section";
import SectionHeader from "../../../ui/section/SectionHeader";
import SectionContent from "../../../ui/section/SectionContent";
import useConfiguration from "../../../utils/useConfiguration";
import { useDataContextById, useDataContextSet } from "../../../app/dataContext/DataContext";
import { useT } from "../../../components/translation/Translation";
import { Box, Grid } from "@mui/material";
import EntityManageFieldsOverview from "./EntityManageFieldsOverview";
import EntityManageFormsOverview from "./EntityManageFormsOverview";
import EntityManageDisplaysOverview from "./EntityManageDisplaysOverview";
import EntityManageViewsOverview from "./EntityManageViewsOverview";
import EntityManageTimelinesOverview from "./EntityManageTimelinesOverview";
import { useEffect, useRef } from "react";

type Props = {

}


const EntityManage= (props: Props) => {
    const contentId = useDataContextById<{_hid: string; contentId: string}>("contentId")?.contentId;
    return <EntityManageUi {...props} contentId={contentId} />
}

const EntityManageUi= (props: Props & {contentId?: string}) => {
    const t = useT();
    const { contentId } = props;
    const {data: entity} = useConfiguration<IEntity>(contentId ? `/entities/${contentId}` : undefined);
    const [, setAdminData] = useDataContextSet("admin");
    const [setEntityContext] = useDataContextSet<IEntity>("entity");
    const didInit = useRef(false);

    useEffect(() => {
        if (didInit.current) {
            return;
        }
        if (entity) {
            didInit.current = true;
            setAdminData({entity: {...entity}});
            setEntityContext(entity, {});
        }
    })

    if (!entity) {
        return <>
            Loading Entity
        </>
    }

    return <Section>
        <SectionHeader
            title={t(`Manage Entity {{t(${entity.label})}}`)}
            subtitle="Change forms, displays or views of this entity"
        />
        <SectionContent>
               {/* Three columns: the (often long) Fields list on the left; the
                   middle and right columns each hold two stacked cards at their
                   natural height — independent of the Fields column's height. */}
               <Grid container spacing={2} alignItems="flex-start">
                    <Grid item xs={12} md={4}>
                        <EntityManageFieldsOverview entity={entity} />
                    </Grid>
                    <Grid item xs={12} sm={6} md={4}>
                        <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
                            <EntityManageFormsOverview entity={entity} />
                            <EntityManageDisplaysOverview entity={entity} />
                        </Box>
                    </Grid>
                    <Grid item xs={12} sm={6} md={4}>
                        <Box sx={{ display: "flex", flexDirection: "column", gap: 2 }}>
                            <EntityManageViewsOverview entity={entity} />
                            <EntityManageTimelinesOverview entity={entity} />
                        </Box>
                    </Grid>
               </Grid>
        </SectionContent>
        
    </Section>;

}

export default EntityManage;
