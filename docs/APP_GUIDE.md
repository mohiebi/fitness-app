# FitnessOS — Visual guide to the app

**Architecture · Interface design · Features · Data · Operations**

> Based on the checked-out source on **15 December 2026**. This describes what the repository implements; it does not certify that integrations are configured or deployed. Diagrams render in GitHub and Markdown viewers with Mermaid support. Paths are relative to the repository root.

FitnessOS connects trainees with coaches and gives them a shared place for training plans, workout logs, weekly check-ins and messages. Coaches pay the platform for trainee capacity. The interface is Persian-first and right-to-left, with English support.

## 1. The product at a glance

```mermaid
flowchart LR
    V[Visitor] --> P[Public website]
    P --> D[Find a coach]
    D --> R[Register and verify email]
    R --> T[Trainee app]
    R --> C[Coach dashboard]
    T <-->|Plans, check-ins and messages| C
    C --> B[Capacity subscription]
    B --> A[Admin payment review]
    C -. Optional .-> TG[Telegram coach bot]
    C -. Optional .-> AI[AI drafts for coach review]
    classDef public fill:#e0f2fe,stroke:#0284c7,color:#082f49
    classDef coaching fill:#ecfccb,stroke:#65a30d,color:#1a2e05
    classDef optional fill:#f3e8ff,stroke:#9333ea,color:#3b0764
    class P,D,R public
    class T,C,B,A coaching
    class TG,AI optional
```

| Person         | Main entry            | What they do                                                                  |
| -------------- | --------------------- | ----------------------------------------------------------------------------- |
| Visitor        | `/`, `/coaches`       | Browse coaches, read profiles and reviews, contact the platform               |
| Trainee        | `/app`                | Request coaching, follow a plan, log workouts, check in and message a coach   |
| Coach          | `/dashboard`          | Manage trainees, requests, programs, feedback, appointments and subscriptions |
| Platform admin | `/dashboard/payments` | Review transfer receipts; access admin contact messages                       |

**Code vocabulary:** a trainee is stored as a user with `role = client`. Coaches use `coach`; platform admins use `admin`. `/portal` sends a signed-in user to the appropriate app. Admins can enter coach routes, but individual actions still apply their ownership checks.

## 2. System architecture

The app is a **Laravel monolith with React interfaces**: one repository and backend own the business rules and database. The browser handles interactive screens; Laravel validates and stores their changes.

```mermaid
flowchart TB
    subgraph Browser[Browser]
        F[FitnessOS React app<br/>Public site, dashboard, trainee app]
        I[Inertia React pages<br/>Authentication and account settings]
    end
    subgraph App[Laravel application]
        H[Blade HTML entry point]
        W[Web routes and middleware<br/>Session, CSRF, verified email, roles, throttles]
        C[Controllers<br/>Validate requests and return responses]
        S[Domain services<br/>Coaching, plans, billing, reports, AI, Telegram]
        M[Eloquent models and query builder]
        N[Notifications]
    end
    DB[(Relational database<br/>SQLite by default)]
    PUB[Public files<br/>Coach photos]
    PRIV[Private files<br/>Payment receipts]
    MAIL[Configured mail transport]
    TG[Telegram API<br/>Optional]
    AI[AI provider<br/>Optional]
    H --> F
    F <-->|JSON requests under /fitnessos| W
    I <-->|Inertia requests| W
    W --> C --> S --> M --> DB
    C --> PUB
    S --> PRIV
    S --> N
    N --> MAIL
    N --> DB
    N -.-> TG
    S -.-> AI
    TG -. Webhook .-> W
```

