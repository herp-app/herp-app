import type { IValues } from "herp-types";
import { Button, Text } from "herp-ui";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Box, Chip, Stack, Step, StepContent, StepLabel, Stepper } from "@mui/material";
import Icon from "../../../ui/Icon";
import { getHid } from "../../../utils/helper";
import { useMarketplace } from "../apps/shared/useMarketplace";
import { AdminCard, AdminMenuLink, ListSkeleton } from "./AdminCard";
import { useT } from "../../../components/translation/Translation";
import btn from "../../../ui/buttons/buttonLayout.module.css";
import outer from "../../../ui/spacing/outerSpacing.module.css";
import u from "../../../ui/layout/utils.module.css";

/**
 * @file The "Getting started" card of the admin dashboard: the setup steps, and once they are done
 * or skipped, tips with links into the admin area (the tip about apps opens the marketplace, where
 * herp can run apps itself).
 */

/** The system bundle — its built-in bundle/entities/forms/views/menus must not
 *  count as user progress, so completion looks only at non-system records. */
const SYSTEM_BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const DISMISS_KEY = "herp.admin.onboarding.dismissed";

// Web-side admin menus (reachable via the merged menu store / AdminMenuLink).
const BUNDLES_MENU = "Menu.6130bb9bf88181cba45f984a";
const ENTITIES_MENU = "Menu.6130bbae3db212cbbdf113c7";
const FORM_DESIGNER_MENU = "Menu.63bfe38a776ae9d175e85fd9";
const VIEWS_MENU = "Menu.6925a1b2c3d4e5f6a7b8c001";
const MENU_DESIGNER_MENU = "Menu.68cb0a1f3e7d4b2a1c5f9e01";
const APPS_MENU = "Menu.61361807e9326b85feae18e2";
const MARKETPLACE_MENU = "Menu.6b102b137739ead32c59a01c";
const TIMELINE_DESIGNER_MENU = "Menu.6a27e00100000000000000c1";

interface IListItem extends IValues { bundle?: unknown }
interface IList { data: IListItem[] }

interface StepDef { key: string; endpoint: string; isBundle?: boolean; label: string; body: string; cta: string; hid: string }

const STEPS: StepDef[] = [
    { key: "bundle", endpoint: "/bundles", isBundle: true, label: "Create a bundle", body: "A namespace that groups related entities.", cta: "Open bundles", hid: BUNDLES_MENU },
    { key: "entity", endpoint: "/entities", label: "Create an entity", body: "Define its fields — the shape of your records.", cta: "Open entities", hid: ENTITIES_MENU },
    { key: "form", endpoint: "/forms", label: "Create a form", body: "So users can enter and edit those records.", cta: "Open the form designer", hid: FORM_DESIGNER_MENU },
    { key: "view", endpoint: "/views", label: "Add a view", body: "List and filter the records.", cta: "Open views", hid: VIEWS_MENU },
    { key: "menu", endpoint: "/menus", label: "Wire a menu", body: "So users can reach it from the sidebar.", cta: "Open the menu designer", hid: MENU_DESIGNER_MENU },
];

interface Tip {
    id: string;
    icon: string;
    title: string;
    body: string;
    menuHid?: string;
    menuLabel?: string;
    since?: string;
    /** The link only where herp can run apps itself (a container runtime), e.g. to the marketplace. */
    needsAppRuntime?: boolean;
}

// Always-on tips shown once setup is done / skipped. Append version tips here
// with `since: "<version>"` to surface a "New" badge for that release.
const TIPS: Tip[] = [
    { id: "timeline", icon: "timeline", title: "Add a timeline", body: "Show a record's activity — versions, comments and related records — on its form or display.", menuHid: TIMELINE_DESIGNER_MENU, menuLabel: "Open the timeline designer" },
    { id: "personas", icon: "theater_comedy", title: "What are personas?", body: "Personas bundle a role and a start menu, so a user can switch how the app looks and what they may do — without a separate login." },
    { id: "apps", icon: "extension", title: "What are apps?", body: "Apps are external services registered with herp (PDF, backup, WebDAV, …) that extend it and appear in the apps area. The marketplace installs them with one click.", menuHid: MARKETPLACE_MENU, menuLabel: "Open the marketplace", needsAppRuntime: true },
];

