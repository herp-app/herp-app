import React from 'react';
import CssBaseline from '@mui/material/CssBaseline';
import Drawer from '@mui/material/Drawer';
import type { AppBarProps as MuiAppBarProps } from '@mui/material/AppBar';
import MuiAppBar from '@mui/material/AppBar';
import Toolbar from '@mui/material/Toolbar';
import { Link, Text } from 'herp-ui';
//@ts-ignore
import logo from '../assets/logo.svg';
import { useAtomValue, useSetAtom } from 'jotai';
import { menuUiAtom, personaAtom, setMenuWidthAtom } from './AppContext';
import { personaColorValue } from '../components/app/PersonaSwitcher';
import layoutStyles from './AppLayout.module.css';
import { serverAvailabilityAtom, SERVER_BAR_HEIGHT } from '../components/serverAvailability/ServerAvailabilityContext';
import ResizeHandle from '../ui/resizeHandle/ResizeHandle';
import { useT } from '../components/translation/Translation';
import { Box, GlobalStyles } from '@mui/material';
import { styled } from '@mui/material/styles';
import { useNavigate } from 'react-router-dom';
import SplitContainer from './tabs/SplitContainer';

/**
 * @file The desktop app frame: the fixed app bar (logo with the hERP wordmark and the tenant under
 * it, the bar slots left / centre / right, a line in the active persona's colour along its bottom),
 * the resizable left drawer with the primary menu, and the main area with the split tab panels. The
 * drawer itself does not scroll: the menu scrolls in an inner box, so the resize handle (the app's
 * shared `ResizeHandle`, as on the sidebar rail) lies over the drawer's right edge, right of the
 * menu's scroll bar, and stays in place while the menu scrolls.
 */

const toolbarHeight = 60;

const Main = styled('main', { shouldForwardProp: (prop) => prop !== 'open' && prop !== "drawerWidth" })<{
    open?: boolean;
    drawerWidth: number;
  }>(({ theme, open, drawerWidth }) => ({
    flexGrow: 1,
    marginLeft: `-${drawerWidth}px`,
    ...(open && {
      transition: theme.transitions.create('margin', {
        easing: theme.transitions.easing.easeOut,
        duration: theme.transitions.duration.enteringScreen,
      }),
      marginLeft: 0,
    }),
  }));

  interface AppBarProps extends MuiAppBarProps {
    open?: boolean;
  }
  
  const AppBar = styled(MuiAppBar, {
    shouldForwardProp: (prop) => prop !== 'open',
  })<AppBarProps>(({ theme, open }) => ({
    background: theme.palette.bar.main,
    // Text and icons on the bar (tenant, inbox, user menu inherit it): dark on the light bar, white on the dark one.
    color: "var(--herp-color-on-bar)",
    ...(open && {
      width: "100%"
    }),
  }));


type AppLayoutProps = {
    menuPrimary: React.ReactElement;
    barRight?: React.ReactElement;
    barLeft?: React.ReactElement;
    barCenter?: React.ReactElement;
    /** Under the hERP wordmark next to the logo: the tenant switcher. */
    barBrand?: React.ReactElement;
};

export default function AppLayout(props: AppLayoutProps) {
    const menuUi = useAtomValue(menuUiAtom);
    const persona = useAtomValue(personaAtom);
    const setMenuWidth = useSetAtom(setMenuWidthAtom);
    const { available } = useAtomValue(serverAvailabilityAtom);
    const barOffset = available ? 0 : SERVER_BAR_HEIGHT;
    const menuWidth = menuUi.menuWidth ? menuUi.menuWidth : 300;
    const open = true;
    const { menuPrimary, barRight, barLeft, barCenter, barBrand } = props;
    const navigate = useNavigate();
    const t = useT();

    return (
        <Box sx={{ display: 'flex' }}>
            <CssBaseline />
            <GlobalStyles styles={(theme) => ({
                // This is for alternate the document in document card background
                ".documentWrapper": {
                    backgroundColor: theme.palette.background.paper + " !important",
                    ".documentWrapper": {
                        background: theme.palette.background.default + " !important",
                        ".documentWrapper": {
                            background: theme.palette.background.paper + " !important",
                            ".documentWrapper": {
                                background: theme.palette.background.default + " !important",
                                ".documentWrapper": {
                                    background: theme.palette.background.paper + " !important",
                                    ".documentWrapper": {
                                        background: theme.palette.background.default + " !important",
                                        ".documentWrapper": {
                                            background: theme.palette.background.paper + " !important",
                                            ".documentWrapper": {
                                                background: theme.palette.background.default + " !important",
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
             })} />

            <AppBar
                position="fixed"
                open={open}
                sx={{ top: barOffset }}
            >
                <Toolbar
                    sx={{
                        paddingRight: 24, // keep right padding when drawer closed
                        minHeight: toolbarHeight + "px",
                        height: toolbarHeight + "px",
                        "@media (min-width: 600px)": {
                            minHeight: toolbarHeight + "px",
                            height: toolbarHeight + "px",
                        }
                    }}
                >
                    {/* Logo, the hERP wordmark and the tenant as a small line under it (board AppBar). */}
                    <div className={layoutStyles.brand}>
                        <Link
                            href="/"
                            underline="none"
                            color="inherit"
                            aria-label="hERP"
                            className={layoutStyles.logoLink}
                            onClick={(e: React.MouseEvent) => { e.preventDefault(); navigate("/"); }}
                        >
                            <img src={logo} alt="" />
                        </Link>
                        <div className={layoutStyles.brandText}>
                            <Text variant="heading" component="span">hERP</Text>
                            {barBrand}
                        </div>
                    </div>
                    <span className={layoutStyles.brandDivider} aria-hidden="true" />

                    {barLeft}

                    <Box flexGrow={1} />

                    {barCenter}

                    <Box flexGrow={1} />

                    {barRight}

                </Toolbar>
                {/* A line in the active persona's colour under the bar (designer, 2026-11-06). */}
                <span
                    className={layoutStyles.personaLine}
                    style={{ '--persona-color': personaColorValue(persona?.color) } as React.CSSProperties}
                    aria-hidden="true"
                />
            </AppBar>

            <Drawer
                sx={{
                    width: menuWidth,
                    flexShrink: 0,
                    '& .MuiDrawer-paper': {
                        width: menuWidth,
                        boxSizing: 'border-box',
                        // The paper never scrolls or clips: the resize handle lies over its edge.
                        overflow: "visible",
                    },
                    '& .MuiPaper-root': {
                        mt: (toolbarHeight + barOffset) + "px",
                    },
                    position: "relative",
                }}
                variant="persistent"
                anchor="left"
                open={open}
            >
                <ResizeHandle
                    edge="right"
                    width={menuWidth}
                    label={t("Resize menu")}
                    onChange={(width) => setMenuWidth(width)}
                />
                {/* The menu scrolls here. In icon mode nothing is clipped, the fly-out menus leave the drawer. */}
                <div className={layoutStyles.menuScroll} data-icon-mode={menuUi.menuMode === "icon" ? "" : undefined}>
                    {menuPrimary}
                </div>
            </Drawer>

            <Main open drawerWidth={500} sx={{ marginTop: `${toolbarHeight + barOffset}px`, height: `calc(100vh - ${toolbarHeight + barOffset}px)`, overflow: "hidden", minWidth: 0 }}>
                <SplitContainer />
            </Main>
        </Box>
    );
}
