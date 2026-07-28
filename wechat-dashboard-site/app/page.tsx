import { dashboardOverviewData } from "./dashboardOverviewData";
import { Dashboard } from "./Dashboard";

export const metadata = {
  title: "公众号数据看板",
  description: "AI 与园区政策公众号文章监测工作台",
};

export default function Home() {
  return <Dashboard data={dashboardOverviewData} />;
}
