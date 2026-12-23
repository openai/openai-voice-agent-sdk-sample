# Browser tests

From the repository root, with Node.js 26 and uv installed, run

```sh
make sync
cd e2e
[ -x node_modules/.bin/playwright ] || npm ci
npm run lint
npm run format:check
npm run typecheck
npx playwright install --with-deps chromium
npm test
```

Playwright starts Next.js on 127.0.0.1 port 3100 and FastAPI on port 8100.
Stop any other Next.js process using the same frontend directory first.

Chromium supplies a fake microphone. The tests use the app's WebSocket
endpoint with deterministic substitutes for the Agents runner and voice
pipeline. The error recovery test injects invalid frames before reconnecting.
No OpenAI key or physical microphone is required.
