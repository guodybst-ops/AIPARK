import { dashboardOverviewData } from "../dashboardOverviewData";
import { Dashboard } from "../Dashboard";

export const metadata = { title: "政策文章 | 公众号监测" };
export default function PolicyArticlesPage() { return <Dashboard data={dashboardOverviewData} view="policyArticles" />; }
