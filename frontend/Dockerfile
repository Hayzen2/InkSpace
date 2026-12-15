# Build the Rust brush into WebAssembly. The browser runs it locally.
FROM rust:1-bookworm AS wasm
RUN rustup target add wasm32-unknown-unknown \
    && cargo install wasm-pack --version 0.15.0 --locked
WORKDIR /src
COPY rust/ink-brush ./rust/ink-brush
RUN cd rust/ink-brush && wasm-pack build --release --target web --out-dir /wasm-dist

FROM node:22-alpine AS web-build
WORKDIR /app
COPY frontend/package*.json ./
RUN npm install --no-audit --no-fund
COPY frontend/ ./
COPY --from=wasm /wasm-dist/ ./public/wasm/
RUN npm run build

FROM nginx:stable-alpine
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=web-build /app/dist/ /usr/share/nginx/html/
EXPOSE 80
