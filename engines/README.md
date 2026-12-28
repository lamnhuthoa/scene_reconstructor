# Add your own engine

An engine is a program that builds a scene from many photos, or a model from one photo. To add one, make a folder here with a file named `engine.toml`. You do not change any code of this app.

```
engines/
  my-engine/
    engine.toml      what to run
    .venv/           its own Python packages, if it needs any
    ...              the program itself
```

## Steps

The app can write the file for you: open **Engines**, then **Describe an engine**, answer the questions and download `engine.toml`. The form checks it by the same rules as the backend. Or do it by hand:

1. Copy an example to start from:

   ```bash
   cp -r engines/examples/relief engines/my-engine
   ```

2. Put your program in the folder, or clone it there. If it uses Python packages, give it its own environment:

   ```bash
   cd engines/my-engine
   python -m venv .venv
   .venv/bin/pip install -r requirements.txt    # Windows: .venv\Scripts\pip
   ```

3. Edit `engine.toml`. Choose an `id` that no other engine uses.
4. Check it:

   ```bash
   cd backend
   python -m app.pipeline.custom
   ```

   This lists every engine with `ready`, or with what is missing.

5. Open **Engines** in the app and choose **Check again**. The engine can be used at once, without a restart, also while a job runs.

After a change in `engine.toml`, check again. Changes in the program itself count from the next job. The page also lists folders without a file named exactly `engine.toml`, and descriptions that could not be read, with the reason. A job that is already running keeps the engine as it was when the job started.

Everything in this folder except the examples is ignored by git, so your engine and its models stay on your computer.

## engine.toml

| Entry | Needed | Meaning |
| --- | --- | --- |
| `id` | Yes | 2 to 40 small letters, digits and underscores. Finished jobs remember it, so do not change it later |
| `name` | Yes | Shown on the Create and Engines pages |
| `kind` | Yes | `"scene"` for many photos, `"photo"` for one photo |
| `command` | Yes | The program and its arguments, as a list. There is no shell, so pipes and `&&` do not work |
| `result` | Yes | The file your program writes, relative to `{output}` |
| `license` | Yes | The licence of the program and its model weights |
| `homepage` | Yes | Where it comes from |
| `non_commercial` | No | `true` shows a warning beside the licence |
| `description` | No | One short sentence |
| `needs_cuda` | No | `true` offers it only on computers with an NVIDIA card |
| `[env]` | No | Extra environment variables. The device that a person chose in the app wins over these |

These words in `command` are replaced:

| Word | Kind | Becomes |
| --- | --- | --- |
| `{python}` | Both | The Python in the engine's `.venv`, or the backend's own |
| `{folder}` | Both | The engine's folder. The program also starts there |
| `{output}` | Both | An empty folder for results |
| `{dataset}` | Scene | A folder with undistorted photos in `images/` and a binary COLMAP model in `sparse/0/`. It is a copy, so your program may change it. It is removed after the training |
| `{steps}` | Scene | The number of training steps the user chose |
| `{photo}` | Photo | A PNG of the photo, turned upright |
| `{triangles}` | Photo | The number of triangles the user chose |

### The chosen device

People can choose a card or the processor for a build. Your program gets that choice as `CUDA_VISIBLE_DEVICES`, which PyTorch, JAX and other CUDA programs follow by themselves: the chosen card is then their only one, and `-1` hides all cards. With **Automatic** the app sets nothing. If your program cannot work without a card, set `needs_cuda = true`, and the processor is not offered.

## What your program must write

- **Scene:** a PLY file of Gaussian splats, with the usual fields `x y z f_dc_* opacity scale_* rot_*`. The app then removes the background, makes the GLB and shows the scene, as for the built-in engines.
- **Photo:** a GLB file, with Y up and the front facing +Z. Give it a material: a mesh with colours but no material looks almost black.

Lines like `step: 100 loss: 0.05` in the output count the steps in the job log and draw the training error chart. If the program ends with an error, the job shows its last three lines.

## Compare it with another engine

Build a scene again with **Build again with another engine**, or over the API:

```bash
curl -X POST http://localhost:8002/api/jobs/JOB_ID/rebuild \
  -H "Content-Type: application/json" -d '{"engine": "my_engine"}'
```

The new job gets the same photos and options, and the cameras that were already found. So both engines train on exactly the same data, and their scenes lie in the same place. `"iterations"`, `"camera_method"`, `"cutout"`, `"detail"` and `"photo_angle"` can be changed too. This also works for a failed job, for example after you fixed your engine.

## Before you add someone else's engine

- An engine runs with your rights on your computer. Read its code first, and only add what you trust.
- Check two licences: the code and the model weights often differ. Many models forbid commercial use, and some also limit what you may do with the results.
- Write them in `license`, and set `non_commercial` when it applies. The app shows both to everyone who uses the engine.
