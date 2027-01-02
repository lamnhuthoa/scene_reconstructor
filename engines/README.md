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
| `result` | Yes | The file your program writes, relative to `{output}`. For a scene it can hold `{steps}` and `{last_step}`, see [below](#a-result-with-the-steps-in-its-name) |
| `license` | Yes | The licence of the program and its model weights |
| `homepage` | Yes | Where it comes from |
| `non_commercial` | No | `true` shows a warning beside the licence |
| `description` | No | One short sentence |
| `needs_cuda` | No | `true` offers it only on computers with an NVIDIA card |
| `[env]` | No | Extra environment variables. The device that a person chose in the app wins over these |
| `[[options]]` | No | Settings of your engine that people can change for each build, see [below](#settings-of-your-own) |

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

### A result with the steps in its name

Many trainers put the number of steps into the name of the file. In `result`, `{steps}` becomes the chosen number, and `{last_step}` the number before it, for trainers that count from zero:

```toml
result = "point_cloud/iteration_{steps}/point_cloud.ply"   # 3D Gaussian Splatting
result = "ply/point_cloud_{last_step}.ply"                 # gsplat, simple_trainer.py with --save_ply
```

No other word can be used there.

### Settings of your own

To try other values without changing the file each time, declare them. People then find them under **Engine settings** on the Create page and in **Build again**. They are kept with the build and listed when two builds are compared.

```toml
command = [
  "{python}", "train.py", "{dataset}", "{output}", "--iterations", "{steps}",
  "--sh_degree", "{sh_degree}", "--strategy", "{strategy}", "{masks}",
]

[[options]]
name = "sh_degree"
label = "Colour detail"
description = "More shows shine better, and takes more memory."
type = "integer"
min = 0
max = 3
default = 3

[[options]]
name = "strategy"
label = "Strategy"
type = "choice"
choices = ["default", "mcmc"]
default = "default"

[[options]]
name = "masks"
label = "Use masks"
type = "switch"
flag = "--use_masks"
default = false
```

| Entry | Needed | Meaning |
| --- | --- | --- |
| `name` | Yes | The word for the command, as in `{sh_degree}`. Up to 30 small letters, digits and underscores, with a letter first |
| `label` | Yes | What people read. Up to 40 characters |
| `type` | Yes | `"integer"`, `"number"`, `"choice"` or `"switch"` |
| `default` | Yes | The usual value. A switch is off without it |
| `min`, `max` | Numbers | The smallest and the largest value |
| `choices` | Choice | 2 to 20 texts. None may start with `-` or lead out of the folder, as `/data` or `../data` do |
| `flag` | Switch | What the command gets when it is on. Write the word as an entry of its own: when it is off, the entry is left out |
| `description` | No | One short sentence |

There can be 8 settings, and the command has to use each of them. Put these tables at the end of the file, because in TOML a table takes in every line after it.

The server checks every value again before your program gets it: numbers by their limits, choices by the list. A value is always a single argument and never passes through a shell.

### The chosen device

People can choose a card or the processor for a build. Your program gets that choice as `CUDA_VISIBLE_DEVICES`, which PyTorch, JAX and other CUDA programs follow by themselves: the chosen card is then their only one, and `-1` hides all cards. With **Automatic** the app sets nothing. If your program cannot work without a card, set `needs_cuda = true`, and the processor is not offered.

## What your program must write

- **Scene:** a PLY file of Gaussian splats, with the usual fields `x y z f_dc_* opacity scale_* rot_*`. The app then removes the background, makes the GLB and shows the scene, as for the built-in engines.
  - **Keep the coordinates of the dataset.** The app uses its cameras again, to remove the background, to measure the scene and to compare it with others. Some trainers move or scale a scene by default, and need an option against that: for gsplat's `simple_trainer.py` it is `--no-normalize_world_space`.
  - **Train on every photo you get.** When somebody wants to measure the scene, the app has already taken some photos out. Many trainers leave out every eighth one by themselves, which then are missing twice.
- **Photo:** a GLB file, with Y up and the front facing +Z. Give it a material: a mesh with colours but no material looks almost black.

The output counts the steps in the job log and draws the training error chart. Two forms are understood:

- lines like `step: 100 loss: 0.05`
- a progress bar of tqdm, like `50%|#####     | 3500/7000 [00:35<00:35, 99.1it/s, Loss=0.05]`. Only a bar as long as the chosen number of steps counts, so those for loading photos do not disturb. The chart needs the loss in the bar, as `loss=` or `loss:`

If the program ends with an error, the job shows its last three lines.

When somebody cancels, the app ends your program and everything it started, also behind a shell script, `conda run` or `torchrun`. On Linux and macOS they are asked first (SIGTERM) and have 5 seconds to save something. A container that your program starts with `docker run -d` is not stopped.

## Compare it with another engine

Build a scene again with **Build again with another engine**, or over the API:

```bash
curl -X POST http://localhost:8002/api/jobs/JOB_ID/rebuild \
  -H "Content-Type: application/json" -d '{"engine": "my_engine"}'
```

The new job gets the same photos and options, and the cameras that were already found. So both engines train on exactly the same data, and their scenes lie in the same place. `"iterations"`, `"camera_method"`, `"cutout"`, `"detail"`, `"photo_angle"` and `"device"` can be changed too, and the settings of the engine: `{"engine_options": {"sh_degree": 2}}` builds again with this one changed and the others as they were. This also works for a failed job, for example after you fixed your engine.

## Before you add someone else's engine

- An engine runs with your rights on your computer. Read its code first, and only add what you trust.
- Check two licences: the code and the model weights often differ. Many models forbid commercial use, and some also limit what you may do with the results.
- Write them in `license`, and set `non_commercial` when it applies. The app shows both to everyone who uses the engine.
