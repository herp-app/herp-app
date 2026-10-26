import type { IEntity, IForm } from "herp-types";
import { Button } from "@mui/material";
import DynamicFormOutlinedIcon from "@mui/icons-material/DynamicFormOutlined";
import useConfiguration from "../../../utils/useConfiguration";
import MenuAction from "../../../components/menus/MenuAction";
import { getAdminMenu } from "../adminMenuItems";
import EntityResourceOverviewCard, { entityResourceFilterPath } from "./EntityResourceOverviewCard";
import { getHid } from "../../../utils/helper";

/**
 * @file Per-entity card listing the entity's Forms.
 */

type Props = {
    entity: IEntity;
}

export default function EntityManageFormsOverview({ entity }: Props) {
    const { data, isLoading } = useConfiguration<{ data: Array<IForm>; length: number }>(
        entityResourceFilterPath("forms", "entity", getHid(entity._hid)),
    );

    return <EntityResourceOverviewCard<IForm>
        title="Forms"
        subheader="Manage all forms of this entity. Add or edit fields, change form layout or place other elements."
        icon={<DynamicFormOutlinedIcon />}
        items={data?.data ?? []}
        isLoading={isLoading}
        emptyText="No forms were created yet"
        getKey={(f) => f.name}
        getPrimary={(f) => f.label}
        getSecondary={(f) => f.description}
        editMenu="formDesigner"
        headerAction={<MenuAction menu={getAdminMenu("formCreate")}><Button>Add</Button></MenuAction>}
    />;
}
