import { Button, Grid, Typography } from "@mui/material";
import Section from "../../ui/section/Section";
import SectionHeader from "../../ui/section/SectionHeader";
import SectionContent from "../../ui/section/SectionContent";
import { t } from "../../components/translation/Translation";
import { useState } from "react";
import { useSocketListener } from "../../utils/socket/useSocketListener";
import { useSocketSend } from "../../utils/socket/useSocketSend";


type Props = {

}

const TestSection= (props: Props) => {

    const [counts, setCounts] = useState<number>(0);

    useSocketListener<{counter: {payload: number}}, "counter">((message) => {
        setCounts(message.payload);
    }, "counter", "/tests");
    
    const send = useSocketSend<{counter: {payload: number}}, "counter">("counter", "/tests");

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
