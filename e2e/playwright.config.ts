import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:3100";

export default defineConfig({
  workers: 1,
  expect: { timeout: 10_000 },
  use: {
    baseURL,
    launchOptions: {
      args: [
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
      ],
    },
  },
  webServer: [
    {
      cwd: "../server",
      command:
        "uv run --frozen python -m uvicorn --app-dir ../e2e mock_server:app --host 127.0.0.1 --port 8100",
      url: "http://127.0.0.1:8100/openapi.json",
      env: {
        FRONTEND_ORIGIN: baseURL,
        OPENAI_API_KEY: "test-only",
        OPENAI_BASE_URL: "http://127.0.0.1:8100/v1",
        OPENAI_AGENTS_DISABLE_TRACING: "1",
      },
    },
    {
      cwd: "../frontend",
      command: "npm run dev:next -- --hostname 127.0.0.1 --port 3100",
      url: baseURL,
      env: {
        NEXT_PUBLIC_WEBSOCKET_ENDPOINT: "ws://127.0.0.1:8100/ws",
        NEXT_TELEMETRY_DISABLED: "1",
      },
      timeout: 120_000,
    },
  ],
});
