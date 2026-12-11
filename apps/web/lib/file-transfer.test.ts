import assert from "node:assert/strict";
import test from "node:test";
import { transferFetch } from "./file-transfer";

test("an interactive transfer can start while a preview is running and another is waiting", async (t) => {
  const started: string[] = [];
  let finishFirst!: () => void;
  const firstCanFinish = new Promise<void>(resolve => { finishFirst = resolve; });
  t.mock.method(globalThis, "fetch", async (input: string) => {
    started.push(input);
    if (input === "/preview/first") await firstCanFinish;
    return new Response(null);
  });
  const signal = new AbortController().signal;
  const first = transferFetch("/preview/first", { signal, backgroundPreview: true });
  const second = transferFetch("/preview/second", { signal, backgroundPreview: true });
  const download = transferFetch("/download", { signal });
  try {
    await download;
    assert.deepEqual(started, ["/preview/first", "/download"]);
  } finally {
    finishFirst();
    await Promise.all([first, second]);
  }
  assert.deepEqual(started, ["/preview/first", "/download", "/preview/second"]);
});
