import type { IView } from 'herp-types';
import { Button, Text } from "herp-ui";
import { Box, Card, CardActionArea, CardContent, Chip } from '@mui/material';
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
import { viewTypeLabelOf } from './viewTypeDesigner';
import u from "../../../../ui/layout/utils.module.css";

/**
 * @file Admin listing of all views as cards, each naming its view type and opening the view
 * designer. The name of the view type comes from the view type registry (viewTypeDesigner.ts)
 * and is translated.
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
                        <Button size="small" variant="contained" startIcon={<AddIcon />}>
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
                <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 2 }}>
                    {views.map((view) => {
                        const hid = String(view._hid);
                        // The label is translated. A view without a view type shows a dash.
                        const typeLabel = viewTypeLabelOf(view);
                        const kind = typeLabel ? t(typeLabel) : '—';
                        return (
                            <Card key={hid} variant="outlined">
                                <CardActionArea
                                    onClick={() => go(getAdminMenu('viewDesigner'), { _hid: hid })}
                                >
                                    <CardContent>
                                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                            <Box>
                                                <Text variant="subtitle1">{view.label || view.name}</Text>
                                                <Text variant="caption" color="muted">
                                                    {view.name}
                                                </Text>
                                            </Box>
                                            <Chip size="small" label={kind} variant="outlined" />
                                        </Box>
                                        {view.description && (
                                            <Text className={u.mt1} variant="body2">
                                                {view.description}
                                            </Text>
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
