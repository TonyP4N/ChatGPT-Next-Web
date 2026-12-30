import md5 from "spark-md5";
import { NextRequest, NextResponse } from "next/server";
import { getServerSideConfig } from "@/app/config/server";

async function handle(req: NextRequest) {
  const serverConfig = getServerSideConfig();
  if (
    !serverConfig.cloudflareAccountId ||
    !serverConfig.cloudflareKVNamespaceId ||
    !serverConfig.cloudflareKVApiKey
  ) {
    return NextResponse.json(
      { error: true, msg: "Artifacts unavailable" },
      { status: 503 },
    );
  }
  const storeUrl = () =>
    `https://api.cloudflare.com/client/v4/accounts/${serverConfig.cloudflareAccountId}/storage/kv/namespaces/${serverConfig.cloudflareKVNamespaceId}`;
  const storeHeaders = () => ({
    Authorization: `Bearer ${serverConfig.cloudflareKVApiKey}`,
  });
  if (req.method === "POST") {
    const clonedBody = await req.text();
    const hashedCode = md5.hash(clonedBody).trim();
    const body: {
      key: string;
      value: string;
      expiration_ttl?: number;
    } = {
      key: hashedCode,
      value: clonedBody,
    };
    const ttl = Number(serverConfig.cloudflareKVTTL);
    if (Number.isInteger(ttl) && ttl > 60) body.expiration_ttl = ttl;
    const res = await fetch(`${storeUrl()}/bulk`, {
      headers: {
        ...storeHeaders(),
        "Content-Type": "application/json",
      },
      method: "PUT",
      redirect: "error",
      cache: "no-store",
      body: JSON.stringify([body]),
    });
    const result = await res.json();
    if (result?.success) {
      return NextResponse.json(
        { code: 0, id: hashedCode, result },
        { status: res.status },
      );
    }
    return NextResponse.json(
      { error: true, msg: "Save data error" },
      { status: 400 },
    );
  }
  if (req.method === "GET") {
    const id = req?.nextUrl?.searchParams?.get("id");
    if (!id || !/^[0-9a-f]{32}$/i.test(id)) {
      return NextResponse.json(
        { error: true, msg: "Invalid id" },
        { status: 400 },
      );
    }
    const res = await fetch(`${storeUrl()}/values/${id}`, {
      headers: storeHeaders(),
      method: "GET",
      redirect: "error",
      cache: "no-store",
    });
    return new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers: res.headers,
    });
  }
  return NextResponse.json(
    { error: true, msg: "Invalid request" },
    { status: 400 },
  );
}

export const POST = handle;
export const GET = handle;

export const runtime = "edge";
