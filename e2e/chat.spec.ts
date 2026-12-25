import { expect, type Page, test } from "@playwright/test";

// The microphone tests install these helpers in an isolated browser context.
declare global {
  interface Window {
    tracks: MediaStreamTrack[];
    track?: MediaStreamTrack;
    grant?: () => void;
    finishDecode?: () => void;
    WavRecorder: {
      prototype: { read: () => Promise<{ meanValues: Float32Array }> };
    };
  }
}

async function openChat(page: Page) {
  await page.goto("/");
  const input = page.getByPlaceholder("Ask a question");
  const send = page.getByRole("button", { name: "Send message" });
  const start = page.getByRole("button", { name: "Start Recording" });
  const reset = page.getByRole("button", { name: "Start new conversation" });
  await expect(start).toBeEnabled();
  return { input, send, start, reset };
}

test.afterEach(async ({ page }) => {
  expect((await page.pageErrors()).map((err) => err.message)).toEqual([]);
});

test("long drafts keep the chat controls in view", async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 320 });
  const { input, send, reset } = await openChat(page);
  const draft = "line\n".repeat(80);
  await input.fill(draft);
  await input.press("Control+End");
  await expect(send).toBeInViewport({ ratio: 1 });
  await expect(reset).toBeInViewport({ ratio: 1 });
  await expect(input).toHaveValue(draft);
});

test("streaming locks both send paths and preserves the next draft", async ({
  page,
  request,
}) => {
  const { input, send, start } = await openChat(page);
  await input.fill("pause");
  await input.press("Enter");
  await expect(page.getByText("Thinking")).toBeVisible();
  await input.fill("again");
  await expect(send).toBeDisabled();
  await expect(start).toBeDisabled();
  await input.press("Enter");
  await expect(input).toHaveValue("again");
  await request.post("http://127.0.0.1:8100/resume");
  await expect(page.getByText("Reply 1: pause")).toBeVisible();
  await send.click();
  await expect(page.getByText("Reply 2: again")).toBeVisible();
  await input.fill("again");
  await input.press("Enter");
  await expect(page.getByText("Reply 3: again")).toBeVisible();
});

test("reset isolates a new conversation from an in-flight response", async ({
  page,
  request,
}) => {
  const { input, send, reset } = await openChat(page);
  await input.fill("pause");
  await send.click();
  await expect(page.getByText("Thinking")).toBeVisible();
  await input.fill("hello");
  await reset.click();
  await expect(page.getByText("Thinking")).toHaveCount(0);
  await request.post("http://127.0.0.1:8100/resume");
  await expect(input).toHaveValue("hello");
  await send.click();
  await expect(page.getByText("Reply 1: hello")).toBeVisible();
  await expect(page.getByText("Reply 1: pause")).toHaveCount(0);
});

test("recording acquires a mic on demand and releases it on stop and reset", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.tracks = [];
    const devices = navigator.mediaDevices;
    const getUserMedia = devices.getUserMedia.bind(devices);
    devices.getUserMedia = async (options) => {
      const stream = await getUserMedia(options);
      window.tracks.push(...stream.getTracks());
      return stream;
    };
  });
  const trackStates = () =>
    page.evaluate(() => window.tracks.map((track) => track.readyState));

  const { start, reset } = await openChat(page);
  expect(await trackStates()).toEqual([]);
  await start.click();
  const stop = page.getByRole("button", { name: "Stop Recording" });
  await expect(stop).toBeEnabled();
  expect(await trackStates()).toEqual(["live"]);
  // The waveform appears once the browser's fake mic has delivered real PCM.
  await expect(stop.getByText("Audio detected")).toBeAttached();
  await stop.click();
  await expect(page.getByText("Reply 1: spoken input")).toBeVisible();
  expect(await trackStates()).toEqual(["ended"]);
  const stopPlayback = page.getByRole("button", { name: "Stop playback" });
  await stopPlayback.click();
  await expect(stopPlayback).toHaveCount(0);
  await start.click();
  await expect(stop).toBeEnabled();
  await reset.click();
  await expect.poll(trackStates).toEqual(["ended", "ended"]);
  await expect(page.getByText("spoken input")).toHaveCount(0);
});

// Simulate a browser that can only attach the mic at its default rate.
// Keep the real worklet, decoder, WebSocket and server in the loop.
async function openMic(page: Page, rate: number) {
  const chat = await openChat(page);
  await page.evaluate((rate) => {
    window.AudioContext = class extends AudioContext {
      constructor(options?: AudioContextOptions) {
        super({ sampleRate: rate, ...options });
      }

      override createMediaStreamSource(stream: MediaStream) {
        if (this.sampleRate !== rate) {
          throw new DOMException("Mismatched sample rate", "NotSupportedError");
        }
        window.track = stream.getAudioTracks()[0];
        return super.createMediaStreamSource(stream);
      }
    };
  }, rate);
  await chat.start.click();
  const stop = page.getByRole("button", { name: "Stop Recording" });
  await expect(stop).toBeEnabled();
  return { ...chat, stop };
}

