[![ru](https://img.shields.io/badge/lang-ru-green.svg)](README.ru-RU.md)

Auth Server Frontend
-

OAuth2 authentication frontend for [AuthServer](../README.md) — a reusable Vue 3 + Vite SPA that ships with the module.

Overview
-

This application provides the user-facing authentication UI for any project built on **Apostol CRM**[^crm]. It handles login, registration, password recovery, and OAuth2 authorization consent — all through `HttpOnly` cookies with zero token management in JavaScript.

### Pages

| Route | Page | Purpose |
|-------|------|---------|
| `/login` | LoginPage | Username/password sign-in, Google sign-in |
| `/register` | RegisterPage | Email verification with 6-digit code |
| `/recover` | RecoverPage | Password reset via email |
| `/authorize` | AuthorizePage | OAuth2 consent screen (authorization code flow) |
| `/error` | ErrorPage | User-friendly error display |

### Authorization requests

`/authorize` takes `client_id`, `redirect_uri` and `response_type` (all required), `scope`, `state`, `access_type`, `prompt`, `max_age`, `code_challenge` and `code_challenge_method`. The PKCE pair is carried unchanged through sign-in and consent: the screen does not interpret it, that takes a server with PKCE support. A visitor without a session may also arrive at `/login` with the same query: after sign-in the screen continues the request. "Allow" submits the request as a form to `POST /oauth2/consent` together with a fresh random `consent_token`, which the screen also keeps in the `__Host-CT` cookie; the server records the consent and redirects to `redirect_uri` with the code. "Deny" submits the same form to `POST /oauth2/deny`: the server makes the same checks of the client, `redirect_uri`, `scope` and `consent_token`, records nothing and redirects to `redirect_uri` with `error=access_denied` and the `state` of the request. If a check fails, for example the client has not registered the address, the browser goes to the error page and not to the application. That takes a server with both endpoints, and the screen must be served over HTTPS (or `localhost`) from the same origin as `/oauth2/`. The screen lists the requested `scope`; the server does not record consent for a request without one.

When the server passes a `provider` hint to `/login`, the screen opens that provider using the same flow as its sign-in button. This requires a complete application request and a matching name from `GET /oauth2/providers`. Otherwise the sign-in form stays available. The screen consumes the hint in the current history entry so returning to it shows the form.

What happens when the provider returns an error (the person cancelled, for example) depends on who chose the provider:

- **The application, with the hint.** For a request with `response_type=code` the screen also sets the `__Host-OAuthRequest` cookie: `login` (the `state` sent to the provider), `client_id`, `redirect_uri` and, if the application sent one, `state`, encoded with `URLSearchParams`; it lives for 30 minutes. A server that supports this cookie checks the address against the client's registered list and returns `error` and `state` to the application. A value longer than 2048 bytes is not stored: the person then sees `/error`, as after a button.
- **The person, with a button.** The screen erases that cookie, and the server shows `/error`.

On `/error`, "Back to Sign In" opens the form with the same application request if this tab opened the provider no more than five minutes before the error page; otherwise it opens the plain form.

When the `prompt` list contains `secret`, the screen shows the password form alone: no provider buttons, no password recovery or registration links, and a `provider` hint is ignored.

The screen sends the browser to a `redirect_uri` of these shapes only (to receive a code the address must also be on the client's registered list on the server):

| Shape | Example |
|-------|---------|
| `https:` | `https://app.example.com/callback` |
| `http:` on the loopback interface | `http://127.0.0.1/callback` |
| Private-use scheme with a period (RFC 8252 §7.1) | `com.example.app:/callback` |

### Technology stack

| Library | Version |
|---------|---------|
| Vue | 3.5+ |
| Vite | 8+ |
| Vue Router | 5 |
| vue-i18n | 11 |
| TypeScript | 5.9+ |
| SCSS | (sass 1.98+) |

Integration into another project
-

The frontend is a **shared component** of the AuthServer module. When `./configure` clones `module-AuthServer` into your project, the `frontend/` directory comes with it. Each project builds its own instance with project-specific configuration.

### Step 1. Install dependencies and build

```bash
cd backend/src/modules/Workers/AuthServer/frontend
npm install
```

Create a `.env` file with your project settings:

```env
# API host — leave empty for same-origin (recommended)
VITE_API_HOST=

# OAuth2 client ID (from conf/oauth2/*.json, "web" application).
# The screen takes client_id and scope from the signed manifest (`oauth` block);
# VITE_CLIENT_ID and VITE_SCOPE apply when the manifest names no client there.
VITE_CLIENT_ID=your-web-client-id

# OAuth2 scope
VITE_SCOPE=api

# Branding
VITE_APP_TITLE=Your App Name
VITE_APP_LOGO=/assets/logo.svg

# Google sign-in (optional — leave empty to hide the button)
VITE_GOOGLE_CLIENT_ID=

# Default locale (en or ru)
VITE_DEFAULT_LOCALE=en
```

Build:

```bash
npm run build    # output → dist/
```

### Step 2. Configure nginx

The frontend must be served as a same-origin proxy — nginx serves the static SPA and proxies API requests to the Apostol backend. This avoids CORS issues entirely.

Example nginx server block:

```nginx
server {
    listen 443 ssl;
    server_name auth.example.com;

    ssl_certificate     /etc/letsencrypt/live/auth.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/auth.example.com/privkey.pem;

    root /var/www/auth;
    index index.html;

    # SPA: all routes → index.html
    location / {
        try_files $uri $uri/ /index.html;
    }

    # Proxy OAuth2 and API to backend
    location /oauth2/ {
        proxy_pass http://backend:4977;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Origin "https://$host";
    }

    location /api/ {
        proxy_pass http://backend:4977;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Security headers
    add_header X-Frame-Options "DENY" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'" always;
}
```

> **Important:** in `location /oauth2/`, `proxy_set_header Origin "https://$host"` is required — the backend validates `Origin` against `javascript_origins` in the OAuth2 provider config. Do not set it in `location /api/`: there the browser's own `Origin` has to reach the backend, which checks it on requests that change data.

### Step 3. Configure the backend

Add `auth.example.com` to `javascript_origins` in your OAuth2 provider config (`conf/oauth2/*.json`):

```json
{
  "web": {
    "javascript_origins": [
      "https://example.com",
      "https://auth.example.com"
    ]
  },
  "service": {
    "javascript_origins": [
      "https://example.com",
      "https://auth.example.com"
    ]
  }
}
```

Add a site config for the auth subdomain (`conf/sites/auth.json`):

```json
{
  "hosts": ["auth.example.com"],
  "roots": {
    "oauth2.identifier": "/login",
    "oauth2.secret": "/login",
    "oauth2.callback": "/authorize",
    "oauth2.error": "/error"
  }
}
```

These routes tell AuthServer where to redirect the browser during OAuth2 flows (e.g., `GET /oauth2/authorize` redirects to `/login`).

### Step 4. Deploy

Copy `dist/` contents to the nginx document root:

```bash
cp -r dist/* /var/www/auth/
```

Or in Docker, add a build stage to your Dockerfile:

```dockerfile
FROM node:22-alpine AS auth-builder
WORKDIR /app
COPY backend/src/modules/Workers/AuthServer/frontend/ .
COPY .env.auth .env
RUN npm ci && npm run build

FROM nginx:stable-bookworm
COPY --from=auth-builder /app/dist /var/www/auth
```

Development
-

```bash
npm run dev      # dev server on localhost:3100
                 # proxies /oauth2/ and /api/ to localhost:8080
```

Adding a locale
-

1. Copy `src/i18n/en.json` to `src/i18n/<locale>.json`
2. Translate all strings
3. Register the locale in `src/i18n/index.ts`

Project structure
-

```
frontend/
├── public/             # Static assets (logo, favicon)
├── src/
│   ├── assets/styles/  # SCSS (variables, base, auth)
│   ├── components/     # LoginForm, RegisterForm, RecoverForm, ConsentScreen, GoogleButton, AppBranding
│   ├── composables/    # useAuth (login/register/recover), useOAuth (consent flow)
│   ├── i18n/           # Locale JSON files + setup
│   ├── pages/          # Route pages (LoginPage, RegisterPage, RecoverPage, AuthorizePage, ErrorPage)
│   ├── config.ts       # VITE_* env reading
│   ├── router.ts       # Vue Router config
│   ├── types.ts        # TypeScript interfaces
│   ├── main.ts         # App entry point
│   └── App.vue         # Root component
├── index.html
├── vite.config.ts
├── tsconfig.json
└── package.json
```

[^crm]: **Apostol CRM** — a template project built on the [A-POST-OL](https://github.com/apostoldevel/libapostol) (C++20) and [PostgreSQL Framework for Backend Development](https://github.com/apostoldevel/db-platform) frameworks.
