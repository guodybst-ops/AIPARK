import { dashboardData } from "../dashboardData";
import { Dashboard } from "../Dashboard";

export const metadata = { title: "洋帆中心历史文章 | 公众号监测" };

export default function YangfanArticlesPage() {
  return <Dashboard data={dashboardData} view="yangfanArticles" />;
}
