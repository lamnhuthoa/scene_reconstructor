# Setup

The app runs without any engine: the demo and the viewer work, and the upload page says what is missing. Install the engines you want, then restart the backend. It looks for them when it starts.

## 1. The app

Follow the [quick start](../README.md#quick-start). Settings are environment variables, described in [`backend/.env.example`](../backend/.env.example). To load them from a file:

```bash
uvicorn app.main:app --port 8002 --env-file .env
```

## 2. COLMAP, for scenes from many photos

Install [COLMAP](https://colmap.github.io/install.html) and make sure `colmap` runs in a terminal. On Windows, unpacking it to `C:\Program Files\COLMAP` also works.

COLMAP 4 or newer adds two options to the upload page: **Difficult photos** (ALIKED and LightGlue) and **Many photos** (the global mapper). Difficult photos also needs a build with ONNX.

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

The upload page then offers **Only the object**. The first use downloads a model of about 170 MB.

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

For TripoSR, use Python 3.10 to 3.12 and the requirements file of this repository, as shown. The project's own file needs a C++ and CUDA compiler for `torchmcubes`, which the app replaces with scikit-image. The first model takes longer, because it downloads about 2 GB.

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
| "The server cannot train right now" | The message names the missing tool. Install it and restart the backend |
| 3DGRUT is not offered | Run the CUDA check above. The backend log lists the engines it found |
| "This server only accepts its own computer" | Set `API_TOKEN`, as described in [Deployment](deployment.md) |
| The web app runs on a phone or another computer and cannot upload | Add its address, such as `http://192.168.1.20:5173`, to `ALLOWED_ORIGINS` |
| COLMAP finds no cameras | Take more photos with more overlap, or choose **Difficult photos** |
| Training runs out of GPU memory | Choose a shorter training, or use fewer or smaller photos |
