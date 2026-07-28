import { dashboardOverviewData } from "../../dashboardOverviewData";
import { Dashboard } from "../../Dashboard";

export const metadata = { title: "AI文章详情 | 公众号监测" };

export default async function AiArticleDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Dashboard data={dashboardOverviewData} view="aiArticles" articleId={decodeURIComponent(id)} />;
}
