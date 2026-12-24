// 샘플 레포트 (서버 전용) — 로그인 화면의 '샘플 레포트 보기' → /sample
// - 로그인 없이 서울청명안과 광고주 화면을 그대로 보여 준다. 병원 이름 · 로고만 가린다.
// - 샘플 전용 링크 토큰은 Supabase 함수 sample-data 의 비밀값에만 있다. 웹 서버 · 브라우저에는 없다.
// - 화면의 이미지 · 원고 주소는 /sample/capture · /sample/file 을 거쳐 서명 주소로 이동한다.
// - 끄기: 광고주 설정에서 라벨 '샘플 사이트' 링크를 폐기하면 /sample 이 열리지 않는다.
import "server-only";
import type { ReportCtx } from "./report";
import type { ReviewEvent, ReviewFile, ReviewItem, ReviewSummary } from "./review";
import { linkRpc } from "./linkRpc";

export const SAMPLE_BASE = "/sample";
export const SAMPLE_NAME = "OO안과";
export const isSampleSite = () => true;
export function sampleCtx(): ReportCtx {
  return { mode: "client", token: "", sample: true };
}

// 함수가 돌려주는 서명 주소로 이동 (토큰이 붙은 함수 주소는 브라우저에 보내지 않는다)
export async function relayRedirect(fnUrl: string): Promise<Response> {
  const deny = (s: number) => new Response(null, { status: s, headers: { "Cache-Control": "no-store" } });
  try {
    const r = await fetch(fnUrl, { redirect: "manual", cache: "no-store" });
    const loc = r.headers.get("location");
    if (r.status !== 302 || !loc) return deny(404);
    return new Response(null, { status: 302, headers: { Location: loc, "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
  } catch {
    return deny(502);
  }
}

export type SampleRow = ReviewItem & { files: ReviewFile[]; events: ReviewEvent[] };

// 파일 검수 샘플 원고 (유형별 4건, DB 함수 sample_review)
export async function getSampleReview(): Promise<SampleRow[]> {
  const { data } = await linkRpc({ token: "", sample: true }, "sample_review");
  type Raw = Omit<SampleRow, "files" | "events"> & { files: Partial<ReviewFile>[]; events: Partial<ReviewEvent>[] };
  return ((data ?? []) as Raw[]).map((r) => ({
    ...r,
    files: r.files.map((f) => ({
      id: f.id!, item_id: f.item_id!, version: f.version!, file_name: f.file_name!, storage_path: "", mime_type: f.mime_type ?? null,
      size_bytes: f.size_bytes ?? null, sort: f.sort ?? 0, original_path: null, edited_at: f.edited_at ?? null, edited_by_name: null,
      edit_count: f.edit_count ?? 0, url: `${SAMPLE_BASE}/file?id=${f.id}`, original_url: null,
    })),
    events: r.events.map((e) => ({ ...e, actor_name: null } as ReviewEvent)),
  }));
}

// 사이드바 · 대시보드 검수 현황도 샘플 원고 기준으로 센다
export async function getSampleReviewSummary(): Promise<ReviewSummary> {
  const rows = await getSampleReview();
  const kinds = [...new Set(rows.map((r) => r.kind))].map((kind) => {
    const list = rows.filter((r) => r.kind === kind);
    return { kind, requested: list.length, approved: list.filter((r) => r.status === "approved").length, target: list.length };
  });
  return { pending: rows.filter((r) => r.status === "pending").length, kinds };
}
