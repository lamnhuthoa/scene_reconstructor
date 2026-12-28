# Deployment

The web app is static and runs anywhere. Training needs a graphics card, so the backend stays on the computer that has one.

```mermaid
flowchart LR
    Visitor -->|HTTPS| Web["Cloudflare Workers<br/>web app"]
    Visitor -->|HTTPS, access key| Edge["Cloudflare"]
    Edge -->|Tunnel, no open port| Backend["Your computer<br/>FastAPI and GPU"]
```

**Why not run everything on Cloudflare?** [Cloudflare Containers](https://developers.cloudflare.com/containers/platform/limits/), part of the $5 plan, offer up to 8 vCPU, 24 GiB of memory and 40 GB of disk. The documentation lists no GPU (checked in December 2026), and 3DGRUT needs CUDA. Container disks are also not a place to keep scenes.

## 1. Protect the backend

Do this before it can be reached from outside.

```bash
python -c "import secrets; print(secrets.token_urlsafe(32))"
```

Put the result into `backend/.env`, with the address of your web app:

```ini
API_TOKEN=<the generated key>
ALLOWED_ORIGINS=https://scene-reconstructor.<your-subdomain>.workers.dev
```

```bash
cd backend
uvicorn app.main:app --host 127.0.0.1 --port 8002 --env-file .env
```

Keep the host at `127.0.0.1`: the tunnel runs on the same computer, and nothing else needs to connect.

## 2. Connect it with a tunnel

You need a domain on Cloudflare and [`cloudflared`](https://developers.cloudflare.com/tunnel/downloads/).

```bash
cloudflared tunnel login
cloudflared tunnel create scene-reconstructor
cloudflared tunnel route dns scene-reconstructor api.your-domain.example
```

Fill in [`deploy/cloudflared.example.yml`](../deploy/cloudflared.example.yml), save it as `~/.cloudflared/config.yml`, and start it:

```bash
cloudflared tunnel ingress validate
cloudflared tunnel run scene-reconstructor
```

`https://api.your-domain.example/health` must now answer with `"access": "token_required"`. If it says `granted`, stop the tunnel and check `API_TOKEN`.

> **Always set `API_TOKEN` before you forward the port in any way**, including `ssh -R`, a TCP tunnel or a router rule. Without it, the backend trusts requests from its own computer. A plain TCP forward looks exactly like that, because it adds no proxy headers and the caller can send `Host: localhost`. Anyone who reaches the port could then upload, read and delete jobs.

Cloudflare limits one request to [100 MB on the Free and Pro plans](https://developers.cloudflare.com/workers/platform/limits/#request-and-response-limits). The web app sends larger sets of photos in batches. Its terms also restrict serving large files through the proxy, so do not use the tunnel to publish big PLY files to many people.

## 3. Publish the web app

**From GitHub, on every push to `master` (recommended).** No key has to be stored in GitHub.

1. In the Cloudflare dashboard, open **Workers & Pages**, choose **Create**, then **Import a repository**, and select this one.
2. Name it `scene-reconstructor`, the name in `wrangler.jsonc`.
3. Leave the build command empty and keep `npx wrangler deploy` as the deploy command. `wrangler.jsonc` builds the web app first.
4. If your backend is reachable, add the build variable `VITE_API_URL` with its address, such as `https://api.your-domain.example`. Without it, visitors get the demo and the file viewer, and can [connect their own computer](setup.md#use-it-from-the-published-web-app).

If a push to `master` does not start a build, the Cloudflare app on GitHub probably has no access to the repository. A public repository can still be built by hand, which hides this. Open [your installed GitHub apps](https://github.com/settings/installations), choose **Configure** next to **Cloudflare Workers and Pages**, and add the repository. A working setup shows a Cloudflare check on each commit.

**From your computer:**

```bash
npx wrangler login
VITE_API_URL=https://api.your-domain.example npx wrangler deploy
```

On Windows PowerShell, set the variable first: `$env:VITE_API_URL = "https://api.your-domain.example"`.

[`wrangler.jsonc`](../wrangler.jsonc) describes the site, and [`frontend/public/_headers`](../frontend/public/_headers) its headers. Do not add a long `Cache-Control` for `/assets/*`: [Architecture](architecture.md#web-app) says why. Open the site, go to **Scenes**, and enter the key.

## Railway

`backend/railway.toml` starts the backend, but Railway has no GPU either. Set `AUTO_CLONE_PIPELINE=false` and `API_TOKEN` there.
