import { Grid } from "@mui/material";
import { Text } from "herp-ui";
import Section from "../../ui/section/Section";
import SectionHeader from "../../ui/section/SectionHeader";
import SectionContent from "../../ui/section/SectionContent";
import T, { useT } from "../../components/translation/Translation";
import u from "../../ui/layout/utils.module.css";


type Props = {

}

const NotFoundSection = (props: Props) => {
    const t = useT();

    return (
        <Section>
            <SectionHeader
                title={t("Not Found")}
                subtitle={t("Requested Component is not available")}
            />
            <SectionContent>
                
                <Grid container>
                    <Grid item flexGrow={1}>
                        <Text className={u.mb05} variant="h5" component="h2">
                           <T>This menu link does not have a valid component linked. Nothing to display. Ask your administrator to check the menu configuration.</T>
                        </Text>
                    </Grid>
                </Grid>
            </SectionContent>
            
        </Section>
    );
}

export default NotFoundSection;