const Q = { staleTime: 60_000, retry: false as const, refetchOnWindowFocus: false } as const;

/**
 * "Getting started" — a vertical stepper that checks off each setup step as soon
 * as the corresponding (non-system) records exist, so it feels step by step.
 * Once every step is done — or the user skips (persisted in localStorage) — it
 * flips to an always-on tips panel that can grow with per-version tips.
 */
export default function AdminOnboardingCard() {
    const t = useT();
    const [dismissed, setDismissed] = useState<boolean>(() => {
        try { return localStorage.getItem(DISMISS_KEY) === "1"; } catch { return false; }
    });

    const bundles = useQuery<IList>([STEPS[0].endpoint], Q);
    const entities = useQuery<IList>([STEPS[1].endpoint], Q);
    const forms = useQuery<IList>([STEPS[2].endpoint], Q);
    const views = useQuery<IList>([STEPS[3].endpoint], Q);
    const menus = useQuery<IList>([STEPS[4].endpoint], Q);
    const queries = [bundles, entities, forms, views, menus];

    const isLoading = queries.some((q) => q.isLoading);
    // Whether herp can install apps; until the marketplace answered, the link waits.
    const canInstallApps = useMarketplace().data?.canInstall === true;

    // A step is done when at least one non-system record exists for it.
    const done = useMemo(() => STEPS.map((step, i) => {
        const items = queries[i].data?.data ?? [];
        const userItems = items.filter((it) => (step.isBundle ? String(it._hid) : getHid(it.bundle)) !== SYSTEM_BUNDLE);
        return userItems.length > 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }), [bundles.data, entities.data, forms.data, views.data, menus.data]);

    const allDone = done.every(Boolean);
    const activeStep = done.findIndex((d) => !d);
    const showStepper = !allDone && !dismissed;

    const dismiss = () => { try { localStorage.setItem(DISMISS_KEY, "1"); } catch { /* ignore */ } setDismissed(true); };
    const resume = () => { try { localStorage.removeItem(DISMISS_KEY); } catch { /* ignore */ } setDismissed(false); };

    return (
        <AdminCard title={showStepper ? t("Getting started") : t("Tips")} icon={showStepper ? "rocket_launch" : "tips_and_updates"} collapsible>
            {isLoading ? <ListSkeleton rows={4} /> : showStepper ? (
                <>
                    <Stepper orientation="vertical" activeStep={activeStep === -1 ? STEPS.length : activeStep} nonLinear>
                        {STEPS.map((step, i) => (
                            <Step key={step.key} completed={done[i]}>
                                <StepLabel>{t(step.label)}</StepLabel>
                                <StepContent>
                                    <Text className={u.mb1} variant="body2" color="muted">{t(step.body)}</Text>
                                    <AdminMenuLink hid={step.hid} label={t(step.cta)} />
                                </StepContent>
                            </Step>
                        ))}
                    </Stepper>
                    <Button size="small" color="inherit" onClick={dismiss} className={`${outer.mt1} ${btn.muted}`}>
                        {t("Skip onboarding")}
                    </Button>
                </>
            ) : (
                <>
                    <Stack spacing={1.5}>
                        {TIPS.map((tip) => (
                            <Box key={tip.id} sx={{ display: "flex", gap: 1.5, minWidth: 0 }}>
                                <Icon sx={{ color: "text.secondary", mt: 0.25 }}>{tip.icon}</Icon>
                                <Box sx={{ minWidth: 0 }}>
                                    <Box sx={{ display: "flex", alignItems: "center", gap: 0.75 }}>
                                        <Text variant="subtitle2">{t(tip.title)}</Text>
                                        {tip.since && <Chip size="small" color="primary" label={t("New")} />}
                                    </Box>
                                    <Text variant="body2" color="muted">{t(tip.body)}</Text>
                                    {tip.menuHid && tip.menuLabel && (!tip.needsAppRuntime || canInstallApps) && <AdminMenuLink hid={tip.menuHid} label={t(tip.menuLabel)} variant="caption" />}
                                </Box>
                            </Box>
                        ))}
                    </Stack>
                    {!allDone && (
                        <Button size="small" color="inherit" onClick={resume} className={`${outer.mt1} ${btn.muted}`}>
                            {t("Show setup steps")}
                        </Button>
                    )}
                </>
            )}
        </AdminCard>
    );
}
