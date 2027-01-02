<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.svg">
    <img src="docs/images/logo.svg" alt="Scene Reconstructor" height="64">
  </picture>
</h1>

**Photos to 3D on your own hardware. Run COLMAP and Gaussian splatting on your GPU, or plug in your own engine. Your photos stay on your machine.**

[![CI](https://github.com/lamnhuthoa/scene_reconstructor/actions/workflows/ci.yml/badge.svg)](https://github.com/lamnhuthoa/scene_reconstructor/actions/workflows/ci.yml)

**[Try the demo](https://scene-reconstructor.hoalamnhut.workers.dev/demo)** | **[Latest release](https://github.com/lamnhuthoa/scene_reconstructor/releases/latest)** | **[Docker image](https://github.com/lamnhuthoa/scene_reconstructor/pkgs/container/scene_reconstructor)**

[Privacy](#privacy) | [Quick start](#quick-start) | [The app](#the-app) | [Your own engine](#add-your-own-engine) | [Results](#results) | [Three.js](#use-a-model-in-threejs) | [Documentation](#documentation) | [Help wanted](#help-wanted)

<img src="docs/images/home.webp" alt="The first page of the app, with the demo scene on its turntable" width="880">

</div>

Scene Reconstructor is a self-hosted workbench for 3D reconstruction: a Python backend that runs the tools, and a web app to start builds, follow them, and compare the results.

It is made for researchers and developers who want to run a pipeline themselves. An **engine** is the program that does the 3D work, either a splat trainer or an image-to-3D model. Use a built-in one, or [add yours with one file](#add-your-own-engine).

| You have | You get | How |
| --- | --- | --- |
| 20 or more overlapping photos of a place or an object | A Gaussian splat scene (`.ply`) and a mesh with materials (`.glb`) | COLMAP finds the cameras, then 3DGUT or Brush trains the scene |
| One photo of an object | A mesh (`.glb`) | An image-to-3D model builds the shape and guesses the hidden sides |

## Privacy

Your photos, scenes and models stay on the computer that runs the backend. There is no cloud service, no account and no tracking. The app also switches off the usage reports of the libraries it uses, and a test watches that.

| Data | Where it is |
| --- | --- |
| Photos, camera positions, logs, scenes and models | In the backend's `outputs` folder, or where `OUTPUTS_DIR` points |
| 3D files you open in the viewer, and exports to 3MF, STL, OBJ or USDZ | Only in your browser |
| Theme, last settings, and a small picture of each scene you viewed | Only in your browser |

- **The [hosted web app](https://scene-reconstructor.hoalamnhut.workers.dev) is only the interface.** Connect it, and your browser talks directly to the backend on your computer. The website never receives your photos.
- **Only your computer can start, change or delete builds**, unless you set an access key.
- **The internet is used for downloads only**: the tools you install, model weights, and an 89 MB photo check on first use, which then runs locally.

Some things are outside the app's control:

- **Engines run with your rights and could go online.** Use only engines you trust, or block their network access.
- **On a rented or shared server**, your photos are on that server. Set `API_TOKEN` and read [Deployment](docs/deployment.md) first.
- **A link to a scene opens that scene** for anyone who can reach your backend. It does not show the photos or logs.
- **NVIDIA's viser viewer**, while you have it open, can be reached from your local network on port 8080.

**Delete**, on the Scenes page and beside each scene, erases a build from that computer: its photos, camera positions, logs and results. Other builds of the same photos keep them.

## Features

**Build**

- Remove the background and keep only the object
- Get a GLB with 20, 50 or 120 thousand triangles, upright, centred, with base color, normal and estimated roughness
- See the graphics cards and the processor of your computer, and choose what a build computes on
- Follow progress and logs live, and stop a build at any time

**Experiment**

- Add a trainer or an image-to-3D model with one `engine.toml`. A form in the app writes it for you
- Build the same photos again with another engine, from the same cameras, and turn both results side by side
- Measure a scene with photos that its engine did not get: PSNR, SSIM, and each photo beside what the scene shows
- See the licence of every engine, with a warning when it forbids commercial use

**View and export**

- Open PLY, SPLAT, KSPLAT and GLB files in the browser, on phones too
- Inspect models lit, unlit, solid, as a wireframe, by material layer or by UV map
- Export any GLB to 3MF, STL, OBJ or USDZ

Photos with nudity or sexual content are refused before anything is stored.

## The app

| Create: add photos, choose what to build | Follow the build |
| --- | --- |
| ![The Create page with 67 photos and the settings](docs/images/create.webp) | ![The photo on a ring with one mark for each photo, the steps and the log](docs/images/build.webp) |
| **Look around, measure, download** | **Compare two engines** |
| ![The finished scene on the turntable, with files and details](docs/images/viewer.webp) | ![Two builds of the same photos side by side, with a table of the differences](docs/images/compare.webp) |
| **Every engine, with its licence** | **Describe your own engine** |
| ![The Engines page](docs/images/engines.webp) | ![The form that writes engine.toml](docs/images/engine-form.webp) |

It also works on phones, has a light theme, and can be installed as an app.

## Quick start

### With Docker

The image has the web app, the backend, COLMAP, Brush and the background removal. It is a download of about 840 MB, and needs no internet afterwards.

```bash
docker run -p 127.0.0.1:8002:8002 -v scenes:/data ghcr.io/lamnhuthoa/scene_reconstructor
```

Open <http://localhost:8002> and enter the access key that the terminal shows. Without a graphics card it computes on the processor, which takes much longer. [Docker](docs/docker.md) explains graphics cards, your own engines, and updates.

### From source

For 3DGUT, for TripoSR, or to change the code. You need Python 3.11 or newer and Node.js 22.12 or newer.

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

Open <http://localhost:5173>. The demo scene and the viewer work right away, without a graphics card. To build from your own photos, install at least one engine with the [setup guide](docs/setup.md).

## Engines

| Engine | Builds | Needs | Licence |
| --- | --- | --- | --- |
| [3DGUT](https://github.com/nv-tlabs/3dgrut) with [COLMAP](https://colmap.github.io/) | Scenes. The default | NVIDIA GPU with CUDA. Untested in this project | Apache-2.0, BSD-3-Clause |
| [Brush](https://github.com/ArthurBrussee/brush) with COLMAP | Scenes | Any recent GPU | Apache-2.0, BSD-3-Clause |
| [TripoSR](https://github.com/VAST-AI-Research/TripoSR) | Models from one photo | About 6 GB of GPU memory, or a slower run on the CPU | MIT |
| [Stable Fast 3D](https://github.com/Stability-AI/stable-fast-3d) | Models from one photo | About 6 GB of GPU memory. Untested in this project | Stability AI Community License |
| [TripoSG](https://github.com/VAST-AI-Research/TripoSG) | Models from one photo, without colours | 8 GB of GPU memory. Untested in this project | MIT, with a non-commercial part |
| Your own | Either | What it needs | You name it |

The app detects what is installed and offers only what works.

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

Put the file next to your program and choose **Check again** on the Engines page. Your engine then appears on the Create page. The app still does the rest: it finds the cameras, removes the background, makes the GLB and shows the result.

To see how your engine compares, build the photos of an earlier scene again. To try the format first, copy the included example, which needs no graphics card:

```bash
cp -r engines/examples/relief engines/relief
```

Engines can have settings of their own, for example a learning rate. Declare them in the file, and people can change them for each build and compare the results.

The Engines page also has a form that writes `engine.toml` and checks it as you type. All entries are in [Add your own engine](engines/README.md).

## Results

### Many photos

![A photo of a stone Buddha head, the splat scene and the GLB model](docs/images/many-photos.webp)

*Left: one of 67 photos. Top right: the splat scene. Bottom right: the GLB with 50,000 triangles.*

Measured on four CPU cores, without a graphics card. This is only a baseline: a GPU should be faster.

| | Buddha head, 67 photos | Toy bulldozer, 48 photos |
| --- | --- | --- |
| Photos placed by COLMAP | 67 | 48, with 0.11% position error |
| Training with Brush | 2,500 steps at 560 pixels | 1,500 steps at 400 pixels |
| Whole path, photos to GLB | 36 minutes | 18 minutes |
| Result | Clear from all sides. The GLB has rough edges and a bit of the table under it | Recognisable but soft |

3DGUT is the default because of the results its authors published. It needs an NVIDIA card and has not been measured in this project yet. The [pipeline page](docs/pipeline.md#which-tools-and-why) has all measurements, and the methods that were tried and removed.

### One photo

TripoSR builds a model with 50,000 triangles in one to two minutes on the same computer. The side in the photo is recognisable, but fine details are soft and the hidden sides are guessed. For a true copy, walk around the object and take many photos.

## Use a model in Three.js

```js
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

const scene = new THREE.Scene()
const { scene: model } = await new GLTFLoader().loadAsync('/model.glb')
scene.add(model) // stands on y = 0, centred on the origin
scene.add(new THREE.HemisphereLight(0xffffff, 0x888888, 3))
```

Without a light the model is black. The photos already contain the light of the room, so the [usage guide](docs/usage.md#three-js) also shows how to draw the model exactly as photographed.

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

The backend starts each engine as a separate program, so engines with conflicting versions of CUDA or PyTorch can live side by side. See [Architecture](docs/architecture.md).

## Security

- Without `API_TOKEN`, only requests from the server's own computer can manage builds. With it, every such request needs the token
- Uploads are limited in size while they arrive, and files that are not photos are refused
- Job ids are checked on every route, so a request cannot leave the `outputs` folder
- Previews are stored without photo metadata such as GPS positions

Found a problem? Please [report it privately](SECURITY.md).

## Documentation

- [Docker](docs/docker.md): the image, graphics cards, your own engines
- [Setup](docs/setup.md): install the engines
- [Add your own engine](engines/README.md): the file format, step by step
- [Usage and API](docs/usage.md): photo tips, options, endpoints
- [Pipeline](docs/pipeline.md): each step, and why these tools were chosen
- [Architecture](docs/architecture.md): layers, decisions and security model
- [Design](docs/design.md): the look of the app and its rules
- [Deployment](docs/deployment.md): Cloudflare and a tunnel to your computer
- [Third-party licences and credits](THIRD_PARTY.md): what you may use commercially
- [3D printing](docs/printing.md): a proposal for slicing and printing. Only the export is built

## Development

```bash
(cd backend && pip install -r requirements-dev.txt && ruff check . && python -m pytest)
(cd frontend && npm run lint && npm test && npm run build)
```

CI runs the same checks on every push, and builds a scene in the Docker image before it can be merged. [Releasing](docs/releasing.md) explains how a version is published. The tests use stand-ins for COLMAP and the trainers. They show that the steps work together, not how good a scene looks.

See [Contributing](CONTRIBUTING.md) before you open a pull request.

## Help wanted

Nobody has measured this app on a real graphics card yet. **If you have one, build a scene and [tell us how it went](https://github.com/lamnhuthoa/scene_reconstructor/issues/new?template=card.yml).** That helps more than any code right now.

There are also [good first issues](https://github.com/lamnhuthoa/scene_reconstructor/labels/good%20first%20issue) that need no graphics card, and a [roadmap](ROADMAP.md).

## Licence and credits

The code is under the [Apache License 2.0](LICENSE). You may use, change and share it, also commercially, if you keep the licence and the credits in [NOTICE](NOTICE) and mark the files you changed.

This does not cover the engines you install. Engines, models and libraries keep the licences of their authors, and some forbid commercial use. [THIRD_PARTY.md](THIRD_PARTY.md) lists each of them, with the papers to cite.

The demo scene is generated by [`scripts/make_demo_scene.py`](scripts/make_demo_scene.py), inspired by the One Pillar Pagoda in Hanoi. The Buddha photos are from [dataset_buddha](https://github.com/alicevision/dataset_buddha) by Simone Gasparini, Fabien Castan and Yann Lanthony ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). The scenes and models in the pictures were made from them with this app.

---

<div align="center">

Designed and built by [**lamnhuthoa**](https://github.com/lamnhuthoa)

</div>
