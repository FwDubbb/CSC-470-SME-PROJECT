// Aggregate the whole account, independently of transaction table pagination.
export function reports(db, userId, year) {
  const start = `${String(year).padStart(4, "0")}-01-01`;
  const end = `${String(year).padStart(4, "0")}-12-31`;
  const rows = db
    .prepare(
      `
    SELECT CAST(substr(date,6,2) AS INTEGER) month,
      SUM(CASE WHEN type='income' THEN amount_cents ELSE 0 END) income,
      SUM(CASE WHEN type='expense' THEN amount_cents ELSE 0 END) expenses,
      COUNT(*) count
    FROM transactions WHERE user_id=? AND date BETWEEN ? AND ?
    GROUP BY month
  `,
    )
    .all(userId, start, end);
  const months = Array.from({ length: 12 }, (_, index) => {
    const row = rows.find((row) => row.month === index + 1);
    const income = row?.income || 0;
    const expenses = row?.expenses || 0;
    return {
      month: index + 1,
      income,
      expenses,
      balance: income - expenses,
      count: row?.count || 0,
    };
  });
  const categories = db
    .prepare(
      `
    SELECT CAST(substr(t.date,6,2) AS INTEGER) month, c.name,
      SUM(t.amount_cents) amount
    FROM transactions t JOIN categories c ON c.id=t.category_id
    WHERE t.user_id=? AND t.type='expense' AND t.date BETWEEN ? AND ?
    GROUP BY month,c.id ORDER BY amount DESC,c.name
  `,
    )
    .all(userId, start, end);
  const stock = db
    .prepare(
      `
    SELECT COUNT(*) items, COALESCE(SUM(quantity),0) units,
      COALESCE(SUM(quantity*unit_price_cents),0) value,
      COALESCE(SUM(CASE WHEN quantity=0 THEN 1 ELSE 0 END),0) outOfStock,
      COALESCE(SUM(CASE WHEN quantity > 0 AND quantity <= low_stock_threshold THEN 1 ELSE 0 END),0) lowStock
    FROM inventory WHERE user_id=?
  `,
    )
    .get(userId);
  const years = db
    .prepare(
      `
    SELECT DISTINCT CAST(substr(date,1,4) AS INTEGER) year
    FROM transactions WHERE user_id=? ORDER BY year DESC
  `,
    )
    .all(userId)
    .map((row) => row.year);
  return { year, years, months, categories, stock };
}
