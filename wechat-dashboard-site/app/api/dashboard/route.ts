import { getSnapshot, listSources, monitorAuthorized, saveSnapshot, withSources } from "../../../db/monitor-store";

export async function GET() {
  try {
    const [snapshot, sources] = await Promise.all([getSnapshot(), listSources()]);
    return Response.json({ data: withSources(snapshot, sources) });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "读取实时数据失败" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (!(await monitorAuthorized(request))) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const payload = await request.json() as { data?: unknown };
    if (!payload.data) return Response.json({ error: "缺少监测快照" }, { status: 400 });
    await saveSnapshot(payload.data);
    return Response.json({ ok: true });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "保存实时数据失败" }, { status: 500 });
  }
}
