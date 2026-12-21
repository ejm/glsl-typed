// JSON-RPC 2.0 content mapper server. TypeScript sends: initialize, openProject, transform,
// closeProject. We answer `transform` with a virtual TS module whose types are derived from the
// shader's uniform/attribute declarations. Streams are injected so it can be tested in-process;
// mapper.ts wires it to stdin/stdout.
import type { Readable, Writable } from "node:stream";
import { debuglog } from "node:util";
import { transform } from "./transform.ts";

const debug = debuglog("glsl-typed:rpc");

const PARSE_ERROR = -32700;
const METHOD_NOT_FOUND = -32601;
const INTERNAL_ERROR = -32603;

export interface MapperServerOptions {
  input: Readable;
  output: Writable;
  /** Called once when the input stream ends. */
  onEnd?: () => void;
}

interface Request {
  id?: number | string;
  method: string;
  params?: any;
}

/**
 * Start serving on the given streams. The framing is auto-detected from the first bytes:
 * "lsp" = `Content-Length` headers, "ndjson" = one JSON object per line.
 */
export function createMapperServer({ input, output, onEnd }: MapperServerOptions): void {
  let framing: "lsp" | "ndjson" | null = null;
  let buf: Buffer = Buffer.alloc(0);

  function send(msg: Record<string, unknown>): void {
    const body = JSON.stringify({ jsonrpc: "2.0", ...msg });
    debug("->", body.slice(0, 300));
    if (framing === "lsp") {
      output.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
    } else {
      output.write(body + "\n");
    }
  }

  function handle(req: Request): void {
    debug("<-", JSON.stringify(req).slice(0, 300));
    const { id, method, params } = req;
    try {
      switch (method) {
        case "initialize": {
          // We only ever send ASCII-safe offsets, so utf-16 is always fine; prefer it if offered.
          const supported: string[] = params?.positionEncodings ?? ["utf-16"];
          const positionEncoding = supported.includes("utf-16") ? "utf-16" : supported[0];
          return send({ id, result: { positionEncoding, diagnosticSource: "glsl" } });
        }
        case "openProject":
        case "closeProject":
          return send({ id, result: {} });
        case "transform":
          return send({ id, result: transform(params.content, params.fileName) });
        default:
          if (id !== undefined) {
            send({ id, error: { code: METHOD_NOT_FOUND, message: `Unknown method ${method}` } });
          }
          return;
      }
    } catch (e: unknown) {
      debug("error", e);
      if (id !== undefined) {
        send({ id, error: { code: INTERNAL_ERROR, message: String((e as Error)?.stack ?? e) } });
      }
    }
  }

  /** Parse one message body. A malformed message is reported and skipped, not fatal. */
  function receive(body: string): void {
    let req: Request;
    try {
      req = JSON.parse(body);
    } catch (e: unknown) {
      debug("parse error", e);
      send({ id: null, error: { code: PARSE_ERROR, message: "Parse error" } });
      return;
    }
    handle(req);
  }

  function drain(): void {
    for (;;) {
      if (!framing) {
        const head = buf.subarray(0, 15).toString();
        if (!head.length) {
          return;
        }
        framing = /^content-length/i.test(head) ? "lsp" : "ndjson";
        debug("framing:", framing);
      }
      if (framing === "lsp") {
        const sep = buf.indexOf("\r\n\r\n");
        if (sep < 0) {
          return;
        }
        const m = /content-length:\s*(\d+)/i.exec(buf.subarray(0, sep).toString());
        const len = Number(m?.[1] ?? 0);
        const start = sep + 4;
        if (buf.length < start + len) {
          return;
        }
        const body = buf.subarray(start, start + len).toString("utf8");
        buf = buf.subarray(start + len);
        receive(body);
      } else {
        const nl = buf.indexOf("\n");
        if (nl < 0) {
          return;
        }
        const line = buf.subarray(0, nl).toString("utf8").trim();
        buf = buf.subarray(nl + 1);
        if (line) {
          receive(line);
        }
      }
    }
  }

  input.on("data", (chunk: Buffer) => {
    buf = Buffer.concat([buf, chunk]);
    drain();
  });
  input.on("end", () => onEnd?.());
}
