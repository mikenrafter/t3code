import {
  THREAD_PANEL_MAX_BODY_BYTES,
  ThreadId,
  ThreadPanelError,
  ThreadPanelJson,
  type ThreadPanelErrorCode,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as ByteSize from "effect/ByteSize";
import * as HttpIncomingMessage from "effect/http/HttpIncomingMessage";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as NetAddress from "effect/net/NetAddress";
import * as Result from "effect/Result";
import { THREAD_PANEL_ROUTE, ThreadPanels } from "./ThreadPanels.ts";

const NO_STORE = { "cache-control": "no-store" };
const HTML_HEADERS = {
  ...NO_STORE,
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "content-security-policy":
    "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'",
};
const BAD_STATUS: Record<ThreadPanelErrorCode, number> = {
  "panel.unauthorized": 401,
  "panel.forbidden-thread": 403,
  "panel.key-invalid": 400,
  "panel.too-large": 413,
  "panel.invalid": 422,
  "panel.html-path": 422,
  "panel.limit": 409,
  "panel.thread-not-found": 404,
  "panel.rate": 429,
  "panel.view-not-found": 404,
  "panel.internal": 500,
};
const errorResponse = ({ code }: ThreadPanelError) =>
  HttpServerResponse.json({ code }, { status: BAD_STATUS[code], headers: NO_STORE });

const decodeBody = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Unknown));
const encodePanel = Schema.encodeEffect(ThreadPanelJson);
const readBody = Effect.fn("ThreadPanelHttp.readBody")(function* (
  request: HttpServerRequest.HttpServerRequest,
) {
  const tooLarge = new ThreadPanelError({ code: "panel.too-large" });
  const invalid = new ThreadPanelError({ code: "panel.invalid" });
  if (Number(request.headers["content-length"]) > THREAD_PANEL_MAX_BODY_BYTES)
    return yield* tooLarge;
  const body = yield* request.arrayBuffer.pipe(
    Effect.provideService(
      HttpIncomingMessage.MaxBodySize,
      ByteSize.bytes(THREAD_PANEL_MAX_BODY_BYTES),
    ),
    Effect.mapError((error) =>
      error.reason._tag === "RequestParseError" && error.reason.reason === "BodyTooLarge"
        ? tooLarge
        : invalid,
    ),
  );
  if (body.byteLength > THREAD_PANEL_MAX_BODY_BYTES) return yield* tooLarge;
  const text = yield* Effect.try({
    try: () => new TextDecoder("utf-8", { fatal: true }).decode(body),
    catch: () => invalid,
  });
  return yield* decodeBody(text).pipe(Effect.mapError(() => invalid));
});

const routeTarget = Effect.map(HttpRouter.params, (params) => ({
  threadId: ThreadId.make(params.threadId ?? ""),
  key: params.key ?? "",
}));

const isLoopback = (address: string) => {
  const parsed = NetAddress.ipFromString(address);
  return Result.isSuccess(parsed) && NetAddress.isLoopback(NetAddress.toCanonical(parsed.success));
};

const write = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const peer = Option.getOrUndefined(request.peerAddress);
  const remote = Option.getOrUndefined(request.remoteAddress);
  const forwarded = request.headers["x-forwarded-for"]?.split(",").at(-1)?.trim();
  if (
    !peer ||
    !isLoopback(peer) ||
    (remote !== undefined && !isLoopback(remote)) ||
    (forwarded !== undefined && !isLoopback(forwarded))
  ) {
    return yield* new ThreadPanelError({ code: "panel.unauthorized" });
  }
  const panels = yield* ThreadPanels;
  const panel = yield* panels.write({
    ...(yield* routeTarget),
    authorization: request.headers.authorization,
    ...(request.method === "PUT" ? { readBody: readBody(request) } : {}),
  });
  if (panel === undefined) return HttpServerResponse.empty({ status: 204, headers: NO_STORE });
  const encoded = yield* encodePanel(panel).pipe(
    Effect.mapError(() => new ThreadPanelError({ code: "panel.internal" })),
  );
  return HttpServerResponse.jsonUnsafe(encoded, { headers: NO_STORE });
}).pipe(Effect.catchTags({ ThreadPanelError: errorResponse }));

const view = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const params = new URL(request.url, "http://localhost").searchParams;
  const panels = yield* ThreadPanels;
  const bytes = yield* panels.readView({
    ...(yield* routeTarget),
    signature: params.get("panelViewToken"),
    expiresAt: Number(params.get("expires")),
  });
  return HttpServerResponse.uint8Array(bytes, {
    contentType: "text/html; charset=utf-8",
    headers: HTML_HEADERS,
  });
}).pipe(Effect.catchTags({ ThreadPanelError: errorResponse }));

export const layer = HttpRouter.use(
  Effect.fnUntraced(function* (router) {
    const panels = yield* ThreadPanels;
    yield* router.add(
      "PUT",
      THREAD_PANEL_ROUTE,
      write.pipe(Effect.provideService(ThreadPanels, panels)),
    );
    yield* router.add(
      "DELETE",
      THREAD_PANEL_ROUTE,
      write.pipe(Effect.provideService(ThreadPanels, panels)),
    );
    yield* router.add(
      "GET",
      `${THREAD_PANEL_ROUTE}/view`,
      view.pipe(Effect.provideService(ThreadPanels, panels)),
    );
  }),
);
