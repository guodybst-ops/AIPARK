import { dashboardData } from "../../dashboardData";
import { Dashboard } from "../../Dashboard";

export const metadata = { title: "政策文章详情 | 公众号监测" };

export default async function PolicyArticleDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Dashboard data={dashboardData} view="policyArticles" articleId={decodeURIComponent(id)} />;
}
