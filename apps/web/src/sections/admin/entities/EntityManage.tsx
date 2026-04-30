import type { IEntity } from "herp-types";
import Section from "../../../ui/section/Section";
import SectionHeader from "../../../ui/section/SectionHeader";
import SectionContent from "../../../ui/section/SectionContent";
import useConfiguration from "../../../utils/useConfiguration";
import { useDataContextById, useDataContextSet } from "../../../app/dataContext/DataContext";
import T, { useT } from "../../../components/translation/Translation";
import { Box, Card, CardContent, Grid, Typography } from "@mui/material";
import EntityManageFieldsOverview from "./EntityManageFieldsOverview";
import EntityManageFormsOverview from "./EntityManageFormsOverview";
import EntityManageDisplaysOverview from "./EntityManageDisplaysOverview";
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
               <Grid container spacing={2}>
                    <Grid item xs={12} sm={6} md={4}>
                        <EntityManageFieldsOverview entity={entity} />
                    </Grid>
                    <Grid item xs={12} sm={6} md={8} spacing={2} container>
                        <Grid item xs={12} sm={6} md={6}>
                            <EntityManageFormsOverview entity={entity} />
                        </Grid>
                        <Grid item xs={12} sm={6} md={6}>
                            <EntityManageDisplaysOverview entity={entity} />
                        </Grid>
                        <Grid item xs={12} sm={6} md={6}>
                            <Card>
                                <CardContent>
                                    <Box>
                                        <Typography variant="h4" component="h1"><T>Views</T></Typography>
                                    </Box>
                                </CardContent>
                            </Card>
                        </Grid>
                    </Grid>
               </Grid>
        </SectionContent>
        
    </Section>;

}

export default EntityManage;
