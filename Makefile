.PHONY: sync serve check format

# The original Next 15 lockfile lacks optional Sharp binaries required by npm 11+.
# Use the npm bundled with Node 26 for the upgraded frontend and Playwright.
ifneq ($(wildcard frontend/eslint.config.mjs),)
FRONTEND_NPM := npx --yes npm@10.9.11
else
FRONTEND_NPM := npm
endif

# Run the Python checks on the local browser test server when it is present.
PYTHON_PATHS := . $(addprefix ../,$(wildcard e2e/*.py))

sync:
	cd frontend && $(FRONTEND_NPM) ci
	cd server && uv sync --locked
ifneq ($(wildcard e2e/package.json),)
	cd e2e && npm ci
endif

serve:
	cd frontend && npm run dev

check:
	cd frontend && npm run lint
	cd frontend && npm run typecheck --if-present
	cd frontend && npm run format:check --if-present
	cd server && uv run --locked python -c "from server import app"
ifneq ($(wildcard server/tests),)
	cd server && uv run --locked ruff check $(PYTHON_PATHS)
	cd server && uv run --locked ruff format --check $(PYTHON_PATHS)
	cd server && uv run --locked ty check --error-on-warning $(PYTHON_PATHS)
	cd server && uv run --locked pytest
endif
ifneq ($(wildcard e2e/package.json),)
	cd e2e && npm run lint && npm run typecheck && npm run format:check
endif

format:
	cd frontend && npm run format --if-present
ifneq ($(wildcard server/tests),)
	cd server && uv run --locked ruff format $(PYTHON_PATHS)
endif
ifneq ($(wildcard e2e/package.json),)
	cd e2e && npm run format
endif
