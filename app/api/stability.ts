import { NextRequest, NextResponse } from "next/server";
import { getServerSideConfig } from "@/app/config/server";
import { ModelProvider, STABILITY_BASE_URL } from "@/app/constant";
import { resolveCredential } from "@/app/api/auth";
import { fetchProvider } from "@/app/api/common";

export async function handle(req: NextRequest) {
  if (req.method === "OPTIONS") {
    return NextResponse.json({ body: "OK" }, { status: 200 });
  }

  const serverConfig = getServerSideConfig();

  let baseUrl = serverConfig.stabilityUrl || STABILITY_BASE_URL;

  if (!baseUrl.startsWith("http")) {
    baseUrl = `https://${baseUrl}`;
  }

  if (baseUrl.endsWith("/")) {
    baseUrl = baseUrl.slice(0, -1);
  }

  let path = `${req.nextUrl.pathname}`.replaceAll("/api/stability/", "");

  const authResult = resolveCredential(req, ModelProvider.Stability);

  if (authResult.error) {
    return NextResponse.json(authResult, {
      status: authResult.status,
    });
  }

  const key = authResult.token;
  const fetchUrl = `${baseUrl}/${path}`;
  const fetchOptions: RequestInit & { duplex: "half" } = {
    headers: {
      "Content-Type": req.headers.get("Content-Type") || "multipart/form-data",
      Accept: req.headers.get("Accept") || "application/json",
      Authorization: `Bearer ${key}`,
    },
    method: req.method,
    body: req.body,
    duplex: "half",
  };

  return fetchProvider(fetchUrl, fetchOptions);
}