| Layer                       | Technology                        | Responsibility                                              | Start reading                                                                                                 |
| --------------------------- | --------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Product frontend            | React 19 + TypeScript             | Interactive public, coach and trainee screens               | [`resources/js/fitnessos`](../resources/js/fitnessos)                                                         |
| Navigation and server state | TanStack Router + TanStack Query  | File-based routes, cached requests, refresh after mutations | [`router.tsx`](../resources/js/fitnessos/router.tsx), [`lib/api.ts`](../resources/js/fitnessos/lib/api.ts)    |
| Auth/settings frontend      | Inertia 3 + React                 | Laravel-driven account pages                                | [`resources/js/pages`](../resources/js/pages), [`routes/settings.php`](../routes/settings.php)                |
| Backend                     | Laravel 13 / PHP 8.3+             | Authentication, authorization, validation and domain rules  | [`routes/web.php`](../routes/web.php), [`app/Services`](../app/Services)                                      |
| Persistence                 | Eloquent + Laravel query builder  | Relational records, transactions and row locks              | [`app/Models`](../app/Models), [`database/migrations`](../database/migrations)                                |
| UI system                   | Tailwind CSS 4 + Radix primitives | Tokens, responsive layouts, dialogs, tabs and forms         | [`fitnessos.css`](../resources/css/fitnessos.css), [`components/ui`](../resources/js/fitnessos/components/ui) |
| Build pipeline              | Vite 8 through Vite+              | React compilation, CSS, route generation, production assets | [`vite.config.ts`](../vite.config.ts)                                                                         |
| Authentication              | Laravel Fortify                   | Login, registration, reset, verification, 2FA and passkeys  | [`config/fortify.php`](../config/fortify.php)                                                                 |

### How a browser action becomes a saved change

```mermaid
sequenceDiagram
    actor Coach
    participant UI as React screen
    participant API as lib/api.ts
    participant Route as Laravel middleware/controller
    participant Service as Domain service
    participant DB as Database
    Coach->>UI: Accept a coaching request
    UI->>API: Send POST request
    API->>Route: Same-origin session cookie + CSRF token
    Route->>Route: Verify identity, role, input and ownership
    Route->>Service: CoachingLifecycle.accept
    Service->>DB: Transaction: lock records and check capacity
    DB-->>Service: Save coaching and current-coach pointer
    Service-->>Route: Result and notification side effects
    Route-->>UI: JSON response
    UI->>UI: Refresh affected cached queries
```

The FitnessOS browser API uses session cookies, rather than a separate bearer-token API. Its fetch helper handles JSON/FormData, validation errors and expired sessions. Chat uses periodic refresh and older-message pagination; the current implementation does not require WebSockets.

## 3. Screen and navigation map

```mermaid
flowchart TB
    Root[FitnessOS] --> Public[Public]
    Root --> Coach[Coach dashboard]
    Root --> Trainee[Trainee app]
    Root --> Account[Account pages]
    Public --> P1[Home and coach directory]
    Public --> P2[Coach profile and reviews]
    Public --> P3[About, resources, contact]
    Coach --> C1[Today, trainees and requests]
    Coach --> C2[Workout plans and exercise library]
    Coach --> C3[Check-ins and messages]
    Coach --> C4[Profile, calendar and reports]
    Coach --> C5[Billing and optional AI/Telegram]
    Trainee --> T1[Today and workout logger]
    Trainee --> T2[Check-in and progress]
    Trainee --> T3[Messages and my coach]
    Trainee --> T4[Intake profile]
    Account --> A1[Register, login, verification]
    Account --> A2[Profile, password, 2FA, passkeys]
```

| Screen group            | Representative URLs                                               | Backend area                                                         |
| ----------------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------- |
| Marketplace             | `/coaches`, `/coaches/{slug}`                                     | `CoachDirectoryController`, `CoachProfileController`, `CoachReviews` |
| Coaching relationships  | `/dashboard/requests`, `/app/coach`                               | `CoachingController`, `CoachingLifecycle`                            |
| Trainees                | `/dashboard/clients`, `/dashboard/clients/{id}`, `/app/profile`   | `FitnessOsClientController`, `TraineeProfileController`              |
| Programs and sessions   | `/dashboard/workouts`, `/app/workout`                             | `TrainingPlans`, `WorkoutPlanController`, `WorkoutLogController`     |
| Communication           | `/dashboard/messages`, `/app/messages`, check-in screens          | `FitnessOsActivityController`, `CoachInbox`, `Notifier`              |
| Business                | `/dashboard/calendar`, `/dashboard/reports`, `/dashboard/billing` | `CoachCalendar`, `CoachReports`, `CoachSubscriptions`                |
| Platform payment review | `/dashboard/payments`                                             | `PaymentReviewController`, `SubscriptionPayments`                    |
| Coach assistant         | `/dashboard/ai`                                                   | `CoachAssistant`, `TraineeBriefing`, `DraftModel`                    |

