import Box from '@mui/material/Box';
import { CircularProgress } from "herp-ui";
import CheckIcon from '@mui/icons-material/Check';
import SaveIcon from '@mui/icons-material/Save';
import EditIcon from '@mui/icons-material/Edit';
import { useEffect, useState } from 'react';
import { Typography } from '@mui/material';
import T from '../../components/translation/Translation';
import placement from "../loadingIndicators/progressPlacement.module.css";

type Props = {
    status: "changed" | "saving" | "unchanged";
}

export default function AutoSaveStatus(props: Props) {
    const {status} = props;
    const [currentState, setCurrentState] = useState<Props["status"] | "saved">(status);

    useEffect(() => {
        if (currentState === "saving" && currentState !== status) {
            setCurrentState("saved");
            const timeout = setTimeout(() => {
                setCurrentState(status);
            }, 1500)
            return () => {
                clearTimeout(timeout);
            };
        }
        setCurrentState(status);
    }, [status, currentState]);

  return (
      <Box
        sx={{ display: "flex"}}
      >
        <Box sx={{position: 'relative' }}>
            {currentState === "changed" && <EditIcon />}
            {currentState === "saving" && <SaveIcon/>}
            {currentState === "saved" && <CheckIcon color="success"  />}
            {currentState === "saving" && (
            <CircularProgress
                size={36}
                color="success"
                className={placement.aroundIcon}
            />
            )}
        </Box>
        <Box>
            <Typography variant="caption">
                {currentState === "changed" && <T>Edited</T>}
                {currentState === "saving" && <T>Saving changes</T>}
                {currentState === "saved" && <T>Saved changes</T>}
            </Typography>
        </Box>
      </Box>
  );
}