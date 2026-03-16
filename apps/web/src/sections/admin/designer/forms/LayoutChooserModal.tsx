import type { ILayout2 } from 'herp-types';
import { Box, Button, Card, CardActionArea, CardContent, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import T from '../../../../components/translation/Translation';
import useConfiguration from '../../../../utils/useConfiguration';
import { MiniRegion } from '../layouts2/LayoutsListView';

type Props = {
    open: boolean;
    onClose: () => void;
    currentTemplateHid?: string;
    onSelectTemplate: (template: ILayout2) => void;
    onSelectCustom: () => void;
};

export default function LayoutChooserModal({ open, onClose, currentTemplateHid, onSelectTemplate, onSelectCustom }: Props) {
    const { data: layouts } = useConfiguration<ILayout2[]>('/layouts2');
    const templates = (layouts ?? []).filter(l => l.template);

    return (
        <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
            <DialogTitle><T>Configure your Layout</T></DialogTitle>
            <DialogContent>
                <Box sx={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
                    gap: 2,
                    pt: 1,
                }}>
                    {templates.map(template => (
                        <Card
                            key={template._hid.toString()}
                            variant="outlined"
                            sx={{
                                cursor: 'pointer',
                                borderColor: currentTemplateHid === template._hid.toString() ? 'primary.main' : 'divider',
                                borderWidth: currentTemplateHid === template._hid.toString() ? 2 : 1,
                                '&:hover': { borderColor: 'primary.main', boxShadow: 2 },
                                transition: 'all 0.15s ease',
                            }}
                        >
                            <CardActionArea onClick={() => { onSelectTemplate(template); onClose(); }}>
                                <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
                                    <Box sx={{ p: 1, border: '1px solid', borderColor: 'divider', borderRadius: 1, bgcolor: 'background.default', mb: 1.5 }}>
                                        <MiniRegion region={template.root} />
                                    </Box>
                                    <Typography variant="subtitle2" noWrap>
                                        {template.label}
                                    </Typography>
                                </CardContent>
                            </CardActionArea>
                        </Card>
                    ))}

                    {/* Custom layout option */}
                    <Card
                        variant="outlined"
                        sx={{
                            cursor: 'pointer',
                            borderColor: !currentTemplateHid ? 'primary.main' : 'divider',
                            borderWidth: !currentTemplateHid ? 2 : 1,
                            '&:hover': { borderColor: 'primary.main', boxShadow: 2 },
                            transition: 'all 0.15s ease',
                        }}
                    >
                        <CardActionArea onClick={() => { onSelectCustom(); onClose(); }}>
                            <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
                                <Box sx={{
                                    p: 1,
                                    border: '1px solid',
                                    borderColor: 'divider',
                                    borderRadius: 1,
                                    bgcolor: 'background.default',
                                    mb: 1.5,
                                    minHeight: 40,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                }}>
                                    <Typography variant="caption" sx={{ color: 'text.disabled' }}>
                                        <T>use Form Designer</T>
                                    </Typography>
                                </Box>
                                <Typography variant="subtitle2" noWrap>
                                    <T>Custom Layout</T>
                                </Typography>
                            </CardContent>
                        </CardActionArea>
                    </Card>
                </Box>
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}><T>Cancel</T></Button>
            </DialogActions>
        </Dialog>
    );
}
