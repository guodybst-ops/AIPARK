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
  sources: {
    ai: ["AGI Hunt", "Datawhale", "Draco正在VibeCoding", "数字生命卡兹克", "苍何", "量子位", "魔搭ModelScope社区"],
    policy: ["仓前发布", "余杭人社发布", "余杭发布", "余杭商务投促粮食", "余杭工信", "创新余杭", "创新杭州", "天天看余杭", "工信微报", "快知通高新技术企业服务平台", "数字健康产业园与健康谷", "杭企e站", "杭企之家", "杭州发布", "杭州发改发布", "杭州市余杭区科创园区协会", "杭州市科技创新创业协会", "杭州日报", "杭州正策信息科技有限公司", "杭州知识产权运营管理有限公司", "杭州经信", "杭州良渚新城", "浙江余杭经济开发区", "浙江杭州未来科技城", "浙江海外高层次人才创新园", "浙江经信", "良渚生命科技小镇"],
  },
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
