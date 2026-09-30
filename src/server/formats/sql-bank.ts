import "server-only";
import type { SqlCell, SqlColumnInfo, SqlProblem, SqlTablePreview } from "@/lib/formats";
import type { Difficulty } from "@/lib/types";
import { hashSeed, isoDay, pick, randInt, seededRng, type Rng } from "./rng";

/*
 * Curated SQL problems — the offline set (no LLM needed). Tables are defined as data and every dataset is
 * produced by a seeded generator, so the INSERT scripts, the schema browser and the hidden datasets are all
 * derived (never hand-typed) and stable across restarts. Expected results are computed at run time by the
 * reference query in the sandbox; scripts in the scratchpad verify every problem (loads, non-empty,
 * order-independent, hidden datasets change the answer, known wrong queries fail).
 */

type Rows = Record<string, SqlCell[][]>;

interface TableDef {
  name: string;
  /** [column name, SQLite declaration] */
  columns: [string, string][];
}

interface SqlDef {
  id: string;
  title: string;
  difficulty: Difficulty;
  topics: string[];
  statement: string;
  tables: TableDef[];
  sample: Rows;
  hidden: Rows[];
  reference: string;
  orderMatters: boolean;
  expectedColumns: string[];
  hints: string[];
}

const PREVIEW_ROWS = 50;

function literal(v: SqlCell): string {
  if (v === null) return "NULL";
  if (typeof v === "number") return String(v);
  return `'${v.replace(/'/g, "''")}'`;
}

function schemaSql(tables: TableDef[]): string {
  return tables
    .map((t) => `CREATE TABLE ${t.name} (\n${t.columns.map(([n, d]) => `  ${n} ${d}`).join(",\n")}\n);`)
    .join("\n\n");
}

function insertSql(tables: TableDef[], rows: Rows): string {
  const out: string[] = [];
  for (const t of tables) {
    const data = rows[t.name] ?? [];
    if (data.length === 0) continue;
    const cols = t.columns.map(([n]) => n).join(", ");
    out.push(`INSERT INTO ${t.name} (${cols}) VALUES\n${data.map((r) => `  (${r.map(literal).join(", ")})`).join(",\n")};`);
  }
  return out.join("\n\n");
}

function columnInfo([name, decl]: [string, string]): SqlColumnInfo {
  const type = decl.match(/^\s*([A-Za-z]+)/)?.[1]?.toUpperCase() ?? "";
  const ref = decl.match(/REFERENCES\s+(\w+)\s*\(\s*(\w+)\s*\)/i);
  return {
    name,
    type,
    pk: /PRIMARY\s+KEY/i.test(decl),
    notNull: /NOT\s+NULL/i.test(decl),
    references: ref ? `${ref[1]}.${ref[2]}` : null,
  };
}

function preview(tables: TableDef[], rows: Rows): SqlTablePreview[] {
  return tables.map((t) => {
    const data = rows[t.name] ?? [];
    return { name: t.name, columns: t.columns.map(columnInfo), rows: data.slice(0, PREVIEW_ROWS), rowCount: data.length };
  });
}

function defineSql(def: SqlDef): SqlProblem {
  return {
    id: def.id,
    title: def.title,
    statement: def.statement.trim(),
    schemaSql: schemaSql(def.tables),
    seedSql: insertSql(def.tables, def.sample),
    hiddenSeeds: def.hidden.map((h) => insertSql(def.tables, h)),
    referenceQuery: def.reference.trim(),
    orderMatters: def.orderMatters,
    difficulty: def.difficulty,
    topics: def.topics,
    hints: def.hints,
    preview: preview(def.tables, def.sample),
    expectedColumns: def.expectedColumns,
    source: "curated",
  };
}

