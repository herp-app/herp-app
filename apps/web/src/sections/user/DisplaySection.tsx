import type { IDisplay, ISchema, IValues } from "herp-types";
import Section from "../../ui/section/Section";
import SectionHeader from "../../ui/section/SectionHeader";
import SectionContent from "../../ui/section/SectionContent";
import { useT } from "../../components/translation/Translation";
import { useDataContextById, useDataContextSet, useDataContextClear } from "../../app/dataContext/DataContext";
import useDataContextResolver from "../../app/dataContext/useDataContextResolver";
import { HostContextPublisher } from "../../app/dataContext/HostContextPublisher";
import useConfiguration from "../../utils/useConfiguration";
import useContentById, { isNotFoundError } from "../../utils/useContentById";
import LoadingConfiguration from "../../ui/loadingIndicators/LoadingConfiguration";
import Display from "../../components/displays/Display";
import HeaderActions from "../../components/menus/HeaderActions";
import ShowEmptyFieldsToggle from "../../components/displays/ShowEmptyFieldsToggle";
import { Alert, AlertTitle } from "@mui/material";
import { useEffect } from "react";
import { PageAreaTargetProvider, usePageHostTargets } from "../../ui/section/PageAreaTargetContext";
import PageHostRail from "../../ui/section/PageHostRail";

/**
 * @file Section that shows one record through a Display configuration: loads the display and the
 * record from the context, publishes the record and the host context, and renders the Display with
 * the display's host defaults (field design, label placement). A display with `hideEmptyFields`
 * hides its empty fields here (and only here) and gets the show-empty toggle in the page header.
 * The page header offers the layout's page areas their targets (header media and meta), the
 * page's right sidebar the rail target.
 */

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
    const { data: loadedValues, error: loadError } = useContentById(contentId);

    // Resolve the optional header-title override against the standard merged
    // data-context chain (contentValues + currentUser + …), matching FormSection.
    // Falls back to the label when the override is empty/unset or unresolved.
    const { resolved: resolvedHeader } = useDataContextResolver(
        configuration?.headerTitle ? ({ title: configuration.headerTitle } as unknown as IValues) : undefined,
    );
    const resolvedTitle = (typeof resolvedHeader?.title === "string" && resolvedHeader.title.length > 0)
        ? resolvedHeader.title
        : undefined;
    const pageHost = usePageHostTargets({});
    const { targets: pageTargets, headerMedia, headerMeta } = pageHost;

    return (
        <Section>
            <SectionHeader
                avatar={headerMedia}
                meta={headerMeta}
                title={resolvedTitle ?? t(display.label)}
                subtitle={display.description ? t(display.description) : undefined}
                actions={<>
                    {configuration?.hideEmptyFields === true && <ShowEmptyFieldsToggle />}
                    <HeaderActions inline actions={configuration?.actions} contentId={contentId} />
                </>}
            />
            <SectionContent>
                <PageHostRail host={pageHost}>
                {loadError && <Alert severity="warning" variant="outlined">
                    {t(isNotFoundError(loadError) ? "The record no longer exists." : "The record could not be loaded.")}
                </Alert>}
                {!loadError && (!configuration || !loadedValues) && <LoadingConfiguration />}

                {configuration && loadedValues && (
                    <PageAreaTargetProvider value={pageTargets}>
                        <SectionContentValuesPublisher
                            values={loadedValues as IValues}
                            schema={configuration.entity.fields}
                        />
                        <HostContextPublisher contextSchema={configuration.contextSchema} />
                        <Display
                            schema={configuration.entity.fields}
                            values={loadedValues}
                            layouts={configuration.layouts}
                            defaultFieldDesign={configuration.defaultFieldDesign}
                            defaultLabelPlacement={configuration.defaultLabelPlacement}
                            hideEmptyFields={configuration.hideEmptyFields === true}
                        />
                    </PageAreaTargetProvider>
                )}
                </PageHostRail>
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
