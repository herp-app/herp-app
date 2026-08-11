import { QueryClientProvider } from "@tanstack/react-query";
import { getQueryClient } from "./reactQuery/queryClient.js";
import { HerpHydrationProvider } from "./reactQuery/HerpHydration.js";

type HerpClientProviderProps = {
  children: React.ReactNode;
};

const HerpClientProvider = ({ children }: HerpClientProviderProps) => {
    const queryClient = getQueryClient();

    return <HerpHydrationProvider>
        <QueryClientProvider client={queryClient}>
                    {children}
        </QueryClientProvider>
    </HerpHydrationProvider>
}

export default HerpClientProvider;