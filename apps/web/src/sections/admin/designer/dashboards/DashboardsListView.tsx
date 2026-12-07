import type { IDashboard } from 'herp-types';
import type { CSSProperties } from 'react';
import { Button, Icon, Text } from "herp-ui";
import Section from '../../../../ui/section/Section';
import SectionHeader from '../../../../ui/section/SectionHeader';
import SectionContent from '../../../../ui/section/SectionContent';
import useConfiguration from '../../../../utils/useConfiguration';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';
import MenuAction from '../../../../components/menus/MenuAction';
import { getAdminMenu } from '../../adminMenuItems';
import T, { useT } from '../../../../components/translation/Translation';
import useTabNavigate from '../../../../app/tabs/useTabNavigate';
import list from '../_shared/list/DesignerCardList.module.css';

interface DashboardListResponse {
    data: IDashboard[];
    length: number;
}

/**
 * Admin listing of dashboards. Each card opens the DashboardDesigner for
 * the corresponding hid. "+ Create" button in the header opens the
 * `dashboardCreate` form.
 *
 * @file Admin list of the dashboards; the cards are native buttons (herp-ui, handover 10.10).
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
                        <Button size="small" variant="contained" startIcon={<Icon name="add" size="md" />}>
                            <T>Create</T>
                        </Button>
                    </MenuAction>
                }
            />
            <SectionContent>
                {isLoading && <LoadingConfiguration />}
                {!isLoading && dashboards.length === 0 && (
                    <Text variant="body2" color="muted">
                        <T>No dashboards yet.</T>
                    </Text>
                )}
                <div className={list.grid} style={{ '--card-min': '260px' } as CSSProperties}>
                    {dashboards.map((dashboard) => {
                        const hid = String(dashboard._hid);
                        return (
                            <button
                                key={hid}
                                type="button"
                                className={list.card}
                                onClick={() => go(getAdminMenu('dashboardDesigner'), { _hid: hid })}
                            >
                                <Text variant="subtitle1">{dashboard.label || dashboard.name}</Text>
                                <Text variant="caption" color="muted">
                                    {dashboard.name}
                                </Text>
                                {dashboard.description && (
                                    <Text className={list.description} variant="body2">
                                        {dashboard.description}
                                    </Text>
                                )}
                            </button>
                        );
                    })}
                </div>
            </SectionContent>
        </Section>
    );
}
