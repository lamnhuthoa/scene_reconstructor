<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.svg">
    <img src="docs/images/logo.svg" alt="Scene Reconstructor" height="64">
  </picture>
</h1>

**Turn photos into 3D scenes and models, on your own computer, with a built-in engine or your own.**

[![CI](https://github.com/lamnhuthoa/scene_reconstructor/actions/workflows/ci.yml/badge.svg)](https://github.com/lamnhuthoa/scene_reconstructor/actions/workflows/ci.yml)

**[Try the demo](https://scene-reconstructor.hoalamnhut.workers.dev/demo)**

[Privacy](#privacy) | [Quick start](#quick-start) | [The app](#the-app) | [Your own engine](#add-your-own-engine) | [Results](#results) | [Three.js](#use-a-model-in-threejs) | [Documentation](#documentation)

<img src="docs/images/home.webp" alt="The first page of the app, with the demo scene on its turntable" width="880">

</div>

Scene Reconstructor is a web app and a Python backend. Upload photos, let the backend build the scene, then explore it in the browser or download it for Three.js, Blender or a game engine.

**It runs on your own computer and graphics card.** Your photos stay there, and there is no account or fee. The [published copy](https://scene-reconstructor.hoalamnhut.workers.dev) of the web app shows the demo, opens 3D files, and can [use the backend on your computer](docs/setup.md#use-it-from-the-published-web-app).

| You have | You get | How |
| --- | --- | --- |
| 20 or more overlapping photos of a place or an object | A Gaussian splat scene (`.ply`) and a textured model (`.glb`) | COLMAP finds the cameras, then 3DGUT or Brush trains the scene |
| One photo of an object | A model (`.glb`) | An AI model builds the shape and guesses the hidden sides |

## Privacy

Your photos, scenes and models stay on the computer that runs the backend. There is no cloud service behind the app.

| Data | Where it is |
| --- | --- |
| Photos, camera positions, logs, scenes and models | In the `outputs` folder of the backend, or where `OUTPUTS_DIR` points |
| 3D files you open in the viewer, and exports to 3MF, STL, OBJ or USDZ | Only in your browser. Nothing is uploaded |
| Theme, last settings, and a small picture of each scene you viewed | In your browser |

- **The published web app is only a page.** When you connect it, your browser talks directly to the backend on your own computer. The website never receives your photos.
- **No account and no tracking** in the code of this app.
- **Only your computer has access.** Without an access key, the backend obeys only the computer it runs on.
- **The internet is used to download**, not to send your data: the tools you install, the weights of AI models, and the 89 MB photo check on first use. The check then runs locally.

What this cannot promise:

- **Engines are separate programs with your rights**, also those you add. Use only engines you trust, or block their network access.
- **A backend on a rented or shared server** gets your photos there. Set `API_TOKEN` and read [Deployment](docs/deployment.md) first.
- **Anyone with the link to a scene** can view it if they can reach your backend.
- **NVIDIA's viser viewer** can be opened from your local network on port 8080 while it runs. It starts only when you choose it.

To remove a finished scene completely, delete its folder in `outputs`. Failed and cancelled ones can be deleted in the app.

## Features

- **Background removal** that keeps only the object, for example a guitar
- **GLB export** with 20, 50 or 120 thousand triangles, and a material with base color, roughness, metallic and normal
- **Ready to place**: models stand on the ground, centred, with Y up
- **Browser viewer** for PLY, SPLAT, KSPLAT and GLB, on phones too. Files you open stay on your device. Models can be seen lit, unlit, solid, as a wireframe, or one material layer and UV map at a time
- **Export to 3MF, STL, OBJ and USDZ** for printing, Blender and AR, written in the browser from any GLB
- **Your own engines**: add a trainer or a model with one small file. A form in the app writes it for you
- **Compare**: build the same photos again with another engine, and turn both scenes side by side
- **Job control**: live progress, logs, stopping and deleting, and a library of everything you built
- **Photo check**: nudity and sexual content are refused on the server, before anything is stored
- **Private by default**: without an access key, only the computer running the server can manage it

## The app

| Create: add photos, choose what to build | Follow the build |
| --- | --- |
| ![The Create page with 67 photos and the settings](docs/images/create.webp) | ![The photo on a ring with one mark for each photo, the steps and the log](docs/images/build.webp) |
| **Look around, measure, download** | **Compare two engines** |
| ![The finished scene on the turntable, with files and details](docs/images/viewer.webp) | ![Two builds of the same photos side by side, with a table of the differences](docs/images/compare.webp) |
| **Every engine, with its licence** | **Describe your own engine** |
| ![The Engines page](docs/images/engines.webp) | ![The form that writes engine.toml](docs/images/engine-form.webp) |

It works on phones too, in light and dark, and can be installed as an app.

## Quick start

You need Python 3.11 or newer and Node.js 22 or newer.

```bash
git clone https://github.com/lamnhuthoa/scene_reconstructor.git
cd scene_reconstructor

# Terminal 1: backend
cd backend
python -m venv venv
source venv/bin/activate          # Windows: venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --port 8002

# Terminal 2: web app, from the project folder
cd frontend
npm ci
npm run dev
```

Open <http://localhost:5173>. The demo scene and the viewer work right away, without a graphics card. To build from your own photos, install an engine.

## Engines

| Engine | Builds | Needs | Licence |
| --- | --- | --- | --- |
| [3DGUT](https://github.com/nv-tlabs/3dgrut) with [COLMAP](https://colmap.github.io/) | Scenes, the default | NVIDIA GPU with CUDA | Apache-2.0, BSD-3-Clause |
| [Brush](https://github.com/ArthurBrussee/brush) with COLMAP | Scenes | Any recent GPU | Apache-2.0, BSD-3-Clause |
| [TripoSR](https://github.com/VAST-AI-Research/TripoSR) | Models from one photo | About 6 GB of GPU memory, or a slower run on the CPU | MIT |
| [Stable Fast 3D](https://github.com/Stability-AI/stable-fast-3d) | Models from one photo | About 6 GB of GPU memory. Not tried here yet | Stability AI Community License |
| [TripoSG](https://github.com/VAST-AI-Research/TripoSG) | Models from one photo, without colours | 8 GB of GPU memory. Not tried here yet | MIT, with a non-commercial part |
| Your own | Either | What it needs | You name it |

The [setup guide](docs/setup.md) explains each installation. The app detects what is installed and offers only what works.

### Add your own engine

Any program that turns photos into a PLY splat scene or a GLB model can be an engine. Describe it in one file, without changing the app:

```toml
# engines/my-engine/engine.toml
id = "my_engine"
name = "My engine"
kind = "scene"
command = ["{python}", "train.py", "--data", "{dataset}", "--out", "{output}", "--steps", "{steps}"]
result = "scene.ply"
license = "MIT"
homepage = "https://github.com/me/my-engine"
```

The Engines page of the app has a form that writes this file and checks it while you type. Put the file next to your program, choose **Check again**, and the engine is on the Create page with its licence. The app still finds the cameras, removes the background and makes the GLB. Build the photos of an old scene again to see how your engine compares. A small example that works without a graphics card is included:

```bash
cp -r engines/examples/relief engines/relief
```

See [Add your own engine](engines/README.md) for all entries.

## Results

### Many photos

![A photo of a stone Buddha head, the splat scene and the GLB model](docs/images/many-photos.webp)

*Left: one of 67 photos. Middle: the splat scene. Right: the GLB model with 50,000 triangles, coloured from the photos.*

Measured on four CPU cores, without a graphics card:

| | Buddha head, 67 photos | Toy bulldozer, 48 photos |
| --- | --- | --- |
| Photos placed by COLMAP | 67 | 48, with 0.11% position error |
| Training with Brush | 2,500 steps at 560 pixels | 1,500 steps at 400 pixels |
| Whole path, photos to GLB | 36 minutes | 18 minutes |
| Result | Clear from all sides and upright. The GLB has some rough edges and a little of the table under it | Recognisable but soft |

3DGUT is the default because of the 3DGRUT project's own benchmark. It has not been run in this repository yet. The [pipeline page](docs/pipeline.md#which-tools-and-why) has all measurements, and the methods that were tried and removed.

### One photo

TripoSR builds a model with 50,000 triangles in one to two minutes on the same computer. The side in the photo is recognisable, but fine details are soft and the hidden sides are guessed. For a true copy, walk around the object and take many photos.

## Use a model in Three.js

```js
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

const { scene: model } = await new GLTFLoader().loadAsync('/model.glb')
scene.add(model) // stands on y = 0, centred on the origin
scene.add(new THREE.HemisphereLight(0xffffff, 0x888888, 3))
```

The material reacts to the lights of your scene. The colours come from photos and already contain some light, so the [usage guide](docs/usage.md#three-js) also shows how to draw the model exactly as in the photos.

## How it works

```mermaid
flowchart LR
    Browser["Web app<br/>React, Three.js"] -->|photos| API["API<br/>FastAPI"]
    API --> Jobs["Job service<br/>one job at a time"]
    Jobs --> Pipeline["Pipeline<br/>cameras, training, cut-out, mesh"]
    Pipeline --> Tools["COLMAP, 3DGUT,<br/>Brush, TripoSR"]
    Pipeline --> Store[("outputs/")]
    Store -->|PLY, GLB| Browser
```

Each engine sits behind a small interface, so replacing one does not touch the rest. See [Architecture](docs/architecture.md).

## Security

- Job ids are checked on every route, so a request cannot leave the `outputs` folder
- Uploads are limited while they arrive, and their real content is checked before anything is saved
- Managing the server takes `API_TOKEN`, or a request from the server's own computer when no token is set
- People with the link to a scene can view it. Your photos, logs and other scenes stay private
- Previews are stored without photo metadata such as GPS positions

Found a problem? Please [report it privately](SECURITY.md).

## Documentation

- [Setup](docs/setup.md): install the engines
- [Add your own engine](engines/README.md): the file format, step by step
- [Usage and API](docs/usage.md): photo tips, options, endpoints
- [Pipeline](docs/pipeline.md): each step, and why these tools were chosen
- [Architecture](docs/architecture.md): layers, decisions and security model
- [Design](docs/design.md): the look of the app and its rules
- [Deployment](docs/deployment.md): Cloudflare and a tunnel to your computer
- [Third-party licences and credits](THIRD_PARTY.md): what you may use commercially
- [3D printing](docs/printing.md): design proposal, not built yet

## Development

```bash
(cd backend && pip install -r requirements-dev.txt && ruff check . && python -m pytest)
(cd frontend && npm run lint && npm test && npm run build)
```

CI runs the same checks on every push. The tests use stand-ins for COLMAP and the trainers, so they prove that the steps connect, not how good a scene looks.

See [Contributing](CONTRIBUTING.md) before you open a pull request.

## Licence and credits

The code of this repository is under the [Apache License 2.0](LICENSE). You may use, change and share it, also commercially, as long as you keep the licence and the credits in [NOTICE](NOTICE), and mark the files you changed.

This does not cover the engines you install. Engines, models and libraries belong to their authors and keep their own licences, and some forbid commercial use. [THIRD_PARTY.md](THIRD_PARTY.md) lists each of them, with the papers to cite.

The demo scene is generated by [`scripts/make_demo_scene.py`](scripts/make_demo_scene.py), inspired by the One Pillar Pagoda in Hanoi. The Buddha photos are from [dataset_buddha](https://github.com/alicevision/dataset_buddha) by Simone Gasparini, Fabien Castan and Yann Lanthony ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). The scenes and models in the pictures were made from them with this app.
