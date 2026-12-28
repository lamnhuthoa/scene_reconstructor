# Docker

The image has the web app, the backend, COLMAP 4, Brush, the background removal and the photo check.

```bash
docker run -p 127.0.0.1:8002:8002 -v scenes:/data ghcr.io/lamnhuthoa/scene_reconstructor
```

Open <http://localhost:8002>, choose **Computer**, and enter the access key that the terminal shows. To see it again:

```bash
docker exec CONTAINER cat /data/access-key
```

`127.0.0.1:` in front of the port keeps the app on your computer. Without it, everyone in your network can open the page, though not without the key.

## What is and is not in it

| | In the image | How to get it |
| --- | --- | --- |
| COLMAP, both ways to match photos | Yes, for the processor | **Difficult photos** downloads its two models when you first use it |
| Brush | Yes | |
| Background removal, photo check | Yes, with their models | |
| 3DGUT | No, it needs CUDA and its own environment | [Setup](setup.md#3dgrut-default-nvidia), without Docker |
| TripoSR, Stable Fast 3D, TripoSG | No, they are large and have their own terms | [Setup](setup.md), without Docker, or as your own engine |

It is made for x86-64. On a Mac with an Apple chip, Docker has to translate it, which is slow and has not been tried. Install [from source](../README.md#from-source) there.

## Graphics cards

Brush uses Vulkan. Without a card, it computes on the processor. That works, but takes many times longer.

| Card | Add to `docker run` |
| --- | --- |
| NVIDIA on Linux, with the [NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html) | `--gpus all` |
| AMD or Intel on Linux | `--device /dev/dri --group-add "$(stat -c %g /dev/dri/renderD128)"` |

**Neither has been tried yet.** If it works for you, or does not, please [open an issue](https://github.com/lamnhuthoa/scene_reconstructor/issues). The **Computer** page lists the cards that the container can see, and the details of a finished scene say what Brush really used.

## Your own engines

Put them in a folder and mount it:

```bash
docker run -p 127.0.0.1:8002:8002 -v scenes:/data -v "$PWD/engines:/app/engines:ro" ghcr.io/lamnhuthoa/scene_reconstructor
```

The program runs inside the container, as user 1000, and finds only what is there: Python 3.13 with NumPy, SciPy, scikit-image, Pillow, trimesh and ONNX Runtime. If yours needs more, build your own image on top:

```dockerfile
FROM ghcr.io/lamnhuthoa/scene_reconstructor:1
USER root
COPY my-engine /app/engines/my-engine
RUN pip install --no-cache-dir -r /app/engines/my-engine/requirements.txt
USER app
```

Packages of your engine can clash with those of the app. Then give it a `.venv` of its own in its folder, which `{python}` uses by itself. See [Add your own engine](../engines/README.md).

## Without internet

After the download, the app needs no network. To be sure that nothing leaves, also not from an engine, put it in a network without a way out. Docker does not publish ports there, so on Linux open the address of the container itself:

```bash
docker network create --internal closed
docker run -d --name scenes --network closed -v scenes:/data ghcr.io/lamnhuthoa/scene_reconstructor
docker inspect -f 'http://{{.NetworkSettings.Networks.closed.IPAddress}}:8002' scenes
docker logs scenes      # shows the key
```

Every release is tested in a container that has no network at all.

## Settings, data and updates

- Settings are environment variables, for example `-e MAX_UPLOAD_IMAGES=200`. All of them are in [`backend/.env.example`](../backend/.env.example). Set `API_TOKEN` to choose the key yourself.
- Everything is in `/data`: photos and results in `outputs`, the key, and a cache that can be deleted. To see the files on your computer, mount a folder instead of a volume. User 1000 has to be able to write to it.
- To update, run `docker pull ghcr.io/lamnhuthoa/scene_reconstructor` and start a new container with the same volume.
- Tags: `1.0.0` never changes, `1.0` and `1` get fixes and additions, `latest` is the newest release.
- To use it from the [hosted web app](https://scene-reconstructor.hoalamnhut.workers.dev), add `-e ALLOWED_ORIGINS=https://scene-reconstructor.hoalamnhut.workers.dev`.
