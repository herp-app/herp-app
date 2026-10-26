import type { ITimeline, IEntity } from "herp-types";
import { Button } from "@mui/material";
import ViewTimelineOutlinedIcon from "@mui/icons-material/ViewTimelineOutlined";
import useConfiguration from "../../../utils/useConfiguration";
import MenuAction from "../../../components/menus/MenuAction";
import { getAdminMenu } from "../adminMenuItems";
import EntityResourceOverviewCard, { entityResourceFilterPath } from "./EntityResourceOverviewCard";
import { getHid } from "../../../utils/helper";

/**
 * @file Per-entity card listing the entity's Timelines.
 */

type Props = {
    entity: IEntity;
}

/** Per-entity Timelines card. A timeline references its entity via `target`. */
export default function EntityManageTimelinesOverview({ entity }: Props) {
    const { data, isLoading } = useConfiguration<{ data: Array<ITimeline>; length: number }>(
        entityResourceFilterPath("timelines", "target", getHid(entity._hid)),
    );

    return <EntityResourceOverviewCard<ITimeline>
        title="Timelines"
        subheader="Activity feeds for this entity — change history, comments and plug-in sources."
        icon={<ViewTimelineOutlinedIcon />}
        items={data?.data ?? []}
        isLoading={isLoading}
        emptyText="No timelines were created yet"
        getKey={(t) => t.name}
        getPrimary={(t) => t.label}
        getSecondary={(t) => t.description}
        editMenu="timelineDesigner"
        headerAction={<MenuAction menu={getAdminMenu("timelineCreate")}><Button>Add</Button></MenuAction>}
    />;
}
