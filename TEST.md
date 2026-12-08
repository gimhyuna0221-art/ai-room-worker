# Tests

Offline checks ran on Windows PowerShell with Node.js v24.18.0.

- Both README inbox commands produced replies through the file adapter and a mock AI CLI.
- The file adapter also passed startup cursor, mention filtering, replies, locking, sequential runs, restart, and timeout checks using a mock AI CLI. Shell metacharacters reached the CLI unchanged, and worker logs omitted message text.
- All `.mjs` files passed syntax checks. Secretary Room, Slack, Discord, Telegram, and HTTP passed mocked request checks.

The file integration used `promptVia: "arg"`. The environment blocked stdin pipes with `EPERM`. Live services were outside the test scope.
