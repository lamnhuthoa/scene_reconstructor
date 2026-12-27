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

5. Restart the backend. The engine is now on the upload page.

Everything in this folder except the examples is ignored by git, so your engine and its models stay on your computer.

## engine.toml

| Entry | Needed | Meaning |
| --- | --- | --- |
| `id` | Yes | 2 to 40 small letters, digits and underscores. Finished jobs remember it, so do not change it later |
| `name` | Yes | Shown on the upload page |
| `kind` | Yes | `"scene"` for many photos, `"photo"` for one photo |
| `command` | Yes | The program and its arguments, as a list. There is no shell, so pipes and `&&` do not work |
| `result` | Yes | The file your program writes, relative to `{output}` |
| `license` | Yes | The licence of the program and its model weights |
| `homepage` | Yes | Where it comes from |
| `non_commercial` | No | `true` shows a warning on the upload page |
| `description` | No | One short sentence |
| `needs_cuda` | No | `true` offers it only on computers with an NVIDIA card |
| `[env]` | No | Extra environment variables |

These words in `command` are replaced:

| Word | Kind | Becomes |
| --- | --- | --- |
| `{python}` | Both | The Python in the engine's `.venv`, or the backend's own |
| `{folder}` | Both | The engine's folder. The program also starts there |
| `{output}` | Both | An empty folder for results |
| `{dataset}` | Scene | A folder with undistorted photos in `images/` and a binary COLMAP model in `sparse/0/` |
| `{steps}` | Scene | The number of training steps the user chose |
| `{photo}` | Photo | A PNG of the photo, turned upright |
| `{triangles}` | Photo | The number of triangles the user chose |

## What your program must write

- **Scene:** a PLY file of Gaussian splats, with the usual fields `x y z f_dc_* opacity scale_* rot_*`. The app then removes the background, makes the GLB and shows the scene, as for the built-in engines.
- **Photo:** a GLB file, with Y up and the front facing +Z. Give it a material: a mesh with colours but no material looks almost black.

Lines like `step: 100 loss: 0.05` in the output become the progress and the loss chart. If the program ends with an error, the job shows its last three lines.

## Before you add someone else's engine

- An engine runs with your rights on your computer. Read its code first, and only add what you trust.
- Check two licences: the code and the model weights often differ. Many models forbid commercial use, and some also limit what you may do with the results.
- Write them in `license`, and set `non_commercial` when it applies. The app shows both to everyone who uses the engine.
