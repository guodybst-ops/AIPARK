import { addSource, listSources, monitorAuthorized, removeSource, type Track } from "../../../db/monitor-store";

function errorResponse(error: unknown, fallback = "请求失败") {
  const message = error instanceof Error ? error.message : fallback;
  const status = message.includes("UNIQUE") ? 409 : 500;
  return Response.json({ error: status === 409 ? "该公众号已在当前名单中" : message }, { status });
}

export async function GET() {
  try { return Response.json({ sources: await listSources() }); }
  catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const payload = await request.json() as { track?: Track; name?: string; articleUrl?: string };
    const name = payload.name?.trim().slice(0, 80) ?? "";
    const articleUrl = payload.articleUrl?.trim() ?? "";
    if (!name || !["AI", "政策"].includes(payload.track ?? "")) {
      return Response.json({ error: "公众号名称和分类不能为空" }, { status: 400 });
    }
    if (!/^https:\/\/mp\.weixin\.qq\.com\/s\//.test(articleUrl)) {
      return Response.json({ error: "请粘贴该公众号任意一篇微信文章的分享链接" }, { status: 400 });
    }
    return Response.json({ source: await addSource(payload.track!, name, articleUrl) }, { status: 201 });
  } catch (error) { return errorResponse(error); }
}

export async function DELETE(request: Request) {
  try {
    const id = new URL(request.url).searchParams.get("id") ?? "";
    if (!id) return Response.json({ error: "缺少来源 ID" }, { status: 400 });
    await removeSource(id);
    return new Response(null, { status: 204 });
  } catch (error) { return errorResponse(error); }
}

export async function PUT(request: Request) {
  if (!(await monitorAuthorized(request))) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try { return Response.json({ sources: await listSources() }); }
  catch (error) { return errorResponse(error); }
}
