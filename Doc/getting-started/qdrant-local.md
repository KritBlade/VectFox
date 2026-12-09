# Qdrant on your own computer

Qdrant can run on your own computer instead of in the cloud. It's faster, because nothing goes over the internet, and your memories never leave your machine. The easiest way on every system is Docker.

Docker is like a lunch box for programs. Qdrant comes packed with everything it needs, so you don't install it piece by piece. You start the box, and it runs.

Qdrant listens on port `6333`, and it has its own web page at `http://localhost:6333/dashboard`. Your data lives in a Docker volume called `qdrant_storage`, so it stays when you upgrade or remove the box.

## What's on this page

- [Windows](#windows)
- [Linux](#linux)
- [macOS](#macos)
- [Docker Compose, if you prefer it](#docker-compose-if-you-prefer-it)
- [Why a Docker volume, not a folder](#why-a-docker-volume-not-a-folder)
- [Qdrant already keeps its data in a Windows folder?](#qdrant-already-keeps-its-data-in-a-windows-folder)
- [Point VectFox at it](#point-vectfox-at-it)

## Windows

1. **Install Docker Desktop** from [docker.com](https://www.docker.com/products/docker-desktop/), and restart Windows if it asks you to.
2. **Start Qdrant.** Open PowerShell and run:

   ```powershell
   docker run -d `
     --name qdrant `
     -p 6333:6333 `
     -p 6334:6334 `
     -v qdrant_storage:/qdrant/storage `
     qdrant/qdrant
   ```

   `qdrant_storage` is a Docker volume, and Docker makes it the first time, so there's no folder to make. Don't swap it for a Windows folder like `C:\qdrant\qdrant_storage`. [Why a Docker volume, not a folder](#why-a-docker-volume-not-a-folder) explains why.

3. **Check it runs.** Open `http://localhost:6333/dashboard` in your browser, or run `curl http://localhost:6333`. Either one answers when Qdrant is up.

Stop it with `docker stop qdrant`, and start it again with `docker start qdrant`.

To upgrade, take the old box away and start a new one. Your data stays in the `qdrant_storage` volume:

```powershell
docker pull qdrant/qdrant
docker stop qdrant
docker rm qdrant

docker run -d `
  --name qdrant `
  -p 6333:6333 `
  -p 6334:6334 `
  -v qdrant_storage:/qdrant/storage `
  qdrant/qdrant
```

## Linux

1. **Install Docker Engine** with the guide for your distro: [Ubuntu or Debian](https://docs.docker.com/engine/install/ubuntu/), or [Fedora or RHEL](https://docs.docker.com/engine/install/fedora/). Then add yourself to the docker group, so you don't need `sudo` for every command:

   ```bash
   sudo usermod -aG docker $USER
   newgrp docker
   ```

2. **Start Qdrant:**

   ```bash
   docker run -d \
     --name qdrant \
     -p 6333:6333 \
     -p 6334:6334 \
     -v qdrant_storage:/qdrant/storage \
     qdrant/qdrant
   ```

3. **Check it runs** with `curl http://localhost:6333`, or open `http://localhost:6333/dashboard`.

Stop it with `docker stop qdrant`, start it with `docker start qdrant`, and `docker rm qdrant` takes the box away while your data stays in the `qdrant_storage` volume.

To upgrade:

```bash
docker pull qdrant/qdrant
docker stop qdrant
docker rm qdrant

docker run -d \
  --name qdrant \
  -p 6333:6333 \
  -p 6334:6334 \
  -v qdrant_storage:/qdrant/storage \
  qdrant/qdrant
```

## macOS

1. **Install Docker Desktop** for Mac from [docker.com](https://www.docker.com/products/docker-desktop/), Apple Silicon or Intel. Open it, and wait until it has finished starting.
2. **Start Qdrant and check it runs**, with the exact same commands as on [Linux](#linux), steps 2 and 3.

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
      - qdrant_storage:/qdrant/storage
    restart: unless-stopped

volumes:
  qdrant_storage:
    name: qdrant_storage
```

In that folder, `docker compose up -d` starts it, and `docker compose down` stops it. With `restart: unless-stopped`, it also starts again when your computer does.

The `volumes:` part at the bottom is the same `qdrant_storage` volume the commands above use. So you can switch between Compose and `docker run`, and your data comes along.

## Why a Docker volume, not a folder

A Docker volume lives inside Docker, right next to Qdrant. A Windows folder doesn't. Docker has to pass every read and write across to Windows, and Qdrant's way of writing doesn't survive that trip.

Think of writing on a whiteboard during a video call. You write a line, and you take it for granted it's on the board. But the other side only sees what made it through the call, and when the call drops, the last lines never arrived. Qdrant writes the same way: straight into its files, trusting that every byte landed. Through a Windows folder, some of them don't. After a restart, part of what Qdrant stored reads back as zeros.

From then on, Qdrant can't read that part. Searching or listing the collection fails, and VectFox shows "Qdrant's stored data is damaged". VectFox can NOT repair it, because the damage is in Qdrant's own files. Qdrant's own docs say the same thing: Docker on Windows with a mounted folder is known to lose data, and they tell you to use a Docker volume.

A network share has the exact same problem, and so does a power cut while Qdrant is writing. So keep Qdrant's data on a disk of the machine Qdrant runs on. On an Unraid NAS, that means `/mnt/cache/...`, not `/mnt/user/...`.

## Qdrant already keeps its data in a Windows folder?

If your Qdrant was started with `-v C:\qdrant\qdrant_storage:/qdrant/storage`, or any other Windows folder, move the data into the volume once. Then use the commands above from then on:

```powershell
docker stop qdrant
docker rm qdrant
docker volume create qdrant_storage
docker run --rm -v C:\qdrant\qdrant_storage:/from -v qdrant_storage:/to alpine cp -a /from/. /to/
```

The last line starts a tiny box (`alpine`) that copies everything from the folder into the volume, then goes away. Put your own folder in place of `C:\qdrant\qdrant_storage`. Then start Qdrant with [Windows](#windows) step 2, and check your collections are there in VectFox's Database Browser.

The copy takes the files as they are. So a collection VectFox already called damaged is still damaged after the move. Delete it in the Database Browser and vectorize it again. Once everything works, you can delete the old folder.

## Point VectFox at it

On VectFox's **Core** page, under **Vector backend**, pick **Qdrant** and leave **Use Qdrant Cloud** off. **Host** starts at `127.0.0.1`, which is your own computer, and **Port** at `6333`. So leave them, unless Qdrant runs on another machine or you changed the port above.

Don't forget the Similharity plugin. VectFox talks to Qdrant through it, so Qdrant alone is not enough. [Install](install.md#3-install-the-similharity-plugin) shows how.

[Back to Install](install.md) · [Back to the README](../../README.md)