for (const end of ["audio.done", "error"]) {
  test(`voice turns block sending the next draft until ${end}`, async ({
    page,
  }) => {
    const finish = Promise.withResolvers<void>();
    const sent: string[] = [];
    const reply = {
      type: "history.updated",
      reason: "response.done",
      inputs: [{ type: "message", role: "assistant", content: "Ready" }],
    };
    await page.routeWebSocket("ws://127.0.0.1:8100/ws", (socket) => {
      socket.onMessage(async (frame) => {
        const message = JSON.parse(frame.toString());
        if (message.type === "input_audio_buffer.commit") {
          socket.send(JSON.stringify(reply));
          await finish.promise;
          const event =
            end === "error"
              ? { type: end, message: "Speech failed", inputs: reply.inputs }
              : { type: end };
          socket.send(JSON.stringify(event));
        } else if (message.type === "history.update") {
          const last = message.inputs.at(-1);
          if (last?.role !== "user") return;
          sent.push(last.content);
          socket.send(JSON.stringify({ ...reply, inputs: message.inputs }));
        }
      });
    });

    const { input, send, start, stop } = await openMic(page, 24_000);
    await expect(stop.getByText("Audio detected")).toBeAttached();
    await stop.click();
    await expect(page.getByText("Ready")).toBeVisible();
    await input.fill("next");
    await expect(send).toBeDisabled();
    await expect(start).toBeDisabled();
    await input.press("Enter");
    await expect(input).toHaveValue("next");
    expect(sent).toEqual([]);

    finish.resolve();
    if (end === "error") {
      await expect(page.getByText("Speech failed")).toBeVisible();
    }
    await expect(start).toBeEnabled();
    await expect(send).toBeEnabled();
    await send.click();
    await expect(input).toHaveValue("");
    await expect(page.getByText("Speech failed")).toHaveCount(0);
    await expect(start).toBeEnabled();
    expect(sent).toEqual(["next"]);
  });
}

for (const rate of [24_000, 44_100, 48_000]) {
  test(`${rate} Hz capture preserves pitch and duration as mono 24 kHz PCM`, async ({
    page,
  }) => {
    const recordings: Buffer[] = [];
    page.on("websocket", (socket) => {
      if (!socket.url().endsWith("/ws")) return;
      socket.on("framesent", ({ payload }) => {
        const message = JSON.parse(payload.toString());
        if (message.type === "input_audio_buffer.append") {
          recordings.push(Buffer.from(message.delta, "base64"));
        }
      });
    });
    const { stop } = await openMic(page, rate);
    await page.evaluate((rate) => {
      // Replace the variable-length mic read with exactly one second.
      // A 16 kHz tone would alias to 8 kHz without filtering.
      window.WavRecorder.prototype.read = async () => ({
        meanValues: Float32Array.from({ length: rate }, (_, i) => {
          const phase = (2 * Math.PI * i) / rate;
          return (
            0.5 * Math.sin(440 * phase) +
            (rate > 32_000 ? 0.4 * Math.sin(16_000 * phase) : 0)
          );
        }),
      });
    }, rate);
    await stop.click();
    await expect(page.getByText("Reply 1: spoken input")).toBeVisible();
    const pcm = Buffer.concat(recordings);
    expect(pcm.length).toBe(24_000 * 2);
    let squaredError = 0;
    for (let i = 0; i < 24_000; i++) {
      const expected = 0.5 * Math.sin((2 * Math.PI * 440 * i) / 24_000);
      squaredError += (pcm.readInt16LE(i * 2) / 32768 - expected) ** 2;
    }
    expect(Math.sqrt(squaredError / 24_000)).toBeLessThan(0.01);
  });
}

test("the three-minute limit counts samples at the capture rate", async ({
  page,
}) => {
  const { stop, start } = await openMic(page, 16_000);
  await page.evaluate(() => {
    window.WavRecorder.prototype.read = async () => ({
      meanValues: new Float32Array(16_000 * 180 + 1),
    });
  });
  await stop.click();
  await expect(page.getByText(/under three minutes/)).toBeVisible();
  await expect(start).toBeEnabled();
  expect(await page.evaluate(() => window.track?.readyState)).toBe("ended");
});

test("a failed conversion releases the mic and allows a retry", async ({
  page,
}) => {
  const { stop, start } = await openMic(page, 48_000);
  await expect(stop.getByText("Audio detected")).toBeAttached();
  await page.evaluate(() => {
    const decode = AudioContext.prototype.decodeAudioData;
    AudioContext.prototype.decodeAudioData = async () => {
      AudioContext.prototype.decodeAudioData = decode;
      throw new DOMException("Decode failed", "EncodingError");
    };
  });
  await stop.click();
  await expect(page.getByText(/Could not read the recording/)).toBeVisible();
  expect(await page.evaluate(() => window.track?.readyState)).toBe("ended");
  await start.click();
  await expect(stop.getByText("Audio detected")).toBeAttached();
  await stop.click();
  await expect(page.getByText("Reply 1: spoken input")).toBeVisible();
});