## 4. Interface design

The stylesheet calls the visual direction **“Sprint Circuit”**: a dark sports palette with lime highlights, energetic public pages and calmer daily work screens. These are implemented styles, rather than a proposed redesign.

### Visual language

| Design element     | Current treatment                                         | Purpose                                          |
| ------------------ | --------------------------------------------------------- | ------------------------------------------------ |
| Background         | Deep blue-black / ink                                     | A consistent dark canvas                         |
| Cards and sidebar  | Slightly lighter dark surfaces and subtle borders         | Separate sections without competing with actions |
| Primary action     | Bright sprint lime                                        | Highlight the main action and active navigation  |
| Supporting accents | Aqua, orange, yellow                                      | Charts and selected visual emphasis              |
| Attention/error    | Coral                                                     | Draw attention to errors and destructive actions |
| Shape              | Rounded cards; base radius `1rem`                         | Shared rhythm across cards, inputs and controls  |
| Typography         | Self-hosted Vazirmatn for Persian                         | Readable Persian text and numerals               |
| Motion             | Gradients, glow, speed lines and marquees on public pages | Sports identity; reduced-motion CSS is included  |

Source of truth: [`resources/css/fitnessos.css`](../resources/css/fitnessos.css). Colors are semantic CSS variables in OKLCH, mapped to Tailwind utilities; components should use tokens such as `bg-card` and `text-primary`.

### Layout patterns — schematic, not screenshots

```text
COACH ON DESKTOP                       TRAINEE ON MOBILE
┌───────────────────────────────┐     ┌─────────────────────┐
│ Header / page title / alerts  │     │ Page title / notices│
├───────────────────────┬───────┤     ├─────────────────────┤
│ Main work area        │ Nav   │     │ Today's plan        │
│                       │       │     │ ┌─────────────────┐ │
│ ┌───────┐ ┌─────────┐ │ Today │     │ │ Workout card    │ │
│ │ Counts│ │ Requests│ │ People│     │ └─────────────────┘ │
│ └───────┘ └─────────┘ │ Plans │     │ Check-in / progress │
│                       │ Chat  │     │ Main action         │
│ Table / editor / chat │ ...   │     ├─────────────────────┤
└───────────────────────┴───────┘     │ Today Workout ...   │
       RTL sidebar shown right       └─────────────────────┘
```

| UX rule           | Implementation                                                                                                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Persian first     | `APP_LOCALE=fa`, RTL document direction, Persian digits and Jalali date formatting                                                                                             |
| English supported | `APP_LOCALE=en`; frontend strings go through `t()`, server strings through `__()`                                                                                              |
| Layout mirrors    | Logical spacing classes and Radix `DirectionProvider`                                                                                                                          |
| Shared app shell  | Desktop sidebar, responsive navigation and trainee mobile tabs                                                                                                                 |
| Clear feedback    | Loading, empty, retry/error and busy states on core workflows                                                                                                                  |
| Reusable controls | Shared cards, badges, buttons, dialogs, tabs, inputs and labels                                                                                                                |
| Charts            | Recharts; distinguish real trainee/check-in data from demo coach progress screens                                                                                              |
| Draft recovery    | Check-ins and unfinished workouts are saved per account in browser storage; workout drafts also belong to a specific plan/day and are cleared after saving or explicit discard |

Frontend translations live in [`locales/fa.ts`](../resources/js/fitnessos/locales/fa.ts); server translations live in [`lang/fa.json`](../lang/fa.json) and [`lang/fa`](../lang/fa). Localization tests flag missing translations. Reusable UI primitives do not, by themselves, mean the entire app has passed an accessibility audit.

