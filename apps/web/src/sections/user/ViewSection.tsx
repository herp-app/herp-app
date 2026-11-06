import type { IView } from "herp-types";
import { useMemo } from "react";
import SectionHeader from "../../ui/section/SectionHeader";
import Section from "../../ui/section/Section";
import SectionContent from "../../ui/section/SectionContent";
import { useT } from "../../components/translation/Translation";
import View from "../../components/views/View";
import { ViewProvider } from "../../components/views/ViewContext";
import useConfiguration from "../../utils/useConfiguration";
import { getBundleName, getHid } from "../../utils/helper";
import LoadingConfiguration from "../../ui/loadingIndicators/LoadingConfiguration";
import useTabRecord from "../../app/tabs/useTabRecord";
import { ViewRecordBindingContext } from "../../components/views/viewRecordBinding";

/**
 * @file The page of a view menu: header and the view. As the tab's page the view may keep the
 * record it opens beside itself (list + detail) in the tab entry, so the URL names it.
 */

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
    const tabRecord = useTabRecord();
    const binding = useMemo(() => (tabRecord ? { ...tabRecord, viewHid: getHid(view._hid) } : undefined), [tabRecord, view._hid]);

    return (
        <Section>
                <SectionHeader
                    title={t(view.label)}
                    subtitle={view.description ? t(view.description) : undefined}
                />
            <SectionContent>
                {(!configuration) && <LoadingConfiguration />}

                {configuration && <>
                    <ViewRecordBindingContext.Provider value={binding}>
                        <ViewProvider
                            configuration={configuration}
                            requestPath={requestPath}
                        >
                            <View view={configuration} />
                        </ViewProvider>
                    </ViewRecordBindingContext.Provider>
                </>}
                </SectionContent>
        </Section>
    );

}

export default ViewSection;