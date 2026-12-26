## Agent skills

### Git commit

- Git 提交遵循 Conventional Commits，保留 `feat`、`fix`、`BREAKING CHANGE` 等标准标记，描述和正文使用简体中文。

### Issue tracker

Issues and specs are tracked in GitHub Issues for `xialichen/IconKiln`. See `docs/agents/issue-tracker.md`.

### Triage labels

Triage uses the default five labels. See `docs/agents/triage-labels.md`.

### Domain docs

IconKiln uses a single-context layout. See `docs/agents/domain.md`.

### Live model tests

真实模型测试使用 Windows 凭据管理器中的 `IconKiln/Test/DeepSeek` 和 `IconKiln/Test/OpenAI`。用 `npm run test:live -- check` 检查可用性，实际调用和复验方法见 [docs/agents/live-models.md](docs/agents/live-models.md)。不要打印、复制或提交密钥。