function shuffle<T>(rng: Rng, xs: readonly T[]): T[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ───────────────────────────── shop schema ─────────────────────────────

const SHOP: TableDef[] = [
  {
    name: "customers",
    columns: [
      ["id", "INTEGER PRIMARY KEY"],
      ["name", "TEXT NOT NULL"],
      ["city", "TEXT"],
      ["signup_date", "TEXT NOT NULL"],
    ],
  },
  {
    name: "products",
    columns: [
      ["id", "INTEGER PRIMARY KEY"],
      ["name", "TEXT NOT NULL"],
      ["category", "TEXT NOT NULL"],
      ["price", "REAL NOT NULL"],
    ],
  },
  {
    name: "orders",
    columns: [
      ["id", "INTEGER PRIMARY KEY"],
      ["customer_id", "INTEGER REFERENCES customers(id)"],
      ["order_date", "TEXT NOT NULL"],
      ["status", "TEXT NOT NULL"],
    ],
  },
  {
    name: "order_items",
    columns: [
      ["order_id", "INTEGER NOT NULL REFERENCES orders(id)"],
      ["product_id", "INTEGER NOT NULL REFERENCES products(id)"],
      ["quantity", "INTEGER NOT NULL"],
    ],
  },
];

const CUSTOMER_NAMES = [
  "Aarav Shah", "Maya Chen", "Liam O'Brien", "Sofia Rossi", "Noah Kim", "Zara Ahmed", "Lucas Silva", "Emma Novak",
  "Kenji Sato", "Amara Obi", "Ivan Petrov", "Chloe Martin", "Diego Ruiz", "Priya Nair", "Oliver Brown", "Hana Suzuki",
  "Mateo Garcia", "Leila Haddad", "Finn Larsen", "Ananya Iyer", "Samuel Adeyemi", "Clara Weber", "Ravi Menon", "Nora Lind",
];
const CITIES = ["Pune", "Austin", "Berlin", "Toronto", "Lagos", "Sydney", "Lisbon", "Osaka"];
const CATALOG: [string, string][] = [
  ["Clean Code", "Books"], ["Deep Work", "Books"], ["The Pragmatic Programmer", "Books"],
  ["Catan", "Games"], ["Azul", "Games"], ["Chess Set", "Games"],
  ["Pruning Shears", "Garden"], ["Herb Kit", "Garden"],
  ["Pour-Over Kettle", "Kitchen"], ["Chef's Knife", "Kitchen"], ["Cast Iron Pan", "Kitchen"],
  ["Lego Rover", "Toys"], ["Wooden Train", "Toys"],
];
const PRICES = [4.5, 9.99, 12, 15.75, 19.99, 24, 35.5, 49.99, 79];

interface ShopOpts {
  customers: number;
  products: number;
  orders: number;
  /** share of orders placed as a guest (customer_id NULL) */
  guestRate: number;
  /** customers who never order */
  idle: number;
  /** order dates spread over this many days from 2025-01-01 */
  days: number;
}

function shopData(rng: Rng, o: ShopOpts): Rows {
  const names = shuffle(rng, CUSTOMER_NAMES).slice(0, o.customers);
  const customers: SqlCell[][] = names.map((name, i) => [
    i + 1,
    name,
    rng() < 0.1 ? null : pick(rng, CITIES),
    isoDay(randInt(rng, -200, -1)),
  ]);
  const idle = new Set(shuffle(rng, customers.map((c) => c[0] as number)).slice(0, o.idle));
  const active = customers.map((c) => c[0] as number).filter((id) => !idle.has(id));

  const catalog = shuffle(rng, CATALOG).slice(0, o.products);
  const products: SqlCell[][] = catalog.map(([name, category], i) => [i + 1, name, category, pick(rng, PRICES)]);

  const orders: SqlCell[][] = [];
  const items: SqlCell[][] = [];
  for (let i = 0; i < o.orders; i++) {
    const id = 101 + i;
    const r = rng();
    const status = r < 0.7 ? "delivered" : r < 0.85 ? "cancelled" : "pending";
    const customer = rng() < o.guestRate || active.length === 0 ? null : pick(rng, active);
    orders.push([id, customer, isoDay(randInt(rng, 0, o.days - 1)), status]);
    const count = randInt(rng, 1, 3);
    const chosen = shuffle(rng, products.map((p) => p[0] as number)).slice(0, count);
    for (const pid of chosen) items.push([id, pid, randInt(rng, 1, 4)]);
  }
  orders.sort((a, b) => String(a[2]).localeCompare(String(b[2])) || (a[0] as number) - (b[0] as number));
  orders.forEach((row, i) => {
    const old = row[0] as number;
    const id = 101 + i;
    for (const it of items) if (it[0] === old) it[0] = -id; // mark as remapped
    row[0] = id;
  });
  for (const it of items) it[0] = Math.abs(it[0] as number);
  items.sort((a, b) => (a[0] as number) - (b[0] as number) || (a[1] as number) - (b[1] as number));
  return { customers, products, orders, order_items: items };
}

function shopSets(id: string, sample: Partial<ShopOpts>, hidden: Partial<ShopOpts>[]): { sample: Rows; hidden: Rows[] } {
  const base: ShopOpts = { customers: 8, products: 8, orders: 14, guestRate: 0, idle: 2, days: 120 };
  const seed = hashSeed(id);
  return {
    sample: shopData(seededRng(seed), { ...base, ...sample }),
    hidden: hidden.map((h, i) =>
      shopData(seededRng(seed + 7919 * (i + 1)), { ...base, customers: 16, products: 11, orders: 60, days: 180, ...h }),
    ),
  };
}

// ───────────────────────────── HR schema ─────────────────────────────

const HR: TableDef[] = [
  {
    name: "departments",
    columns: [
      ["id", "INTEGER PRIMARY KEY"],
      ["name", "TEXT NOT NULL"],
    ],
  },
  {
    name: "employees",
    columns: [
      ["id", "INTEGER PRIMARY KEY"],
      ["name", "TEXT NOT NULL"],
      ["department_id", "INTEGER REFERENCES departments(id)"],
      ["manager_id", "INTEGER REFERENCES employees(id)"],
      ["salary", "INTEGER NOT NULL"],
      ["hire_date", "TEXT NOT NULL"],
    ],
  },
];

const DEPARTMENTS = ["Engineering", "Design", "Finance", "Marketing", "Operations", "Sales", "Support", "Research", "Legal"];

interface HrOpts {
  departments: number;
  employees: number;
  /** departments without anyone in them */
  empty: number;
  /** share of employees not assigned to a department */
  noDept: number;
  /** chance an employee matches the department's current top salary */
  tie: number;
}

function hrData(rng: Rng, o: HrOpts): Rows {
  const deptNames = shuffle(rng, DEPARTMENTS).slice(0, o.departments);
  const departments: SqlCell[][] = deptNames.map((name, i) => [i + 1, name]);
  const staffed = shuffle(rng, departments.map((d) => d[0] as number)).slice(0, Math.max(1, o.departments - o.empty));
  const names = shuffle(rng, CUSTOMER_NAMES).slice(0, o.employees);
  const heads = new Map<number, number>();
  const top = new Map<number, number>();
  const employees: SqlCell[][] = names.map((name, i) => {
    const id = i + 1;
    const dept = rng() < o.noDept ? null : pick(rng, staffed);
    let salary = randInt(rng, 45, 150) * 1000;
    if (dept !== null && top.has(dept) && rng() < o.tie) salary = top.get(dept) as number;
    if (dept !== null) top.set(dept, Math.max(top.get(dept) ?? 0, salary));
    const manager = dept === null ? null : (heads.get(dept) ?? null);
    if (dept !== null && !heads.has(dept)) heads.set(dept, id);
    return [id, name, dept, manager, salary, isoDay(randInt(rng, -1500, -30))];
  });
  return { departments, employees };
}

function hrSets(id: string, sample: Partial<HrOpts>, hidden: Partial<HrOpts>[]): { sample: Rows; hidden: Rows[] } {
  const base: HrOpts = { departments: 4, employees: 11, empty: 0, noDept: 0, tie: 0 };
  const seed = hashSeed(id);
  return {
    sample: hrData(seededRng(seed), { ...base, ...sample }),
    hidden: hidden.map((h, i) =>
      hrData(seededRng(seed + 104729 * (i + 1)), { ...base, departments: 7, employees: 22, ...h }),
    ),
  };
}

// ───────────────────────────── problems ─────────────────────────────

const revenueByCategory = defineSql({
  id: "sql-revenue-by-category",
  title: "Revenue by Category",
  difficulty: 2,
  topics: ["joins", "group by"],
  statement: `
The merchandising team wants to know which product categories actually bring in money.

For **delivered** orders only (\`orders.status = 'delivered'\`), compute the revenue of each product category:
the sum of \`quantity × price\` over all its order items, **rounded to 2 decimals**. Only include categories
that sold something.

Return the columns \`category\` and \`revenue\`, highest revenue first; break ties by category name (A→Z).
`,
  tables: SHOP,
  ...shopSets("sql-revenue-by-category", {}, [{}, { orders: 90 }, { products: 13, orders: 40, days: 60 }]),
  reference: `
SELECT p.category, ROUND(SUM(oi.quantity * p.price), 2) AS revenue
FROM orders o
JOIN order_items oi ON oi.order_id = o.id
JOIN products p ON p.id = oi.product_id
WHERE o.status = 'delivered'
GROUP BY p.category
ORDER BY revenue DESC, p.category
`,
  orderMatters: true,
  expectedColumns: ["category", "revenue"],
  hints: [
    "You need three tables: orders (for the status), order_items (for quantities) and products (for price and category).",
    "Filter to delivered orders before grouping, then GROUP BY the category.",
  ],
});

const neverOrdered = defineSql({
  id: "sql-never-ordered",
  title: "Customers Who Never Ordered",
  difficulty: 2,
  topics: ["anti-join", "nulls"],
  statement: `
Marketing wants to send a welcome-back offer to people who signed up but **never placed a single order**
(of any status).

Guest checkouts are stored with an empty customer: \`orders.customer_id\` is \`NULL\` for them.

Return the columns \`id\` and \`name\` of those customers, ordered by \`id\`.
`,
  tables: SHOP,
  ...shopSets("sql-never-ordered", { guestRate: 0 }, [
    { guestRate: 0.15, idle: 3 },
    { guestRate: 0.3, idle: 5 },
    { guestRate: 0.1, idle: 1, orders: 90 },
  ]),
  reference: `
SELECT c.id, c.name
FROM customers c
WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id)
ORDER BY c.id
`,
  orderMatters: true,
  expectedColumns: ["id", "name"],
  hints: [
    "Look for customers with no matching row in orders — a LEFT JOIN that finds nothing, or NOT EXISTS.",
    "Careful with NOT IN: if the subquery returns a NULL, `x NOT IN (…)` is never true.",
  ],
});

const loyalCustomers = defineSql({
  id: "sql-loyal-customers",
  title: "Loyal Customers",
  difficulty: 3,
  topics: ["group by", "having", "joins"],
  statement: `
The loyalty program invites customers who have at least **3 delivered orders** and whose delivered orders
add up to at least **200** (sum of \`quantity × price\` over their items).

Return \`name\`, \`delivered_orders\` (how many delivered orders they have) and \`total_spent\` (rounded to
2 decimals) for every qualifying customer. Any row order is fine.
`,
  tables: SHOP,
  ...shopSets("sql-loyal-customers", { orders: 22, customers: 6, idle: 1 }, [
    { orders: 70 },
    { orders: 45, customers: 10 },
    { orders: 110, customers: 20, idle: 4 },
  ]),
  reference: `
SELECT c.name,
       COUNT(DISTINCT o.id) AS delivered_orders,
       ROUND(SUM(oi.quantity * p.price), 2) AS total_spent
FROM customers c
JOIN orders o ON o.customer_id = c.id AND o.status = 'delivered'
JOIN order_items oi ON oi.order_id = o.id
JOIN products p ON p.id = oi.product_id
GROUP BY c.id, c.name
HAVING COUNT(DISTINCT o.id) >= 3 AND SUM(oi.quantity * p.price) >= 200
`,
  orderMatters: false,
  expectedColumns: ["name", "delivered_orders", "total_spent"],
  hints: [
    "Once you join order_items, each order appears once per item — how does that affect a plain COUNT?",
    "Conditions on aggregates go in HAVING, not WHERE.",
  ],
});

const monthlyGrowth = defineSql({
  id: "sql-monthly-growth",
  title: "Month-over-Month Revenue",
  difficulty: 4,
  topics: ["window functions", "cte"],
  statement: `
Finance tracks revenue month by month. Revenue is the sum of \`quantity × price\` over the items of
**delivered** orders; a month is the \`YYYY-MM\` part of \`order_date\`.

For every month that has delivered revenue, return:
- \`month\` — e.g. \`2025-03\`
- \`revenue\` — rounded to 2 decimals
- \`prev_revenue\` — the rounded revenue of the **previous month that had revenue** (\`NULL\` for the first)
- \`change\` — \`revenue − prev_revenue\`, rounded to 2 decimals (\`NULL\` for the first)

Order by \`month\`.
`,
  tables: SHOP,
  ...shopSets("sql-monthly-growth", { orders: 18, days: 150 }, [{ days: 240 }, { orders: 90, days: 365 }, { orders: 25, days: 100 }]),
  reference: `
WITH monthly AS (
  SELECT substr(o.order_date, 1, 7) AS month, ROUND(SUM(oi.quantity * p.price), 2) AS revenue
  FROM orders o
  JOIN order_items oi ON oi.order_id = o.id
  JOIN products p ON p.id = oi.product_id
  WHERE o.status = 'delivered'
  GROUP BY month
)
SELECT month,
       revenue,
       LAG(revenue) OVER (ORDER BY month) AS prev_revenue,
       ROUND(revenue - LAG(revenue) OVER (ORDER BY month), 2) AS change
FROM monthly
ORDER BY month
`,
  orderMatters: true,
  expectedColumns: ["month", "revenue", "prev_revenue", "change"],
  hints: [
    "First build one row per month with its revenue (a WITH step), then look back one row.",
    "LAG(revenue) OVER (ORDER BY month) gives the previous row's value.",
  ],
});

const topEarners = defineSql({
  id: "sql-top-earners",
  title: "Top Earners per Department",
  difficulty: 3,
  topics: ["window functions", "ties"],
  statement: `
HR is reviewing pay at the top of each department.

For every department, find the employee(s) with the **highest salary in that department** — if several
people share the top salary, include all of them. Employees without a department (\`department_id\` is
\`NULL\`) are ignored.

Return \`department\` (the department's name), \`employee\` (the employee's name) and \`salary\`, ordered by
department name, then employee name.
`,
  tables: HR,
  ...hrSets("sql-top-earners", { tie: 0 }, [{ tie: 0.35, noDept: 0.1 }, { tie: 0.6, employees: 24 }, { departments: 5, employees: 12, noDept: 0.25, tie: 0.2 }]),
  reference: `
WITH ranked AS (
  SELECT d.name AS department, e.name AS employee, e.salary,
         RANK() OVER (PARTITION BY e.department_id ORDER BY e.salary DESC) AS rnk
  FROM employees e
  JOIN departments d ON d.id = e.department_id
)
SELECT department, employee, salary
FROM ranked
WHERE rnk = 1
ORDER BY department, employee
`,
  orderMatters: true,
  expectedColumns: ["department", "employee", "salary"],
  hints: [
    "Rank employees within each department by salary, highest first.",
    "RANK() gives tied rows the same rank; ROW_NUMBER() would drop ties.",
  ],
});

const headcount = defineSql({
  id: "sql-department-headcount",
  title: "Department Headcount",
  difficulty: 2,
  topics: ["left join", "nulls", "group by"],
  statement: `
The org dashboard lists **every** department — including brand-new ones nobody has joined yet.

For each department return \`department\` (its name), \`headcount\` (number of employees in it, \`0\` if none)
and \`avg_salary\` (their average salary rounded to 2 decimals, \`NULL\` if the department is empty).
Employees without a department are not counted anywhere.

Order by department name.
`,
  tables: HR,
  ...hrSets("sql-department-headcount", { departments: 4 }, [
    { empty: 2, noDept: 0.15 },
    { departments: 9, empty: 3 },
    { departments: 5, employees: 14, empty: 1, noDept: 0.3 },
  ]),
  reference: `
SELECT d.name AS department,
       COUNT(e.id) AS headcount,
       ROUND(AVG(e.salary), 2) AS avg_salary
FROM departments d
LEFT JOIN employees e ON e.department_id = d.id
GROUP BY d.id, d.name
ORDER BY d.name
`,
  orderMatters: true,
  expectedColumns: ["department", "headcount", "avg_salary"],
  hints: [
    "An inner join drops departments with no employees — which join keeps them?",
    "COUNT(*) counts the joined row even when the employee side is NULL; count a column instead.",
  ],
});

export const SQL_BANK: SqlProblem[] = [revenueByCategory, neverOrdered, headcount, loyalCustomers, topEarners, monthlyGrowth];

const BY_ID = new Map(SQL_BANK.map((p) => [p.id, p]));

export function curatedSqlProblem(id: string): SqlProblem | null {
  return BY_ID.get(id) ?? null;
}
