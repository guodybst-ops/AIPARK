import { dashboardOverviewData } from "../dashboardOverviewData";
import { Dashboard } from "../Dashboard";

export const metadata = { title: "任务日志 | 公众号监测" };

export default function TaskLogsPage() {
  return <Dashboard data={dashboardOverviewData} view="taskLogs" />;
}
