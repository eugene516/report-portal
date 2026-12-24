// 샘플 레포트 (로그인 화면의 '샘플 레포트 보기' → /sample) 데이터 · 파일
// 샘플 전용 링크 토큰은 이 함수의 비밀값 SAMPLE_TOKEN 에만 있다 (웹 서버 · 브라우저 · 저장소에 없음).
// - POST {fn, args}: 허용한 리포트 조회 함수만 샘플 토큰을 붙여 호출 (견적서 · 계정 관련 함수는 호출하지 않음)
// - GET ?capture={captures 경로}: 샘플 광고주 캡쳐면 2분짜리 서명 주소로 이동
// - GET ?file={review_files.id}[&download=이름]: 샘플로 고른 원고(유형별 4건)의 지금 버전 파일이면 서명 주소로 이동
// 끄기: 광고주 설정에서 라벨 '샘플 사이트' 링크를 폐기하면 모든 조회가 막힌다.
import { createClient } from "npm:@supabase/supabase-js@2";
import { serviceClient } from "../_shared/common.ts";

const FNS = new Set(["report_client", "report_content", "report_history", "report_naver", "report_naver_keywords", "report_ad_creatives", "sample_review"]);
const ARGS = new Set(["p_period", "p_from", "p_to", "p_channel"]);
const PATH = /^[0-9a-f-]{36}\/[A-Za-z0-9._\-\/가-힣]{1,200}\.(png|jpe?g|webp)$/;
const UUID = /^[0-9a-f-]{36}$/;
const H = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

Deno.serve(async (req) => {
  const deny = (status: number) => new Response(null, { status, headers: H });
  const token = Deno.env.get("SAMPLE_TOKEN") ?? "";
  if (token.length < 32) return deny(404);
  const db = serviceClient();
  const go = async (bucket: string, path: string, download?: string | null) => {
    const { data, error } = await db.storage.from(bucket).createSignedUrl(path, 120);
    if (error || !data?.signedUrl) return deny(404);
    return new Response(null, { status: 302, headers: { ...H, Location: download ? `${data.signedUrl}&download=${encodeURIComponent(download.slice(0, 200))}` : data.signedUrl } });
  };

  if (req.method === "GET") {
    const url = new URL(req.url);
    const capture = url.searchParams.get("capture");
    const file = url.searchParams.get("file");
    if (capture) {
      if (!PATH.test(capture) || capture.includes("..")) return deny(404);
      const { data: clientId } = await db.rpc("sample_token_client", { p_token: token });
      if (!clientId || capture.split("/")[0] !== clientId) return deny(404);
      return go("captures", capture);
    }
    if (file) {
      if (!UUID.test(file)) return deny(404);
      const { data: path } = await db.rpc("sample_review_file", { p_token: token, p_file: file });
      if (!path || typeof path !== "string") return deny(404);
      return go("reviews", path, url.searchParams.get("download"));
    }
    return deny(404);
  }

  if (req.method !== "POST") return deny(405);
  let body: { fn?: unknown; args?: unknown };
  try { body = await req.json(); } catch { return deny(400); }
  const fn = String(body.fn ?? "");
  if (!FNS.has(fn)) return deny(404);
  // 샘플 토큰이 살아 있을 때만 (폐기하면 report_* 도 막힘)
  const { data: clientId } = await db.rpc("sample_token_client", { p_token: token });
  if (!clientId) return deny(404);
  const args: Record<string, string> = {};
  for (const [k, v] of Object.entries((body.args ?? {}) as Record<string, unknown>)) {
    if (ARGS.has(k) && typeof v === "string" && v.length <= 20) args[k] = v;
  }
  // report_* 는 광고주 링크와 똑같이 공개 키로 부른다 (권한 · 범위는 각 함수의 토큰 확인이 정한다)
  const caller = fn === "sample_review" ? db
    : createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await caller.rpc(fn, { p_token: token, ...args });
  return new Response(JSON.stringify({ data: error ? null : data, error: error ? "failed" : null }), { headers: { ...H, "Content-Type": "application/json" } });
});
