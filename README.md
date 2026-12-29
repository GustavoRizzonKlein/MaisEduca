# 📱 MaisEduca

School management app that connects the school office, teachers and families in one place.

**[Live demo →](https://maiseduca-gamma.vercel.app)**

## Who uses it

Each account has one role, and the app shows only what that role is allowed to see and do:

| Role | What they do |
|---|---|
| **Principal** (`direcao`) | Manages users, classes and students, and links each student to a parent or guardian |
| **Teacher** (`professor`) | Takes attendance, records the children's activities and talks to families |
| **Support teacher** (`apoio`) | Follows the specific students assigned to them |
| **Parent / guardian** (`responsavel`) | Follows their children's day, receives announcements and notifications |

## Features

- **Attendance** per class, with a record for each student
- **Activity schedule** for the children's week
- **Announcements** with read tracking, and **incident reports** for each student
- **Push notifications** on Android, iOS and the web (PWA), with per-user preferences
- **Reports** for the school office
- **Authentication** with password recovery; public sign-up is blocked, so the school creates every account
- **Privacy policy** and **account deletion** pages, as required by the app stores

## Tech stack

| Layer | Technology |
|---|---|
| App | React Native · Expo · Expo Router |
| Language | TypeScript |
| Back-end | Supabase (Auth, PostgreSQL, Edge Functions) |
| Notifications | Expo Notifications · Web Push (VAPID) |
| Web hosting | Vercel |
| Builds | EAS Build |

## Security

Access control is enforced in the database, not only in the app:

- The user's role lives in `app_metadata`, which only the server can change.
- PostgreSQL **Row Level Security** policies limit every table to the rows each role may see.
- Creating and managing accounts goes through the `manage-users` **Edge Function**,
  the only place that uses the service-role key.
- Database constraints guarantee every student always has a responsible adult linked.

See [`supabase/README.md`](supabase/README.md) for details.

## Project structure

```
src/app/           Screens (file-based routing with Expo Router)
  (tabs)/          Home, schedule, students, messages and profile
  direcao/         Principal: users and classes
  professor/       Teacher: classes
  chamada/         Attendance
supabase/
  migrations/      Database schema and access rules
  functions/       Edge Functions: manage-users, send-push
docs/              Guides, e.g. publishing to Google Play
```

## Running locally

Requirements: Node.js 22 or later and a Supabase project.

1. Install the dependencies:

   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env` and fill in your Supabase URL, publishable key and public VAPID key.

3. Apply the migrations in `supabase/migrations` and deploy the Edge Functions:

   ```bash
   supabase db push
   supabase functions deploy manage-users
   supabase functions deploy send-push
   ```

4. Start the app:

   ```bash
   npx expo start
   ```

   Press `w` to open it in the browser, or scan the QR code with **Expo Go**.
