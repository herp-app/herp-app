import type { IView } from 'herp-types';
import type { CSSProperties } from 'react';
import { Button, Chip, Icon, Text } from "herp-ui";
import Section from '../../../../ui/section/Section';
import SectionHeader from '../../../../ui/section/SectionHeader';
import SectionContent from '../../../../ui/section/SectionContent';
import useConfiguration from '../../../../utils/useConfiguration';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';
import MenuAction from '../../../../components/menus/MenuAction';
import { getAdminMenu } from '../../adminMenuItems';
import T, { useT } from '../../../../components/translation/Translation';
import useTabNavigate from '../../../../app/tabs/useTabNavigate';
import { viewTypeLabelOf } from './viewTypeDesigner';
import list from '../_shared/list/DesignerCardList.module.css';
import styles from './ViewsListView.module.css';

/**
 * @file Admin listing of all views as cards, each naming its view type and opening the view
 * designer. The name of the view type comes from the view type registry (viewTypeDesigner.ts)
 * and is translated. The cards are native buttons (herp-ui, handover 10.10).
 */

interface ViewListResponse {
    data: IView[];
    length: number;
}

/**
 * Admin listing of views. Each card opens the ViewDesigner for the
 * corresponding hid. "+ Create" button in the header opens the
 * `viewCreate` form.
 */
export default function ViewsListView() {
    const t = useT();
    const { data, isLoading } = useConfiguration<ViewListResponse>('/views');
    const { go } = useTabNavigate();

    const views = data?.data ?? [];

    return (
        <Section>
            <SectionHeader
                title={t('Views')}
                actions={
                    <MenuAction menu={getAdminMenu('viewCreate')}>
                        <Button size="small" variant="contained" startIcon={<Icon name="add" size="md" />}>
                            <T>Create</T>
                        </Button>
                    </MenuAction>
                }
            />
            <SectionContent>
                {isLoading && <LoadingConfiguration />}
                {!isLoading && views.length === 0 && (
                    <Text variant="body2" color="muted">
                        <T>No views yet.</T>
                    </Text>
                )}
                <div className={list.grid} style={{ '--card-min': '260px' } as CSSProperties}>
                    {views.map((view) => {
                        const hid = String(view._hid);
                        // The label is translated. A view without a view type shows a dash.
                        const typeLabel = viewTypeLabelOf(view);
                        const kind = typeLabel ? t(typeLabel) : '—';
                        return (
                            <button
                                key={hid}
                                type="button"
                                className={list.card}
                                onClick={() => go(getAdminMenu('viewDesigner'), { _hid: hid })}
                            >
                                <span className={styles.head}>
                                    <span className={styles.names}>
                                        <Text variant="subtitle1">{view.label || view.name}</Text>
                                        <Text variant="caption" color="muted">
                                            {view.name}
                                        </Text>
                                    </span>
                                    <Chip size="small" label={kind} variant="outlined" />
                                </span>
                                {view.description && (
                                    <Text className={list.description} variant="body2">
                                        {view.description}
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
