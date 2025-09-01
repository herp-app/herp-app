import { useState } from "react"
import { useRouter } from 'next/router'
import { Box } from "@mui/material";
import Print from "./components/Print";
import getConfig from 'next/config';
import { HerpUi } from 'herp-service/ui';

export default function Actions() {
  const [count, setCount] = useState(0);
  const router = useRouter();
  const configs = getConfig()
  const content = router.query.contentId as string;
  console.log("Public runtime config", configs);
  return <HerpUi>

        {!content && <Box>
            Daten speichern um Aktionen auszuführen.
        </Box>}
        {content && <Box>
                {/* <SendPerMail contentId={content} /> */}
                <Print contentId={content} />


        </Box>}
        <Box>
          {JSON.stringify(configs)}
        </Box>
  </HerpUi>
}