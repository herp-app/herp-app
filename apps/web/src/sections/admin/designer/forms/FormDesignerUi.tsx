import type { FormActionRef } from '../../../../components/forms/FormAction';
import { useCallback, useRef, useState } from 'react';
import { DndContext, DragOverlay, type Modifier } from '@dnd-kit/core';
import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Alert, styled } from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import ViewQuiltIcon from '@mui/icons-material/ViewQuilt';
import Section from '../../../../ui/section/Section';
import SectionHeader from '../../../../ui/section/SectionHeader';
import SectionContent from '../../../../ui/section/SectionContent';
import SidebarRight from '../../../../ui/SidebarRight';
import T from '../../../../components/translation/Translation';
import { FormProvider } from '../../../../components/forms/formContext/FormContext';
import { useAtomValue } from 'jotai';
import { userAtom } from '../../../../components/user/UserContext';
import {
    useLayoutDesignerKeyboardShortcuts,
    ELEMENT_TYPE_LABELS,
    type LayoutElementType,
} from '../layouts/LayoutDesignerContext';
import { useFormDesignerState, useFormDesignerDispatch } from './FormDesignerContext';
import FormDesignerCanvas from './FormDesignerCanvas';
import FormDesignerLeftSidebar from './FormDesignerLeftSidebar';
import FormDesignerRightSidebar from './FormDesignerRightSidebar';
import FormDesignerSidebarFormEdit from './FormDesignerSidebarFormEdit';
import useFormDesignerSave from './useFormDesignerSave';
import LayoutChooserModal from './LayoutChooserModal';
import { useFormDesignerDnd } from './useFormDesignerDnd';

const WrapperBox = styled(Box)(({theme}) => ({
    margin: theme.spacing(-2),
    height: `calc(100% + ${theme.spacing(4)})`,
}));


