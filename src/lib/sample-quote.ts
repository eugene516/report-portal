// 샘플 사이트 견적서 (예시 금액). 실제 견적서 파일 · 금액은 쓰지 않는다.
// 항목 · 수량은 그달 샘플 광고주의 계약 항목(리포트에 보이는 것)에 맞춘다.
import "server-only";
import { getClientSummary } from "./report";
import { getContentForRequest } from "./content";
import { sampleCtx } from "./sample";

export type QuoteLine = { no: number; name: string; detail: string; qty: number | null; unit: string; price: number | null; amount: number | null };

const PRICE: Record<string, { name: string; detail: string; unit: string; price: number; qty?: number }> = {
  blog: { name: "브랜드 블로그", detail: "키워드 기획 · 원고 작성 · 발행 · 순위 확인", unit: "건", price: 80000 },
  column: { name: "홈페이지 SEO 칼럼", detail: "SEO · AEO 칼럼 작성 및 홈페이지 업로드", unit: "건", price: 120000 },
  place: { name: "네이버 플레이스 관리", detail: "고정 키워드 순위 매일 확인 · 캡쳐 보고", unit: "월", price: 300000, qty: 1 },
  cafe: { name: "카페 바이럴", detail: "지역 맘카페 · 커뮤니티 게시 및 관리", unit: "건", price: 60000 },
  daangn: { name: "당근마켓 바이럴", detail: "동네생활 게시 및 관리", unit: "건", price: 60000 },
  cardnews: { name: "SNS 카드뉴스", detail: "인스타그램 · 카카오 채널 · 당근 소식 동시 배포", unit: "회차", price: 150000 },
  review: { name: "리뷰 관리", detail: "영수증 · 방문자 리뷰 관리", unit: "건", price: 10000 },
  aeo: { name: "AEO 노출 관리", detail: "AI 브리핑 · 통합검색 노출 확인", unit: "월", price: 200000, qty: 1 },
};
const AD = { naver: "네이버 검색광고 (파워링크 · 플레이스 광고)", daangn: "당근마켓 광고", kakao: "카카오 모먼트" } as const;

export async function buildSampleQuote(period: string) {
  const ctx = sampleCtx();
  const [client, content] = await Promise.all([getClientSummary(ctx), getContentForRequest(ctx, period)]);
  if (!client || !content || content.period !== period) return null;
  const lines: QuoteLine[] = [];
  for (const [svc, v] of Object.entries(content.services)) {
    const p = PRICE[svc];
    if (!p) continue;
    const qty = p.qty ?? v.target ?? 1;
    lines.push({ no: lines.length + 1, name: p.name, detail: p.detail, qty, unit: p.unit, price: p.price, amount: qty * p.price });
  }
  const ads = (Object.keys(AD) as (keyof typeof AD)[]).filter((ch) => client.channels[ch]?.contracted);
  if (ads.length) lines.push({ no: lines.length + 1, name: "광고 운영 대행", detail: `${ads.map((a) => AD[a]).join(" · ")} 세팅 · 입찰 관리 · 성과 리포트`, qty: 1, unit: "월", price: 300000, amount: 300000 });
  for (const a of ads) lines.push({ no: lines.length + 1, name: `${AD[a]} 광고비`, detail: "매체 충전 금액 (실비, 견적 합계에서 제외)", qty: null, unit: "", price: null, amount: null });
  const supply = lines.reduce((s, l) => s + (l.amount ?? 0), 0);
  const vat = Math.round(supply * 0.1);
  return { client, period, lines, supply, vat, total: supply + vat };
}