## 5. Feature inventory and implementation status

**Legend:** ✅ persisted application behavior · 🔌 implemented, requires integration configuration · 🧪 sample/preview content · ◐ mixed real and demo behavior. These labels describe source implementation, not production readiness.

| Area               | Features                                                                                | Status                                                                |
| ------------------ | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Accounts           | Role selection, login/logout, password reset, email verification, 2FA, passkeys         | ✅ Real accounts; mail delivery needs configuration                   |
| Marketplace        | Published coach profiles, filters, photos, availability, ratings and verification badge | ✅                                                                    |
| Coach onboarding   | Profile readiness, publishing and checklist dismissal/restoration                       | ✅                                                                    |
| Trainee intake     | Goals, experience, measurements, limitations and consent                                | ✅                                                                    |
| Coaching lifecycle | Request, accept, decline, withdraw, switch and end; direct invitations                  | ✅                                                                    |
| Exercise library   | Shared exercises plus coach-owned private exercises                                     | ✅                                                                    |
| Training plans     | Templates, days, exercises, sets/reps/rest/weight/notes; activate and archive           | ✅                                                                    |
| Workout logs       | Completed sets, repetitions, weight, duration, effort, notes and session history        | ✅                                                                    |
| Check-ins          | Measurements, habits/reflections, coach review and feedback in chat                     | ✅                                                                    |
| Messages           | Coach/trainee conversations, unread notices, polling and 50-message history pages       | ✅                                                                    |
| Trainee progress   | Charts derived from stored check-in measurements                                        | ✅                                                                    |
| Coach reports      | Trainee counts, retention, requests, adherence, check-in review and ratings             | ✅; revenue is not tracked here                                       |
| Calendar           | Coach appointments plus sessions, check-ins and other coaching activity                 | ✅                                                                    |
| Reviews            | 1–5 stars after the minimum coaching period, coach reply, CLI moderation                | ✅                                                                    |
| Billing            | Individual capacity or ten-slot bundle, receipts, admin review, renewals and limits     | ✅; real destination card required                                    |
| Notifications      | In-app notifications; selected events also sent by email/Telegram                       | ✅ / 🔌                                                               |
| Telegram           | Coach linking, inbox, requests, check-ins, trainees, drafts, billing and digests        | 🔌 Optional                                                           |
| AI assistance      | Draft chat replies, check-in feedback and training plans for coach approval             | 🔌 Optional; disabled without provider credentials                    |
| Nutrition          | Coach nutrition and trainee meal screens                                                | 🧪 Sample meals, not a complete nutrition system                      |
| Coach progress     | Separate `/dashboard/progress` screen                                                   | 🧪; real training/adherence data exists on trainee detail and reports |
| Content/resources  | Content studio, public resources and trainee resources                                  | 🧪 Sample content                                                     |
| Dashboard settings | Demo business/settings controls alongside a real Telegram integration panel             | ◐; real account settings are under `/settings/*`                      |
| Operations         | Preflight, health checks, database backups, scheduler heartbeat, alerts                 | ✅; hosting must run/configure them                                   |

The explicit preview-route list is in [`components/app-shell.tsx`](../resources/js/fitnessos/components/app-shell.tsx). Several demo screens import [`lib/mock-data.ts`](../resources/js/fitnessos/lib/mock-data.ts). A visible navigation item is not proof of a complete backend workflow.

## 6. Core user journeys

### A. Start, switch or end coaching

```mermaid
stateDiagram-v2
    [*] --> Requested: Trainee submits request
    Requested --> Active: Coach accepts; capacity available
    Requested --> Declined: Coach declines
    Requested --> Withdrawn: Trainee withdraws
    Active --> Ended: Either side ends coaching
    Active --> Ended: New coach accepts a switch
    Declined --> [*]
    Withdrawn --> [*]
    Ended --> [*]
```

