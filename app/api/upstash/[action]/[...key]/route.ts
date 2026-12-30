import { NextRequest, NextResponse } from "next/server";

async function handle(
  req: NextRequest,
  context: { params: Promise<{ action: string; key: string[] }> },
) {
  const requestUrl = new URL(req.url);
  const endpoint = requestUrl.searchParams.get("endpoint");

  if (req.method === "OPTIONS") {
    return NextResponse.json({ body: "OK" }, { status: 200 });
  }
  const params = await context.params;
  // only allow to request to *.upstash.io
  let url: URL;
  try {
    url = new URL(endpoint ?? "");
  } catch {
    return NextResponse.json(
      { error: true, msg: "Invalid endpoint" },
      { status: 400 },
    );
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    !url.hostname.endsWith(".upstash.io")
  ) {
    return NextResponse.json(
      {
        error: true,
        msg: "Invalid endpoint",
      },
      {
        status: 403,
      },
    );
  }

  // only allow upstash get and set method
  if (params.action !== "get" && params.action !== "set") {
    return NextResponse.json(
      {
        error: true,
        msg: "Invalid action",
      },
      {
        status: 403,
      },
    );
  }

  if (params.key.some((key) => !key || key === "." || key === "..")) {
    return NextResponse.json(
      { error: true, msg: "Invalid key" },
      { status: 400 },
    );
  }
  const targetUrl = `${url.origin}/${params.action}/${params.key.map(encodeURIComponent).join("/")}`;

  const method = req.method;
  const shouldNotHaveBody = ["get", "head"].includes(
    method?.toLowerCase() ?? "",
  );

  const fetchOptions: RequestInit & { duplex: "half" } = {
    headers: {
      authorization: req.headers.get("authorization") ?? "",
    },
    body: shouldNotHaveBody ? null : req.body,
    method,
    redirect: "error",
    cache: "no-store",
    duplex: "half",
  };

  try {
    return await fetch(targetUrl, fetchOptions);
  } catch {
    return NextResponse.json(
      { error: true, msg: "Sync unavailable" },
      { status: 502 },
    );
  }
}

export const POST = handle;
export const GET = handle;
export const OPTIONS = handle;

export const runtime = "edge";