test("reset during conversion discards the recording and releases the mic", async ({
  page,
}) => {
  const { stop, start, reset, input, send } = await openMic(page, 48_000);
  await expect(stop.getByText("Audio detected")).toBeAttached();
  await page.evaluate(() => {
    const decode = AudioContext.prototype.decodeAudioData;
    AudioContext.prototype.decodeAudioData = async function (data) {
      const audio = await decode.call(this, data);
      await new Promise<void>((resolve) => {
        window.finishDecode = resolve;
      });
      return audio;
    };
  });
  await stop.click();
  await page.waitForFunction(() => typeof window.finishDecode === "function");
  expect(await page.evaluate(() => window.track?.readyState)).toBe("ended");
  await input.fill("hello");
  await expect(send).toBeDisabled();
  await expect(start).toBeDisabled();
  await reset.click();
  await expect(start).toBeEnabled();
  await page.evaluate(() => window.finishDecode?.());
  await send.click();
  await expect(page.getByText("Reply 1: hello")).toBeVisible();
  await expect(page.getByText("spoken input")).toHaveCount(0);
});

test("denying microphone access leaves text chat available", async ({
  page,
}) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("Denied", "NotAllowedError");
    };
  });
  const { start, input, send } = await openChat(page);
  await start.click();
  await expect(page.getByText(/microphone access/)).toBeVisible();
  await input.fill("hello");
  await send.click();
  await expect(page.getByText("Reply 1: hello")).toBeVisible();
});

test("a failed turn rolls back and permits retry on the same socket", async ({
  page,
}) => {
  const history = [{ role: "user", type: "message", content: "kept" }];
  const attempts: string[][] = [];
  let connections = 0;
  await page.routeWebSocket("ws://127.0.0.1:8100/ws", (socket) => {
    let active = false;
    socket.onMessage((frame) => {
      if (!active) connections++;
      active = true;
      const { inputs }: { inputs: typeof history } = JSON.parse(
        frame.toString()
      );
      attempts.push(inputs.map((item) => item.content));
      if (attempts.length === 2) {
        socket.send(
          JSON.stringify({
            type: "error",
            message: "Turn failed",
            inputs: history,
          })
        );
      } else {
        socket.send(
          JSON.stringify({
            type: "history.updated",
            reason: "response.done",
            inputs,
          })
        );
      }
    });
  });

  const { input, send } = await openChat(page);
  await input.fill("kept");
  await send.click();
  await input.fill("rejected");
  await send.click();
  await expect(page.getByText("Turn failed")).toBeVisible();
  await expect(page.getByText("rejected")).toHaveCount(0);
  await expect(page.getByText("kept")).toBeVisible();
  await input.fill("retry");
  await send.click();
  await expect.poll(() => attempts.length).toBe(3);
  await expect(page.getByText("Turn failed")).toHaveCount(0);
  expect(attempts[2]).toEqual(["kept", "retry"]);
  expect(connections).toBe(1);
});

test("rejected and malformed frames let the user recover", async ({ page }) => {
  let reconnect = false;
  await page.routeWebSocket("ws://127.0.0.1:8100/ws", (socket) => {
    if (reconnect) {
      socket.connectToServer();
      return;
    }
    socket.onMessage(() => {
      if (!reconnect) {
        socket.send(
          JSON.stringify({ type: "error", message: "Turn failed", inputs: [] })
        );
        reconnect = true;
      } else {
        socket.send(
          JSON.stringify({ type: "response.audio.delta", delta: "!" })
        );
      }
    });
  });

  const { input, send, reset } = await openChat(page);
  await input.fill("first attempt");
  await send.click();
  await expect(page.getByText("Turn failed")).toBeVisible();
  await expect(page.getByText("first attempt")).toHaveCount(0);
  await input.fill("retry");
  await send.click();
  await expect(page.getByText(/Connection closed/)).toBeVisible();
  await input.fill("draft");
  await input.press("Enter");
  await expect(input).toHaveValue("draft");
  await expect(send).toBeDisabled();
  await reset.click();
  await expect(page.getByText(/Connection closed/)).toHaveCount(0);
  await expect(input).toHaveValue("draft");
  await send.click();
  await expect(input).toHaveValue("");
  await expect(page.getByText("Reply 1: draft")).toBeVisible();
});

test("reset releases a late microphone grant", async ({ page }) => {
  await page.addInitScript(() => {
    const devices = navigator.mediaDevices;
    const getUserMedia = devices.getUserMedia.bind(devices);
    devices.getUserMedia = async (options) => {
      await new Promise<void>((resolve) => {
        window.grant = resolve;
      });
      const stream = await getUserMedia(options);
      window.track = stream.getAudioTracks()[0];
      return stream;
    };
  });
  const { start, reset } = await openChat(page);
  await start.click();
  await page.waitForFunction(() => typeof window.grant === "function");
  await reset.click();
  await page.evaluate(() => window.grant?.());
  await expect
    .poll(() => page.evaluate(() => window.track?.readyState))
    .toBe("ended");
  await expect(start).toBeEnabled();
});
