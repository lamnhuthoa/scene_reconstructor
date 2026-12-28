# Contributing

Bug reports, engines and fixes are welcome.

**You want to use another trainer or model.** You do not need to change this repository: see [Add your own engine](engines/README.md). If it works well for others too, open an issue with measurements.

**You want to change the app.** Set it up as in the [README](README.md#quick-start), read [Architecture](docs/architecture.md), and run the checks before you open a pull request:

```bash
(cd backend && pip install -r requirements-dev.txt && ruff check . && python -m pytest)
(cd frontend && npm run lint && npm test && npm run build)
```

- Keep a pull request to one topic, and add a test for what it fixes.
- If you change how something looks, follow [Design](docs/design.md): no lines around buttons, one main action on a screen, and icons that are drawn for this app in `frontend/src/components/icons.tsx`. Look at it on a phone and a desktop, light and dark. With `npm run dev`, `/__gallery` shows every component in every state.
- Say what you tried with real photos and what you did not.
- Only add code, models, packages and pictures whose licence allows it, and list them in [THIRD_PARTY.md](THIRD_PARTY.md). Packages under the GPL or AGPL, and pictures without a licence, cannot be accepted.
- Never commit access keys, or photos of people who did not agree.

By contributing, you agree that your work is under the [Apache License 2.0](LICENSE) of this repository.
