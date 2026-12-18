import { supabase } from "../lib/supabase";

export const kinds = { sticker: "스티커 제안", background: "배경 제안", inquiry: "문의" };
export const statuses = { open: "접수", reviewing: "검토 중", done: "처리 완료" };
export type RequestKind = keyof typeof kinds;
export type RequestStatus = keyof typeof statuses;

export interface SupportRequest {
  id: string;
  user_id: string;
  kind: RequestKind;
  title: string;
  body: string;
  reply: string;
  status: RequestStatus;
  revision: number;
  created_at: string;
}

type Submission = Pick<SupportRequest, "id" | "user_id" | "kind" | "title" | "body">;
const table = "support_requests";

export async function submitRequest(request: Submission) {
  const { error } = await supabase.from(table).insert(request);
  if (!error) return;
  if (error.code === "23505") {
    // A previous submission may have succeeded before its response was lost.
    const { data } = await supabase.from(table).select("kind,title,body")
      .eq("id", request.id).eq("user_id", request.user_id).maybeSingle();
    if (data && data.kind === request.kind && data.title === request.title && data.body === request.body) return;
  }
  throw error;
}

export async function loadRequests(userId: string, admin: boolean, kind: RequestKind | "all", status: RequestStatus | "all") {
  const items: SupportRequest[] = [];
  const pageSize = 100;
  for (let offset = 0; ; offset += pageSize) {
    let query = supabase.from(table).select("*").order("created_at", { ascending: false }).order("id");
    if (!admin) query = query.eq("user_id", userId);
    if (kind !== "all") query = query.eq("kind", kind);
    if (status !== "all") query = query.eq("status", status);
    const { data, error } = await query.range(offset, offset + pageSize - 1);
    if (error) throw error;
    items.push(...data);
    if (data.length < pageSize) return items;
  }
}

export async function processRequest(item: SupportRequest, status: RequestStatus, reply: string) {
  const { data, error } = await supabase.from(table)
    .update({ status, reply: reply.trim(), revision: item.revision + 1 })
    .eq("id", item.id).eq("revision", item.revision).select().maybeSingle();
  if (error) throw error;
  return data as SupportRequest | null;
}
