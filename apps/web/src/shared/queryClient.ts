import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "@composa/api-client";

export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: (n, e) => !(e instanceof ApiError) && n < 2, refetchOnWindowFocus: false, refetchOnReconnect: false /* a refetch would remount open editors and drop unsaved text */ } },
});
