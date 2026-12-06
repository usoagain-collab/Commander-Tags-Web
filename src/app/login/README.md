# Sign-in page (`src/app/login/`)

A static page served from the edge; the card reads `?next`, `?error` and `?mode=signup` in the browser.

| File | What it does |
| --- | --- |
| `page.tsx` | The page shell, with a Suspense fallback |
| `login-panel.tsx` | The card: Sign in or Start building, sends a signed-in visitor on |
| `sign-in-buttons.tsx` | Discord and Google (OAuth, back through `/auth/callback`) |
| `email-sign-in.tsx` | Email and password: sign in, create account, reset link |
| `checkin-optin.tsx` | Start building only: the opt-in box for the monthly check-in email. Leaves a cookie for `/auth/callback` (`src/lib/checkin/optin.ts`) |
