import { dashboardData } from "../../dashboardData";
import { Dashboard } from "../../Dashboard";

export const metadata = { title: "洋帆中心文章详情 | 公众号监测" };

export default async function YangfanArticleDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Dashboard data={dashboardData} view="yangfanArticles" yangfanArticleId={decodeURIComponent(id)} />;
}
