# Cinema API — ДЗ №4

NestJS REST API кінотеатру з PostgreSQL, TypeORM migrations, JWT access authentication, opaque refresh-token rotation, ролями `user`/`admin` і транзакційним бронюванням місць. Це продовження HW2: база залишається міграційною, але тепер керування та бронювання захищені автентифікацією.

## Швидкий запуск

Потрібні Node.js 22.13+ і Docker Compose v2.

```bash
npm ci
cp .env.example .env                 # відредагуйте локальні значення

docker compose up -d --wait
npm run migration:run
npm run seed                          # створює admin + demo data
npm run start:dev
```

API: <http://localhost:3000>; Swagger UI: <http://localhost:3000/docs>; OpenAPI JSON: <http://localhost:3000/docs-json>.
`npm run seed` запускається тільки після міграцій. Демонстраційні записи використовують стабільні UUID та `ON CONFLICT DO NOTHING`, тож повторний seed не очищує й не перезаписує їхні дані. Адміністратор із `ADMIN_EMAIL` оновлюється окремо: роль встановлюється як `admin`, а bcrypt-хеш пароля синхронізується з поточним `ADMIN_PASSWORD`, навіть якщо цю адресу зареєстрували раніше. Інші облікові записи seed не змінює. На порожній базі створюються два фільми, два зали, чотири сеанси на чотири різні майбутні UTC-дати та одне бронювання адміністратора.

Зупинка без втрати даних: `docker compose down`. `docker compose down -v` видаляє volume і всі дані.

## Конфігурація

Повний безпечний шаблон — у [`.env.example`](.env.example). Не комітьте `.env` і не використовуйте навчальні значення в production.

