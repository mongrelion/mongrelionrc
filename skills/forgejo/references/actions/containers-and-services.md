# Containers and sidecar services

Both keys belong to a **job**. They are backed by Docker/Podman (or LXC for some
container settings) and run alongside the job's steps.

## `container`

### `container.image`

```yaml
runs-on: docker
container:
  image: alpine:3.20
```

- **Docker/Podman:** the runner does the equivalent of `docker run <image>`; once
  downloaded, images are **never updated**. Pin by digest for reproducibility
  (e.g. `debian:docker://node@sha256:...` rather than `debian:docker://node:lts`).
- ⚠️ Many actions require `node`; custom images without node may break them.
- **LXC:** `image: debian:bookworm` sets template + release.

### `container.env`

Environment variables in the container. **Ignored for LXC.**

### `container.credentials`

Registry auth for pulling the image (same as `docker login`):

```yaml
container:
  image: registry.example.com/my-image:latest
  credentials:
    username: 'root'
    password: ${{ secrets.REGISTRY_PASS }}
```

**Ignored for LXC.**

### `container.volumes`

Equivalent to `docker run --volume`. ⚠️ Restricted to the volume list configured on the
runner. **Ignored for LXC.**

### `container.options`

Additional `docker run` options (string):

```yaml
container:
  image: alpine:3.20
  options: --memory 256m --hostname myhost --tmpfs /scratch
```

Supported: `--volume`, `--tmpfs`, `--hostname` (except Forgejo Runner 6.0.x/6.1.x),
`--memory` (requires runner 11.2.0+). `--volume` is restricted to the runner's configured
list; `--memory` cannot exceed `[container].options` in the runner config.
**Ignored for LXC.**

## `services` — sidecar containers

```yaml
jobs:
  test:
    runs-on: docker
    services:
      pgsql:
        image: postgres:15
        env:
          POSTGRES_DB: test
          POSTGRES_PASSWORD: postgres
      redis:
        image: redis:7
        options: --health-cmd "redis-cli ping" --health-interval 5s
    steps:
      - run: PGPASSWORD=postgres psql -h pgsql -U postgres -c '\dt' test
      - run: redis-cli -h redis ping
```

Services are reachable by their service key as hostname (`pgsql`, `redis`).

Per-service keys:

| Key | Description |
|-----|-------------|
| `image` | Container image location |
| `cmd` | Command + args, equivalent to `[COMMAND] [ARG…]` |
| `credentials.username` / `credentials.password` | Registry auth |
| `env` | Env vars (equivalent to `--env`) |
| `options` | `docker run` options (see below) |
| `volumes` | Volumes (equivalent to `--volume`), restricted to runner config |
| `ports` | Port mappings |

Service `options` support: `--volume`, `--tmpfs`, `--hostname`, `--memory` (requires
runner 11.2.0+), `--health-cmd`, `--health-interval`, `--health-retries`,
`--health-timeout`, `--health-start-period`, `--no-healthcheck`.

> Volumes for both `container` and `services` must be on the runner's configured
> allow-list — a mount that works locally may be silently unavailable on CI.

## Related

- Job keys and matrices: [`jobs.md`](jobs.md)
- Step syntax: [`steps.md`](steps.md)
- Integration-test template: [`templates.md`](templates.md#services-and-integration-test)
