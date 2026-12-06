# Tallyroom — Simple Business Finance Tracker

Tallyroom is a small class project with separate user accounts with login, income/expense CRUD, predefined categories, date/category/type filters, description search, all-time and filtered totals, CSV export, pagination, duplication, basic inventory management, and database backup/restore.

Repository: https://github.com/FwDubbb/CSC-470-SME-PROJECT

## Setup

Install **Node.js 24.10 or later**. No third-party packages, database service, or build step are needed.

```sh
git clone https://github.com/FwDubbb/CSC-470-SME-PROJECT.git
cd CSC-470-SME-PROJECT
npm run dev
```

Open **http://localhost:3000**. Select **Create account** to register or **Sign in** to access an existing account. Signup remains available even when other accounts exist. A new account is signed in automatically and starts with its own empty workspace.

Choose a username of 3-40 letters/digits/dots/underscores/hyphens and a unique password of 15-128 characters. No default password is shipped. Stop with Ctrl+C. The dev command enables server auto-restart; npm start runs without watching files. Node 24.10 may print an experimental SQLite warning.

Existing single-owner databases migrate automatically: existing credentials stay valid and existing transactions/inventory belong to that account. Before migration, a recovery snapshot is saved under data/backups/before-accounts-*.sqlite. Existing sessions are revoked during the upgrade; sign in again. If a legacy database never had an account, its records are assigned to the first account created. New accounts never inherit another registered account's data. Signup also works in HTTPS production configurations; terminal account creation remains optional.

## Usage

- Record income or expenses with an amount, date, category, and optional description (250 characters maximum).
- Edit, cancel unsaved edits, or delete after confirmation. Deletion is permanent.
- Duplicate fills the form for review; saving creates a new transaction. Review its date before saving.
- Combine type, category, inclusive start/end dates, and description search. Search treats `%` and `_` literally and is case-insensitive for basic Latin text.
- Use This month, Last month, This year, or custom dates. Clear filters resets the selection.
- Main cards show **all-time totals**. Matching-record totals use **all active filters across every page**.
- Choose 20, 50, or 100 records per page. Export CSV downloads every matching record, including other pages.
- Change password from the header with your current password. This revokes all sessions for your account only. Sign out revokes the current session and clears displayed records.

Income categories: Sales, Services, Other Income. Expense categories: Rent, Utilities, Supplies, Transportation, Other Expenses. Categories remain predefined.

Amounts are USD, stored as integer cents, and must be between $0.01 and $9,999,999.99 per transaction. Dates may be past or future; future entries count immediately. Balance is recorded income minus expenses, without bank integration or an opening balance feature.

## Basic inventory

Use the Inventory link to add items with a name, quantity in stock, and unit price in USD. Search by name, edit to update stock or price, and delete after confirmation. Zero quantity is marked Out of stock. Item names are unique within your account without regard to letter case. Other accounts can use the same item names. Quantities are whole numbers from 0 to 1,000,000; prices can be zero and allow at most two decimal places.

Inventory is intentionally manual: stock changes do not create financial transactions, and income entries do not reduce stock. There are no suppliers, purchase orders, automatic sales processing, stock-movement history, or additional inventory reports. Inventory requires login and shares the existing database and backups. Older finance-only backups restore successfully with an empty inventory list.

## Password recovery

Stop the server and run:

```sh
npm start
```

To run on a different port:

```sh
$env:PORT = "3001"
npm start
```

## Structure and database

```text
public/     Interface, styles, browser JavaScript
server/     HTTP API, SQLite, auth, queries, database locking
scripts/    Account setup/reset, backup/restore, browser checks
test/       Finance and security integration tests
data/       Ignored local database and backups
```

Users share one SQLite database file, with ownership enforced by the backend and foreign keys:

- users(id,username,password_hash): individual accounts.
- transactions(id,user_id,type,amount_cents,date,category_id,description): each entry belongs to one account.
- inventory(id,user_id,name,quantity,unit_price_cents): each item belongs to one account; names are unique per account.
- categories(id,name,type): shared, read-only predefined choices; no personal data.
- sessions and login_limits: authentication support.

All-time/filtered totals, history, search, pagination, and CSV export include only the current account. A composite category foreign key still enforces transaction type/category consistency. There are no shared business workspaces or staff roles.

## Tests

```sh
npm test
npm run test:browser
```

API tests use temporary databases and cover two-account isolation (including guessed IDs and CSV exports), legacy ownership migration, account-specific password resets, CRUD, filters, cents arithmetic, validation, persistence, migration, hashing, protected APIs, throttling, CSRF, session rotation/expiry/revocation, password changes, production cookie flags, CSV, pagination, backups, restore, and locking.

Optional browser checks require installed Chrome/Edge (or `BROWSER_PATH`). They use a temporary database/profile and check desktop/mobile workflows, writing ignored screenshots under `artifacts/`. They never access your real financial database. Browser checks are separate from the portable API suite.

## API

| Method | Path                    | Purpose                                 |
| ------ | ----------------------- | --------------------------------------- |
| GET    | `/api/auth/status`      | Setup status/current session            |
| POST   | `/api/auth/signup`      | Register a separate account and sign in |
| POST   | `/api/auth/login`       | Sign in                                 |
| POST   | `/api/auth/logout`      | Revoke session                          |
| POST   | `/api/auth/password`    | Change password/revoke sessions         |
| GET    | `/api/inventory`        | List inventory items                    |
| POST   | `/api/inventory`        | Add an item                             |
| PUT    | `/api/inventory/:id`    | Update an item                          |
| DELETE | `/api/inventory/:id`    | Delete an item                          |
| GET    | `/api/categories`       | Fixed categories                        |
| GET    | `/api/transactions`     | Paginated history                       |
| POST   | `/api/transactions`     | Create                                  |
| PUT    | `/api/transactions/:id` | Update                                  |
| DELETE | `/api/transactions/:id` | Delete                                  |
| GET    | `/api/summary`          | `{allTime,filtered}` cent totals        |
| GET    | `/api/export`           | Filtered CSV                            |

History, summary, and export accept `type`, `category`, `start`, `end`, and `search`. History also accepts `page` and `pageSize` (1–100), returning `{items,total,page,pageSize}`. Protected writes require the session cookie and `X-CSRF-Token` from login/status. Signup uses `{username,password,confirmPassword}`. Login uses `{username,password}`; password change uses `{currentPassword,newPassword}`. Errors return `{error: "message"}`.

```json
{
  "type": "income",
  "amount": "125.50",
  "date": "2026-10-26",
  "category_id": 1,
  "description": "Sales payment"
}
```

Write amounts are decimal strings; reads return `amount_cents` integers. Inventory writes use `{name,quantity,unit_price}`; unit_price is a decimal string, quantity is an integer, and reads return unit_price_cents.

## Course originality

Written independently with AI assistance. The original SME project was inspected for its stack and finance-tracking concept; source modules, components, and database were not copied. Check your course's rules for reuse and AI disclosure before submission. Course compliance has not been verified.