export default function FormDesignerUi({ onSaveComplete }: {
    onSaveComplete: () => void;
}) {
    const { formConfiguration, templateLayoutHid, templateLayoutLabel } = useFormDesignerState();
    const dispatch = useFormDesignerDispatch();
    const user = useAtomValue(userAtom);
    const formSettingsActionRef = useRef<FormActionRef>(null);
    const [formSettingsOpen, setFormSettingsOpen] = useState(false);
    const [layoutChooserOpen, setLayoutChooserOpen] = useState(false);
    const isTemplateMode = !!templateLayoutHid;

    // Keyboard shortcuts (undo/redo)
    useLayoutDesignerKeyboardShortcuts();

    // Save
    const { save, saveState, resetSave } = useFormDesignerSave(onSaveComplete);

    // DnD
    const {
        sensors,
        collisionDetection,
        activeDragData,
        setActiveDragData,
        canvasRef,
        handleDragStart,
        handleDragEnd,
    } = useFormDesignerDnd(dispatch, formConfiguration);

    // Modifier: snap DragOverlay center to cursor (fixes offset in scrolled containers)
    const snapToCursor: Modifier = useCallback(({ activatorEvent, activeNodeRect, draggingNodeRect, transform }) => {
        if (activatorEvent && activeNodeRect) {
            const { clientX, clientY } = activatorEvent as PointerEvent;
            return {
                ...transform,
                x: transform.x + clientX - activeNodeRect.left - (draggingNodeRect?.width ?? 0) / 2,
                y: transform.y + clientY - activeNodeRect.top - (draggingNodeRect?.height ?? 0) / 2,
            };
        }
        return transform;
    }, []);

    return (
        <Section>
            <SectionHeader
                title={formConfiguration.label}
                subtitle={formConfiguration.description}
                actionsLeft={
                    <IconButton onClick={() => setFormSettingsOpen(true)} size="small">
                        <EditIcon />
                    </IconButton>
                }
                actions={
                    <Button onClick={save}><T>Save</T></Button>
                }
            />
            <SectionContent>
                <DndContext
                    sensors={sensors}
                    collisionDetection={collisionDetection}
                    onDragStart={handleDragStart}
                    onDragEnd={handleDragEnd}
                    onDragCancel={() => setActiveDragData(null)}
                >
                    <SidebarRight
                        id="formDesignerSettings"
                        open={true}
                        sidebar={
                            <Box onMouseDown={e => e.stopPropagation()}>
                                <FormDesignerRightSidebar />
                            </Box>
                        }
                    >
                        <WrapperBox>
                            <Box sx={{ display: 'flex', height: '100%' }}>
                                {/* Left sidebar: fields + layout palette */}
                                <Box
                                    sx={{
                                        width: 260,
                                        minWidth: 260,
                                        borderRight: 1,
                                        borderColor: 'divider',
                                        overflow: 'auto',
                                        bgcolor: 'background.paper',
                                    }}
                                    onMouseDown={e => e.stopPropagation()}
                                >
                                    <FormDesignerLeftSidebar onOpenLayoutChooser={() => setLayoutChooserOpen(true)} />
                                </Box>
                                {/* Center: canvas + bottom bar */}
                                <Box ref={canvasRef} sx={{ display: 'flex', flexDirection: 'column', flexGrow: 1, minWidth: 0 }}>
                                    {/* Layout type chip */}
                                    <Box sx={{
                                        display: 'flex',
                                        justifyContent: 'flex-end',
                                        px: 1,
                                        py: 0.5,
                                    }}>
                                        <Chip
                                            icon={<ViewQuiltIcon />}
                                            label={isTemplateMode ? (templateLayoutLabel || 'Template') : 'Custom Layout'}
                                            size="small"
                                            color={isTemplateMode ? 'primary' : 'default'}
                                            variant="outlined"
                                            onClick={() => setLayoutChooserOpen(true)}
                                            sx={{ cursor: 'pointer' }}
                                        />
                                    </Box>
                                    <FormProvider
                                        name="formDesignerPreview"
                                        _hid="formDesignerPreview"
                                        layouts={[]}
                                        schema={{}}
                                        values={{ _hid: '' }}
                                        user={user}
                                    >
                                        <Box sx={{ flexGrow: 1, overflow: 'auto' }}>
                                            <FormDesignerCanvas />
                                        </Box>
                                    </FormProvider>
                                </Box>
                            </Box>
                        </WrapperBox>
                    </SidebarRight>
                    <DragOverlay modifiers={[snapToCursor]}>
                        {activeDragData && (
                            <Box sx={{
                                px: 2,
                                py: 0.5,
                                bgcolor: 'background.paper',
                                boxShadow: 3,
                                borderRadius: 1,
                                display: 'flex',
                                alignItems: 'center',
                                gap: 1,
                            }}>
                                <Chip
                                    label={
                                        activeDragData.type === 'palette'
                                            ? ELEMENT_TYPE_LABELS[activeDragData.elementType as LayoutElementType]
                                            : activeDragData.type === 'field'
                                                ? (activeDragData.item as any)?.configuration?.label ?? 'Field'
                                                : activeDragData.type === 'slot-field'
                                                    ? activeDragData.fieldId ?? 'Field'
                                                    : activeDragData.type === 'embedded'
                                                        ? activeDragData.label ?? 'Embedded'
                                                        : activeDragData.elementKey
                                                            ? ELEMENT_TYPE_LABELS[activeDragData.elementKey as LayoutElementType]
                                                            : 'Element'
                                    }
                                    size="small"
                                    color={activeDragData.type === 'field' || activeDragData.type === 'slot-field' || activeDragData.type === 'embedded' ? 'secondary' : 'primary'}
                                />
                            </Box>
                        )}
                    </DragOverlay>
                </DndContext>
            </SectionContent>

            {/* Form settings dialog */}
            <Dialog open={formSettingsOpen} onClose={() => setFormSettingsOpen(false)} sx={{
                '& .MuiDialogContent-root': { minWidth: 400 },
            }}>
                <DialogTitle><T>Form Settings</T></DialogTitle>
                <DialogContent>
                    <FormDesignerSidebarFormEdit actionRef={formSettingsActionRef} onSaved={() => setFormSettingsOpen(false)} />
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setFormSettingsOpen(false)}><T>Close</T></Button>
                    <Button onClick={() => formSettingsActionRef.current?.saved()}><T>Save</T></Button>
                </DialogActions>
            </Dialog>

            {/* Save dialog */}
            <Dialog open={saveState.status !== 'idle'} sx={{ '& .MuiDialogContent-root': { minWidth: 400 } }}>
                <DialogTitle><T>Saving Form</T></DialogTitle>
                <DialogContent>
                    {saveState.message}
                    {saveState.errors.length > 0 && (
                        <Alert severity="error" sx={{ mt: 2 }}>
                            {saveState.errors.map((err, i) => <div key={i}>{err}</div>)}
                        </Alert>
                    )}
                </DialogContent>
                {(saveState.status === 'success' || saveState.status === 'error') && (
                    <DialogActions>
                        <Button onClick={resetSave}><T>Continue Editing</T></Button>
                    </DialogActions>
                )}
            </Dialog>

            {/* Layout chooser modal */}
            <LayoutChooserModal
                open={layoutChooserOpen}
                onClose={() => setLayoutChooserOpen(false)}
                currentTemplateHid={templateLayoutHid}
                onSelectTemplate={(template) => {
                    dispatch({
                        type: 'SET_LAYOUT_TEMPLATE',
                        templateLayoutHid: template._hid.toString(),
                        root: template.root,
                        label: template.label,
                    });
                }}
                onSelectCustom={() => {
                    dispatch({ type: 'CLEAR_LAYOUT_TEMPLATE' });
                }}
            />
        </Section>
    );
}