| Змінна | Призначення |
| --- | --- |
| `PORT`, `NODE_ENV` | порт і режим NestJS |
| `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `DB_DATABASE` | PostgreSQL |
| `JWT_SECRET` | секрет підпису JWT; задайте довгий випадковий рядок |
| `ACCESS_TOKEN_TTL_MINUTES` | час життя access token у хвилинах |
| `REFRESH_TOKEN_TTL_DAYS` | час життя refresh token у днях |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | локальні seed-облікові дані адміністратора |

`ADMIN_PASSWORD` ніколи не виводиться в лог і не зберігається у відкритому вигляді. Після seed логін виконується цими значеннями. Змініть їх у власному `.env`; реальні секрети не додавайте до репозиторію.

## Міграції та seed

```bash
npm run migration:show
npm run migration:run
npm run seed
npm run migration:revert       # лише на disposable/test DB
```

Міграції — єдине джерело схеми; `synchronize` не використовується. Seed не видаляє користувачів. Для `ADMIN_EMAIL` він гарантує роль `admin` і оновлює хеш пароля за `ADMIN_PASSWORD`; перед запуском seed використовуйте лише очікувані локальні значення цих змінних. Демонстраційні записи створюються за стабільними ідентифікаторами. Для повторного seed майбутні дати обчислюються від поточної дати, тому не застарівають.

## Автентифікація та авторизація

1. `POST /auth/login` з `{"email":"...","password":"..."}` повертає JWT access token і opaque refresh token.
2. Передавайте access token як `Authorization: Bearer <accessToken>`.
3. `POST /auth/refresh` приймає `{"refreshToken":"..."}` і ротує opaque refresh token. Старий токен після успішної ротації вважається використаним.
4. `POST /auth/logout` вимагає access bearer і приймає той самий body; він відкликає refresh token лише для поточного користувача.
5. `GET /auth/me` повертає поточного користувача.

Помилки логіну навмисно не розрізняють невідомий email і неправильний пароль. Невідомий або повторно використаний refresh token відхиляється з `401`; прострочений токен також відхиляється, але цей локальний REST Client сценарій не називає довільний fixture простроченим. Доступ до адміністративних операцій (`POST/PATCH/DELETE /films`, `POST/DELETE /halls`, `POST /showings`, `GET /showings/:id/bookings`, `GET /bookings`) вимагає ролі `admin`; звичайний користувач отримує `403`. Створення й скасування власного бронювання вимагає автентифікації; чуже бронювання не можна скасувати.

## Маршрути

| Метод | Маршрут | Доступ | Основні відповіді |
| --- | --- | --- | --- |
| POST | `/auth/register` | public | 201, 400, 409 |
| POST | `/auth/login` | public | 200, 400, 401 |
| POST | `/auth/refresh` | public | 200, 400, 401 |
| POST | `/auth/logout` | bearer | 204, 400, 401, 404 |
| GET | `/auth/me` | bearer | 200, 401 |
| POST/PATCH/DELETE | `/films`, `/films/:id` | admin | 201/200/204, 400, 403, 404, 409 |
| GET | `/films`, `/films/:id` | public | 200, 400, 404 |
| POST/DELETE | `/halls`, `/halls/:id` | admin | 201/204, 400, 403, 404, 409 |
| GET | `/halls`, `/halls/:id` | public | 200, 400, 404 |
| POST | `/showings` | admin | 201, 400, 403 |
| GET | `/showings`, `/showings/:id` | public | 200, 400, 404 |
| GET | `/showings/:id/seats` | public | 200, 400, 404 |
| POST | `/showings/:id/bookings` | bearer | 201, 400, 401, 404, 409 |
| DELETE | `/bookings/:id` | bearer/owner or admin | 204, 400, 401, 403, 404 |
| GET | `/bookings` | admin | 200, 401, 403 |
| GET | `/showings/:id/bookings` | admin | 200, 401, 403, 404 |
| GET | `/bookings/my` | bearer | 200, 401 |

Public reads are `GET /films`, `GET /films/:id`, `GET /halls`, `GET /halls/:id`, `GET /showings`, `GET /showings/:id`, and `GET /showings/:id/seats`. Showing filters remain `filmId`, `date` (UTC `YYYY-MM-DD`), `page`, `limit`, and `sort`.

## Формат помилок

Глобальний фільтр повертає JSON `{statusCode, timestamp, path, message, error}`. Валідація може мати масив `message`. Неочікувані помилки мають 500 із загальним повідомленням; SQL і секрети не потрапляють у відповідь.

`requests.http` містить позитивні запити та representative cases із route spec: invalid email, short password, duplicate email, ignored registration role, indistinguishable bad login, unknown/reused refresh, logout without/invalid bearer and wrong-owner refresh, `/me` 401, admin 403, unauthenticated/other-user booking failures, 404, showing validation/filter errors, booking conflicts, and HW2 regression cases. VS Code REST Client captures IDs, the registered email, and tokens from named responses; ручні resource UUID/token не потрібні. Усі запити розділені власними `###` markers і виконуються зверху вниз.

## Що змінилося порівняно з HW2

HW2 мав публічне керування та бронювання. HW4 додає users, bcrypt password hashing, JWT access tokens, opaque refresh-token rotation, logout/revocation, `GET /auth/me`, ownership бронювання, role guard для admin routes, `/bookings/my`, seed admin account і захищені REST examples. Міграції, PostgreSQL constraints, UTC schedule filtering та транзакційне бронювання з HW2 збережено.

## Вправи для перевірки

- Перевірити, що повторний `npm run seed` не створює дублікати й не змінює чужі записи.
- Перевірити, що access token не приймається після expiry, а refresh rotation не приймає старий token вдруге (`401`).
- Увійти як звичайний користувач і перевірити `403` на admin route та `403` при скасуванні чужого booking.
- Запустити два паралельні booking-запити на те саме місце: лише один має завершитися успішно.
- Перевірити фільтри showings, неправильні UUID/date/page/limit/sort, FK `404` та конфлікти видалення `409`.

## Перевірка

```bash
npm run build
npm run lint
npm test -- --runInBand
```

Для локальної перевірки REST Client спочатку виконайте команди з розділу «Швидкий запуск», переконайтеся, що API слухає `http://localhost:3000`, а в `.env` задані `ADMIN_EMAIL` і `ADMIN_PASSWORD`; після цього відкрийте `requests.http` у VS Code REST Client та виконайте запити згори вниз. Для e2e використовуйте окрему базу, що закінчується на `_test`; не запускайте destructive migration tests на робочому `.env`.
