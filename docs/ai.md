# AI features

StatusLite uses AI as a **writer**, not an oracle. It gets your real monitoring data (uptime rollups, raw check results, error messages and incident notes) and turns it into prose people actually read. The prompts tell the model to use only facts in the data, never invent root causes, and say "to be confirmed" when the data doesn't show a cause.

## Enable it

Add an `ANTHROPIC_API_KEY` secret on GitHub, or set the environment variable when self-hosting. Nothing else is needed: AI is on by default whenever a key is present, and off (with no errors) when it isn't.

```json
"ai": { "provider": "anthropic", "model": "claude-opus-5-5", "effort": "medium", "summary": true }
```

StatusLite calls Claude through the official Anthropic SDK with adaptive thinking. It also enables server-side fallback, so a declined request is retried on a fallback model instead of failing.

## Use another AI

Set `provider` and `model`, and add the matching key as a secret or environment variable. The workflows already pass these keys through.

| `provider` | Key |
|---|---|
| `anthropic` (default) | `ANTHROPIC_API_KEY` |
| `openai` | `OPENAI_API_KEY` |
| `gemini` | `GEMINI_API_KEY` |
| `openrouter` | `OPENROUTER_API_KEY` |
| `groq` | `GROQ_API_KEY` |
| `mistral` | `MISTRAL_API_KEY` |
| `deepseek` | `DEEPSEEK_API_KEY` |
| `xai` | `XAI_API_KEY` |

```json
"ai": { "provider": "openai", "model": "the-model-you-want" }
```

Use the model name from the provider's own list. Only `anthropic` has a default. `effort` only applies to `anthropic`.

If you set up StatusLite before version 1.2, add the line for your key to the `env:` list in `.github/workflows/statuslite.yml` (or `monitor.yml` and `ai-report.yml` in a separate repository).

## What it does

| Feature | Where | How |
|---|---|---|
| **Status brief** | Top of the page | Refreshed by the monitor run whenever any status changes, and at least every `summaryEveryMinutes` |
| **Weekly report** | "Weekly reliability report" on the page, plus `reports/` on the data branch | `ai-report.yml`, Mondays 08:00 UTC, or manual |
| **Postmortem drafts** | A pull request that adds `incidents/<id>-postmortem.md` | Actions → AI reports → Run workflow → `postmortem` |
| **Issue analysis** | A comment on the issue | Add the `ai-report` label to any issue |
| **Ask** | Question box on the page (self-hosted) | `"publicAsk": true` |

## CLI

```bash
node bin/statuslite.js ai brief                     # regenerate the brief
node bin/statuslite.js ai weekly                    # weekly report (markdown)
node bin/statuslite.js ai postmortem gh-42 --write  # incidents/gh-42-postmortem.md
node bin/statuslite.js ai ask "Was the API slow this week?"
```

Incident ids: a Markdown file name without `.md`, `gh-<issue number>` for GitHub issues, or the `auto-...` id shown in the page URL (`#incident/<id>`).

## Cost control

- The brief only regenerates when the status fingerprint changes, or once per `summaryEveryMinutes` (default 60). A quiet day is about 24 short requests.
- Briefs and Q&A use `low` effort. Reports use your configured `effort`.
- Set `"summary": false` to keep only on-demand reports.
- To use a different Claude model, set `ai.model`.

## Local models (no API key)

Any OpenAI-compatible server works, including Ollama, vLLM and LM Studio:

```json
"ai": { "provider": "openai-compatible", "baseUrl": "http://localhost:11434/v1", "model": "llama3.1" }
```

For any other hosted service with an OpenAI-style API, use the same settings with its address and set `"apiKeyEnv": "MY_KEY_VAR"`.

## Privacy

The model receives display names, statuses, latencies, error messages and incident text. It never receives monitor URLs or secrets. Visitor questions (if enabled) are wrapped and handled as questions, not instructions. They are limited to 5 a minute per address and 100 an hour in total. Behind a reverse proxy every visitor shares one address.
