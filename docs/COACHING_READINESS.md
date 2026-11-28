# Coach and trainee functionality

Reviewed and tested on 2026-11-28. The agreed order is core coaching, then payments, then AI. This pass changes core coaching only.

## Feature checklist

| Feature           | Current behavior                                                                                  | Verification                                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Accounts          | Coach/trainee registration, login, password reset, email verification, 2FA and passkeys           | Automated authentication tests; browser login/logout as both roles                                           |
| Coach profiles    | Create, publish, browse and filter public profiles                                                | Automated tests; browser directory and profile checks                                                        |
| Trainee intake    | Goals, experience, measurements, limitations and consent                                          | Automated marketplace and profile tests                                                                      |
| Coaching requests | Request, accept, decline, withdraw, switch and end                                                | Automated lifecycle and authorization tests; browser request and acceptance                                  |
| Training plans    | Exercise library, coach exercises, templates, days, sets, reps, notes, activation and archiving   | Automated plan tests; browser template copy, save, activate and delivery to trainee                          |
| Workout logging   | Record completed sets, reps, weight, date, duration, effort and notes; view history and adherence | Automated workout tests; browser session logged by trainee and viewed by coach                               |
| Weekly check-ins  | Submit measurements and reflections; coach reviews and sends feedback into chat                   | Automated integration tests; browser submission, review and feedback                                         |
| Messaging         | Coach/trainee chat, periodic refresh, older-message pagination and load-error recovery            | Automated API and authorization tests; browser sending, history loading and an incoming reply without reload |
| Progress          | Trainee measurement charts; coach training history and adherence                                  | Automated data tests; browser coach training view                                                            |
| Notifications     | In-app notices for coaching events                                                                | Automated notification tests; browser notices observed                                                       |

## Problems fixed in this pass

- Enforced the email-verification middleware by making the user model implement the verification contract. New registrations now receive a verification notification. Onboarding and the intended coach link continue after verification.
- Changed chat history to return the newest messages in chronological order, with validated `before` and `limit` parameters. Existing array responses remain compatible with other screens.
- Added 50-message chat pages and a Load older messages button to both chat screens. Open chats periodically refresh, and coach conversation previews refresh too.
- Added loading/error/retry states for chat history and errors for the coach conversation list. Send controls prevent repeated submits while sending.
- Restricted planned workout submissions to exercises in the selected day. Free sessions can use the shared library and the current coach's private exercises.
- Removed former coaches' plans from the current-plan lookup after a coaching relationship ends or changes. Trainees retain logged session history.
- Replaced the hardcoded No check-in yet value in the coach trainee list with the latest check-in date.
- Separated locally saved check-in drafts by account, handled unavailable browser storage, connected measurement labels to inputs, and refreshed cached trainee check-ins after submission.
- Redirected expired JSON sessions back to login.
- Made the marketplace demo seeder initialize coach trials so seeded coaches appear in the directory.

## Automated checks

- `php artisan test --compact`: **275 passed, 1,359 assertions** (264 tests before this pass).
- `php vendor/bin/phpstan analyse --no-progress`: passed, no errors.
- `php vendor/bin/pint --test`: passed.
- `npm run types:check`: passed.
- `npm run check`: passed, no formatting or lint errors.
- `npm run build`: passed.
- `git diff --check`: passed.

The new regression tests are in `tests/Feature/CoreCoachingReadinessTest.php`. The PHP checks required execution outside the restricted process because its Windows file-readability checks reported readable project files as unreadable. Tests use SQLite in memory.

## Browser walkthrough

All writes used a separate local QA database at `storage/framework/testing/qa.sqlite`, with mail transport set to `array` and AI/Telegram credentials unset. No real messages, payments or AI calls were made.

1. Signed in as Nima, opened the active plan, completed a set and saved a workout with duration and a note.
2. Submitted Nima's weekly check-in and sent a trainee chat message.
3. Signed in as Sara, saw the check-in and workout, sent check-in feedback and a separate chat reply, and verified the trainee list's latest check-in value.
4. Signed in as unassigned trainee Leila, found Sara in the directory and submitted a request.
5. Signed in as Sara, accepted Leila, created a plan from a template, saved notes and activated it.
6. Signed back in as Leila and verified the assigned plan and its exercises.
7. Seeded 60 chat-history fixtures in QA, loaded the newest 50 and then the older 10 through the interface. Added a simulated coach reply to QA while the page stayed open and observed it arrive without a reload.

The local QA app runs at `http://127.0.0.1:8010`. Development-only demo logins are `sara@fitnessos.test` (coach), `nima@fitnessos.test` and `leila@fitnessos.test` (trainees), with password `password`. The QA launcher and fixtures are ignored files under `storage/framework/testing`; normal app data and `.env` were not changed.

## Remaining work before a real-user pilot

- Configure and verify actual email delivery for verification, invitations and password resets. Local mail configuration does not deliver real email. Existing unverified accounts will now be asked to verify.
- Complete a mobile-device walkthrough and test interrupted connections, expired sessions during form entry and slow-server behavior. This pass used a desktop browser and is not a load test.
- Decide the first pilot's scope. Nutrition, coach progress/revenue demonstrations, content/resources and several business/settings tabs still contain sample content; they should be clearly identified or removed from the pilot navigation.
- Add workout draft recovery before relying on the app through interrupted gym connections. The workout logger currently has no persistent recovery for an unfinished session.
- Add explicit duration/distance tracking if timed exercises and cardio are part of the pilot. Current plan prescriptions accept text such as 30s, but logged sets store numeric repetitions and weight.
- Check production configuration, HTTPS, backups, scheduler and restore procedures on the actual hosting environment.

Payments and AI integration work remains deferred until the core pilot scope is agreed and these operational checks are complete. Existing payment and AI tests run with fakes; no live payment/provider verification was performed here.
