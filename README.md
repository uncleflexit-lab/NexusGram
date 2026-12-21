# Nexus

Nexus — открытый мобильный мессенджер для Android с собственным backend, авторизацией и личными чатами в реальном времени.

## Возможности

- Регистрация и вход по имени, юзернейму и паролю
- Редактирование имени, юзернейма, описания и фото профиля
- Поиск пользователей и создание личных чатов
- История сообщений и доставка в реальном времени через WebSocket
- SQLite-хранилище без внешней базы данных
- Собственный интерфейс и логотип Nexus

## Структура

```text
backend/     Node.js API, SQLite и WebSocket
android/web/ Мобильный клиент на Vite и Capacitor
```

## Быстрый запуск backend

```bash
cd backend
npm ci
npm start
```

API слушает `0.0.0.0:3001`. База SQLite создаётся в `backend/data/nexus.db`.

Для production обязательно задайте собственный случайный `JWT_SECRET` и используйте HTTPS. Пример переменных окружения: [`backend/.env.example`](backend/.env.example).

## Сборка Android

```bash
cd android/web
npm ci
npm run build
npx cap sync android
cd android
./gradlew assembleDebug
```

APK появится в `android/web/android/app/build/outputs/apk/debug/` после успешной сборки Android-компонентов.

GitHub Actions автоматически собирает APK при отправке изменений в `main`. Собранный APK доступен в артефактах workflow на вкладке **Actions**.

## GitHub Pages

Сборка веб-клиента поддерживает путь GitHub Pages (`/NexusGram/`):

```bash
cd android/web
npm ci
GITHUB_PAGES=true npm run build
```

Сайт пока не опубликован. Для private-репозитория GitHub Pages зависит от плана аккаунта и требует включения в **Settings → Pages**.

GitHub Pages хостит только статический клиент. Для чатов нужен отдельно запущенный backend с публичным HTTPS URL; укажите его кнопкой «Адрес сервера» на экране входа.

Для эмулятора Android backend доступен по адресу `http://10.0.2.2:3001`. На физическом устройстве задайте адрес backend через кнопку «Адрес сервера» на экране входа.

## Безопасность и ограничения

- Пароли хранятся в виде bcrypt-хешей.
- Регистрация не запрашивает номер телефона; телефон не используется для входа или в профиле.
- Push-уведомления и сквозное шифрование ещё не реализованы.
- Для публикации в интернет нужен reverse proxy с TLS, резервное копирование SQLite и постоянный секрет JWT.

## Лицензия

MIT
