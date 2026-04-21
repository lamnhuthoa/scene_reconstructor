# Setup Guide

## Prerequisites

- Python `3.11+`
- Node.js `18+`
- NVIDIA GPU with CUDA support
- Visual Studio Build Tools (Windows) with C++ workload
- [UV package manager](https://docs.astral.sh/uv/) for 3DGRUT installer
- Git


## 1) Pipeline repository management

**Automatic:**

When you start the backend, required model repositories (3DGRUT and COLMAP) are auto-cloned if missing.

**Manual:**

If you prefer to manage environments yourself (e.g., with conda or Docker), clone and set up repos manually:

```bash
# PowerShell
.\scripts\clone_ai_pipeline_repos.ps1

# Or manually:
git clone https://github.com/colmap/colmap.git ai_pipeline/colmap
git clone https://github.com/nv-tlabs/3dgrut.git ai_pipeline/3dgrut
```

This creates:

- `ai_pipeline/3dgrut`
- `ai_pipeline/colmap`

## 2) Install backend

```bash
cd backend
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
```

## 3) Install frontend

```bash
cd frontend
npm install
```


## 4) Install 3DGRUT runtime environment (required for per-scene training)

```bash
cd ai_pipeline/3dgrut
.\install_env_uv.ps1
```

The training pipeline runs in this dedicated venv, separate from backend FastAPI venv.

## 5) Verify CUDA in 3DGRUT runtime

```bash
cd ai_pipeline/3dgrut
.venv\Scripts\python.exe -c "import torch; print(torch.cuda.is_available()); print(torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'NO_GPU')"
```

If this prints `True` and your GPU name, training can use CUDA.

## 6) Run locally

```bash
# Backend
cd backend
uvicorn app.main:app --host 0.0.0.0 --port 8002

# Frontend
cd frontend
npm run dev
```

## 7) Health checks

- API health: `http://localhost:8002/health`
- API docs: `http://localhost:8002/docs`
- Web app: `http://localhost:5173`

Expected health fields:

- `pipeline: "3dgrut"`
- `inference_ready: true`
- `runtime_error: null` (or omitted)
- `device: "cuda:0"` when CUDA is available in 3DGRUT runtime

## Common setup issues

### `inference_ready` is false

- Missing `ai_pipeline/3dgrut` clone
- Missing 3DGRUT `.venv`
- COLMAP executable not reachable

### Jobs train on CPU unexpectedly

- Verify CUDA inside `ai_pipeline/3dgrut/.venv`, not only backend venv.
- Restart backend after environment changes.

### Frontend loads but model viewer is blank

- Check `/api/result/{job_id}` contains `gaussian_ply` and `scene_manifest`.
- Verify corresponding `/outputs/...` files exist and are reachable.

## Production notes

### Backend

```bash
pip install gunicorn
gunicorn app.main:app -w 4 -k uvicorn.workers.UvicornWorker -b 0.0.0.0:8002
```

### Frontend

```bash
npm run build
npx serve dist
```
