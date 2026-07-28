import { dashboardOverviewData } from "../dashboardOverviewData";
import { Dashboard } from "../Dashboard";

export const metadata = { title: "AI 文章 | 公众号监测" };
export default function AiArticlesPage() { return <Dashboard data={dashboardOverviewData} view="aiArticles" />; }
