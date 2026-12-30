import { ApiPath } from "@/app/constant";
import { NextRequest } from "next/server";
import { handle as openaiHandler } from "../../openai";
import { handle as azureHandler } from "../../azure";
import { handle as googleHandler } from "../../google";
import { handle as anthropicHandler } from "../../anthropic";
import { handle as baiduHandler } from "../../baidu";
import { handle as bytedanceHandler } from "../../bytedance";
import { handle as alibabaHandler } from "../../alibaba";
import { handle as moonshotHandler } from "../../moonshot";
import { handle as stabilityHandler } from "../../stability";
import { handle as iflytekHandler } from "../../iflytek";
import { handle as deepseekHandler } from "../../deepseek";
import { handle as siliconflowHandler } from "../../siliconflow";
import { handle as xaiHandler } from "../../xai";
import { handle as chatglmHandler } from "../../glm";
import { handle as ai302Handler } from "../../302ai";

async function handle(
  req: NextRequest,
  context: { params: Promise<{ provider: string; path: string[] }> },
) {
  const params = await context.params;
  const apiPath = `/api/${params.provider}`;

  if (
    req.headers.has("x-base-url") ||
    !req.nextUrl.pathname.startsWith(apiPath + "/")
  ) {
    return Response.json(
      { error: true, msg: "Unsupported route" },
      { status: 404 },
    );
  }

  switch (apiPath) {
    case ApiPath.Azure:
      return azureHandler(req, { params });
    case ApiPath.Google:
      return googleHandler(req);
    case ApiPath.Anthropic:
      return anthropicHandler(req, { params });
    case ApiPath.Baidu:
      return baiduHandler(req);
    case ApiPath.ByteDance:
      return bytedanceHandler(req);
    case ApiPath.Alibaba:
      return alibabaHandler(req);
    // case ApiPath.Tencent: using "/api/tencent"
    case ApiPath.Moonshot:
      return moonshotHandler(req);
    case ApiPath.Stability:
      return stabilityHandler(req);
    case ApiPath.Iflytek:
      return iflytekHandler(req);
    case ApiPath.DeepSeek:
      return deepseekHandler(req);
    case ApiPath.XAI:
      return xaiHandler(req);
    case ApiPath.ChatGLM:
      return chatglmHandler(req);
    case ApiPath.SiliconFlow:
      return siliconflowHandler(req);
    case ApiPath.OpenAI:
      return openaiHandler(req, { params });
    case ApiPath["302.AI"]:
      return ai302Handler(req);
    default:
      // Never relay an unknown provider, even if a server key is configured.
      return Response.json(
        { error: true, msg: "Unknown provider" },
        {
          status: 404,
          headers: { "Cache-Control": "private, no-store" },
        },
      );
  }
}

export const GET = handle;
export const POST = handle;

export const runtime = "edge";
export const preferredRegion = [
  "arn1",
  "bom1",
  "cdg1",
  "cle1",
  "cpt1",
  "dub1",
  "fra1",
  "gru1",
  "hnd1",
  "iad1",
  "icn1",
  "kix1",
  "lhr1",
  "pdx1",
  "sfo1",
  "sin1",
  "syd1",
];
