import type { IFieldBlock, IFieldMultiple } from 'herp-types';
import { Button } from "herp-ui";
import { Modal, Typography, MenuList, MenuItem, ListItemText, Paper } from '@mui/material';
import React, { useCallback, useContext, useState } from 'react';
import AddIcon from "@mui/icons-material/Add";
import T,  { useT } from '../../../../translation/Translation';
import { FieldReadOnlyContext } from '../../../../forms/fieldsLayer/FieldReadOnlyContext';

type BlockSelectorProps = {
    open?: boolean;
    handleClose?: () => void;
    onSelect?: (selectedBlock: string) => void;
    field: IFieldBlock;
};

const BlockSelector = (props: BlockSelectorProps) => {
    const t = useT();
    const { open, handleClose, field, onSelect } = props;

    return <Modal
        open={open ? true : false}
        onClose={handleClose}
        aria-labelledby="modal-modal-title"
        aria-describedby="modal-modal-description"
      >
        <Paper
            sx={{
                position: 'absolute' as 'absolute',
                top: '50%',
                left: '50%',
                transform: 'translate(-50%, -50%)',
                minWidth: 400,
                p: 2
              }}
        >
            <Typography><T>Select a block</T></Typography>
          <MenuList>
              {Object.entries(field.fields ?? {}).map(([blockKey, block]) => {
                if (!block || typeof block !== 'object') return null;
                return (
                    <MenuItem key={blockKey} onClick={() => onSelect ? onSelect(blockKey) : null}>
                        <ListItemText secondary={block.description ? t(block.description) : undefined}><T>{block.label}</T></ListItemText>
                    </MenuItem>
                );
              })}
            </MenuList>
        </Paper>
      </Modal>
}


type Props = {
    children: React.ReactNode;
    field: IFieldMultiple;
    numberOfElements: number;
    onBlockAdd?: (blockKey: string) => void;
}

export default function FieldMultipleBlockDefaultSelector(props: Props) {
    const t = useT();
    const {children, field, numberOfElements, onBlockAdd} = props;
    const [openBlockSelector, setOpenBlockSelector] = useState<boolean>(false);
    // Rendered by the list's own widget, so the context says whether the list is read-only.
    const readOnly = useContext(FieldReadOnlyContext);

    const isAddable = (): boolean => {
        if (readOnly) {
            return false;
        }
        if (field?.options?.max && field.options.max === numberOfElements) {
            return false;
        }
        return true;
    }

    const addBlock = (selectedBlock: string) => {
        closeBlockSelector();
        if (onBlockAdd) onBlockAdd(selectedBlock);
    }

    const addElement = useCallback(() => {
        setOpenBlockSelector(true);
    }, []);

    const closeBlockSelector = () => {
        setOpenBlockSelector(false);
    }

    React.useEffect(() => {
        // Prefill elements when minimum is set (a read-only list stays as it is)
        if (!readOnly && field?.options?.min && field.options.min > numberOfElements) {
            const differenceToFillWithElements =  field.options.min - numberOfElements;
            for (let i: number = 0; i < differenceToFillWithElements; i++) {
                addElement();
            }
        }
    }, [readOnly, field.options?.min, numberOfElements, addElement]);


    return <>
        {children}
        {isAddable() && <Button startIcon={<AddIcon />} onClick={addElement}><T replace={{"$item$": t(field.items.label)}}>Add a $item$</T></Button>}

        <BlockSelector 
            open={openBlockSelector} 
            handleClose={closeBlockSelector} 
            field={field.items as IFieldBlock}
            onSelect={addBlock}
        />
    </>
}