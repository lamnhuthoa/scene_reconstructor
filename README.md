# Scene Reconstructor with Gaussian Splatting

Train and inspect a 3D Gaussian scene from overlapping images using NVIDIA 3DGRUT, with full job management from browser upload to interactive visualization.

## What this app provides

- Multi-image upload with per-job training presets:
  - Quick (`7000`)
  - Standard (`15000`)
  - High Quality (`30000`, default)
- End-to-end reconstruction pipeline:
  - COLMAP calibration
  - 3DGRUT training
  - PLY export
- Jobs dashboard with:
  - status filters
  - failed-job deletion
  - global backend logs
- Processing page with:
  - live backend log stream
  - cancel training button
- Viewer page with:
  - browser splat viewer
  - novel-view render gallery
  - per-run training loss chart
  - NVIDIA viser sidecar launcher

## Real-world application areas

Based on current literature and industry writeups, Gaussian splatting is widely used for:

- **Digital twins:** fast photoreal reconstruction for facilities, infrastructure, and operations review.
- **Robotics simulation and planning:** scene reconstruction that can feed perception and manipulation workflows.
- **Cultural heritage and museums:** preserving spaces/artifacts with immersive, high-detail digital capture.
- **AR/VR content production:** efficient creation of realistic scenes from image captures.
- **Inspection and as-built verification:** reconstructing complex geometry from camera sweeps for QA workflows.

## Runtime requirements

- Python `3.11+`
- Node.js `18+`
- NVIDIA GPU with CUDA support (recommended for practical training times)
- COLMAP available on PATH (or cloned under `ai_pipeline/colmap` with build/runtime available)
- 3DGRUT runtime at `ai_pipeline/3dgrut`

The backend can start even when runtime dependencies are missing, but `/health` will report `inference_ready: false`.

## Quick start

### 1) Fetch pipeline repos

Use provided bootstrap scripts:

```bash
# PowerShell (Windows)
.\scripts\clone_ai_pipeline_repos.ps1

# Optional: update existing clones
.\scripts\clone_ai_pipeline_repos.ps1 -PullIfExists
```

```bash
# bash
bash ./scripts/clone_ai_pipeline_repos.sh

# Optional: update existing clones
bash ./scripts/clone_ai_pipeline_repos.sh --pull-if-exists
```

### 2) Install backend + frontend

```bash
# Backend
cd backend
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt

# Frontend
cd ../frontend
npm install
```

### 3) Install 3DGRUT runtime env

```bash
cd ../ai_pipeline/3dgrut
.\install_env_uv.ps1
```

### 4) Run services

```bash
# Terminal 1
cd backend
uvicorn app.main:app --port 8002

# Terminal 2
cd frontend
npm run dev
```

Open [http://localhost:5173](http://localhost:5173).

## API (core endpoints)

| Endpoint | Method | Description |
| --- | --- | --- |
| `/api/upload` | `POST` | Upload image set and create job (`training_iterations` supported) |
| `/api/status/{job_id}` | `GET` | Poll job state |
| `/api/cancel/{job_id}` | `POST` | Cancel an in-progress job |
| `/api/result/{job_id}` | `GET` | Get artifact URLs, loss curve, and metrics |
| `/api/jobs` | `GET` | List jobs (disk + in-memory) |
| `/api/jobs/{job_id}` | `DELETE` | Delete failed job |
| `/api/logs` | `GET` | Stream buffered backend logs |
| `/api/viser/{job_id}/start` | `POST` | Launch viser for a job |
| `/api/viser/stop` | `POST` | Stop viser |
| `/api/viser/status` | `GET` | Query viser session |

## Project structure

```text
2d-to-3d/
├── backend/              # FastAPI routes + pipeline orchestration
├── frontend/             # React UI (upload, jobs, processing, viewer)
├── ai_pipeline/          # External COLMAP/3DGRUT runtimes (gitignored)
├── scripts/              # Repo bootstrap scripts
├── outputs/              # Job workspaces and exported artifacts
└── docs/                 # Setup, usage, pipeline, architecture
```

## Documentation

- [Setup Guide](docs/setup.md)
- [Usage Guide](docs/usage.md)
- [Pipeline](docs/pipeline.md)
- [Architecture](docs/architecture.md)

## Acknowledgments

- [3D Gaussian Splatting (Kerbl et al.)](https://repo-sam.inria.fr/fungraph/3d-gaussian-splatting/)
- [nv-tlabs/3dgrut](https://github.com/nv-tlabs/3dgrut)
- [GaussianSplats3D](https://github.com/mkkellogg/GaussianSplats3D)
- [FastAPI](https://fastapi.tiangolo.com/)
