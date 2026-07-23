import { dashboardData } from "../../dashboardData";
import { Dashboard } from "../../Dashboard";

export const metadata = { title: "任务日志详情 | 公众号监测" };

export default async function TaskLogDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Dashboard data={dashboardData} view="taskLogs" taskRunId={decodeURIComponent(id)} />;
}
