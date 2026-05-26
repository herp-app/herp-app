import { Box, IconButton, TablePagination } from "@mui/material";
import { useT } from "../../translation/Translation";
import { useAtomValue, useSetAtom } from "jotai";
import { viewQueryAtom, viewDataAtom, setViewQueryAtom } from "../ViewContext";
import FirstPageIcon from '@mui/icons-material/FirstPage';
import KeyboardArrowLeft from '@mui/icons-material/KeyboardArrowLeft';
import KeyboardArrowRight from '@mui/icons-material/KeyboardArrowRight';
import LastPageIcon from '@mui/icons-material/LastPage';

interface TablePaginationActionsProps {
    count: number;
    page: number;
    rowsPerPage: number;
    onPageChange: (
      event: React.MouseEvent<HTMLButtonElement>,
      newPage: number,
    ) => void;
  }

function TablePaginationActions(props: TablePaginationActionsProps) {
    const { count, page, rowsPerPage, onPageChange } = props;
  
    const handleFirstPageButtonClick = (
      event: React.MouseEvent<HTMLButtonElement>,
    ) => {
      onPageChange(event, 0);
    };
  
    const handleBackButtonClick = (event: React.MouseEvent<HTMLButtonElement>) => {
      onPageChange(event, page - 1);
    };
  
    const handleNextButtonClick = (event: React.MouseEvent<HTMLButtonElement>) => {
      onPageChange(event, page + 1);
    };
  
    const handleLastPageButtonClick = (event: React.MouseEvent<HTMLButtonElement>) => {
      onPageChange(event, Math.max(0, Math.ceil(count / rowsPerPage) - 1));
    };
  
    return (
      <Box sx={{ flexShrink: 0, ml: 2.5 }}>
        <IconButton
          onClick={handleFirstPageButtonClick}
          disabled={page === 0}
          aria-label="first page"
        >
            <FirstPageIcon />
        </IconButton>
        <IconButton
          onClick={handleBackButtonClick}
          disabled={page === 0}
          aria-label="previous page"
        >
            <KeyboardArrowLeft />
        </IconButton>
        <IconButton
          onClick={handleNextButtonClick}
          disabled={page >= Math.ceil(count / rowsPerPage) - 1}
          aria-label="next page"
        >
            <KeyboardArrowRight />
        </IconButton>
        <IconButton
          onClick={handleLastPageButtonClick}
          disabled={page >= Math.ceil(count / rowsPerPage) - 1}
          aria-label="last page"
        >
            <LastPageIcon />
        </IconButton>
      </Box>
    );
  }


export default function ViewTablePagination () {
    const t = useT();
    const query = useAtomValue(viewQueryAtom);
    const data = useAtomValue(viewDataAtom);
    const setQuery = useSetAtom(setViewQueryAtom);

    const limit = query.limit ? query.limit : 999999;
    const skip = query.skip ? query.skip : 0;

    const onPageChange = (event: React.MouseEvent<HTMLButtonElement> | null, newPage: number) => { 
        setQuery({skip: newPage * limit})
    }

    const onRowsPerPageChange = (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,) => {
        const newLimit = parseInt(event.target.value, 10);
        setQuery({
            skip: 0,
            limit: newLimit,
        })
    }

    return  <TablePagination
                rowsPerPageOptions={[25, 50, 100, 250, 500]}
                component="div"
                count={data ? data.length : 0}
                rowsPerPage={limit}
                page={Math.round(skip / limit)}
                onPageChange={onPageChange}
                onRowsPerPageChange={onRowsPerPageChange}
                onRateChange={() => { }}
                backIconButtonProps={{
                    'aria-label': t('Previous Page'),
                }}
                nextIconButtonProps={{
                    'aria-label': t('Next Page'),
                }}
                labelDisplayedRows={({ from, to, count }) => t("$from - $to of $count", {"$from": from, "$to": to, "$count": count})}
                labelRowsPerPage={t("Rows per page:")}
                ActionsComponent={TablePaginationActions}
            />
}