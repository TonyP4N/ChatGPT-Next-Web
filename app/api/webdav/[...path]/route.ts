import { NextRequest, NextResponse } from "next/server";
import { STORAGE_KEY, internalAllowedWebDavEndpoints } from "../../../constant";
import { getServerSideConfig } from "@/app/config/server";

const config = getServerSideConfig();

const mergedAllowedWebDavEndpoints = [
  ...internalAllowedWebDavEndpoints,
  ...config.allowedWebDavEndpoints,
].filter((domain) => Boolean(domain.trim()));

const normalizeUrl = (url: string) => {
  try {
    return new URL(url);
  } catch (err) {
    return null;
  }
};

async function handle(
  req: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  if (req.method === "OPTIONS") {
    return NextResponse.json({ body: "OK" }, { status: 200 });
  }
  const params = await context.params;
  const folder = STORAGE_KEY;
  const fileName = `${folder}/backup.json`;

  const requestUrl = new URL(req.url);
  let endpoint = requestUrl.searchParams.get("endpoint");
  let proxy_method = requestUrl.searchParams.get("proxy_method") || req.method;

  // Validate the endpoint to prevent potential SSRF attacks
  if (
    !endpoint ||
    !mergedAllowedWebDavEndpoints.some((allowedEndpoint) => {
      const normalizedAllowedEndpoint = normalizeUrl(allowedEndpoint);
      const normalizedEndpoint = normalizeUrl(endpoint as string);

      return (
        normalizedEndpoint &&
        normalizedEndpoint.protocol === "https:" &&
        !normalizedEndpoint.username &&
        !normalizedEndpoint.password &&
        !normalizedEndpoint.search &&
        !normalizedEndpoint.hash &&
        normalizedEndpoint.origin === normalizedAllowedEndpoint?.origin &&
        (normalizedEndpoint.pathname === normalizedAllowedEndpoint.pathname ||
          normalizedEndpoint.pathname.startsWith(
            normalizedAllowedEndpoint.pathname.replace(/\/?$/, "/"),
          ))
      );
    })
  ) {
    return NextResponse.json(
      {
        error: true,
        msg: "Invalid endpoint",
      },
      {
        status: 400,
      },
    );
  }

  if (!endpoint?.endsWith("/")) {
    endpoint += "/";
  }

  const endpointPath = params.path.join("/");
  const targetPath = `${endpoint}${endpointPath}`;

  const allowed =
    (proxy_method === "MKCOL" && endpointPath === folder) ||
    ((proxy_method === "GET" || proxy_method === "PUT") &&
      endpointPath === fileName);
  if (!allowed) {
    return NextResponse.json(
      { error: true, msg: "Invalid operation" },
      { status: 403 },
    );
  }
  const targetUrl = targetPath;

  const method = proxy_method || req.method;
  const shouldNotHaveBody = ["get", "head"].includes(
    method?.toLowerCase() ?? "",
  );

  const fetchOptions: RequestInit & { duplex: "half" } = {
    headers: {
      authorization: req.headers.get("authorization") ?? "",
    },
    body: shouldNotHaveBody ? null : req.body,
    redirect: "error",
    cache: "no-store",
    method,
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

export const PUT = handle;
export const GET = handle;
export const OPTIONS = handle;

export const runtime = "edge";
