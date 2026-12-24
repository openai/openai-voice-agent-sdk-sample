# Voice Agents SDK Sample App

[![MIT License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
![FastAPI](https://img.shields.io/badge/Built_with-FastAPI-yellow)
![NextJS](https://img.shields.io/badge/Built_with-NextJS-blue)
![OpenAI API](https://img.shields.io/badge/Powered_by-OpenAI_API-orange)

This repository contains a sample app to highlight how to build [voice agents](https://platform.openai.com/docs/guides/voice-agents) using the [Agents SDK](https://openai.github.io/openai-agents-python) and Python. The backend is written using FastAPI and exposes a websocket endpoint. The front-end is written using Next.js and connects to the websocket server.

Features:

- Multi-turn conversation handling
- Push-to-talk audio mode
- Function calling
- Streaming responses & tool calls

This app is meant to be used as a starting point to build a conversational assistant that you can customize to your needs.

## Models

The sample uses a [chained voice pipeline](https://developers.openai.com/api/docs/guides/voice-agents/#build-a-chained-voice-workflow). Push-to-talk recordings go to `gpt-transcribe`. Typed messages skip transcription.

The triage, stylist and customer support agents share `gpt-6.3-astra` with low reasoning effort and low verbosity. A handoff adds another model call. Check [pricing](https://developers.openai.com/api/docs/pricing/) before running the sample. To try a lower-cost model, edit `AGENT_MODEL` and `AGENT_SETTINGS` in [agent_config.py](server/app/agent_config.py).

For spoken replies, [RealtimeSpeech](server/app/speech.py) sends each text segment to `gpt-realtime-2.1-mini` over the Realtime API. The server needs outbound WebSocket access to `api.openai.com`. The AI-generated speech can differ from the displayed text.

## Requirements

- OpenAI API key
  - If you're new to the OpenAI API, [sign up for an account](https://platform.openai.com/signup).
  - Follow the [Quickstart](https://platform.openai.com/docs/quickstart) to retrieve your API key.
- Node.js 26 with npm (see `.node-version`)
- [uv](https://docs.astral.sh/uv/) 0.14.0 or newer for Python and server dependencies

## Run locally

Clone the repository and install both applications from their lockfiles.

```sh
git clone https://github.com/openai/openai-voice-agent-sdk-sample.git
cd openai-voice-agent-sdk-sample
make sync
```

Set `OPENAI_API_KEY` in your shell or copy `.env.example` to `.env` at the repository root and set the key there. Keep the key on the server. The sample has no user authentication or spending limits, so keep both services local.

Run `make serve` and visit [localhost:3000](http://localhost:3000). The browser connects to `ws://localhost:8000/ws`. Use `NEXT_PUBLIC_WEBSOCKET_ENDPOINT` in the frontend environment to change the WebSocket URL. If you change the frontend port or host, set `FRONTEND_ORIGIN` on the server to the exact browser origin, including scheme and port.

## Checks

After `make sync`, run `make check` to lint the frontend and check that FastAPI can load the server. Run `npm run build --prefix frontend` for the production build. Use `make format` to apply the formatters installed in your checkout.

`make check` also runs the following checks when their tooling is present.

- In Node packages with a `biome.json`, use `npm run lint`, `npm run format:check` and `npm run typecheck` for Biome and TypeScript 7. Write frontend and Playwright code as TypeScript ES modules for Node 26. The original frontend only provides `npm run lint`.
- In checkouts with `server/tests/` and the Python development dependencies, run `uv run --locked ruff check`, `uv run --locked ruff format --check`, `uv run --locked ty check` and `uv run --locked pytest` from `server/`. The root checks include the Python browser fixture when present.

On branches with `e2e/`, the browser suite runs Next.js and FastAPI on loopback ports 3100 and 8100. It uses Chromium's simulated microphone and replaces upstream model calls. No API key is required. Run these commands from the repository root after `make sync`.

```sh
cd e2e
npm exec --no -- playwright install --with-deps chromium
npm test
```

## Continuous delivery

GitHub Actions checks pull requests, merge groups and pushes to `main`. It starts the packaged production frontend and checks the home page. The browser suite runs against the development server to exercise React Strict Mode. Successful builds on `main` provide a `voice-agent-<commit>` artifact for 14 days. The archive includes the source, lockfiles and production Next.js build.

1. Download and unzip the artifact from the workflow run.
2. Run `tar -xzf sample.tar.gz` in a new directory, set `OPENAI_API_KEY` and run `make sync`.
3. Run `cd server && uv run --locked uvicorn server:app` and `cd frontend && npm start -- --hostname 127.0.0.1` in separate terminals.
4. Visit [localhost:3000](http://localhost:3000).

## Contributing

You are welcome to open issues or submit PRs to improve this app, however, please note that we may not review all suggestions.

## License

This project is licensed under the MIT License. See the LICENSE file for details.
