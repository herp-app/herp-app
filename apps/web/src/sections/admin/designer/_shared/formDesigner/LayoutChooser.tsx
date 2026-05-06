import type { ILayout } from 'herp-types';
import {
    Box, Button, Card, CardActionArea, CardContent,
    Dialog, DialogActions, DialogContent, DialogTitle, Typography,
} from '@mui/material';
import T from '../../../../../components/translation/Translation';
import { MiniRegion } from '../../layouts/LayoutsListView';

/**
 * Modal layout picker — shows existing templates plus a "Custom Layout"
 * option that lets the user keep editing the form's own layout.
 *
 * The chooser only signals selection; persistence (form:update push) is the
 * caller's responsibility — see FormDesignerInner.
 */
export default function LayoutChooser({
    open, onClose, templates, currentTemplateHid, onSelectTemplate, onSelectCustom,
}: {
    open: boolean;
    onClose: () => void;
    templates: ILayout[];
    /** Hid of the currently active template (if any) — used to highlight. */
    currentTemplateHid?: string;
    onSelectTemplate: (template: ILayout) => void;
    onSelectCustom: () => void;
}) {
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
                    {templates.map((template) => {
                        const tHid = String(template._hid);
                        const isActive = currentTemplateHid === tHid;
                        return (
                            <Card
                                key={tHid}
                                variant="outlined"
                                sx={{
                                    cursor: 'pointer',
                                    borderColor: isActive ? 'primary.main' : 'divider',
                                    borderWidth: isActive ? 2 : 1,
                                    '&:hover': { borderColor: 'primary.main', boxShadow: 2 },
                                    transition: 'all 0.15s ease',
                                }}
                            >
                                <CardActionArea onClick={() => { onSelectTemplate(template); onClose(); }}>
                                    <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
                                        <Box sx={{
                                            p: 1, mb: 1.5,
                                            border: '1px solid', borderColor: 'divider', borderRadius: 1,
                                            bgcolor: 'background.default',
                                        }}>
                                            <MiniRegion region={template.root} />
                                        </Box>
                                        <Typography variant="subtitle2" noWrap>{template.label}</Typography>
                                    </CardContent>
                                </CardActionArea>
                            </Card>
                        );
                    })}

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
                                    p: 1, mb: 1.5, minHeight: 40,
                                    border: '1px solid', borderColor: 'divider', borderRadius: 1,
                                    bgcolor: 'background.default',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                                }}>
                                    <Typography variant="caption" sx={{ color: 'text.disabled' }}>
                                        <T>use Form Designer</T>
                                    </Typography>
                                </Box>
                                <Typography variant="subtitle2" noWrap><T>Custom Layout</T></Typography>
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