`CoachingLifecycle` owns these transitions. A trainee can have at most one active coaching and one pending request. Acceptance checks subscription/capacity, closes the prior coaching when switching, and updates `users.coach_id` inside a transaction. Direct invitations enter the active state through the same service's `startDirect` path.

**History boundary:** ending coaching removes the former coach's access to current-trainee workflows. The trainee retains their intake, check-in history and logged sessions. Former-coach plans are excluded from the current-plan lookup.

### B. Deliver training and feedback

```mermaid
flowchart LR
    E[Shared/private exercise library] --> P[Coach builds plan<br/>or copies template]
    P --> A[Activate for trainee<br/>Archive previous active plan]
    A --> W[Trainee follows workout day]
    W --> L[Save session and sets]
    L --> R[Coach sees history<br/>and adherence]
    Q[Trainee weekly check-in] --> F[Coach reviews]
    F --> M[Feedback sent into chat]
    R --> P
    M --> P
```

Workout logs preserve exercise-name snapshots so history survives later edits or deletion of plan references. Adherence compares logged sessions with the active plan's training-day count in rolling seven-day windows. Check-ins record values such as weight, waist, sleep, steps, energy, hunger and reflections.

### C. Pay for trainee capacity

| Offer            | Capacity                 | Default price / 30 days                |
| ---------------- | ------------------------ | -------------------------------------- |
| Individual slots | Selected count, 1–1,000  | **299,000 toman × count**              |
| Bundle           | Up to 10 active trainees | **2,392,000 toman** — price of 8 slots |
| New-coach trial  | 10 trainees              | 14 days by default                     |

The bundle saves **598,000 toman (20%)** against ten individual slots. Prices are integer toman. `FITNESSOS_TRAINEE_PRICE` controls the unit price; the bundle is calculated as eight unit prices.

```mermaid
flowchart TB
    C[Coach chooses capacity] --> Q[Server calculates amount<br/>and saves order snapshot]
    Q --> P[Pending order<br/>Show card, amount and reference]
    P --> X[Canceled by coach]
    P --> B[Coach transfers money outside app]
    B --> U[Upload receipt<br/>JPEG, PNG or PDF up to 5 MB]
    U --> S[Submitted for review]
    S --> V{Admin checks<br/>actual bank transfer}
    V -->|Approve| A[Paid<br/>Apply stored capacity once]
    V -->|Reject with reason| R[Rejected<br/>Show reason to coach]
```

- The app records and reviews card-to-card transfers; it does not move money or verify bank settlement automatically.
- Only one open order is allowed per coach; matching repeated requests reuse it.
- Receipts use private storage and authenticated downloads for their owner/admins.
- Submitted receipts cannot be overwritten or canceled. Late receipt/cancel requests cannot reopen a paid order.
- Same-capacity renewals preserve remaining paid time. Changing capacity during an active paid period requires support; proration is not implemented.
- Capacity cannot be below the current active-trainee count. Acceptance and invitations enforce the effective subscription/profile limit.
- Expiry blocks new trainees and hides the coach from discovery; existing coaching access remains.
- Existing Starter/Pro records remain supported for history, but new public checkout offers the two capacity options above.

Implementation and rollout details: [PAYMENTS.md](PAYMENTS.md).

### D. Use optional AI with coach review

```mermaid
flowchart LR
    C[Coach requests a draft] --> T[TraineeBriefing<br/>Intake, plan, recent activity and chat]
    T --> D[DraftModel interface]
    D --> O[OpenAI-compatible endpoint]
    D --> A[Anthropic provider]
    O --> S[Stored AI draft<br/>Model and token counts]
    A --> S
    S --> R{Coach reviews}
    R -->|Edit and approve| M[Chat reply or check-in feedback]
    R -->|Approve plan| P[Draft workout plan]
    P --> E[Coach edits and activates]
    R -->|Discard| X[Discarded]
```

