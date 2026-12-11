import { ApiRequestError, requestErrorMessage } from "./api-fetch";
import { toast } from "@/components/ui/toast";

export const savedRefreshMessage = "Your change was saved, but the latest details could not be loaded. Reload the latest details before making another change.";

/** Call only after a confirmed save. The callback must reload data, never repeat the mutation. */
export async function refreshAfterSave(refresh: () => unknown | Promise<unknown>, allowRetry = true): Promise<boolean> {
  try {
    if (await refresh() === false) throw new Error("Reload failed");
    return true;
  } catch (cause) {
    const error = new ApiRequestError(savedRefreshMessage, cause instanceof ApiRequestError ? cause.status : 0,
      cause instanceof ApiRequestError ? cause.requestId : null, null);
    const noticeId = toast.warning(requestErrorMessage(error), { title: "Change saved", duration: 12000,
      ...(allowRetry ? { action: { label: "Reload latest details", onClick: () => {
        void refreshAfterSave(refresh).then(recovered => { if (recovered) toast.dismiss(noticeId); });
      } } } : {}) });
    return false;
  }
}

/** Parent callbacks may update local state as well as reload. Execute them once;
 * never offer to replay an arbitrary callback after the domain save committed. */
export function completeSavedCallback(callback: () => unknown | Promise<unknown>): Promise<boolean> {
  return refreshAfterSave(callback, false);
}
