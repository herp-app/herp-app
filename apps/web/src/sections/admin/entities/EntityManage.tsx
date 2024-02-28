import Section from "../../../ui/section/Section";
import SectionHeader from "../../../ui/section/SectionHeader";
import SectionContent from "../../../ui/section/SectionContent";
import useConfiguration from "../../../utils/useConfiguration";
import { useDataContextById, useDataContextSet } from "../../../app/dataContext/DataContext";
import T, { t } from "../../../components/translation/Translation";
import { Box, Card, CardContent, Grid, Typography } from "@mui/material";
import { IEntity } from "../../../components/forms/IForm";
import EntityManageFieldsOverview from "./EntityManageFieldsOverview";
import EntityManageFormsOverview from "./EntityManageFormsOverview";
import { useEffect } from "react";

type Props = {

}

let didInit = false;

const EntityManage= (props: Props) => {
    const contentId = useDataContextById<{_hid: string; contentId: string}>("contentId")?.contentId;
    return <EntityManageUi {...props} contentId={contentId} />
}

const EntityManageUi= (props: Props & {contentId?: string}) => {
    const { contentId } = props;
    const {data: entity} = useConfiguration<IEntity>(contentId ? `/entities/${contentId}` : undefined);
    const [, setAdminData] = useDataContextSet("admin");

    useEffect(() => {
        if (didInit) {
            return;
        }
        if (entity) {
            didInit = true;
            setAdminData({entity: {...entity}});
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
                    <Grid item xs={12} sm={6} md={4}>
                        <EntityManageFormsOverview entity={entity} />
                    </Grid>
                    <Grid item xs={12} sm={6} md={4}>
                        <Card>
                            <CardContent>
                                <Box>
                                    <Typography variant="h4" component="h1"><T>Views</T></Typography>
                                </Box>
                            </CardContent>
                        </Card>
                    </Grid>
               </Grid>
        </SectionContent>
        
    </Section>;

}

export default EntityManage;
