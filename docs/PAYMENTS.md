# Coach capacity payments

Coaches pay FitnessOS for capacity. Trainees do not pay through this flow.

## Pricing

| Purchase           | Capacity                | Price per 30 days             |
| ------------------ | ----------------------- | ----------------------------- |
| Individual slots   | Selected count, 1–1,000 | 299,000 toman × count         |
| Ten-trainee bundle | 10 active trainees      | 2,392,000 toman (8 × 299,000) |

The bundle saves 598,000 toman, or 20%. `FITNESSOS_TRAINEE_PRICE` controls the unit price; the bundle is always calculated as eight unit prices. All money is stored as integer toman. Checkout ignores browser-supplied amounts and limits.

An order stores its price, unit price, quantity, capacity and period. Approval applies that stored capacity, even if configuration changes before review. Only one open order is allowed per coach. Matching repeated requests reuse the existing order; a different order requires completing or canceling the current one.

## Receipt workflow

1. The coach chooses capacity at `/dashboard/billing` and creates an order.
2. The app shows the exact amount, card number, holder and order reference.
3. The coach transfers money outside the app and uploads a JPEG, PNG or PDF receipt, up to 5 MB.
4. The receipt is stored on the private local disk. Only the owner and admins can download it through authenticated routes. Paths are not exposed in API responses.
5. An admin uses `/dashboard/payments`, downloads the receipt, and verifies the amount against the actual bank transfer.
6. Approval requires an explicit confirmation and activates the subscription once. Rejection requires a reason, which appears in the coach's payment history. The receipt itself does not prove that money arrived; an admin must check the transfer.

Pending orders can be canceled. Submitted receipts cannot be canceled or overwritten. Paid/rejected/canceled orders cannot be reopened by a late receipt or stale cancel request. Order updates and activation use transactions and locks.

With Telegram configured, the coach may submit the receipt there instead. The existing admin-chat approval flow uses the same payment service. A payment cannot be reassigned to another chat once claimed. Telegram's billing menu offers individual slots based on current usage/capacity and the ten-slot bundle; the dashboard supports a custom slot count.

## Capacity and renewals

- New coaches receive the existing 14-day trial with a 10-trainee limit. `FITNESSOS_TRIAL_DAYS` controls trial length.
- A purchase starts a new 30-day paid period after a trial or expired subscription. Renewing the same capacity extends from the current paid end date.
- Capacity changes during an active paid period currently require support. Prorated upgrades and scheduled downgrades are not implemented. Checkout explains this before requesting a transfer.
- A quote cannot have fewer slots than the coach's current active trainees. This is checked again during approval.
- Accepted coaching requests and direct invitations enforce the purchased limit. Ending a coaching relationship frees a slot. The coach's own profile limit still applies if lower.
- Expiry prevents new trainees and hides the coach from discovery. Existing trainees retain coaching access.
- Legacy Starter/Pro subscriptions and historical payments remain readable. They are not available in new public checkout.

## Setup

Run `php artisan migrate` for the added billing columns. Set:

```dotenv
FITNESSOS_TRAINEE_PRICE=299000
PAYMENT_CARD_NUMBER=your-platform-card-number
PAYMENT_CARD_HOLDER="Your account holder name"
```

Use an existing platform admin account for receipt review. Ensure the private local storage directory is persistent and backed up; database-only backups do not include receipt files. Configure actual mail delivery for approval/rejection notices. Missing card settings disable checkout and show a support message.

Telegram is optional. To enable it, retain the bot token, username, webhook secret and admin-chat settings described in the README. No online payment gateway is integrated in this phase.

For a transfer already verified outside the UI:

```bash
php artisan fitnessos:payments:confirm REFERENCE
php artisan fitnessos:subscription:grant coach@example.com per_trainee --quantity=3 --days=30
php artisan fitnessos:subscription:grant coach@example.com bundle_10 --days=30
```

## Verification

- Full backend suite: 295 tests passed, 1,448 assertions.
- New payment tests cover pricing, bundle capacity, tampered inputs, validation, repeat requests, private receipts, JPEG/PNG/PDF handling, role boundaries, approval/rejection, stale updates, renewal dates and capacity enforcement.
- PHPStan, TypeScript, frontend checks, PHP formatting and production build were checked during implementation; final results are recorded in the PR.
- Local browser checks verified pricing, order creation, card instructions, review status and admin approval/history, using fake card details and a synthetic receipt in an isolated QA database.
- The browser file-chooser tool stalled before file selection completed. JPEG/PNG/PDF upload handling was verified by HTTP integration tests; the QA receipt was submitted through the application service for the admin UI walkthrough. A manual browser upload check remains before rollout.
- No real transfers, production receipts, gateway calls or live Telegram calls were used in testing.