AI code already exists, even though live AI adoption is a separate rollout decision. It is coach-facing and disabled without configured provider credentials. Briefings omit account email/details but do include sensitive intake and activity information. The default daily draft allowance is 60 per coach. Plan output is constrained to exercises the coach may use. Tests replace provider calls with fakes; code presence is not evidence that a live provider has been tested.

### E. Coach from Telegram

```text
Dashboard integration panel
          │ one-use, hashed link token (15-minute expiry)
          ▼
Linked private Telegram chat
          │
          ├── Today / trainees / pending requests
          ├── Messages / check-ins / coach replies
          ├── AI drafts → explicit coach approval
          ├── Subscription / transfer receipt review
          └── Notification preferences / scheduled morning digest
          │
          ▼
Same Laravel services and ownership checks as the dashboard
```

The Telegram integration uses Telegraph and a webhook protected by `VerifyTelegramSecret`. Coach actions re-check record ownership, duplicate updates are dropped, and the coach bot ignores group chats. Trainees use the web app. Digest hours use the configured Telegram timezone, defaulting to `Asia/Tehran`.

## 7. Data model

### People and coaching

```mermaid
erDiagram
    USERS ||--o| COACH_PROFILES : "coach profile"
    USERS ||--o| TRAINEE_PROFILES : "trainee intake"
    USERS ||--o{ COACHINGS : "as coach"
    USERS ||--o{ COACHINGS : "as trainee"
    COACHINGS ||--o| COACH_REVIEWS : "one review per relationship"
    USERS ||--o{ FITNESSOS_CHECKINS : "trainee and coach links"
    USERS ||--o{ FITNESSOS_MESSAGES : "coach, trainee and sender links"
    USERS ||--o{ CALENDAR_EVENTS : "coach appointments"
```

Both coaches and trainees are rows in `users`. `coachings` stores relationship history; nullable `users.coach_id` is the current-coach pointer. Check-ins and messages use query-builder access in parts of the app, so there is not necessarily an Eloquent model for every table. The diagram groups several user foreign keys into one labeled relationship for readability.

### Training, billing and optional integrations

```mermaid
erDiagram
    USERS ||--o{ WORKOUT_PLANS : "coach owns; trainee optionally assigned"
    WORKOUT_PLANS ||--o{ PLAN_DAYS : contains
    PLAN_DAYS ||--o{ PLAN_EXERCISES : prescribes
    EXERCISES ||--o{ PLAN_EXERCISES : references
    USERS ||--o{ WORKOUT_LOGS : "trainee logs"
    WORKOUT_LOGS ||--o{ WORKOUT_LOG_SETS : contains
    USERS ||--o| COACH_SUBSCRIPTIONS : "current subscription"
    USERS ||--o{ SUBSCRIPTION_PAYMENTS : "payment history"
    USERS ||--o{ AI_DRAFTS : "coach and trainee links"
    USERS ||--o| TELEGRAM_ACCOUNTS : "linked coach chat"
```

| Record                              | Important behavior                                                                  |
| ----------------------------------- | ----------------------------------------------------------------------------------- |
| `workout_plans`                     | Nullable trainee means template; activation controls the trainee's current plan     |
| `exercises`                         | Nullable coach means shared exercise; coach-owned entries are private to that coach |
| `workout_logs` / `workout_log_sets` | Session history plus exercise snapshots; plan/day references may become null        |
| `coach_subscriptions`               | Trial end, paid end, plan and saved trainee capacity                                |
| `subscription_payments`             | Server-priced order snapshot, review status, reference and receipt metadata         |
| `ai_drafts`                         | Draft content/plan, kind, status, model, usage and result reference                 |
| `notifications`                     | In-app event notices                                                                |

These are simplified relationship maps, not an exhaustive schema: session/cache/queue tables, contact inquiries, passkeys, Telegraph tables and some foreign keys are omitted. Migrations are the schema source of truth.

## 8. Backend boundaries and security

```text
Untrusted input
      │
      ▼
Session authentication → Verified email → Role checks → Rate limits
      │
      ▼
Controller validation → Record ownership → Domain rules
      │
      ▼
Transactions / locks → Database + appropriate file storage
```

