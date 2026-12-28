# Releasing

A release is a Docker image on GitHub Packages, a tag, and a release page with notes.

1. Choose the number after [Semantic Versioning](https://semver.org/). The first number changes when an `engine.toml`, a program that uses the API, or stored scenes need a change.
2. Write it in `VERSION` and in `version` of `frontend/package.json`. Then run `npm install --package-lock-only` in `frontend`.
3. Add a section to `CHANGELOG.md`. It becomes the text of the release. Say what has not been tested.
4. Open a pull request. The **Image and release** workflow builds the image and, in a container without a network, builds a model from one photo and a scene from twelve.
5. Merge it. The workflow sees a version without a tag, tests again, publishes the image as `1.2.3`, `1.2`, `1` and `latest` with a list of its parts and a signed statement of where it was built, and creates the release.

A merge that does not change `VERSION` publishes nothing. If publishing fails half-way, run the workflow again. It starts over as long as the tag does not exist.

## Versions of the parts

| Part | Where | To update |
| --- | --- | --- |
| Base images | `Dockerfile` | Dependabot |
| Python packages | `docker/requirements.lock`, with hashes | The command in `docker/requirements.in` |
| COLMAP and its libraries | `docker/colmap.lock`, with hashes | See below |
| Brush | `BRUSH_VERSION` and `BRUSH_SHA256` in `Dockerfile` | By hand |

```bash
export CONDA_OVERRIDE_ARCHSPEC=x86_64      # or it takes builds for the processor of your computer
micromamba create -p /tmp/colmap -c conda-forge "colmap=4.2.1=cpu_lgpl*" "ffmpeg=*=lgpl*" "libheif=*=lgpl*"
micromamba env export -p /tmp/colmap --explicit --md5 > docker/colmap.lock
```

Take the `lgpl` builds. The others contain parts under the GPL, and then the notes in [THIRD_PARTY.md](../THIRD_PARTY.md) would be wrong. The build of the image stops when a package is for newer processors only.
