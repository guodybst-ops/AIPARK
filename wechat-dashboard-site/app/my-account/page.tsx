import { dashboardData } from "../dashboardData";
import { Dashboard } from "../Dashboard";

export const metadata = { title: "我的文章 | 公众号监测" };

export default function MyAccountPage() {
  return <Dashboard data={dashboardData} view="myAccount" />;
}
