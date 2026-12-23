.PHONY: sync serve check

sync:
	cd frontend && npm ci
	cd server && uv sync --locked

serve:
	cd frontend && npm run dev

check:
	cd frontend && npm run lint
	cd frontend && npm run typecheck --if-present
	cd frontend && npm run format:check --if-present
	cd server && uv run --locked python -c "from server import app"
ifneq ($(wildcard server/tests),)
	cd server && uv run --locked ruff check .
	cd server && uv run --locked ruff format --check .
	cd server && uv run --locked pytest
endif
