// 샘플 사이트 '파일 검수' (서버 컴포넌트)
// 실제 광고주 화면과 같은 구성(구분별 상자 → 원고 목록 → 원문 보기)으로, 유형별 원고 4건만 보여 준다.
// 검수 완료 · 재검수 요청 · 원고 수정 · 답글은 샘플에서 동작하지 않는다 (버튼을 그리지 않음)
import Link from "next/link";
import { REVIEW_KINDS } from "@/lib/review";
import { getSampleReview } from "@/lib/sample";
import ReviewList from "./ReviewList";

export default async function SampleReview({ base, kind }: { base: string; kind?: string }) {
  const all = await getSampleReview();
  const period = all[0]?.period ?? null;
  const byKind = Object.keys(REVIEW_KINDS).map((k) => {
    const list = all.filter((i) => i.kind === k);
    return { k, total: list.length, done: list.filter((i) => i.status === "approved").length, pending: list.filter((i) => i.status === "pending").length, changes: list.filter((i) => i.status === "changes").length };
  }).filter((x) => x.total > 0);
  // 처음 열면 첫 구분(블로그 등)을 펼쳐 둔다
  const sel = kind && byKind.some((x) => x.k === kind) ? kind : byKind.find((x) => x.k === "blog")?.k ?? byKind[0]?.k ?? null;
  const rows = all.filter((i) => i.kind === sel).sort((a, b) => a.title.localeCompare(b.title, "ko", { numeric: true })).map((r) => ({ ...r, demo: true }));
  const href = (k: string) => `${base}/review?${new URLSearchParams({ kind: k })}`;
  return (
    <>
      <div className="notice sample-note">
        샘플 화면입니다. 실제 화면에서는 담당자가 올린 원고를 광고주가 바로 읽고 <b>검수 완료</b> 또는 <b>재검수 요청</b>(수정 코멘트)을 보내고, 원고를 화면에서 직접 고칠 수 있습니다.
        {period && <> 이 샘플은 {period.replace("-", "년 ")}월 원고 중 유형별 4건만 보여 줍니다.</>}
      </div>
      <div className="review-kinds compact mt">
        {byKind.map((x) => (
          <Link key={x.k} href={href(x.k)} className={`card kpi${sel === x.k ? " active" : ""}`} aria-current={sel === x.k ? "page" : undefined}>
            <div className="label">{REVIEW_KINDS[x.k]}</div>
            <div className="value num">{x.pending}<small>건 검수 대기 /</small> {x.done}<small>건 검수 완료</small></div>
            <div className="foot">{[x.changes && `재검수 요청 ${x.changes}`].filter(Boolean).join(" · ") || (x.pending ? `검수 요청 ${x.total}건` : "모두 검수 완료")}</div>
          </Link>
        ))}
      </div>
      {!sel || rows.length === 0 ? <div className="empty-state mt">보여 줄 샘플 원고가 없습니다.</div> : (
        <>
          <div className="row review-list-h mt"><h3>{REVIEW_KINDS[sel]} <span className="faint">{rows.length}건</span></h3><span className="faint">제목을 누르면 원문이 열립니다</span></div>
          <ReviewList rows={rows} staff={false} base={base} />
        </>
      )}
    </>
  );
}
