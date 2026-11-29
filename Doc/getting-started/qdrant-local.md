# Qdrant on your own computer

Qdrant can run on your own computer instead of in the cloud. It's faster, because nothing goes over the internet, and your memories never leave your machine. The easiest way on every system is Docker.

Docker is like a lunch box for programs. Qdrant comes packed with everything it needs, so you don't install it piece by piece. You start the box, and it runs.

Qdrant listens on port `6333`, and it has its own web page at `http://localhost:6333/dashboard`. Your data lives in a folder you pick, so it stays when you upgrade or remove the box.

## What's on this page

- [Windows](#windows)
- [Linux](#linux)
- [macOS](#macos)
- [Docker Compose, if you prefer it](#docker-compose-if-you-prefer-it)
- [Point VectFox at it](#point-vectfox-at-it)

## Windows

1. **Install Docker Desktop** from [docker.com](https://www.docker.com/products/docker-desktop/), and restart Windows if it asks you to.
2. **Make a folder for the data.** Open PowerShell and run:

   ```powershell
   mkdir C:\qdrant
   cd C:\qdrant
   ```

3. **Start Qdrant:**

   ```powershell
   docker run -d `
     --name qdrant `
     -p 6333:6333 `
     -p 6334:6334 `
     -v C:\qdrant\qdrant_storage:/qdrant/storage `
     qdrant/qdrant
   ```

4. **Check it runs.** Open `http://localhost:6333/dashboard` in your browser, or run `curl http://localhost:6333`. Either one answers when Qdrant is up.

Stop it with `docker stop qdrant`, and start it again with `docker start qdrant`.

To upgrade, take the old box away and start a new one. Your data stays in `C:\qdrant\qdrant_storage`:

```powershell
docker pull qdrant/qdrant
docker stop qdrant
docker rm qdrant

docker run -d `
  --name qdrant `
  -p 6333:6333 `
  -p 6334:6334 `
  -v C:\qdrant\qdrant_storage:/qdrant/storage `
  qdrant/qdrant
```

## Linux

1. **Install Docker Engine** with the guide for your distro: [Ubuntu or Debian](https://docs.docker.com/engine/install/ubuntu/), or [Fedora or RHEL](https://docs.docker.com/engine/install/fedora/). Then add yourself to the docker group, so you don't need `sudo` for every command:

   ```bash
   sudo usermod -aG docker $USER
   newgrp docker
   ```

2. **Make a folder for the data:**

   ```bash
   mkdir -p ~/qdrant/qdrant_storage
   cd ~/qdrant
   ```

3. **Start Qdrant:**

   ```bash
   docker run -d \
     --name qdrant \
     -p 6333:6333 \
     -p 6334:6334 \
     -v ~/qdrant/qdrant_storage:/qdrant/storage \
     qdrant/qdrant
   ```

4. **Check it runs** with `curl http://localhost:6333`, or open `http://localhost:6333/dashboard`.

Stop it with `docker stop qdrant`, start it with `docker start qdrant`, and `docker rm qdrant` takes the box away while your data stays in `~/qdrant/qdrant_storage`.

To upgrade:

```bash
docker pull qdrant/qdrant
docker stop qdrant
docker rm qdrant

docker run -d \
  --name qdrant \
  -p 6333:6333 \
  -p 6334:6334 \
  -v ~/qdrant/qdrant_storage:/qdrant/storage \
  qdrant/qdrant
```

## macOS

1. **Install Docker Desktop** for Mac from [docker.com](https://www.docker.com/products/docker-desktop/), Apple Silicon or Intel. Open it, and wait until it has finished starting.
2. **Make a folder for the data, start Qdrant, and check it runs**, with the exact same commands as on [Linux](#linux), steps 2 to 4.

Stopping, starting and upgrading work the same as on Linux too.

## Docker Compose, if you prefer it

Docker Compose keeps the settings in a file, so you don't type them every time. Make a file called `docker-compose.yml`:

```yaml
services:
  qdrant:
    image: qdrant/qdrant
    container_name: qdrant
    ports:
      - "6333:6333"
      - "6334:6334"
    volumes:
      - ./qdrant_storage:/qdrant/storage
    restart: unless-stopped
```

In that folder, `docker compose up -d` starts it, and `docker compose down` stops it. With `restart: unless-stopped`, it also starts again when your computer does.

## Point VectFox at it

On VectFox's **Core** page, under **Vector backend**, pick **Qdrant** and leave **Use Qdrant Cloud** off. **Host** starts at `127.0.0.1`, which is your own computer, and **Port** at `6333`. So leave them, unless Qdrant runs on another machine or you changed the port above.

Don't forget the Similharity plugin. VectFox talks to Qdrant through it, so Qdrant alone is not enough. [Install](install.md#3-install-the-similharity-plugin) shows how.

[Back to Install](install.md) · [Back to the README](../../README.md)
