# Inkspace

A drawing app that runs in the browser and saves your work locally. No account or server is needed.

- Pressure-sensitive brush and eraser, layers, undo/redo, zoom and rotation, resizing and cropping
- Several open documents, and a library of your projects
- Autosave in the browser, `.inkproj` project files and PNG export

Built with Vue 3 and a Rust/WebAssembly brush, which falls back to Canvas 2D. An optional Spring Boot backend is included, but the UI does not use it yet: the cloud dialog is a demo and sends nothing to a server.

## Run it

**App only** (Node.js 22):

```sh
cd frontend
npm ci
npm run dev
```

**Full stack** (Docker):

```sh
cp .env.example .env
docker compose up --build --wait
```

Both open at http://localhost:5173. Stop the full stack with `docker compose down`.

The values in `.env.example` are for local development only. Read the [security notes](docs/limits-and-security.md) before you deploy.

## Your drawings

Projects live in this browser, so clearing its website data deletes them. Export `.inkproj` files as backups.

## Contributing

Turn on the Git hooks once per clone:

```sh
git config core.hooksPath .githooks
```

Then check your frontend changes from `frontend/`:

```sh
npm run lint
npm run format:check
npm run build
npm test
```

## Documentation

- [Development guide](docs/development.md): hot reload with the backend, the WASM brush, all tests, health checks and troubleshooting
- [Codebase map](docs/codebase-map.md): what each folder holds and where to start
- [Limits and security notes](docs/limits-and-security.md)
- [Diagrams and feature backlog](docs/README.md)
