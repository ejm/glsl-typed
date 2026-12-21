// The JSON-RPC server, driven in-process through streams (no child process, no build needed).
import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { createMapperServer } from "../src/server.ts";
import { frame, rpcClient, type Framing } from "./rpc-client.ts";

function start(framing: Framing) {
  const input = new PassThrough();
  const output = new PassThrough();
  const onEnd = vi.fn<() => void>();
  createMapperServer({ input, output, onEnd });
  return { input, onEnd, client: rpcClient(framing, input, output) };
}

describe.each(["ndjson", "lsp"] as const)("mapper server over %s framing", (framing) => {
  it("initializes, transforms, and closes", async () => {
    const { client } = start(framing);
    const init = await client.call("initialize", { positionEncodings: ["utf-8", "utf-16"] });
    expect(init.result.positionEncoding).toBe("utf-16");
    expect((await client.call("openProject", {})).result).toEqual({});

    const t = await client.call("transform", {
      fileName: "/p/a.frag",
      content: "uniform vec2 uRes;",
    });
    expect(t.result.extension).toBe(".ts");
    expect(t.result.text).toContain("readonly uRes: G.Vec2;");
    expect(t.result.mappings).toHaveLength(1);

    expect((await client.call("closeProject", {})).result).toEqual({});
  });

  it("falls back to the first offered position encoding when utf-16 is not offered", async () => {
    const { client } = start(framing);
    const init = await client.call("initialize", { positionEncodings: ["utf-8"] });
    expect(init.result.positionEncoding).toBe("utf-8");
  });

  it("emits optional properties for uniforms with initializers, with correct mappings", async () => {
    const { client } = start(framing);
    const src = "uniform float uGain = 1.0;\nuniform vec2 uSize;";
    const t = await client.call("transform", { fileName: "/p/a.frag", content: src });
    expect(t.result.text).toContain("readonly uGain?: number;");
    expect(t.result.text).toContain("readonly uSize: G.Vec2;");
    for (const [genAt, genLen, srcAt, srcLen] of t.result.mappings) {
      expect(t.result.text.slice(genAt, genAt + genLen)).toBe(src.slice(srcAt, srcAt + srcLen));
    }
  });

  it("returns a JSON-RPC error for unknown methods", async () => {
    const { client } = start(framing);
    expect((await client.call("nope")).error!.code).toBe(-32601);
  });

  it("does not answer a notification (a message without an id)", async () => {
    const { client } = start(framing);
    client.notify("nope");
    // If the server had replied, that reply would arrive first and the ids would not match.
    const reply = await client.call("openProject");
    expect(reply.id).toBe(1);
  });

  it("reports a transform failure as an internal error and keeps serving", async () => {
    const { client } = start(framing);
    const bad = await client.call("transform", { fileName: "/p/a.frag" }); // no `content`
    expect(bad.error!.code).toBe(-32603);
    expect((await client.call("openProject")).result).toEqual({});
  });

  it("reports malformed JSON as a parse error and keeps serving", async () => {
    const { client } = start(framing);
    client.writeRaw(frame(framing, "{ this is not json"));
    const error = await client.next();
    expect(error.id).toBeNull();
    expect(error.error!.code).toBe(-32700);
    expect((await client.call("openProject")).result).toEqual({});
  });

  it("handles several messages arriving in one chunk", async () => {
    const { client } = start(framing);
    const request = (id: number, method: string) =>
      frame(framing, JSON.stringify({ jsonrpc: "2.0", id, method }));
    client.writeRaw(Buffer.concat([request(10, "openProject"), request(11, "closeProject")]));
    expect((await client.next()).id).toBe(10);
    expect((await client.next()).id).toBe(11);
  });

  it("handles a message split across chunks, even in the middle of a UTF-8 character", async () => {
    const { client } = start(framing);
    const body = JSON.stringify({
      jsonrpc: "2.0",
      id: 5,
      method: "transform",
      params: { fileName: "a.frag", content: "// héllo wörld\nuniform float uA;" },
    });
    const bytes = frame(framing, body);
    const cut = bytes.indexOf(Buffer.from("é")) + 1; // between the two bytes of "é"
    client.writeRaw(bytes.subarray(0, cut));
    client.writeRaw(bytes.subarray(cut));
    const reply = await client.next();
    expect(reply.id).toBe(5);
    expect(reply.result.text).toContain("readonly uA: number;");
  });

  it("frames non-ASCII responses by byte length", async () => {
    const { client } = start(framing);
    // The error message echoes the method name, so the response body contains multi-byte characters.
    const reply = await client.call("nöpe-ünïcödé");
    expect(reply.error!.message).toBe("Unknown method nöpe-ünïcödé");
    expect((await client.call("openProject")).result).toEqual({});
  });
});

it("calls onEnd when the input ends", () => {
  const { input, onEnd } = start("ndjson");
  input.end();
  return vi.waitFor(() => expect(onEnd).toHaveBeenCalledTimes(1));
});