| Boundary                     | What the implementation does                                                                  |
| ---------------------------- | --------------------------------------------------------------------------------------------- |
| Browser writes               | CSRF token plus same-origin session cookie                                                    |
| Private coaching data        | Current relationship and ownership checks; role alone does not grant another coach's trainees |
| Coaching and billing changes | Services use database transactions and locks for relevant transitions                         |
| Receipt access               | Private local disk; authenticated owner/admin download; storage paths omitted from summaries  |
| Public assets                | Coach photos use public storage exposed by `storage:link`                                     |
| Production responses         | Configurable CSP with nonce, HSTS, frame restriction, `nosniff` and referrer policy           |
| Abuse controls               | Account ceiling plus tighter limits on individual write actions                               |
| Optional integrations        | Provider secrets remain server-side; Telegram webhook/link validation                         |

## 9. Running the application

```mermaid
flowchart TB
    Browser[Browser] --> Web[Web server / PHP Laravel process]
    Assets[Built JS, CSS and fonts<br/>public/build] --> Browser
    Web --> DB[(Database)]
    Web --> Files[Public and private file storage]
    Web --> Queue[(Configured queue backend)]
    Worker[Queue worker<br/>for queued work] --> Queue
    Cron[Scheduler<br/>schedule:run every minute] --> Tasks[Heartbeat, reminders,<br/>Telegram digest and database backup]
    Tasks --> DB
    Tasks --> Backup[Backup files / configured backup disk]
    Monitor[Uptime monitor] --> Health[GET /health]
    Health --> Web
```

This shows runtime responsibilities, not a requirement for separate machines. SQLite is the local default; Laravel also supports configured MySQL/MariaDB or PostgreSQL connections. Do not assume every side effect runs through the queue: the delivery path depends on the code and queue configuration.

| Runtime concern                        | Where to configure/read                                                                                          |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| App URL, locale, database, mail, queue | `.env` using [`.env.example`](../.env.example); corresponding `config/*` files                                   |
| Capacity price and destination card    | `FITNESSOS_TRAINEE_PRICE`, `PAYMENT_CARD_NUMBER`, `PAYMENT_CARD_HOLDER`                                          |
| AI provider                            | [`config/services.php`](../config/services.php), [`AppServiceProvider`](../app/Providers/AppServiceProvider.php) |
| Telegram                               | `TELEGRAM_*`, [`config/fitnessos.php`](../config/fitnessos.php)                                                  |
| Schedules                              | [`routes/console.php`](../routes/console.php)                                                                    |
| Readiness and diagnostics              | `php artisan fitnessos:preflight`, `/health`; Laravel also exposes `/up`                                         |
| Database backups                       | `fitnessos:backup`, `fitnessos:backup:verify`, `BACKUP_DISK`, retention settings                                 |

The scheduler runs heartbeat checks each minute, Telegram digests hourly, renewal reminders at 09:00 and database backups at 03:10. Digest selection uses its own configured timezone; other schedule times follow Laravel's configured scheduling timezone. Database backups do **not** substitute for backing up uploaded photos and private receipts.

