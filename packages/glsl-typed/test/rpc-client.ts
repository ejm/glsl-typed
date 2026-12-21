// A tiny JSON-RPC client for the content mapper, speaking either framing over any pair of
// streams (in-process PassThroughs, or a child process's stdin/stdout).
import type { Readable, Writable } from "node:stream";

export type Framing = "ndjson" | "lsp";
export type Message = {
  id: number | null;
  result?: any;
  error?: { code: number; message: string };
};

/** Frame one JSON body the way `framing` expects, as bytes. */
export function frame(framing: Framing, body: string): Buffer {
  const payload = Buffer.from(body, "utf8");
  return framing === "lsp"
    ? Buffer.concat([Buffer.from(`Content-Length: ${payload.length}\r\n\r\n`), payload])
    : Buffer.concat([payload, Buffer.from("\n")]);
}

export function rpcClient(framing: Framing, toServer: Writable, fromServer: Readable) {
  let buf: Buffer = Buffer.alloc(0);
  const inbox: Message[] = [];
  const waiting: ((m: Message) => void)[] = [];

  const deliver = (m: Message) => {
    const waiter = waiting.shift();
    if (waiter) {
      waiter(m);
    } else {
      inbox.push(m);
    }
  };

  fromServer.on("data", (chunk: Buffer) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (framing === "ndjson") {
        const nl = buf.indexOf("\n");
        if (nl < 0) {
          return;
        }
        const line = buf.subarray(0, nl).toString("utf8").trim();
        buf = buf.subarray(nl + 1);
        if (line) {
          deliver(JSON.parse(line));
        }
      } else {
        const sep = buf.indexOf("\r\n\r\n");
        if (sep < 0) {
          return;
        }
        const length = Number(/content-length: (\d+)/i.exec(buf.subarray(0, sep).toString())![1]);
        const start = sep + 4;
        if (buf.length < start + length) {
          return;
        }
        const body = buf.subarray(start, start + length).toString("utf8");
        buf = buf.subarray(start + length);
        deliver(JSON.parse(body));
      }
    }
  });

  let nextId = 1;
  return {
    /** The next message from the server, in order. */
    next: () =>
      new Promise<Message>((resolve) => {
        const m = inbox.shift();
        if (m) {
          resolve(m);
        } else {
          waiting.push(resolve);
        }
      }),
    /** Write raw bytes, bypassing framing (for malformed or split messages). */
    writeRaw: (data: Buffer | string) => toServer.write(data),
    /** Send a request and resolve with the next message from the server. */
    call(method: string, params?: unknown): Promise<Message> {
      const id = nextId++;
      toServer.write(frame(framing, JSON.stringify({ jsonrpc: "2.0", id, method, params })));
      return this.next();
    },
    /** Send a message with no `id`: the server must not answer it. */
    notify(method: string, params?: unknown): void {
      toServer.write(frame(framing, JSON.stringify({ jsonrpc: "2.0", method, params })));
    },
  };
}
