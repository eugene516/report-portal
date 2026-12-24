// 리포트 데이터 접근 (서버 전용)
// - 직원 화면:  staff_* 함수 (로그인 + 직원 권한을 DB에서 확인)
// - 광고주 화면: report_* 함수 (링크 토큰을 DB에서 검증, 해당 광고주 데이터만)
// 화면은 DB만 읽는다. 네이버 API를 직접 호출하지 않는다.
import "server-only";
import { supabaseForStaff } from "./supabase/server";
import { linkRpc } from "./linkRpc";

// sample: 샘플 사이트(로그인 없음, 병원 이름 · 로고를 가림). 토큰은 서버 비밀값 SAMPLE_TOKEN
export type ReportCtx = { mode: "staff"; clientId: string } | { mode: "client"; token: string; sample?: true };

export type ChannelState = { contracted: boolean; apiConnected: boolean };
export type ClientSummary = {
  id: string; slug: string; name: string; category: string | null; area: string | null; logo: string | null;
  channels: Partial<Record<"naver" | "daangn" | "kakao", ChannelState>>;
};

type Perf = { cost: number; impressions: number; clicks: number; ctr: number | null; cpc: number | null; avgRank: number | null; conversions: number };
export type NaverReport = {
  notContracted?: true;
  from: string; to: string;
  kpi: { cost: number; impressions: number; clicks: number; ctr: number | null; cpc: number | null; conversions: number; revenue?: number; avgRank?: number | null; roas: number | null };
  prev: (NaverReport["kpi"] & { days: number }) | null;
  weekday: { dow: number; days: number; cost: number; impressions: number; clicks: number }[];
  adgroups: ({ id: string; name: string; campaign: string } & Perf)[];
  keywords: ({ id: string; keyword: string; adgroup: string; bid: number | null; status: string | null } & Perf)[];
  month: { month: string; spent: number; elapsedDays: number; daysInMonth: number; budget: number | null } | null;
  recentDailyAvg: number | null;
  bizmoney: { amount: number | null; budgetLock: boolean | null; checkedAt: string } | null;
  note: { body: string; updatedAt: string } | null;
  daily: { date: string; cost: number; impressions: number; clicks: number; conversions: number }[];
  campaigns: { id: string; name: string; cost: number; impressions: number; clicks: number; ctr: number | null; cpc: number | null; avgRank: number | null; conversions: number; roas: number | null }[];
  lastCollectedAt: string | null;
};

export const basePath = (ctx: ReportCtx) => (ctx.mode === "staff" ? `/admin/clients/${ctx.clientId}` : ctx.sample ? "/sample" : `/r/${ctx.token}`);

export async function getClientSummary(ctx: ReportCtx): Promise<ClientSummary | null> {
  if (ctx.mode === "staff") {
    const db = await supabaseForStaff();
    const { data, error } = await db.rpc("staff_report_client", { p_client: ctx.clientId });
    return error ? null : (data as ClientSummary | null);
  }
  const { data, error } = await linkRpc(ctx, "report_client");
  if (error || !data) return null;
  // 샘플 사이트: 병원 이름 · 로고를 가린다 (화면 · 엑셀 제목 모두 이 값을 쓴다)
  return ctx.sample ? { ...(data as ClientSummary), name: "OO안과", logo: null } : (data as ClientSummary);
}

export async function getNaverReport(ctx: ReportCtx, from: string, to: string): Promise<NaverReport | null> {
  const { data, error } = ctx.mode === "staff"
    ? await (await supabaseForStaff()).rpc("staff_report_naver", { p_client: ctx.clientId, p_from: from, p_to: to })
    : await linkRpc(ctx, "report_naver", { p_from: from, p_to: to });
  return error ? null : (data as NaverReport | null);
}

// 한국시간 기준 날짜
export function kstToday(offset = 0): string {
  return new Date(Date.now() + 9 * 3600_000 + offset * 86_400_000).toISOString().slice(0, 10);
}

export type Period = { key: "yesterday" | "7d" | "30d" | "custom"; from: string; to: string; label: string };

export function resolvePeriod(sp: { range?: string; from?: string; to?: string }): Period {
  const y = kstToday(-1);
  const valid = (d?: string) => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d);
  if (sp.range === "custom" && valid(sp.from) && valid(sp.to) && sp.from! <= sp.to!) {
    return { key: "custom", from: sp.from!, to: sp.to! > y ? y : sp.to!, label: `${sp.from} ~ ${sp.to}` };
  }
  if (sp.range === "yesterday") return { key: "yesterday", from: y, to: y, label: "어제" };
  if (sp.range === "30d") return { key: "30d", from: kstToday(-30), to: y, label: "최근 30일" };
  return { key: "7d", from: kstToday(-7), to: y, label: "최근 7일" };
}

// 월간 상위 키워드 10개 (월말 리포트 기준: 매월 1일~말일)
// 기본은 위쪽 조회 기간이 끝나는 달. 진행 중인 달은 어제까지 집계한다.
export type KeywordWindow = { month: string; from: string; to: string; label: string; partial: boolean };
export type TopKeyword = { id: string; keyword: string; adgroup: string; avgRank: number | null; impressions: number; clicks: number; cost: number; ctr: number | null; cpc: number | null; days: number };

export function resolveKeywordWindow(requested: string | undefined, fallbackDate: string): KeywordWindow {
  const y = kstToday(-1);
  const month = requested && /^\d{4}-(0[1-9]|1[0-2])$/.test(requested) && requested <= y.slice(0, 7) ? requested : fallbackDate.slice(0, 7);
  const from = `${month}-01`;
  const [yy, mm] = month.split("-").map(Number);
  const last = new Date(Date.UTC(yy, mm, 0)).toISOString().slice(0, 10);   // 그달 말일
  const partial = last > y;
  const to = partial ? y : last;
  return { month, from, to, partial, label: `${yy}년 ${mm}월 (${from.slice(5).replace("-", "/")} ~ ${last.slice(5).replace("-", "/")})` };
}

// 월 선택 목록: 이번 달(어제 기준)부터 12개월
export function recentMonths(n = 12): string[] {
  const [yy, mm] = kstToday(-1).split("-").map(Number);
  return Array.from({ length: n }, (_, i) => new Date(Date.UTC(yy, mm - 1 - i, 1)).toISOString().slice(0, 7));
}

export async function getNaverTopKeywords(ctx: ReportCtx, w: KeywordWindow): Promise<TopKeyword[]> {
  const { data } = ctx.mode === "staff"
    ? await (await supabaseForStaff()).rpc("staff_report_naver_keywords", { p_client: ctx.clientId, p_from: w.from, p_to: w.to })
    : await linkRpc(ctx, "report_naver_keywords", { p_from: w.from, p_to: w.to });
  return ((data as { keywords?: TopKeyword[] } | null)?.keywords ?? []);
}
