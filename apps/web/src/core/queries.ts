import { useQuery, useQueryClient, type UseQueryOptions, type UseQueryResult } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import type { FileDto, OrgRoutes, PathsOf, ResOf, RouteArgs, RouteOf } from "@sierra/shared";
import { api, ApiError, fileUrl, orgClient } from "./api";
import { useT, type TFn, type TKey } from "./i18n";
import { useOrg } from "./org";
import { useToast } from "./toast";
import { describeIssues, issuesOf, type FormErrors } from "./validation";

type GetPath = PathsOf<OrgRoutes, "GET">;
type GetRoute<P extends GetPath> = RouteOf<OrgRoutes, "GET", P>;

/**
 * Reads an endpoint of the current farm: the path from the contract, then what a call would pass after it
 * (`[]`, `[{ id }]`, `[{ from, to }]`). All server data of a farm is cached under ["org", orgId, ...], so switching farms never mixes caches.
 */
export function useOrgQuery<P extends GetPath>(path: P, args: RouteArgs<GetRoute<P>, P>, options?: Partial<UseQueryOptions<ResOf<GetRoute<P>>>>): UseQueryResult<ResOf<GetRoute<P>>> {
  const { orgId } = useOrg();
  // The compiler cannot follow `args` through a path it does not know yet; the signature above is what callers are checked against.
  const read = orgClient(orgId).get as (path: string, ...args: unknown[]) => Promise<ResOf<GetRoute<P>>>;
  return useQuery({ queryKey: ["org", orgId, path, ...args], queryFn: () => read(path, ...args), ...options });
}

export const useTickets = () => useOrgQuery("/tickets", []);
export const useTicket = (id: string | undefined) => useOrgQuery("/tickets/:id", [{ id: id ?? "" }], { enabled: !!id, retry: false });
export const useAssets = () => useOrgQuery("/assets", []);
export const useAsset = (id: string | undefined) => useOrgQuery("/assets/:id", [{ id: id ?? "" }], { enabled: !!id, retry: false });
export const useContacts = () => useOrgQuery("/contacts", []);
export const useNotes = () => useOrgQuery("/notes", []);
export const useNotifications = () => useOrgQuery("/notifications", [], { refetchInterval: 60_000 });
export const useActivity = (limit = 20) => useOrgQuery("/activity", [{ limit }]);
/** Daily totals and per-ticket time for a date range; `userId` narrows it to one person (managers only — others always get their own). */
export const useWorkTime = (from: string, to: string, userId?: string) => useOrgQuery("/worktime", [{ from, to, userId }]);
export const useInvitations = (enabled: boolean) => useOrgQuery("/invitations", [], { enabled });

/** The current farm's endpoints as typed calls, plus file upload and file URLs. */
export function useOrgApi() {
  const { orgId } = useOrg();
  return useMemo(
    () => ({
      ...orgClient(orgId),
      upload(file: File, fields: { ownerType: FileDto["ownerType"]; ownerId: string; tag?: FileDto["tag"] }) {
        const form = new FormData();
        // Fields first: the server reads them while streaming the file part.
        for (const [k, v] of Object.entries(fields)) if (v) form.append(k, v);
        form.append("file", file);
        return api<ResOf<RouteOf<OrgRoutes, "POST", "/files">>>(`/api/o/${orgId}/files`, { method: "POST", body: form });
      },
      fileUrl: (id: string, variant?: Parameters<typeof fileUrl>[2]) => fileUrl(orgId, id, variant),
    }),
    [orgId],
  );
}

export function errorText(t: TFn, err: unknown, labels?: Record<string, string>) {
  if (err instanceof ApiError) {
    // Say which fields were rejected and why, not just "check your data".
    const detail = describeIssues(t, issuesOf(err), labels);
    if (detail) return detail;
    const key = `err.${err.code}` as TKey;
    const text = t(key);
    return text === key ? err.message : text;
  }
  return t("err.server_error");
}

/**
 * Runs a mutation, refreshes the farm's cached data and reports failures as a toast.
 * Pass the form's `FormErrors` to also mark the rejected fields. Resolves to the result, or undefined when it failed.
 */
export function useAct() {
  const { orgId } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const t = useT();
  return useCallback(
    async <T,>(fn: () => Promise<T>, okMessage?: string, form?: FormErrors): Promise<T | undefined> => {
      try {
        const result = await fn();
        await qc.invalidateQueries({ queryKey: ["org", orgId] });
        if (okMessage) toast.push(okMessage);
        return result;
      } catch (err) {
        if (form) form.fromServer(t, issuesOf(err));
        toast.push(errorText(t, err, form?.labels), "error");
        await qc.invalidateQueries({ queryKey: ["org", orgId] });
        return undefined;
      }
    },
    [orgId, qc, toast, t],
  );
}
