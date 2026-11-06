import { Box } from "@mui/material";
import { Typography } from "@mui/material";
import React, { useEffect, useRef } from "react"
import MenuBreadcrumb from "../../components/menus/MenuBreadcrumb";
import { styled } from "@mui/material/styles";
import { useSectionPortal } from "./SectionPortalContext";
import { useEmbeddedSection } from "./EmbeddedSection";

/**
 * @file Header of a page section: breadcrumb, title, subtitle and the action row (incl. the
 * portal target for actions published from below). Embedded in another page it leaves the
 * breadcrumb out and uses a smaller title.
 */

const HeaderRoot = styled("div")(({theme}) => ({
    width: "100%",
    padding: theme.spacing(2),
    paddingTop: theme.spacing(1.5),
    paddingBottom: theme.spacing(1.5),
    background: theme.palette.background.default,
    borderBottom: "1px solid",
    borderBottomColor: theme.palette.divider,
}))

type Props = {
    title: string;
    subtitle?: string;
    actions?: React.ReactNode;
    actionsLeft?: React.ReactNode;
    /** Rendered left of the title block — an entity's face (e.g. an app icon). */
    avatar?: React.ReactNode;
}

export default function SectionHeader (props: Props) {
    const { title, subtitle, actions, actionsLeft, avatar } = props;
    const embedded = useEmbeddedSection();

    return <HeaderRoot>
        {!embedded && <MenuBreadcrumb />}

        <Box display="flex">
            <Box flexGrow={1} display="flex" alignItems="center" gap={1}>
                {avatar}
                <Box>
                    <Typography variant={embedded ? "h6" : "h4"} component={embedded ? "h2" : "h1"} sx={embedded ? undefined : {fontSize: "1.75rem"}}>
                        {title}
                    </Typography>
                    {subtitle && <Typography variant="subtitle2" gutterBottom>
                        {subtitle}
                    </Typography>}
                </Box>
                {actionsLeft}
            </Box>
            <Box display="flex" alignSelf="flex-end">
                <PortalSpace />
                {actions}
            </Box>
        </Box>
    </HeaderRoot>
}

function PortalSpace () {
    const contextPortal = useSectionPortal();
    const ref = useRef<HTMLDivElement>(null);

    // Use the panel-scoped portal container from context, falling back to the global one
    const elem = contextPortal ?? document.getElementById("section-header-actions");

    useEffect(() => {
        if (ref.current && elem) {
            ref.current.appendChild(elem);
        }

        return () => {
            if (elem && elem.parentNode) {
                // Move portal back to body only for the global fallback
                if (!contextPortal) {
                    document.body.appendChild(elem);
                }
            }
        }
    })

    return <div ref={ref}></div>;
}