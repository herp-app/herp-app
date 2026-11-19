import type { IEntity, IMenu, IMenuAction, IMenuLink, IViewListDetail } from "herp-types";
import { Alert } from "herp-ui";
import { useQuery } from "@tanstack/react-query";
import { Box, IconButton, Tooltip } from "@mui/material";
import { useAtomValue } from "jotai";
import { DataContextProvider } from "../../../app/dataContext/DataContext";
import useTabNavigate from "../../../app/tabs/useTabNavigate";
import DisplaySection from "../../../sections/user/DisplaySection";
import FormSection from "../../../sections/user/FormSection";
import Icon from "../../../ui/Icon";
import LoadingConfiguration from "../../../ui/loadingIndicators/LoadingConfiguration";
import { EmbeddedSection } from "../../../ui/section/EmbeddedSection";
import { menusAtom } from "../../menus/MenuContext";
import { ViewRecordBindingContext } from "../viewRecordBinding";
import { useT } from "../../translation/Translation";
import { resolveDefaultDisplayHid } from "../../../utils/resolveDefaultDisplayHid";
import { getHid } from "../../../utils/helper";

/**
 * @file The pane of a list + detail view: the selected record as the view's detail action opens it
 * — the display page or the edit form of that menu, embedded (no breadcrumb, no "Save & Back") —
 * else the entity's default display. It carries the record as `contentId` in its own data context,
 * so timelines, workflow buttons and the form work as on the record's own page.
 */

/** A menu link as the populated menu carries it: the display or form it opens. */
type PaneLink = IMenuLink & { _hid: string; label?: string; description?: string; entity?: string };

/** What the pane renders: the section of a display or of an edit form, and the action it came from. */
export interface IPaneTarget {
    kind: "display" | "form";
    link: PaneLink;
    action: IMenuAction;
    /** The menu the action belongs to, for the data context; none for the default display. */
    menuHid: string;
}

/** The target of a detail-action menu: its display, or its edit form. Undefined for any other action. */
export function paneTargetOf(menu: IMenu): IPaneTarget | undefined {
    const display = menu.action?.display as PaneLink | undefined;
    if (display && display.type === "display" && display._hid) {
        return { kind: "display", link: display, action: menu.action, menuHid: getHid(menu._hid) };
    }
    const edit = menu.action?.edit as PaneLink | undefined;
    if (edit && edit.type === "form" && edit._hid) {
        return { kind: "form", link: edit, action: menu.action, menuHid: getHid(menu._hid) };
    }
    return undefined;
}

/** The detail action as the app knows its menus (populated actions), else as the view config carries it. */
function useDetailMenu(detailAction: IViewListDetail["detailAction"]): IMenu | undefined {
    const menus = useAtomValue(menusAtom);
    if (!detailAction) return undefined;
    const hid = getHid(detailAction);
    const known = menus.find((menu) => getHid(menu._hid) === hid);
    if (known) return known;
    return typeof detailAction === "object" && detailAction.action ? detailAction : undefined;
}

type Props = {
    contentId: string;
    listDetail: IViewListDetail;
    entity: IEntity;
    onClose: () => void;
};

export default function ListDetailPane({ contentId, listDetail, entity, onClose }: Props) {
    const t = useT();
    const { goToContent } = useTabNavigate();
    const detailMenu = useDetailMenu(listDetail.detailAction);
    const configured = detailMenu ? paneTargetOf(detailMenu) : undefined;

    // Without a detail action: the entity's default display (its first one when none is set).
    const { data: defaultDisplayHid, isLoading } = useQuery({
        queryKey: ["listDetailDefaultDisplay", getHid(entity._hid), getHid(entity.defaultDisplay ?? "")],
        queryFn: async () => (await resolveDefaultDisplayHid(entity)) ?? "",
        enabled: !listDetail.detailAction,
        staleTime: Infinity,
    });

    let target: IPaneTarget | undefined = configured;
    if (!listDetail.detailAction && defaultDisplayHid) {
        const link: PaneLink = { _hid: defaultDisplayHid, type: "display", bundle: "", name: "", label: entity.label };
        target = { kind: "display", link, action: { _hid: "", display: link }, menuHid: "" };
    }

    let content: React.ReactNode;
    if (target) {
        // Views inside the record keep their own open record, not the tab's.
        content = <ViewRecordBindingContext.Provider value={undefined}><EmbeddedSection>
            <DataContextProvider
                key={`${contentId}|${target.link._hid}`}
                contextName="view-detail"
                initialData={{
                    action: { values: { ...target.action, _hid: target.menuHid }, schema: {} },
                    contentId: { values: { _hid: "", contentId }, schema: {} },
                }}
            >
                {target.kind === "display"
                    ? <DisplaySection display={{ entity: "", label: "", ...target.link, type: "display" }} />
                    : <FormSection form={{ entity: "", label: "", ...target.link, type: "form" }} />}
            </DataContextProvider>
        </EmbeddedSection></ViewRecordBindingContext.Provider>;
    } else if (listDetail.detailAction && !detailMenu) {
        content = <Alert severity="warning" variant="outlined">{t("The detail action of this view is not available.")}</Alert>;
    } else if (listDetail.detailAction) {
        content = <Alert severity="warning" variant="outlined">{t("The detail action of this view opens neither a display nor an edit form.")}</Alert>;
    } else if (isLoading) {
        content = <LoadingConfiguration />;
    } else {
        content = <Alert severity="info" variant="outlined">{t("This entity has no display to show the record with.")}</Alert>;
    }

    return <Box sx={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
        <Box sx={{ display: "flex", justifyContent: "flex-end", gap: 0.5 }}>
            <Tooltip title={t("Open in a tab")}>
                <IconButton size="small" onClick={() => { void goToContent(contentId, { target: "newTab" }); }}>
                    <Icon>open_in_new</Icon>
                </IconButton>
            </Tooltip>
            <Tooltip title={t("Close")}>
                <IconButton size="small" onClick={onClose}>
                    <Icon>close</Icon>
                </IconButton>
            </Tooltip>
        </Box>
        <Box sx={{ flex: 1, minHeight: 0 }}>
            {content}
        </Box>
    </Box>;
}
