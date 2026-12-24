// 광고주 링크 화면의 DB 조회 (서버 전용)
// - 광고주 링크: 공개 키 + 링크 토큰으로 report_* 함수를 부른다
// - 샘플 레포트(/sample): 토큰 없이 sample-data 함수에 맡긴다 (샘플 토큰은 그 함수의 비밀값에만 있음)
import "server-only";
import { supabaseForClientLink } from "./supabase/server";

type LinkCtx = { token: string; sample?: true };
export const SAMPLE_FN = () => `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/sample-data`;

export async function linkRpc(ctx: LinkCtx, fn: string, args: Record<string, string> = {}): Promise<{ data: unknown; error: unknown }> {
  if (!ctx.sample) return supabaseForClientLink().rpc(fn, { p_token: ctx.token, ...args });
  try {
    const r = await fetch(SAMPLE_FN(), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fn, args }), cache: "no-store" });
    if (!r.ok) return { data: null, error: r.status };
    return (await r.json()) as { data: unknown; error: unknown };
  } catch (e) {
    return { data: null, error: e };
  }
}
