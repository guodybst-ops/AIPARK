import { dashboardData } from "../dashboardData";
import { Dashboard } from "../Dashboard";

export const metadata = { title: "监测来源 | 公众号监测" };
export default function SourcesPage() { return <Dashboard data={dashboardData} view="sources" />; }
