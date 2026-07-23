import { dashboardData } from "../dashboardData";
import { Dashboard } from "../Dashboard";

export const metadata = { title: "收集规则 | 公众号监测" };
export default function RulesPage() { return <Dashboard data={dashboardData} view="rules" />; }
