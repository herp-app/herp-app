import type { IView } from 'herp-types';
import { Button } from "herp-ui";
import { Box, Card, CardActionArea, CardContent, Chip, Typography } from '@mui/material';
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

/**
 * @file Admin listing of all views as cards, each naming its view type (table, kanban, card list,
 * list and detail) and opening the view designer.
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
                    <Typography variant="body2" color="text.secondary">
                        <T>No views yet.</T>
                    </Typography>
                )}
                <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 2 }}>
                    {views.map((view) => {
                        const hid = String(view._hid);
                        const kind = view.viewType?.table
                            ? 'Table'
                            : view.viewType?.kanban
                                ? 'Kanban'
                                : view.viewType?.cardList
                                    ? 'Card List'
                                    : view.viewType?.listDetail
                                        ? 'List and detail'
                                        : '—';
                        return (
                            <Card key={hid} variant="outlined">
                                <CardActionArea
                                    onClick={() => go(getAdminMenu('viewDesigner'), { _hid: hid })}
                                >
                                    <CardContent>
                                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                            <Box>
                                                <Typography variant="subtitle1">{view.label || view.name}</Typography>
                                                <Typography variant="caption" color="text.secondary">
                                                    {view.name}
                                                </Typography>
                                            </Box>
                                            <Chip size="small" label={kind} variant="outlined" />
                                        </Box>
                                        {view.description && (
                                            <Typography variant="body2" sx={{ mt: 1 }}>
                                                {view.description}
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
