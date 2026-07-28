import { dashboardOverviewData } from "../../dashboardOverviewData";
import { Dashboard } from "../../Dashboard";

export const metadata = { title: "洋帆中心文章详情 | 公众号监测" };

export default async function YangfanArticleDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Dashboard data={dashboardOverviewData} view="yangfanArticles" yangfanArticleId={decodeURIComponent(id)} />;
}
