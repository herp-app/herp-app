import Section from "../../../../ui/section/Section";
import SectionHeader from "../../../../ui/section/SectionHeader";
import SectionContent from "../../../../ui/section/SectionContent";
import { useT } from "../../../../components/translation/Translation";
import AppMarketplace from "./AppMarketplace";

/**
 * @file The marketplace page of the admin area (Apps → Marketplace): every app herp.app
 * offers, installed ones marked, and the dashed card of a manual add at the end. "Add app" on the
 * apps list opens this page.
 */

export default function AppMarketplaceSection() {
    const t = useT();
    return (
        <Section>
            <SectionHeader title={t("Marketplace")} />
            <SectionContent>
                <AppMarketplace variant="full" />
            </SectionContent>
        </Section>
    );
}
