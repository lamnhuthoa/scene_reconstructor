# Setup

The app runs without any engine: the demo and the viewer work, and the Engines page says what is missing. Install the engines you want, then choose **Check again** on the Engines page. The backend also looks for them when it starts. Restart it only after a change of `PATH` or of a setting such as `BRUSH_PATH`.

> The [Docker image](docker.md) already has COLMAP, Brush and the background removal. Follow this page for 3DGUT, for models from one photo, or to run without Docker.

## 1. The app

Follow the [quick start](../README.md#quick-start). Settings are environment variables, described in [`backend/.env.example`](../backend/.env.example). To load them from a file:

```bash
uvicorn app.main:app --port 8002 --env-file .env
```

### Use it from the published web app

You can skip Node.js and `npm run dev`, and use <https://scene-reconstructor.hoalamnhut.workers.dev> with the backend on your computer. Copy `backend/.env.example` to `backend/.env`, allow that website in it, and start the backend with the file:

```ini
ALLOWED_ORIGINS=http://localhost:5173,https://scene-reconstructor.hoalamnhut.workers.dev
```

Then open **Computer** on the website and choose **Connect**. The Computer page also shows these lines for you to copy. Chrome asks once whether the site may reach your local network. Photos go straight from the browser to your computer.

A website in this list can upload, read and delete jobs while you have it open. It is not allowed by default, so add only sites you trust.

## 2. COLMAP, for scenes from many photos

Install [COLMAP](https://colmap.github.io/install.html) and make sure `colmap` runs in a terminal. On Windows, unpacking it to `C:\Program Files\COLMAP` also works.

COLMAP 4 or newer, built with ONNX, adds **Difficult photos** (ALIKED and LightGlue) to the Create page.

## 3. A trainer

### 3DGRUT (default, NVIDIA)

The backend clones 3DGRUT and COLMAP into `ai_pipeline/` on its first start. Set `AUTO_CLONE_PIPELINE=false` to prevent that, or clone them yourself with `scripts/clone_ai_pipeline_repos.sh` or `.ps1`. Then create its environment:

```bash
cd ai_pipeline/3dgrut
./install_env_uv.sh          # Windows: .\install_env_uv.ps1
```

You need the [uv](https://docs.astral.sh/uv/) package manager and, on Windows, the Visual Studio Build Tools with the C++ workload.

Check that it sees the graphics card:

```bash
.venv/bin/python -c "import torch; print(torch.cuda.is_available())"
# Windows: .venv\Scripts\python.exe -c "..."
```

### Brush (AMD, Intel, Apple or NVIDIA)

Download a [release](https://github.com/ArthurBrussee/brush/releases), and set `BRUSH_PATH` to its program, for example `/opt/brush/brush_app`.

## 4. Background removal (optional)

```bash
cd backend
pip install -r requirements-cutout.txt
```

The Create page then offers **Only the object**. The first use downloads a model of about 170 MB.

## 5. Models from one photo (optional)

Each model needs its own folder and virtual environment inside `ai_pipeline/`:

```bash
cd ai_pipeline
git clone https://github.com/VAST-AI-Research/TripoSR.git triposr
cd triposr
python -m venv .venv
source .venv/bin/activate    # Windows: .venv\Scripts\activate
pip install torch            # pick the build for your CUDA version on pytorch.org
pip install -r ../../backend/scripts/triposr-requirements.txt
```

For TripoSR, use Python 3.11 or 3.12 and the requirements file of this repository, as shown. The project's own file needs a C++ and CUDA compiler for `torchmcubes`, which the app replaces with scikit-image. The first model takes longer, because it downloads about 2 GB.

For the other two, follow the installation steps on their own pages. They have not been tried in this repository.

| Model | Folder | GPU memory | Result | Licence |
| --- | --- | --- | --- | --- |
| [TripoSR](https://github.com/VAST-AI-Research/TripoSR) | `triposr` | about 6 GB, or slowly on the CPU | Coloured | MIT |
| [Stable Fast 3D](https://github.com/Stability-AI/stable-fast-3d) | `stable-fast-3d` | about 6 GB | Texture image | Stability AI Community Licence, needs a Hugging Face login |
| [TripoSG](https://github.com/VAST-AI-Research/TripoSG) | `triposg` | 8 GB or more | More detailed shape, no colours | MIT. Its background remover, RMBG-1.4, is for non-commercial use |

Memory figures come from each project's own page.

## Problems

| What you see | What to do |
| --- | --- |
| "Your computer cannot build now" | The message names the missing tool. Install it and choose **Check again** on the Engines page |
| Your own engine is not offered | The Engines page says what is wrong with its `engine.toml` or what is missing. See [Add your own engine](../engines/README.md) |
| "Nothing answered on port 8002" | Start the backend. Allow the browser to reach the local network. Safari may block this, so use another browser or the local web app |
| 3DGRUT is not offered | Run the CUDA check above. The backend log lists the devices and engines it found |
| The Computer page does not list your graphics card | Install its driver, then choose **Detect again**. NVIDIA cards are found with `nvidia-smi`, so that command has to work in a terminal. **Automatic** can use a card that is not listed |
| "No Discrete GPU device found" | Brush cannot reach the chosen card. Update its driver, or choose **Automatic** |
| "This server only accepts its own computer" | Set `API_TOKEN`, as described in [Deployment](deployment.md) |
| The web app runs on a phone or another computer and cannot upload | Add its address, such as `http://192.168.1.20:5173`, to `ALLOWED_ORIGINS` |
| COLMAP finds no cameras | Take more photos with more overlap, or choose **Difficult photos** |
| Training runs out of GPU memory | Choose a shorter training, or use fewer or smaller photos |
