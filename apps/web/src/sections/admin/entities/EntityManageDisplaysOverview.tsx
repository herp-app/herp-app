import type { IDisplay, IEntity } from "herp-types";
import { Button } from "@mui/material";
import VisibilityOutlinedIcon from "@mui/icons-material/VisibilityOutlined";
import useConfiguration from "../../../utils/useConfiguration";
import MenuAction from "../../../components/menus/MenuAction";
import { getAdminMenu } from "../adminMenuItems";
import EntityResourceOverviewCard, { entityResourceFilterPath } from "./EntityResourceOverviewCard";
import { getHid } from "../../../utils/helper";

/**
 * @file Per-entity card listing the entity's Displays.
 */

type Props = {
    entity: IEntity;
}

export default function EntityManageDisplaysOverview({ entity }: Props) {
    const { data, isLoading } = useConfiguration<{ data: Array<IDisplay>; length: number }>(
        entityResourceFilterPath("displays", "entity", getHid(entity._hid)),
    );

    return <EntityResourceOverviewCard<IDisplay>
        title="Displays"
        subheader="Manage all displays of this entity. Place fields read-only and arrange them in a layout."
        icon={<VisibilityOutlinedIcon />}
        items={data?.data ?? []}
        isLoading={isLoading}
        emptyText="No displays were created yet"
        getKey={(d) => d.name}
        getPrimary={(d) => d.label}
        getSecondary={(d) => d.description}
        editMenu="displayDesigner"
        headerAction={<MenuAction menu={getAdminMenu("displayCreate")}><Button>Add</Button></MenuAction>}
    />;
}
