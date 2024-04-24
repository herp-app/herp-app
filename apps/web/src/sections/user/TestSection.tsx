import { Button, Grid, Typography } from "@mui/material";
import Section from "../../ui/section/Section";
import SectionHeader from "../../ui/section/SectionHeader";
import SectionContent from "../../ui/section/SectionContent";
import T, { t } from "../../components/translation/Translation";
import { useState } from "react";
import { useSocket } from "../../utils/useSocket";


type Props = {

}

const TestSection= (props: Props) => {

    const [counts, setCounts] = useState<number>(0);

    const send = useSocket<{counter: {payload: number}}, "counter">((message) => {
        setCounts(message.payload);
    }, "counter", "/tests")

    return (
        <Section>
            <SectionHeader
                title={t("Test")}
                subtitle={t("Playground for testing stuff!")}
            />
            <SectionContent>
                <Grid container>
                    <Grid item flexGrow={1}>
                        <Typography variant="h5" component="h2" gutterBottom>
                           Counter: {counts}
                        </Typography>
                    </Grid>
                    <Grid>
                        <Button
                            onClick={() => {
                                setCounts(count => {
                                    send({payload: count + 1});
                                    return count + 1;
                                })
                            }}
                        >
                            Add
                        </Button>
                    </Grid>
                </Grid>
            </SectionContent>
            
        </Section>
    );
}

export default TestSection;
