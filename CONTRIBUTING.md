# Contributing

Use Node 24 or newer. Run `npm ci`, `npm run check` and `npm run test:e2e` before submitting functional changes. Install the browser once with `npx playwright install chromium`.

Small, reproducible issues and focused changes are welcome. Good first contributions: an original task suite, clearer setup instructions, or an adapter protocol fixture. Include source and license for contributed datasets. Demo fixtures must stay visibly simulated.

Do not submit API keys or private prompts. Keep provider requests on the server. New rules must not execute user code. New providers need protocol and failure tests. UI-only changes need a browser check; avoid tests that simply repeat markup.

Core contributions are MIT licensed. No contributor agreement is required.