For installation and development commands, use the [README setup guide](../README.md#local-setup). Configure working email before inviting real users: a local log/array mailer does not deliver verification or invitation emails.

## 10. Repository map and safe extension points

```text
Fitness/
├── app/
│   ├── Http/Controllers/       Request validation and responses
│   ├── Http/Middleware/        Roles, headers and webhook protection
│   ├── Models/                 Eloquent records and relationships
│   ├── Services/
│   │   ├── CoachingLifecycle   Coaching state transitions
│   │   ├── TrainingPlans       Plan management and adherence
│   │   ├── CoachInbox          Messages and check-in feedback
│   │   ├── CoachSubscriptions  Capacity, trials and renewals
│   │   ├── Payments/           Orders, receipts and approval
│   │   ├── Ai/                 Briefing, providers and coach drafts
│   │   ├── Telegram/           Coach bot, screens, push and digests
│   │   └── Operations/         Health, backups, preflight and alerts
│   └── Notifications/          Notification delivery
├── config/                     Integration and application settings
├── database/migrations/        Schema and changes over time
├── resources/
│   ├── css/fitnessos.css       Product design tokens and styles
│   ├── js/fitnessos/
│   │   ├── routes/             Product screens
│   │   ├── components/         App shells and reusable controls
│   │   ├── lib/                API, auth, formatting and shared types
│   │   └── locales/fa.ts       Persian frontend translations
│   ├── js/pages/               Inertia auth/account screens
│   └── views/fitnessos.blade.php
├── routes/web.php              Page URLs and JSON endpoints
├── routes/settings.php         Account settings
├── routes/console.php          Operations commands and schedules
├── tests/Feature/              Workflow, ownership and regression tests
└── docs/                       Product and implementation guides
```

| If extending…               | Change these together                                                                                             |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Coaching requests/switching | `CoachingLifecycle`, controller, dashboard/trainee screen, lifecycle tests                                        |
| Workouts                    | `TrainingPlans` / workout controllers, plan/log models and migrations, editor/logger, plan/log tests              |
| Check-ins or chat           | Activity controller / `CoachInbox`, both role interfaces, notification behavior, integration tests                |
| Pricing/capacity            | `CoachSubscriptions`, `SubscriptionPayments`, billing UI, Telegram billing, payment tests                         |
| AI                          | `DraftModel` and provider implementation, briefing/schema, review UI, fake-provider tests                         |
| A new persisted screen      | Migration/model or query layer, validation/ownership, routes, frontend API/types, translations and workflow tests |

Keep business rules in the existing domain services so browser, Telegram and CLI entry points follow the same rules. Let the Vite plugin regenerate `routeTree.gen.ts`; do not edit it manually.

## 11. Verification and current limits

| Check                         | Command                |
| ----------------------------- | ---------------------- |
| Complete repository CI checks | `composer ci:check`    |
| Backend workflow tests        | `php artisan test`     |
| PHP static analysis           | `composer types:check` |
| PHP formatting                | `composer lint:check`  |
| Frontend formatting/lint      | `npm run check`        |
| TypeScript                    | `npm run types:check`  |
| Production assets             | `npm run build`        |

CI runs the repository checks through GitHub Actions. Relevant suites include coaching lifecycle/readiness, plans/logging, per-trainee billing, authentication, AI fakes, Telegram, localization and operations. No fresh application test run is implied by this documentation update; dated validation reports are in [COACHING_READINESS.md](COACHING_READINESS.md) and [PAYMENTS.md](PAYMENTS.md).

| Remaining limitation                            | Practical effect                                                                                                                       |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Demo nutrition/content/resources/coach progress | These screens need backend/product work before being treated as complete features                                                      |
| Manual card-transfer verification               | An admin must compare the receipt with the actual bank transaction                                                                     |
| No prorated mid-period capacity changes         | Support handles upgrades/downgrades during active paid periods                                                                         |
| Browser-local workout recovery                  | Drafts survive refresh on this browser; cross-device recovery is not available, and restricted/full browser storage shows a warning    |
| Numeric workout set logging                     | Dedicated time/distance tracking is not implemented                                                                                    |
| Optional external services                      | Real email, Telegram and AI behavior depends on deployment/configuration and live verification                                         |
| Browser upload rollout check                    | Payment documentation records a stalled file-picker tool; integration tests cover uploads, but the manual browser upload check remains |
| Device and hosting readiness                    | Mobile, connection-loss, backup restore and production configuration checks still matter before a pilot                                |

### Source references

- [README — setup, features and operations](../README.md)
- [Routes — permissions and entry points](../routes/web.php)
- [Design tokens](../resources/css/fitnessos.css) and [app shell](../resources/js/fitnessos/components/app-shell.tsx)
- [Domain services](../app/Services) and [database migrations](../database/migrations)
- [Coaching readiness report](COACHING_READINESS.md) and [payment guide](PAYMENTS.md)
