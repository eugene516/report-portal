// 샘플 사이트 레포트 상세보기 엑셀 내려받기: ?period=YYYY-MM (병원 이름은 가린 상태로 만든다)
import { buildReportXlsx, xlsxResponse } from "@/lib/report-xlsx";
import { sampleCtx } from "@/lib/sample";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const ctx = sampleCtx();
  const file = await buildReportXlsx(ctx, new URL(req.url).searchParams.get("period") ?? undefined);
  return file ? xlsxResponse(file) : new Response(null, { status: 404 });
}
