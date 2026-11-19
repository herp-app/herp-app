import type { IDashboard } from 'herp-types';
import { Button } from "herp-ui";
import { Box, Card, CardActionArea, CardContent, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import Section from '../../../../ui/section/Section';
import SectionHeader from '../../../../ui/section/SectionHeader';
import SectionContent from '../../../../ui/section/SectionContent';
import useConfiguration from '../../../../utils/useConfiguration';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';
import MenuAction from '../../../../components/menus/MenuAction';
import { getAdminMenu } from '../../adminMenuItems';
import T, { useT } from '../../../../components/translation/Translation';
import useTabNavigate from '../../../../app/tabs/useTabNavigate';

interface DashboardListResponse {
    data: IDashboard[];
    length: number;
}

/**
 * Admin listing of dashboards. Each card opens the DashboardDesigner for
 * the corresponding hid. "+ Create" button in the header opens the
 * `dashboardCreate` form.
 */
export default function DashboardsListView() {
    const t = useT();
    const { data, isLoading } = useConfiguration<DashboardListResponse>('/dashboards');
    const { go } = useTabNavigate();

    const dashboards = data?.data ?? [];

    return (
        <Section>
            <SectionHeader
                title={t('Dashboards')}
                actions={
                    <MenuAction menu={getAdminMenu('dashboardCreate')}>
                        <Button size="small" variant="contained" startIcon={<AddIcon />}>
                            <T>Create</T>
                        </Button>
                    </MenuAction>
                }
            />
            <SectionContent>
                {isLoading && <LoadingConfiguration />}
                {!isLoading && dashboards.length === 0 && (
                    <Typography variant="body2" color="text.secondary">
                        <T>No dashboards yet.</T>
                    </Typography>
                )}
                <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 2 }}>
                    {dashboards.map((dashboard) => {
                        const hid = String(dashboard._hid);
                        return (
                            <Card key={hid} variant="outlined">
                                <CardActionArea
                                    onClick={() => go(getAdminMenu('dashboardDesigner'), { _hid: hid })}
                                >
                                    <CardContent>
                                        <Typography variant="subtitle1">{dashboard.label || dashboard.name}</Typography>
                                        <Typography variant="caption" color="text.secondary">
                                            {dashboard.name}
                                        </Typography>
                                        {dashboard.description && (
                                            <Typography variant="body2" sx={{ mt: 1 }}>
                                                {dashboard.description}
                                            </Typography>
                                        )}
                                    </CardContent>
                                </CardActionArea>
                            </Card>
                        );
                    })}
                </Box>
            </SectionContent>
        </Section>
    );
}
