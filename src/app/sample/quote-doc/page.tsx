// 샘플 사이트 견적서 보기 (?m=YYYY-MM[&print=1]) — 예시 금액으로 만든 샘플 견적서. '다운로드'는 인쇄 창에서 PDF로 저장
import { notFound } from "next/navigation";
import { buildSampleQuote } from "@/lib/sample-quote";
import { currentPeriod } from "@/lib/content";
import AutoPrint from "./AutoPrint";

export const metadata = { title: "견적서 샘플 · 믿는구석", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
const won = (n: number) => `₩ ${n.toLocaleString("ko-KR")}`;

export default async function SampleQuoteDoc({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const m = sp.m && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.m) && sp.m <= currentPeriod() ? sp.m : currentPeriod();
  const q = await buildSampleQuote(m);
  if (!q) notFound();
  const [y, mm] = m.split("-").map(Number);
  return (
    <main className="quote-doc">
      {sp.print === "1" && <AutoPrint />}
      <div className="qd-bar no-print">
        <span className="badge warn">샘플 견적서 · 금액은 예시입니다</span>
        <AutoPrint button />
      </div>
      <article className="qd-paper">
        <header className="qd-head">
          <h1>견 적 서</h1>
          <dl className="qd-meta">
            <dt>견적 번호</dt><dd className="num">SAMPLE-{m.replace("-", "")}-01</dd>
            <dt>견적일</dt><dd className="num">{m}-01</dd>
            <dt>대상 기간</dt><dd>{y}년 {mm}월 (1개월)</dd>
          </dl>
        </header>
        <section className="qd-parties">
          <div><span className="faint">수신</span><b>{q.client.name} 귀중</b><span className="faint">{[q.client.category, q.client.area].filter(Boolean).join(" · ")}</span></div>
          <div><span className="faint">공급자</span><b>㈜믿는구석</b><span className="faint">온라인 마케팅 대행</span></div>
        </section>
        <p className="qd-lead">아래와 같이 {y}년 {mm}월 온라인 마케팅 업무를 견적합니다.</p>
        <table className="qd-table">
          <thead><tr><th>No</th><th>항목</th><th>내용</th><th className="r">수량</th><th className="r">단가</th><th className="r">금액</th></tr></thead>
          <tbody>
            {q.lines.map((l) => (
              <tr key={l.no} className={l.amount == null ? "qd-cost" : ""}>
                <td className="num faint">{l.no}</td>
                <td><b>{l.name}</b></td>
                <td className="faint">{l.detail}</td>
                <td className="r num">{l.qty == null ? "-" : `${l.qty}${l.unit}`}</td>
                <td className="r num">{l.price == null ? "실비" : won(l.price)}</td>
                <td className="r num">{l.amount == null ? "실비" : won(l.amount)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr><td colSpan={5} className="r">공급가액</td><td className="r num">{won(q.supply)}</td></tr>
            <tr><td colSpan={5} className="r">부가세 (10%)</td><td className="r num">{won(q.vat)}</td></tr>
            <tr className="qd-total"><td colSpan={5} className="r">합계 (부가세 포함)</td><td className="r num">{won(q.total)}</td></tr>
          </tfoot>
        </table>
        <ul className="qd-notes">
          <li>광고비는 매체에 직접 충전하는 실비로, 견적 합계에 포함하지 않습니다.</li>
          <li>업무 진행 내용과 성과는 매월 마케팅 레포트 포털에서 확인하실 수 있습니다.</li>
          <li>이 견적서는 레포트 포털 기능 소개용 샘플이며, 항목 · 수량 · 금액은 실제 계약과 다른 예시입니다.</li>
        </ul>
      </article>
    </main>
  );
}
