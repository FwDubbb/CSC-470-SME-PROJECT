# Tallyroom

Tallyroom is a local web app for small businesses that keeps income, expenses, and inventory in one workspace.

## Features

- Separate user accounts with sign-in, sign-out, and password changes
- Record, edit, duplicate, and delete income or expense transactions
- Predefined income and expense categories
- Filter transactions by type, category, date range, or description
- View all-time totals and totals for the current filters
- Export matching transactions to CSV
- Add, search, edit, and delete inventory items
- Track item quantity and unit price
- Store data locally in SQLite

## Using the app

1. Open Tallyroom in a browser.
2. Create an account or sign in.
3. Use **Record an entry** to add income or an expense. Enter an amount, date, category, and optional description.
4. Use **Transactions** to search and filter entries, change the number of rows per page, or export a CSV.
5. Use **Inventory** to add items with a quantity and unit price.
6. Use the password button in the header to change your password or **Sign out** to end the current session.

Transactions and inventory belong to the signed-in account. Inventory updates are manual and do not create financial transactions.

## Run locally

### Requirements

- Node.js 24.10 or later
- A modern browser

### Start the app

```sh
git clone https://github.com/FwDubbb/CSC-470-SME-PROJECT.git
cd CSC-470-SME-PROJECT
npm run dev
```

Open <http://localhost:3000>.

Create an account when Tallyroom opens for the first time. Use `Ctrl+C` to stop the server.

For a normal server process without file watching:

```sh
npm start
```

To run on a different port:

```sh
$env:PORT = "3001"
npm start
```

The local database and backup files are stored in `data/`.
