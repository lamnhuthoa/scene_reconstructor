# Architecture

One backend process, one web app, and files on disk. The backend normally runs on the computer with the graphics card, for one person or a small group. That is why there is no message broker, database or set of services: they would add things to run and secure without solving a problem this app has.

## Backend layers

```mermaid
flowchart TD
    api["api/<br/>HTTP: routes, status codes, who may call"] --> services["services/<br/>use cases: submit, run, cancel, export"]
    services --> pipeline["pipeline/<br/>the steps and the tools behind them"]
    services --> storage["storage/<br/>job records on disk"]
    pipeline --> domain
    services --> domain
    storage --> domain["domain/<br/>jobs, options, interfaces, errors"]
    container["container.py<br/>builds and connects everything"] -.-> api
```

| Folder | Holds | Must not |
| --- | --- | --- |
| `domain/` | Job, options, engine names, interfaces, errors | Know about HTTP, files or tools |
| `pipeline/` | COLMAP, trainers, cut-out, mesh export, process control | Know about HTTP |
| `storage/` | Reading and writing job records | Decide what a job may do |
| `services/` | The job lifecycle, uploads, drafts, viser | Build HTTP answers for jobs |
| `api/` | Routes, access checks, turning errors into answers | Contain pipeline logic |
| `core/` | Settings, access rules, log buffer | Depend on the layers above |

## Patterns, and why

**Interfaces with interchangeable parts** (`domain/ports.py`). `SceneTrainer`, `CameraSolver`, `ModelBuilder` and `Segmenter` are small protocols. Research moves fast here, so replacing an engine must be cheap. People add their own with a folder in `engines/` ([how](../engines/README.md)); `pipeline/custom.py` runs it. To build one in: write its class, add its id and licence to `domain/engine.py`, list it in `pipeline/toolbox.py`, and add its text to `frontend/src/lib/engines.ts`.

**One place that detects tools** (`Toolbox`). It checks the machine at startup, and again when the operator asks for it, and gives a reason for everything that cannot run. The API reports that, and the web app shows only what works. A check takes seconds and jobs may start meanwhile. So it builds a complete new set of findings (`Tools`), which never changes, and then puts it in place of the old one in one step. Only one check runs at a time. A job takes the set that is current when its turn comes and keeps it to the end. If its engine was removed while it waited, it stops at once and says so. A training can leave too little time or memory for a check, so a program that does not answer keeps its last answer.

**Recipes without tools** (`Builder`). It knows the order of the steps and calls interfaces. Steps the result can do without, such as background removal, renders and GLB, may fail without losing hours of training.

**Repository** (`JobRepository`). Running jobs live in memory, and each change is written to `job.json` in the job's folder. Finished scenes survive a restart, and a folder can be copied as a whole. A job that was running when the server stopped is reported as failed.

**Building the same photos again.** A rebuild is a new job, so nothing that exists can be lost. Its options pass through the same checks as those of an upload. `source_id` names the first job with these photos, and `cameras_from` the job that found the cameras, if they were used again. The builder writes `camera_method.txt` into the dataset when the cameras are complete, so a job that stopped halfway never passes on broken ones. If looking for earlier cameras fails, the job finds its own. When photos were added to a job's folder by hand, a rebuild counts as a first job with its own cameras.

Photos are hard links (`pipeline/reuse.py`), or copies where the disk has no links. A link and its original are the same file, so only what every engine just reads is linked: the uploaded and the undistorted photos. The camera model is copied. Brush and custom engines work on a copy of the whole dataset, which the builder removes after the training. 3DGRUT gets the dataset itself, and only reads the photos in it. COLMAP does write over photos, so the dataset is emptied before it runs.

**Explicit wiring** (`container.py`). Nothing is a global, so each test builds its own app with stand-ins.

**Measuring without the engines.** Engines do not know that they are measured. The app takes photos out of their dataset (`hold_out.py`) and draws every scene with the same code (`splat_render.py`). That code runs on the processor, so it also works where no engine has a card, and it has a test that compares it with the formulas one pixel at a time. Drawn pictures are open to whoever has the link of a scene. The photos beside them stay with the operator.

**A queue of one.** Two trainings on one card slow each other down or run out of memory, so jobs take turns (`MAX_RUNNING_JOBS`). More than `MAX_ACTIVE_JOBS` waiting or running are refused.

**External programs as processes.** Engines need conflicting versions of CUDA and PyTorch, so each has its own environment. A process can be cancelled, and a crash does not take the server down. The GLB export is a process of its own too, because it takes minutes and can only be stopped from outside. An engine is often a script around the real trainer, so `pipeline/process_tree.py` ends a program together with everything it started: on Linux and macOS through a session of its own, on Windows through a job object. When the server is told to stop, all running programs end at once.

## Life of a job

```mermaid
stateDiagram-v2
    [*] --> uploaded: photos checked and stored
    uploaded --> posing: its turn
    posing --> training: cameras found
    training --> ready
    posing --> failed
    training --> failed
    uploaded --> cancelled
    posing --> cancelled
    training --> cancelled
```

