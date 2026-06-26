import type { IDataContextState, IDisplay, ISchema, IValues } from "herp-types";
import Section from "../../ui/section/Section";
import SectionHeader from "../../ui/section/SectionHeader";
import SectionContent from "../../ui/section/SectionContent";
import { useT } from "../../components/translation/Translation";
import { useDataContextById, useDataContextSet, useDataContextClear } from "../../app/dataContext/DataContext";
import { resolveContextDetailed } from "../../app/dataContext/useDataContextResolver";
import { HostContextPublisher } from "../../app/dataContext/HostContextPublisher";
import useConfiguration from "../../utils/useConfiguration";
import useContentById from "../../utils/useContentById";
import LoadingConfiguration from "../../ui/loadingIndicators/LoadingConfiguration";
import Display from "../../components/displays/Display";
import HeaderActions from "../../components/menus/HeaderActions";
import { Alert, AlertTitle } from "@mui/material";
import { useEffect, useMemo } from "react";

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
        return <NoRecordNotice display={props.display} />;
    }

    return <DisplaySectionLoader {...props} contentId={contentId} />;
}


/**
 * Shown when a display is opened without a record (contentId) in context. A
 * display always renders a specific record, so it must be opened from one (e.g.
 * a row action), not from a standalone menu entry.
 */
const NoRecordNotice = ({ display }: { display: Props["display"] }) => {
    const t = useT();
    return <Section>
        <SectionHeader title={t(display.label)} subtitle={display.description ? t(display.description) : undefined} />
        <SectionContent>
            <Alert severity="warning" variant="outlined">
                <AlertTitle>{t("No record to display")}</AlertTitle>
                {t("This display needs a specific record but none was selected. Open it from a record (e.g. a list row), not from a standalone menu entry.")}
            </Alert>
        </SectionContent>
    </Section>;
}


const DisplaySectionLoader = (props: Props & { contentId: string }) => {
    const t = useT();
    const { display, contentId } = props;
    const { data: configuration } = useConfiguration<IDisplay>('/displays/' + display._hid);
    const { data: loadedValues } = useContentById(contentId);

    // Resolve the optional header-title override against the record's values
    // (published elsewhere as `contentValues`). Falls back to the label when
    // the override is empty or unset.
    const resolvedTitle = useMemo(() => {
        const template = configuration?.headerTitle;
        if (!template) return undefined;
        const ctx = { data: { contentValues: { values: (loadedValues ?? {}) as IValues } } } as unknown as IDataContextState;
        const { resolved } = resolveContextDetailed({ title: template } as unknown as IValues, ctx);
        const value = typeof resolved?.title === "string" ? resolved.title : undefined;
        return value && value.length > 0 ? value : undefined;
    }, [configuration?.headerTitle, loadedValues]);

    return (
        <Section>
            <SectionHeader
                title={resolvedTitle ?? t(display.label)}
                subtitle={display.description ? t(display.description) : undefined}
                actions={<HeaderActions inline actions={configuration?.actions} contentId={contentId} />}
            />
            <SectionContent>
                {(!configuration || !loadedValues) && <LoadingConfiguration />}

                {configuration && loadedValues && (
                    <>
                        <SectionContentValuesPublisher
                            values={loadedValues as IValues}
                            schema={configuration.entity.fields}
                        />
                        <HostContextPublisher contextSchema={configuration.contextSchema} />
                        <Display
                            schema={configuration.entity.fields}
                            values={loadedValues}
                            layouts={configuration.layouts}
                        />
                    </>
                )}
            </SectionContent>
        </Section>
    );
}

/**
 * Publishes the loaded record as `contentValues` into the *section-level*
 * (tab) DataContext — mirroring how FormSection publishes `formValues`.
 *
 * The nested <Display> publishes its OWN `contentValues` into a private inner
 * instance (for scoped `{{context(contentValues:./X)}}` resolution inside the
 * display). This one lives at the outer section/tab scope so consumers OUTSIDE
 * the display — the tab's TabLabelResolver and a menu `tabLabel` expression
 * like `{{context(contentValues:/name;defaultValue:Customer)}}` — can read the
 * record. Without it, contentValues only exists in the display's private
 * instance and the tab-level resolver sees nothing → the tabLabel falls back.
 */
function SectionContentValuesPublisher({ values, schema }: { values: IValues; schema: ISchema }) {
    const [setContentValues] = useDataContextSet("contentValues");
    const clearContentValues = useDataContextClear("contentValues");
    useEffect(() => {
        setContentValues(values, schema);
        return () => { clearContentValues(); };
    }, [values, schema]);
    return null;
}

export default DisplaySection;
