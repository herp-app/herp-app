import type { IView } from "herp-types";
import SectionHeader from "../../ui/section/SectionHeader";
import Section from "../../ui/section/Section";
import SectionContent from "../../ui/section/SectionContent";
import { useT } from "../../components/translation/Translation";
import View from "../../components/views/View";
import { ViewProvider } from "../../components/views/ViewContext";
import useConfiguration from "../../utils/useConfiguration";
import { getBundleName } from "../../utils/helper";
import LoadingConfiguration from "../../ui/loadingIndicators/LoadingConfiguration";
import { startTransition, useState } from "react";

interface IViewResponse extends IView {}

type Props = {
    view: {
        name: string;
        _hid: string;
        type: "view";
        bundle: string;
        label: string;
        description?: string;
    }
}

const ViewSection= (props: Props) => {
    const t = useT();
    const { view } = props;
    const {data: configuration} = useConfiguration<IViewResponse>('/views/' + view._hid);
    const requestPath = configuration ? `content/${getBundleName(configuration.entity.bundle)}/${configuration.entity.name}` : "";
    const [showContent, setShowContent] = useState(false);

    if (!showContent) {
        setTimeout(() => {
            startTransition(() => {
                    setShowContent(true);
            });
        }, 100);
    }

    return (
        <Section>
                <SectionHeader
                    title={t(view.label)}
                    subtitle={view.description ? t(view.description) : undefined}
                />
            <SectionContent>

                {/* LOADING FORM SCREEN */}
                {(!configuration) && <LoadingConfiguration />}

                {/* DISPLAY FORM */}
                {configuration && showContent && <>
                    <ViewProvider
                        configuration={configuration}
                        requestPath={requestPath} 
                    >
                        <View view={configuration} />
                    </ViewProvider>
                </>}
                </SectionContent>
        </Section>
    );

}

export default ViewSection;