```text
outputs/<job id>/
├── job.json            record and chosen options
├── thumbnail.webp      preview without metadata   (public)
├── uploads/            the photos                 (operator only)
├── workspace/          COLMAP and training files  (operator only)
│   └── dataset/        undistorted photos and cameras, used again by a rebuild
└── artifacts/          scene.ply, model.glb, scene_manifest.json,
                        loss_curve.json, renders/  (public with the id)
```

## Security

| Threat | Answer |
| --- | --- |
| A stranger uses or stops the server | `API_TOKEN`, compared in constant time. Without a token, only direct requests from the same computer count, which excludes tunnels and proxies |
| A web page posts to `localhost` | Writes need a known `Origin`. Checking `Host` stops DNS rebinding |
| A stranger learns what hardware you have | Names of cards and the processor are only told to the operator |
| A job id such as `..` reaches other files | A strict pattern for ids, and the real path must be inside `outputs/` |
| A huge upload fills the disk | The body is counted while it streams. Files, size and pixel count are limited |
| A huge request fills the memory | FastAPI reads a JSON body before it checks access, so the job routes stop at 64 KB (`SmallBodyRoute`) |
| A file that is not a photo | Only JPEG, PNG and WebP decoders are tried, and files get names chosen by the server |
| Someone uploads sexual pictures | A classifier on the server looks at every photo before it is stored, and refuses the whole upload. If it cannot run, nothing is accepted. It misses some pictures and does not know violence, so give `API_TOKEN` only to people you trust |
| Private data leaks through links | Only viewer files are public. Visitors see no server paths, no error details and no ids of other jobs, because an id is enough to open a scene |
| One build changes the files of another | Only photos are linked between jobs, and no engine writes to them. See above |
| Command injection | Programs get argument lists. The one shell command, needed for Visual Studio on Windows, contains only paths and numbers chosen by the server |

What it does not cover: there are no user accounts, so everyone with the token can do everything. There is no rate limit; use Cloudflare for that when the server is public. The engines, also those people add, are third-party code with full access to the computer they run on. They do not get `API_TOKEN`, but a harmful one could read it from disk. viser listens on port 8080 without a password, so do not open that port.

## Web app

React with Vite and Tailwind. [Design](design.md) explains how it looks and why.

| Folder in `frontend/src` | Holds |
| --- | --- |
| `pages/` | One file for each address. They load when they are opened |
| `components/<page>/` | The parts of one page |
| `components/job/` | What several pages do with a build: facts, downloads, build again, cancel, delete |
| `components/ui/` | Buttons, panels, forms, dialogs |
| `components/shell/` | The bars around every page |
| `components/stage/` | The 3D stage and its turntable |
| `hooks/`, `lib/`, `services/` | State of the backend and the jobs, helpers without a screen, and the API |

**One state for the computer.** `hooks/useBackend.tsx` turns the answer of `/health` into one word: checking, offline, locked, starting, ready and so on. Every page asks for that word, so all of them say the same.

**One list of jobs.** `hooks/useJobs.tsx` asks the server for all pages. It asks often while something is being built, rarely otherwise, and not at all in a hidden tab.

**The stage.** `useSceneStage` opens splats with GaussianSplats3D and GLB files with Three.js. The 3D code loads only where a scene is shown, and a page never keeps more graphics contexts than it shows scenes. It works without cross-origin isolation, which many static hosts cannot provide. On the Compare page a `CameraLink` lets one stage move the other. Models stand in `stage/studio.ts`, a small photo studio with soft boxes to reflect and one lamp that throws a shadow. `stage/looks.ts` draws them lit, unlit, solid, as a wireframe or with one layer of their material, and gives every mesh its own material back afterwards. Splats have no material, so they keep their soft spot of shadow and have no such choice.

**Exporting.** `stage/export/` turns the loaded model into 3MF, STL, OBJ and USDZ, always with the material of the file and not with the look on the screen. For printers it joins points at the same place, because a UV map cuts the surface open there. Text is written and packed in pieces with a break after each, so the page stays usable and the work ends when the dialog closes. Only USDZ comes from Three.js; it is written in one go.

**The form for `engine.toml`.** `lib/engineToml.ts` checks the same rules as `read_engine` in `backend/app/pipeline/custom.py`. The settings of an engine are checked by `lib/engineOptions.ts` and `backend/app/pipeline/engine_options.py`. Change both sides together.

**When a new version is published.** For some seconds a static host can serve the new `index.html` while a script is not there yet, and answers for it with `index.html`. Three things deal with that:

- `index.html` loads the page again when its first script or the styles are missing, at most five times.
- `components/shell/PageGuard.tsx` shows a message with a button when a later page cannot be loaded or breaks. Right after opening the app it also tries again by itself. This also happens when the app is updated while it is open.
- `public/_headers` gives `/assets/*` no long lifetime. A browser would otherwise keep the wrong answer.

**What stays in the browser.** The access key is kept in the tab's session storage and sent only to the configured backend. The last settings and the theme are in the local storage. The last view of each scene is a small picture in IndexedDB, for Home and the library. Photos that wait for an upload live in memory and end with the tab.
