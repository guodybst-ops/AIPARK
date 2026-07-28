import type { DashboardData } from "./Dashboard";

// Keep the Worker-rendered home page small; the client loads live articles after hydration.
export const dashboardOverviewData: DashboardData = {
  status: {
    checkedAt: "2026-07-21 16:57:49",
    status: "运行正常",
    aiNew: 4,
    policyNew: 4,
    filtered: 13,
    failed: 0,
  },
  totals: { ai: 132, policy: 273, sources: 34 },
  sources: { ai: [], policy: [] },
  latest: { ai: [], policy: [] },
  taskLogs: [],
  taskRuns: [],
  rules: {
    strategy: "先全量收集，后续逐步优化筛选条件",
    fields: ["标题", "发布时间", "来源", "主标签", "副标签", "AI摘要", "正文"],
    primaryTags: { ai: ["AI 趋势", "大模型", "智能体"], policy: ["政策", "公示公告", "申报通知"] },
    secondaryTags: ["申报", "补贴", "认定", "余杭", "良渚新城", "人工智能", "企业服务"],
  },
};
