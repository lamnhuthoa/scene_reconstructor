# Contributing

Bug reports, engines, fixes and plain reports from your computer are welcome. One person maintains this in their free time, so an answer can take some days. Please follow the [code of conduct](CODE_OF_CONDUCT.md).

## Ways to help

| You have | You can |
| --- | --- |
| A graphics card, or Windows or a Mac | Build something and [tell us how it went](https://github.com/lamnhuthoa/scene_reconstructor/issues/new?template=card.yml), also when it failed. This helps most right now |
| Ten minutes | Try the [demo](https://scene-reconstructor.hoalamnhut.workers.dev/demo) in your browser and report what looks wrong |
| An hour and some code | Take a [good first issue](https://github.com/lamnhuthoa/scene_reconstructor/labels/good%20first%20issue). None of them needs a graphics card |
| A trainer or a model | [Add it as an engine](engines/README.md) |
| An idea | Look at the [roadmap](ROADMAP.md), then open an issue before you write much code |

Write a comment in an issue before you start on it, so that two people do not do the same work.

## Engines and code

**You want to use another trainer or model.** You do not need to change this repository: see [Add your own engine](engines/README.md). If it works well for others too, open an issue with measurements.

**You want to change the app.** Set it up as in the [README](README.md#quick-start), read [Architecture](docs/architecture.md), and run the checks before you open a pull request:

```bash
(cd backend && pip install -r requirements-dev.txt && ruff check . && python -m pytest)
(cd frontend && npm run lint && npm test && npm run build)
```

You need no graphics card and no COLMAP for this: the tests use stand-ins. To see a whole build in the app without them, copy the example engine with `cp -r engines/examples/relief engines/relief`, start the backend with `AUTO_CLONE_PIPELINE=false` so that it does not download the large trainers, and give it one photo.

| Look here | For |
| --- | --- |
| `backend/app/pipeline/` | COLMAP, the trainers, added engines, the GLB |
| `backend/app/services/`, `backend/app/api/` | Jobs, uploads, and the routes |
| `frontend/src/pages/`, `frontend/src/components/` | The web app, one folder for each part |
| `frontend/src/components/stage/` | The 3D view |
| `engines/examples/` | Engines to copy |

- Keep a pull request to one topic, and add a test for what it fixes.
- If you change how something looks, follow [Design](docs/design.md): no lines around buttons, one main action on a screen, and icons that are drawn for this app in `frontend/src/components/icons.tsx`. Look at it on a phone and a desktop, light and dark. With `npm run dev`, `/__gallery` shows every component in every state.
- Say what you tried with real photos and what you did not.
- Much of this code was written with Claude. You may use such tools too, if you understand what you send and have tried it.
- Only add code, models, packages and pictures whose licence allows it, and list them in [THIRD_PARTY.md](THIRD_PARTY.md). Packages under the GPL or AGPL, and pictures without a licence, cannot be accepted.
- Never commit access keys, or photos of people who did not agree.

By contributing, you agree that your work is under the [Apache License 2.0](LICENSE) of this repository.
