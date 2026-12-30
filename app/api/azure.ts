import { NextRequest, NextResponse } from "next/server";
import { requestOpenai } from "./common";

export async function handle(
  req: NextRequest,
  { params }: { params: { path: string[] } },
) {
  try {
    return await requestOpenai(req, params.path.join("/"), "azure");
  } catch {
    return NextResponse.json(
      { error: true, msg: "Provider unavailable" },
      { status: 502 },
    );
  }
}
