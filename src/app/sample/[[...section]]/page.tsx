// 샘플 레포트: 로그인 없이 보는 광고주 화면 예시 (로그인 화면의 '샘플 레포트 보기')
// 서울청명안과 리포트를 그대로 보여 주고, 병원 이름 · 로고만 가린다. 파일 검수는 유형별 4건, 견적서는 샘플 견적서.
import ReportPage from "@/components/ReportPage";
import { sampleCtx } from "@/lib/sample";

export const metadata = { title: "마케팅 레포트 샘플 · 믿는구석", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function SamplePage({
  params, searchParams,
}: { params: Promise<{ section?: string[] }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = sampleCtx();
  const { section = [] } = await params;
  return <ReportPage ctx={ctx} section={section} searchParams={await searchParams} staffTools={false} />;
}
