import { dashboardOverviewData } from "../dashboardOverviewData";
import { Dashboard } from "../Dashboard";

export const metadata = { title: "监测来源 | 公众号监测" };
export default function SourcesPage() { return <Dashboard data={dashboardOverviewData} view="sources" />; }
