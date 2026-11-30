# syntax=docker/dockerfile:1.7
#
# csms-auth — OAuth2 SPA container.
#
# One image serves any installation: branding and the OAuth 2.0 client come at
# run time from the signed manifest. Vite bakes VITE_* vars into the bundle at
# build time: VITE_CLIENT_ID / VITE_SCOPE apply only when the manifest names no
# client, and VITE_API_HOST stays empty for same-origin.
#
# Base images come from Docker Hub by default — exactly as before. Passing
# --build-arg REGISTRY=<host>/base redirects every FROM below to a mirror, which
# is what the Russian build contour does: it must reach no registry abroad.
ARG REGISTRY=docker.io/library

FROM ${REGISTRY}/node:22-alpine AS builder

ARG VITE_API_HOST=
ARG VITE_CLIENT_ID=
ARG VITE_SCOPE=
ARG VITE_APP_TITLE=Apostol
ARG VITE_APP_LOGO=/assets/logo.svg
ARG VITE_GOOGLE_CLIENT_ID=
ARG VITE_DEFAULT_LOCALE=en

ENV VITE_API_HOST=${VITE_API_HOST} \
    VITE_CLIENT_ID=${VITE_CLIENT_ID} \
    VITE_SCOPE=${VITE_SCOPE} \
    VITE_APP_TITLE=${VITE_APP_TITLE} \
    VITE_APP_LOGO=${VITE_APP_LOGO} \
    VITE_GOOGLE_CLIENT_ID=${VITE_GOOGLE_CLIENT_ID} \
    VITE_DEFAULT_LOCALE=${VITE_DEFAULT_LOCALE}

WORKDIR /app
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ .
RUN npm run build

# ─────────────────────────────────────────────────────────────

FROM ${REGISTRY}/nginx:stable-alpine AS app

COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 3000
