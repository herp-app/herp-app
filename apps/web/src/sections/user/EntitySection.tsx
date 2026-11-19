import Section from "../../ui/section/Section";
import { Text } from "herp-ui";
import SectionContent from "../../ui/section/SectionContent";
import SectionHeader from "../../ui/section/SectionHeader";
import u from "../../ui/layout/utils.module.css";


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
            <Text className={u.mb05} variant="subtitle1">
                Has {Object.keys(entity.fields).length} fields.
            </Text>
        </SectionContent>

    </Section>;

}

export default EntitySection;
