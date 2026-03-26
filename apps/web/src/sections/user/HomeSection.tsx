import { Grid, Typography } from "@mui/material";
import Section from "../../ui/section/Section";
import SectionHeader from "../../ui/section/SectionHeader";
import SectionContent from "../../ui/section/SectionContent";
import T, { useT } from "../../components/translation/Translation";


type Props = {

}

const HomeSection= (props: Props) => {
    const t = useT();

    return (
        <Section>
            <SectionHeader
                title={t("Dashboard")}
                subtitle={t("Welcome!")}
            />
            <SectionContent>
                <Grid container>
                    <Grid item flexGrow={1}>
                        <Typography variant="h5" component="h2" gutterBottom>
                           <T>This feature will come in the future</T>
                        </Typography>
                    </Grid>
                </Grid>
            </SectionContent>
            
        </Section>
    );
}

export default HomeSection;
