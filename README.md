# OpenEnrich

> **Build a list of companies or people, then enrich every row.**
>
> Emails, phones, company data and AI judgments, filled in column by column.

![OpenEnrich home: find companies, find people, lookalikes, news on a topic, import CSV](docs/screenshot-home.png)

![Finding companies by industry, with the Treg providers that fit the filters](docs/screenshot-search.png)

## Features

- Start a table from a search: companies or people, lookalikes of companies you know, or news on a topic. Use the filter builder, describe what you want in plain words, or import a CSV.
- Add enrichment columns (emails, phones, company details, people at a company) and run them row by row. Each cell shows its provider and cost.
- Every search and lookup runs through [Treg](https://treg.to), paid per call from a prepaid balance. The Gateway holds the key; the app never sees it.
- MCP tools for Claude Code, Cursor and your other AI clients: list your tables and read their rows.

## Install on EveryApp

```bash
pnpm everyapp install https://github.com/superdesigndev/open-enrich
pnpm everyapp configure openenrich
```

`configure` asks for a Treg team token (`treg org agent-new <name>`, see [treg.to/docs](https://treg.to/docs)). The app stays closed until it's set. Run `install` again later to update.

No Gateway yet? `install` offers to set one up in your Cloudflare account first.

## Develop

```bash
pnpm install
pnpm dev      # local Gateway, signed in as a test user
pnpm deploy   # deploy this checkout to your Gateway
```

Notes for coding agents are in [AGENTS.md](AGENTS.md). Every push to `main` publishes a release (`.github/workflows/release.yml`) that `everyapp install` picks up.

## License

MIT
