import type { IDisplay } from "herp-types";
import Section from "../../ui/section/Section";
import SectionHeader from "../../ui/section/SectionHeader";
import SectionContent from "../../ui/section/SectionContent";
import { useT } from "../../components/translation/Translation";
import { useDataContextById } from "../../app/dataContext/DataContext";
import useConfiguration from "../../utils/useConfiguration";
import useContentById from "../../utils/useContentById";
import LoadingConfiguration from "../../ui/loadingIndicators/LoadingConfiguration";
import Display from "../../components/displays/Display";

type Props = {
    display: {
        name: string;
        _hid: string;
        type: "display";
        bundle: string;
        label: string;
        description?: string;
        entity: string;
    }
}

const DisplaySection = (props: Props) => {
    const contentId = useDataContextById<{ _hid: string; contentId: string }>("contentId")?.contentId;

    if (!contentId) {
        return <>Not loadable</>;
    }

    return <DisplaySectionLoader {...props} contentId={contentId} />;
}


const DisplaySectionLoader = (props: Props & { contentId: string }) => {
    const t = useT();
    const { display, contentId } = props;
    const { data: configuration } = useConfiguration<IDisplay>('/displays/' + display._hid);
    const { data: loadedValues } = useContentById(contentId);

    return (
        <Section>
            <SectionHeader
                title={t(display.label)}
                subtitle={display.description ? t(display.description) : undefined}
            />
            <SectionContent>
                {(!configuration || !loadedValues) && <LoadingConfiguration />}

                {configuration && loadedValues && (
                    <Display
                        schema={configuration.entity.fields}
                        values={loadedValues}
                        layouts={configuration.layouts}
                    />
                )}
            </SectionContent>
        </Section>
    );
}

export default DisplaySection;
