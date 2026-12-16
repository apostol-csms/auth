[![en](https://img.shields.io/badge/lang-en-green.svg)](README.md)

Фронтенд сервера авторизации
-

OAuth2-фронтенд для [AuthServer](../README.ru-RU.md) — переиспользуемое Vue 3 + Vite SPA, поставляемое вместе с модулем.

Обзор
-

Это приложение предоставляет пользовательский интерфейс аутентификации для любого проекта, построенного на **Apostol CRM**[^crm]. Оно обеспечивает вход, регистрацию, восстановление пароля и экран согласия OAuth2 — всё через `HttpOnly`-cookies без какого-либо управления токенами в JavaScript.

### Страницы

| Маршрут | Страница | Назначение |
|---------|----------|-----------|
| `/login` | LoginPage | Вход по логину/паролю, вход через Google |
| `/register` | RegisterPage | Подтверждение email 6-значным кодом |
| `/recover` | RecoverPage | Сброс пароля через email |
| `/authorize` | AuthorizePage | Экран согласия OAuth2 (поток authorization code) |
| `/error` | ErrorPage | Понятное отображение ошибок |

### Запросы авторизации

`/authorize` принимает `client_id`, `redirect_uri` и `response_type` (все обязательны), `scope`, `state`, `access_type`, `prompt`, `max_age`, `code_challenge` и `code_challenge_method`. Пара PKCE проходит через вход и согласие без изменений: экран её не разбирает, для этого нужен сервер с поддержкой PKCE. Посетитель без сессии может попасть и на `/login` с той же строкой запроса: после входа экран продолжает запрос. Кнопка «Разрешить» отправляет запрос формой в `POST /oauth2/consent` вместе с новым случайным `consent_token`, который экран также кладёт в cookie `__Host-CT`; сервер записывает согласие и перенаправляет на `redirect_uri` с кодом. Кнопка «Отклонить» отправляет ту же форму в `POST /oauth2/deny`: сервер так же проверяет клиента, `redirect_uri`, `scope` и `consent_token`, ничего не записывает и перенаправляет на `redirect_uri` с `error=access_denied` и `state` запроса. Если проверка не прошла, например адреса нет в списке клиента, браузер попадает на страницу ошибки, а не в приложение. Для этого нужен сервер с обоими методами, а экран должен отдаваться по HTTPS (или на `localhost`) с того же origin, что и `/oauth2/`. Экран перечисляет запрошенный `scope`; без него сервер согласие не записывает.

Если сервер передал подсказку `provider` на `/login`, экран открывает провайдера тем же способом, что и кнопка входа. Для этого нужен полный запрос приложения и совпадение имени с записью из `GET /oauth2/providers`. В остальных случаях доступна обычная форма. Экран удаляет подсказку из текущей записи истории, чтобы при возврате к ней открылась форма.

Если провайдер вернул ошибку (например, человек отменил вход), дальнейшее зависит от того, кто выбрал провайдера:

- **Приложение, подсказкой.** Для запроса с `response_type=code` экран ставит ещё и куку `__Host-OAuthRequest`: `login` (значение `state`, отправленное провайдеру), `client_id`, `redirect_uri` и `state`, если приложение его прислало, в кодировке `URLSearchParams`; срок — 30 минут. Сервер, который поддерживает эту куку, сверяет адрес со списком клиента и возвращает приложению `error` и `state`. Значение длиннее 2048 байт не сохраняется: тогда человек видит `/error`, как после кнопки.
- **Человек, кнопкой.** Экран стирает эту куку, а сервер показывает `/error`.

На `/error` ссылка «Вернуться ко входу» открывает форму с тем же запросом приложения, если провайдера открыли из этой вкладки не более чем за пять минут до страницы ошибки; иначе открывается обычная форма.

Если в списке `prompt` есть `secret`, экран показывает только форму входа по паролю: без кнопок провайдеров и ссылок на восстановление пароля и регистрацию, а подсказка `provider` не действует.

Экран отправляет браузер только на `redirect_uri` следующих форм (чтобы получить код, адрес должен также быть в списке клиента на сервере):

| Форма | Пример |
|-------|--------|
| `https:` | `https://app.example.com/callback` |
| `http:` на loopback-интерфейсе | `http://127.0.0.1/callback` |
| Своя схема с точкой в имени (RFC 8252 §7.1) | `com.example.app:/callback` |

### Стек технологий

| Библиотека | Версия |
|------------|--------|
| Vue | 3.5+ |
| Vite | 8+ |
| Vue Router | 5 |
| vue-i18n | 11 |
| TypeScript | 5.9+ |
| SCSS | (sass 1.98+) |

Интеграция в другой проект
-

Фронтенд — это **общий компонент** модуля AuthServer. Когда `./configure` клонирует `module-AuthServer` в ваш проект, директория `frontend/` идёт вместе с ним. Каждый проект собирает свой экземпляр с проектно-специфичной конфигурацией.

### Шаг 1. Установка зависимостей и сборка

```bash
cd backend/src/modules/Workers/AuthServer/frontend
npm install
```

Создайте файл `.env` с настройками вашего проекта:

```env
# Хост API — оставьте пустым для same-origin (рекомендуется)
VITE_API_HOST=

# OAuth2 client ID (из conf/oauth2/*.json, приложение "web").
# Экран берёт client_id и scope из подписанного манифеста (блок `oauth`);
# VITE_CLIENT_ID и VITE_SCOPE действуют, если клиент там в манифесте не назван.
VITE_CLIENT_ID=your-web-client-id

# OAuth2 scope
VITE_SCOPE=api

# Брендинг
VITE_APP_TITLE=Название вашего приложения
VITE_APP_LOGO=/assets/logo.svg

# Вход через Google (необязательно — оставьте пустым, чтобы скрыть кнопку)
VITE_GOOGLE_CLIENT_ID=

# Локаль по умолчанию (en или ru)
VITE_DEFAULT_LOCALE=ru
```

Сборка:

```bash
npm run build    # результат → dist/
```

### Шаг 2. Настройка nginx

Фронтенд должен обслуживаться как same-origin прокси — nginx отдаёт статическое SPA и проксирует API-запросы на бэкенд Апостол. Это полностью устраняет проблемы с CORS.

Пример серверного блока nginx:

```nginx
server {
    listen 443 ssl;
    server_name auth.example.com;

    ssl_certificate     /etc/letsencrypt/live/auth.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/auth.example.com/privkey.pem;

    root /var/www/auth;
    index index.html;

    # SPA: все маршруты → index.html
    location / {
        try_files $uri $uri/ /index.html;
    }

    # Проксирование OAuth2 и API на бэкенд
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

    # Заголовки безопасности
    add_header X-Frame-Options "DENY" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'" always;
}
```

> **Важно:** в `location /oauth2/` строка `proxy_set_header Origin "https://$host"` обязательна — бэкенд проверяет `Origin` по `javascript_origins` в конфиге OAuth2-провайдера. В `location /api/` её не ставьте: там до бэкенда должен дойти собственный `Origin` браузера — бэкенд проверяет его на запросах, изменяющих данные.

### Шаг 3. Настройка бэкенда

Добавьте `auth.example.com` в `javascript_origins` в конфиге OAuth2-провайдера (`conf/oauth2/*.json`):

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

Добавьте конфиг сайта для поддомена авторизации (`conf/sites/auth.json`):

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

Эти маршруты указывают AuthServer, куда перенаправлять браузер при потоках OAuth2 (например, `GET /oauth2/authorize` перенаправляет на `/login`).

### Шаг 4. Деплой

Скопируйте содержимое `dist/` в document root nginx:

```bash
cp -r dist/* /var/www/auth/
```

Или в Docker добавьте стадию сборки в Dockerfile:

```dockerfile
FROM node:22-alpine AS auth-builder
WORKDIR /app
COPY backend/src/modules/Workers/AuthServer/frontend/ .
COPY .env.auth .env
RUN npm ci && npm run build

FROM nginx:stable-bookworm
COPY --from=auth-builder /app/dist /var/www/auth
```

Разработка
-

```bash
npm run dev      # dev-сервер на localhost:3100
                 # проксирует /oauth2/ и /api/ на localhost:8080
```

Добавление локали
-

1. Скопируйте `src/i18n/en.json` в `src/i18n/<локаль>.json`
2. Переведите все строки
3. Зарегистрируйте локаль в `src/i18n/index.ts`

Структура проекта
-

```
frontend/
├── public/             # Статические ресурсы (логотип, favicon)
├── src/
│   ├── assets/styles/  # SCSS (переменные, базовые стили, auth)
│   ├── components/     # LoginForm, RegisterForm, RecoverForm, ConsentScreen, GoogleButton, AppBranding
│   ├── composables/    # useAuth (вход/регистрация/восстановление), useOAuth (поток согласия)
│   ├── i18n/           # JSON-файлы локалей + настройка
│   ├── pages/          # Страницы маршрутов (LoginPage, RegisterPage, RecoverPage, AuthorizePage, ErrorPage)
│   ├── config.ts       # Чтение переменных VITE_*
│   ├── router.ts       # Конфигурация Vue Router
│   ├── types.ts        # TypeScript-интерфейсы
│   ├── main.ts         # Точка входа приложения
│   └── App.vue         # Корневой компонент
├── index.html
├── vite.config.ts
├── tsconfig.json
└── package.json
```

[^crm]: **Apostol CRM** — шаблон-проект построенный на фреймворках [A-POST-OL](https://github.com/apostoldevel/libapostol) (C++20) и [PostgreSQL Framework for Backend Development](https://github.com/apostoldevel/db-platform).
