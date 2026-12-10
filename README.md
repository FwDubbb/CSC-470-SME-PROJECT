# Tallyroom

Tallyroom is a web app for small businesses to track finances and inventory in one place. Each account has its own transactions and stock.

## Features

- Record, edit, duplicate, and delete income and expenses
- Record inventory sales that update stock and add income
- Filter and search transactions; view totals and reports
- Export matching transactions to CSV
- Manage inventory items, quantities, prices, and per-item low-stock thresholds
- Sign in with an individual account

## How to use

1. Open Tallyroom and create an account or sign in.
2. Record income or expenses from the transaction form.
3. Use the transaction filters to find entries, review totals and reports, or export a CSV.
4. Add and manage stock in **Inventory**. Each item has a low-stock threshold (default: 5 units) that you can change when adding or editing it. A quantity of 0 is always out of stock; positive quantities at or below the threshold are low. Set the threshold to 0 to disable low-stock warnings for positive stock. Reports uses the same thresholds. To record a sale tied to stock, select the inventory sale option in the transaction form.
5. Use the account controls to change your password or sign out.

## Run locally

You need Node.js 24.10 or later.

```sh
git clone https://github.com/FwDubbb/CSC-470-SME-PROJECT.git
cd CSC-470-SME-PROJECT
npm run dev
```

Open <http://localhost:3000> and create an account. Press `Ctrl+C` to stop the server. Run `npm start` instead of `npm run dev` to start without automatic restarts.

The app stores its SQLite database and backups in the local `data/` directory.

## Final Notes

GitHub Copilot was used as a development tool to investigate and resolve merge conflicts and troubleshoot other Git-related issues during this project.