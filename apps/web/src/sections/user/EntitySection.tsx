import { Typography } from "@mui/material";
import Section from "../../ui/section/Section";
import SectionContent from "../../ui/section/SectionContent";
import SectionHeader from "../../ui/section/SectionHeader";


type Props = {
    entity: {
        name: string;
        _hid: string;
        type: "entity";
        bundle: string;
        label: string;
        fields: {[key: string]: string}
        description?: string
    }
}

const EntitySection= (props: Props) => {
    const { entity } = props;

    return <Section>
        <SectionHeader
            title={entity.label}
            subtitle={entity.description}
        />
        <SectionContent>
            <Typography variant="subtitle1" gutterBottom>
                Has {Object.keys(entity.fields).length} fields.
            </Typography>
        </SectionContent>

    </Section>;

}

export default EntitySection;
