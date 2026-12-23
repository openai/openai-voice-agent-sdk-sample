import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { expect, test } from "@playwright/test";
import { build } from "esbuild-wasm";
import {
  arrayBufferToBase64,
  base64ToArrayBuffer,
} from "../frontend/src/lib/utils.js";

test("PCM16 encoding only includes the selected samples", () => {
  const samples = new Int16Array([111, -32768, 0, 32767, 222]);
  const view = samples.subarray(1, 4);
  const roundTrip = base64ToArrayBuffer(arrayBufferToBase64(view));
  expect(new Int16Array(roundTrip)).toEqual(view);
  expect(arrayBufferToBase64(samples.subarray(2, 2))).toBe("");
});

test("PCM16 from a different realm keeps both bytes per sample", () => {
  const samples = runInNewContext("new Int16Array([256, 257])");
  const encoded = arrayBufferToBase64(samples);
  expect([...new Uint8Array(base64ToArrayBuffer(encoded))]).toEqual([
    0, 1, 1, 1,
  ]);
});

test("floating point audio from a different realm is converted to PCM16", () => {
  const samples = runInNewContext("new Float32Array([-1, 0, 1])");
  const bytes = base64ToArrayBuffer(arrayBufferToBase64(samples));
  expect([...new Int16Array(bytes)]).toEqual([-32768, 0, 32767]);
});

test("the WebSocket hook sends only the selected PCM16 frames", async ({
  page,
}) => {
  const messages: string[] = [];
  await page.routeWebSocket("ws://127.0.0.1:8100/ws", (socket) => {
    socket.onMessage((message) => messages.push(String(message)));
  });

  // Mount the hook without the recorder, which normally supplies a whole buffer.
  const bundle = await build({
    bundle: true,
    write: false,
    define: { "process.env.NODE_ENV": '"production"' },
    stdin: {
      resolveDir: fileURLToPath(new URL("../frontend/", import.meta.url)),
      contents: `
        import { createElement, useEffect } from "react";
        import { createRoot } from "react-dom/client";
        import { useWebsocket } from "./src/hooks/useWebsocket";

        function Probe() {
          const { isReady, sendAudioMessage } = useWebsocket({ url: "ws://127.0.0.1:8100/ws" });
          useEffect(() => {
            if (!isReady) return;
            const view = new Int16Array([111, -32768, 0, 32767, 222]).subarray(1, 4);
            sendAudioMessage(view);
          }, [isReady]);
          return null;
        }
        createRoot(document.createElement("div")).render(createElement(Probe));
      `,
    },
  });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await expect.poll(() => messages.length).toBe(3);
  const frames = messages.map((message) => JSON.parse(message));
  expect(frames.map(({ type }) => type)).toEqual([
    "history.update",
    "input_audio_buffer.append",
    "input_audio_buffer.commit",
  ]);
  expect([...new Int16Array(base64ToArrayBuffer(frames[1].delta))]).toEqual([
    -32768, 0, 32767,
  ]);
});
