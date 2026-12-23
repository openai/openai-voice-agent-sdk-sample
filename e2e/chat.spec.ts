import { expect, type Page, test } from "@playwright/test";

// The microphone tests install these helpers in an isolated browser context.
declare global {
  interface Window {
    tracks: MediaStreamTrack[];
    track?: MediaStreamTrack;
    grant?: () => void;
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
