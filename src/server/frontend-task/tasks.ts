import "server-only";
import type { FrontendFiles, FrontendTest } from "@/lib/frontend-task";
import type { FrontendTaskSpec } from "./types";

/*
 * Hand-written vanilla-DOM tasks. Every starter ships the markup the tests rely on (ids, roles) and leaves the
 * behaviour as TODOs; every reference passes all tests and every starter fails at least one (the Labs page
 * can re-check this in the browser by loading the solution and running the tests).
 */

interface TestDef {
  name: string;
  code: string;
  hint: string;
}

function tests(defs: TestDef[]): { tests: FrontendTest[]; hints: Record<string, string> } {
  return {
    tests: defs.map((d) => ({ name: d.name, code: d.code.trim() })),
    hints: Object.fromEntries(defs.map((d) => [d.name, d.hint])),
  };
}

const files = (html: string, css: string, js: string): FrontendFiles => ({ html: html.trim() + "\n", css: css.trim() + "\n", js: js.trim() + "\n" });

// ───────────────────────────── 1. counter ─────────────────────────────

const COUNTER_HTML = `
<main class="card">
  <h1>Counter</h1>
  <output id="count" aria-live="polite">0</output>
  <div class="row">
    <button id="dec" type="button" aria-label="Decrease">−</button>
    <button id="inc" type="button" aria-label="Increase">+</button>
  </div>
  <button id="reset" type="button" class="link">Reset</button>
</main>`;

const COUNTER_CSS = `
body { display: grid; place-items: center; min-height: 100vh; background: #f6f6f8; }
.card { display: grid; justify-items: center; gap: 12px; padding: 28px 36px; border-radius: 20px; background: #fff; box-shadow: 0 1px 2px rgb(0 0 0 / .06), 0 8px 24px -8px rgb(0 0 0 / .12); }
h1 { margin: 0; font-size: 15px; font-weight: 600; color: #555; }
#count { font-size: 56px; font-weight: 600; font-variant-numeric: tabular-nums; letter-spacing: -0.03em; }
.row { display: flex; gap: 10px; }
.row button { width: 48px; height: 48px; border-radius: 999px; border: 1px solid #ddd; background: #fff; font-size: 22px; cursor: pointer; }
.row button:disabled { opacity: .35; cursor: not-allowed; }
.link { border: 0; background: none; color: #635bff; cursor: pointer; font: inherit; }`;

const COUNTER = tests([
  {
    name: "Starts at 0 with minus disabled",
    code: `
assertEqual(text("#count"), "0", "The counter should start at 0");
assert($("#dec").disabled, "The minus button should be disabled at 0");`,
    hint: "Call render() once at startup and set dec.disabled when the count is at the minimum.",
  },
  {
    name: "Plus adds one",
    code: `
click("#inc");
click("#inc");
assertEqual(text("#count"), "2", "Two clicks on plus");`,
    hint: "Listen for clicks on #inc, increase the count, then update #count's text.",
  },
  {
    name: "Minus subtracts one",
    code: `
click("#inc"); click("#inc"); click("#inc");
click("#dec");
assertEqual(text("#count"), "2", "Three plus, one minus");`,
    hint: "The minus button needs its own click listener that lowers the count and re-renders.",
  },
  {
    name: "Stops at 10",
    code: `
for (let i = 0; i < 15; i++) click("#inc");
assertEqual(text("#count"), "10", "The count must not go past 10");
assert($("#inc").disabled, "Plus should be disabled at 10");`,
    hint: "Clamp the count to MAX and disable #inc once you reach it.",
  },
  {
    name: "Reset goes back to 0",
    code: `
click("#inc"); click("#inc"); click("#inc"); click("#inc");
click("#reset");
assertEqual(text("#count"), "0");
assert($("#dec").disabled, "Minus should be disabled again after a reset");
assert(!$("#inc").disabled, "Plus should be enabled after a reset");`,
    hint: "Reset should set the count to MIN and call the same render() so the buttons update too.",
  },
]);

const counter: FrontendTaskSpec = {
  id: "counter-limits",
  title: "Counter with limits",
  difficulty: "easy",
  tags: ["events", "state"],
  source: "curated",
  brief: `Build a counter that goes from **0 to 10**.

- \`#count\` shows the current value, starting at **0**.
- \`#inc\` adds 1 and \`#dec\` subtracts 1 — never past the limits.
- Disable \`#dec\` at 0 and \`#inc\` at 10.
- \`#reset\` sets it back to 0.`,
  starter: files(
    COUNTER_HTML,
    COUNTER_CSS,
    `
const MIN = 0;
const MAX = 10;
let count = 0;

const countEl = document.querySelector("#count");
const incButton = document.querySelector("#inc");
const decButton = document.querySelector("#dec");
const resetButton = document.querySelector("#reset");

// TODO: show the count and disable the buttons at the limits
function render() {}

// TODO: wire up the three buttons

render();`,
  ),
  reference: files(
    COUNTER_HTML,
    COUNTER_CSS,
    `
const MIN = 0;
const MAX = 10;
let count = 0;

const countEl = document.querySelector("#count");
const incButton = document.querySelector("#inc");
const decButton = document.querySelector("#dec");
const resetButton = document.querySelector("#reset");

function render() {
  countEl.textContent = String(count);
  decButton.disabled = count <= MIN;
  incButton.disabled = count >= MAX;
}

function setCount(next) {
  count = Math.min(MAX, Math.max(MIN, next));
  render();
}

incButton.addEventListener("click", () => setCount(count + 1));
decButton.addEventListener("click", () => setCount(count - 1));
resetButton.addEventListener("click", () => setCount(MIN));

render();`,
  ),
  ...COUNTER,
  stretch: "Add keyboard shortcuts (+ and −) and announce the limit to screen readers when a button becomes disabled.",
};

// ───────────────────────────── 2. star rating ─────────────────────────────

const STARS_HTML = `
<div class="rating">
  <p id="rating-title">Rate your interviewer</p>
  <div id="stars" role="radiogroup" aria-labelledby="rating-title">
    <button type="button" class="star" role="radio" aria-checked="false" data-value="1" aria-label="1 star">★</button>
    <button type="button" class="star" role="radio" aria-checked="false" data-value="2" aria-label="2 stars">★</button>
    <button type="button" class="star" role="radio" aria-checked="false" data-value="3" aria-label="3 stars">★</button>
    <button type="button" class="star" role="radio" aria-checked="false" data-value="4" aria-label="4 stars">★</button>
    <button type="button" class="star" role="radio" aria-checked="false" data-value="5" aria-label="5 stars">★</button>
  </div>
  <p id="rating-label">No rating</p>
</div>`;

const STARS_CSS = `
body { display: grid; place-items: center; min-height: 100vh; background: #f6f6f8; }
.rating { text-align: center; padding: 24px 32px; border-radius: 20px; background: #fff; box-shadow: 0 8px 24px -8px rgb(0 0 0 / .12); }
#rating-title { margin: 0 0 8px; font-weight: 600; }
#stars { display: flex; gap: 4px; }
.star { width: 40px; height: 40px; border: 0; border-radius: 10px; background: none; font-size: 28px; line-height: 1; color: #d4d4dc; cursor: pointer; }
.star.filled { color: #f5a524; }
.star:focus-visible { outline: 2px solid #635bff; outline-offset: 2px; }
#rating-label { margin: 8px 0 0; color: #555; font-size: 13px; }`;

const STARS = tests([
  {
    name: "Clicking the third star rates 3",
    code: `
click('.star[data-value="3"]');
assertEqual($$(".star.filled").length, 3, "Stars 1–3 should have the class filled");
assertEqual(text("#rating-label"), "3 of 5");`,
    hint: "On click, read the star's data-value, store it, then toggle the filled class on every star up to that value.",
  },
  {
    name: "Only the chosen star is checked",
    code: `
click('.star[data-value="4"]');
const checked = $$('.star[aria-checked="true"]');
assertEqual(checked.length, 1, "Exactly one star should have aria-checked=true");
assertEqual(checked[0].dataset.value, "4");`,
    hint: 'Set aria-checked="true" on the chosen star and "false" on all the others.',
  },
  {
    name: "Clicking the same star clears the rating",
    code: `
click('.star[data-value="2"]');
click('.star[data-value="2"]');
assertEqual(text("#rating-label"), "No rating");
assertEqual($$(".star.filled").length, 0);`,
    hint: "If the clicked value equals the current rating, set the rating back to 0.",
  },
  {
    name: "Arrow keys change the rating",
    code: `
click('.star[data-value="2"]');
press('.star[data-value="2"]', "ArrowRight");
assertEqual(text("#rating-label"), "3 of 5", "ArrowRight should add one");
assertEqual(active(), $('.star[data-value="3"]'), "Focus should move to the new star");
for (let i = 0; i < 5; i++) press(active(), "ArrowLeft");
assertEqual(text("#rating-label"), "1 of 5", "ArrowLeft should stop at 1");`,
    hint: "Handle keydown on each star: ArrowRight/ArrowLeft change the rating by one (between 1 and 5) and focus() the new star.",
  },
]);

const starRating: FrontendTaskSpec = {
  id: "star-rating",
  title: "Star rating",
  difficulty: "easy",
  tags: ["events", "accessibility"],
  source: "curated",
  brief: `Make the five stars in \`#stars\` a working, accessible rating control.

- Clicking a star sets the rating to its \`data-value\`. Clicking the current rating again clears it.
- Stars up to the rating get the class \`filled\`.
- The chosen star has \`aria-checked="true"\`; all others \`"false"\`.
- \`#rating-label\` reads **No rating**, or **N of 5**.
- With focus on a star, **ArrowRight** raises and **ArrowLeft** lowers the rating by one (between 1 and 5), and focus moves to the newly chosen star.`,
  starter: files(
    STARS_HTML,
    STARS_CSS,
    `
const stars = Array.from(document.querySelectorAll(".star"));
const label = document.querySelector("#rating-label");
let rating = 0;

// TODO: fill the stars, set aria-checked and update the label
function render() {}

// TODO: clicks and arrow keys

render();`,
  ),
  reference: files(
    STARS_HTML,
    STARS_CSS,
    `
const stars = Array.from(document.querySelectorAll(".star"));
const label = document.querySelector("#rating-label");
let rating = 0;

function render() {
  stars.forEach((star, i) => {
    const value = i + 1;
    star.classList.toggle("filled", value <= rating);
    star.setAttribute("aria-checked", String(value === rating));
    // roving tabindex: one tab stop for the whole group
    star.tabIndex = value === (rating || 1) ? 0 : -1;
  });
  label.textContent = rating ? rating + " of 5" : "No rating";
}

function setRating(value, moveFocus) {
  rating = value;
  render();
  if (moveFocus && rating > 0) stars[rating - 1].focus();
}

stars.forEach((star) => {
  star.addEventListener("click", () => {
    const value = Number(star.dataset.value);
    setRating(value === rating ? 0 : value, false);
  });
  star.addEventListener("keydown", (event) => {
    if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      setRating(Math.min(5, rating + 1), true);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      setRating(Math.max(1, rating - 1), true);
    }
  });
});

render();`,
  ),
  ...STARS,
  stretch: "Preview the rating on hover without committing it, and make sure the hover preview never confuses screen-reader users.",
};

// ───────────────────────────── 3. todo list ─────────────────────────────

const TODO_HTML = `
<section class="todo">
  <h1>Todos</h1>
  <div class="add">
    <input id="new-todo" placeholder="What needs doing?" aria-label="New todo" autocomplete="off" />
    <button id="add" type="button">Add</button>
  </div>
  <ul id="list"></ul>
  <footer>
    <span id="count">0 items left</span>
    <div class="filters" role="group" aria-label="Filter todos">
      <button type="button" data-filter="all" aria-pressed="true">All</button>
      <button type="button" data-filter="active" aria-pressed="false">Active</button>
      <button type="button" data-filter="done" aria-pressed="false">Done</button>
    </div>
  </footer>
</section>`;

const TODO_CSS = `
body { background: #f6f6f8; padding: 32px 16px; }
.todo { max-width: 420px; margin: 0 auto; padding: 20px; border-radius: 20px; background: #fff; box-shadow: 0 8px 24px -8px rgb(0 0 0 / .12); }
h1 { margin: 0 0 12px; font-size: 20px; letter-spacing: -0.02em; }
.add { display: flex; gap: 8px; }
#new-todo { flex: 1; height: 38px; padding: 0 12px; border: 1px solid #ddd; border-radius: 10px; font: inherit; }
button { height: 32px; padding: 0 12px; border: 1px solid #ddd; border-radius: 999px; background: #fff; font: inherit; font-size: 13px; cursor: pointer; }
#add { height: 38px; background: #635bff; border-color: #635bff; color: #fff; }
#list { list-style: none; margin: 12px 0; padding: 0; }
#list li { display: flex; align-items: center; gap: 10px; padding: 8px 4px; border-bottom: 1px solid #eee; }
#list li.done .title { text-decoration: line-through; color: #999; }
footer { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 13px; color: #555; }
.filters { display: flex; gap: 4px; }
.filters [aria-pressed="true"] { background: #111118; border-color: #111118; color: #fff; }`;

const TODO = tests([
  {
    name: "Enter adds a todo and clears the input",
    code: `
type("#new-todo", "Buy milk");
press("#new-todo", "Enter");
assertEqual($$("#list li").length, 1, "One todo in the list");
assertEqual(text("#list li .title"), "Buy milk");
assertEqual($("#new-todo").value, "", "The input should be cleared");`,
    hint: "Listen for keydown on #new-todo; when event.key is Enter, add the trimmed value and clear the input.",
  },
  {
    name: "Empty text is ignored",
    code: `
type("#new-todo", "   ");
click("#add");
press("#new-todo", "Enter");
assertEqual($$("#list li").length, 0, "Whitespace-only todos should not be added");
type("#new-todo", "Walk the dog");
click("#add");
assertEqual($$("#list li").length, 1, "The Add button should add a todo");`,
    hint: "Trim the text before adding and return early when it's empty; wire the #add button to the same function.",
  },
  {
    name: "Checking a todo marks it done",
    code: `
type("#new-todo", "A"); click("#add");
type("#new-todo", "B"); click("#add");
click('#list li:first-child input[type="checkbox"]');
assert($("#list li:first-child").classList.contains("done"), "The first todo should have the class done");
assertEqual(text("#count"), "1 item left");`,
    hint: "Each li needs a checkbox; on change, flip the todo's done flag, toggle the done class and update the count.",
  },
  {
    name: "Filters show the matching todos",
    code: `
for (const t of ["A", "B", "C"]) { type("#new-todo", t); click("#add"); }
click('#list li:nth-child(2) input[type="checkbox"]');
const shown = () => $$("#list li").filter((li) => visible(li)).map((li) => text(li.querySelector(".title")));
click('[data-filter="active"]');
assertEqual(shown(), ["A", "C"], "Active filter");
assertEqual($('[data-filter="active"]').getAttribute("aria-pressed"), "true");
assertEqual($('[data-filter="all"]').getAttribute("aria-pressed"), "false");
click('[data-filter="done"]');
assertEqual(shown(), ["B"], "Done filter");
click('[data-filter="all"]');
assertEqual(shown(), ["A", "B", "C"], "All filter");`,
    hint: "Store the current filter; when rendering, set li.hidden for todos that don't match and update aria-pressed on the filter buttons.",
  },
  {
    name: "The counter says item or items",
    code: `
type("#new-todo", "A"); click("#add");
assertEqual(text("#count"), "1 item left");
type("#new-todo", "B"); click("#add");
assertEqual(text("#count"), "2 items left");`,
    hint: "Count the todos that aren't done, and use \"item\" for exactly one.",
  },
]);

const todo: FrontendTaskSpec = {
  id: "todo-filters",
  title: "Todo list with filters",
  difficulty: "medium",
  tags: ["state", "rendering", "events"],
  source: "curated",
  brief: `Build a small todo list.

- Typing in \`#new-todo\` and pressing **Enter** (or clicking \`#add\`) adds a todo to \`#list\`, then clears the input. Empty or whitespace-only text is ignored.
- Each todo is an \`li\` containing a checkbox and its text in a \`span.title\`. Checking it toggles the class \`done\` on the \`li\`.
- The filter buttons (\`data-filter\` = \`all\`, \`active\`, \`done\`) show only matching todos (hide the rest with the \`hidden\` attribute) and set \`aria-pressed="true"\` on the current filter.
- \`#count\` shows **N items left** (todos not done), with **1 item left** for one.`,
  starter: files(
    TODO_HTML,
    TODO_CSS,
    `
const input = document.querySelector("#new-todo");
const addButton = document.querySelector("#add");
const list = document.querySelector("#list");
const countEl = document.querySelector("#count");
const filterButtons = document.querySelectorAll("[data-filter]");

let todos = []; // { id, title, done }
let filter = "all";

function render() {
  // TODO: draw the list for the current filter and update the counter
}

function add() {
  // TODO: add the input's text as a new todo (ignore empty text), then clear the input
}

// TODO: Enter key, Add button, checkboxes and filter buttons

render();`,
  ),
  reference: files(
    TODO_HTML,
    TODO_CSS,
    `
const input = document.querySelector("#new-todo");
const addButton = document.querySelector("#add");
const list = document.querySelector("#list");
const countEl = document.querySelector("#count");
const filterButtons = document.querySelectorAll("[data-filter]");

let todos = []; // { id, title, done }
let filter = "all";
let nextId = 1;

function matches(todo) {
  if (filter === "active") return !todo.done;
  if (filter === "done") return todo.done;
  return true;
}

function render() {
  list.replaceChildren(
    ...todos.map((todo) => {
      const li = document.createElement("li");
      li.classList.toggle("done", todo.done);
      li.hidden = !matches(todo);
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = todo.done;
      box.setAttribute("aria-label", "Done: " + todo.title);
      box.addEventListener("change", () => {
        todo.done = box.checked;
        render();
      });
      const title = document.createElement("span");
      title.className = "title";
      title.textContent = todo.title;
      li.append(box, title);
      return li;
    }),
  );
  const left = todos.filter((t) => !t.done).length;
  countEl.textContent = left + (left === 1 ? " item left" : " items left");
  filterButtons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.filter === filter)));
}

function add() {
  const title = input.value.trim();
  if (!title) return;
  todos.push({ id: nextId++, title, done: false });
  input.value = "";
  render();
}

input.addEventListener("keydown", (event) => {
  if (event.key === "Enter") add();
});
addButton.addEventListener("click", add);
filterButtons.forEach((b) =>
  b.addEventListener("click", () => {
    filter = b.dataset.filter;
    render();
  }),
);

render();`,
  ),
  ...TODO,
  stretch: "Add a \"Clear done\" button and keep focus somewhere sensible after a todo disappears from the current filter.",
};

// ───────────────────────────── 4. debounced search ─────────────────────────────

const SEARCH_HTML = `
<div class="search">
  <label for="search">Search fruit</label>
  <input id="search" type="search" placeholder="Try “berry”" autocomplete="off" />
  <p id="status" role="status" aria-live="polite"></p>
  <ul id="results"></ul>
  <p id="empty" hidden>No matches</p>
</div>`;

const SEARCH_CSS = `
body { background: #f6f6f8; padding: 32px 16px; }
.search { max-width: 360px; margin: 0 auto; display: grid; gap: 8px; padding: 20px; border-radius: 20px; background: #fff; box-shadow: 0 8px 24px -8px rgb(0 0 0 / .12); }
label { font-weight: 600; }
#search { height: 40px; padding: 0 12px; border: 1px solid #ddd; border-radius: 10px; font: inherit; }
#status { margin: 0; font-size: 12px; color: #666; }
#results { list-style: none; margin: 0; padding: 0; }
#results li { padding: 6px 8px; border-radius: 8px; }
#results li:nth-child(odd) { background: #f7f7fa; }
#empty { margin: 0; color: #888; }`;

const FRUITS = `const FRUITS = [
  "Apple", "Apricot", "Banana", "Blackberry", "Blueberry",
  "Cherry", "Grape", "Mango", "Orange", "Peach",
  "Pear", "Pineapple", "Raspberry", "Strawberry", "Watermelon",
];`;

const SEARCH = tests([
  {
    name: "Shows every fruit at first",
    code: `
assertEqual($$("#results li").length, 15, "All 15 fruits should be listed before any typing");`,
    hint: "Call show(\"\") once at startup and render one li per matching fruit.",
  },
  {
    name: "Filters after a pause",
    code: `
type("#search", "berry");
await wait(400);
assertEqual($$("#results li").map((li) => text(li)), ["Blackberry", "Blueberry", "Raspberry", "Strawberry"]);
assertEqual(text("#status"), "4 results");`,
    hint: "Filter with a case-insensitive includes() and write \"N results\" into #status.",
  },
  {
    name: "Waits until typing pauses",
    code: `
type("#search", "a");
await wait(200);
type("#search", "p");
await wait(200);
assertEqual($$("#results li").length, 15, "The list changed less than 300 ms after the last keystroke");
await wait(250);
assertEqual($$("#results li").map((li) => text(li)), ["Apple", "Apricot", "Grape", "Pineapple"]);`,
    hint: "Debounce: on every input, clearTimeout the pending timer and start a new 300 ms one; only the last one should run show().",
  },
  {
    name: "Ignores letter case",
    code: `
type("#search", "PEA");
await wait(400);
assertEqual($$("#results li").map((li) => text(li)), ["Peach", "Pear"]);`,
    hint: "Lower-case both the query and each fruit before comparing.",
  },
  {
    name: "Shows an empty state",
    code: `
type("#search", "xyz");
await wait(400);
assertEqual($$("#results li").length, 0);
assert(visible("#empty"), "#empty should be visible when nothing matches");
assertEqual(text("#status"), "0 results");
clear("#search");
await wait(400);
assert(!visible("#empty"), "#empty should hide again when there are results");`,
    hint: "Toggle #empty's hidden attribute based on whether any fruit matched.",
  },
]);

const search: FrontendTaskSpec = {
  id: "debounced-search",
  title: "Debounced search",
  difficulty: "medium",
  tags: ["events", "timers", "performance"],
  source: "curated",
  brief: `Filter a list as the user types — but only once they pause.

- \`#search\` filters \`FRUITS\` into \`#results\` (one \`li\` each): case-insensitive, matching anywhere in the name. An empty query shows everything.
- Update the list only after typing has paused for **300 ms** (debounce). It must not change while they're still typing.
- \`#status\` reads **N results** (use **result** for one).
- When nothing matches, \`#results\` is empty and \`#empty\` is visible; otherwise \`#empty\` is hidden.`,
  starter: files(
    SEARCH_HTML,
    SEARCH_CSS,
    `
${FRUITS}

const input = document.querySelector("#search");
const results = document.querySelector("#results");
const emptyEl = document.querySelector("#empty");
const statusEl = document.querySelector("#status");

function show(query) {
  // TODO: render the matching fruits, the status text and the empty state
}

// TODO: write debounce(fn, ms) and call show() 300 ms after the last keystroke

show("");`,
  ),
  reference: files(
    SEARCH_HTML,
    SEARCH_CSS,
    `
${FRUITS}

const input = document.querySelector("#search");
const results = document.querySelector("#results");
const emptyEl = document.querySelector("#empty");
const statusEl = document.querySelector("#status");

function show(query) {
  const q = query.trim().toLowerCase();
  const matches = FRUITS.filter((fruit) => fruit.toLowerCase().includes(q));
  results.replaceChildren(
    ...matches.map((fruit) => {
      const li = document.createElement("li");
      li.textContent = fruit;
      return li;
    }),
  );
  emptyEl.hidden = matches.length > 0;
  statusEl.textContent = matches.length + (matches.length === 1 ? " result" : " results");
}

function debounce(fn, ms) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

input.addEventListener("input", debounce(() => show(input.value), 300));

show("");`,
  ),
  ...SEARCH,
  stretch: "Highlight the matching part of each fruit with <mark> without using innerHTML on user input.",
};

// ───────────────────────────── 5. tabs ─────────────────────────────

const TABS_HTML = `
<div class="tabs">
  <div role="tablist" aria-label="Plan details">
    <button role="tab" id="tab-1" aria-controls="panel-1" aria-selected="true" tabindex="0">Overview</button>
    <button role="tab" id="tab-2" aria-controls="panel-2" aria-selected="false" tabindex="-1">Pricing</button>
    <button role="tab" id="tab-3" aria-controls="panel-3" aria-selected="false" tabindex="-1">FAQ</button>
  </div>
  <section role="tabpanel" id="panel-1" aria-labelledby="tab-1" tabindex="0">
    <p>Everything you need to practise interviews, in one place.</p>
  </section>
  <section role="tabpanel" id="panel-2" aria-labelledby="tab-2" tabindex="0" hidden>
    <p>Free while in beta.</p>
  </section>
  <section role="tabpanel" id="panel-3" aria-labelledby="tab-3" tabindex="0" hidden>
    <p>Yes, you can switch roles at any time.</p>
  </section>
</div>`;

const TABS_CSS = `
body { background: #f6f6f8; padding: 32px 16px; }
.tabs { max-width: 440px; margin: 0 auto; border-radius: 20px; background: #fff; box-shadow: 0 8px 24px -8px rgb(0 0 0 / .12); overflow: hidden; }
[role="tablist"] { display: flex; gap: 4px; padding: 8px 8px 0; border-bottom: 1px solid #eee; }
[role="tab"] { padding: 8px 12px; border: 0; border-bottom: 2px solid transparent; background: none; font: inherit; font-weight: 500; color: #666; cursor: pointer; }
[role="tab"][aria-selected="true"] { color: #111118; border-bottom-color: #111118; }
[role="tab"]:focus-visible { outline: 2px solid #635bff; outline-offset: -2px; border-radius: 6px; }
[role="tabpanel"] { padding: 16px 20px; }`;

const TABS = tests([
  {
    name: "Clicking a tab shows its panel",
    code: `
click("#tab-2");
assertEqual($("#tab-2").getAttribute("aria-selected"), "true");
assertEqual($("#tab-1").getAttribute("aria-selected"), "false");
assert(visible("#panel-2"), "Panel 2 should be visible");
assert(!visible("#panel-1"), "Panel 1 should be hidden");`,
    hint: "On click, set aria-selected on every tab and toggle each panel's hidden attribute (find it via aria-controls).",
  },
  {
    name: "Only the selected tab is in the tab order",
    code: `
click("#tab-3");
assertEqual($("#tab-3").tabIndex, 0, "Selected tab: tabindex 0");
assertEqual($("#tab-1").tabIndex, -1, "Other tabs: tabindex -1");
assertEqual($("#tab-2").tabIndex, -1, "Other tabs: tabindex -1");`,
    hint: "Roving tabindex: the selected tab gets tabIndex 0, every other tab -1.",
  },
  {
    name: "Arrow keys move between tabs",
    code: `
focus("#tab-1");
press("#tab-1", "ArrowRight");
assertEqual(active() && active().id, "tab-2", "Focus should move to the next tab");
assertEqual($("#tab-2").getAttribute("aria-selected"), "true", "…and select it");
assert(visible("#panel-2"));`,
    hint: "Handle keydown on the tabs: ArrowRight selects the next tab and calls focus() on it.",
  },
  {
    name: "Arrow keys wrap around",
    code: `
focus("#tab-1");
press("#tab-1", "ArrowLeft");
assertEqual(active() && active().id, "tab-3", "ArrowLeft on the first tab wraps to the last");
press(active(), "ArrowRight");
assertEqual(active() && active().id, "tab-1", "ArrowRight on the last tab wraps to the first");`,
    hint: "Use modulo arithmetic: (index + 1) % tabs.length and (index - 1 + tabs.length) % tabs.length.",
  },
  {
    name: "Home and End jump to the ends",
    code: `
click("#tab-2");
focus("#tab-2");
press("#tab-2", "End");
assertEqual(active() && active().id, "tab-3");
press(active(), "Home");
assertEqual(active() && active().id, "tab-1");
assertEqual($("#tab-1").getAttribute("aria-selected"), "true");`,
    hint: "Home selects and focuses the first tab, End the last; call preventDefault so the page doesn't scroll.",
  },
]);

const tabs: FrontendTaskSpec = {
  id: "accessible-tabs",
  title: "Accessible tabs",
  difficulty: "medium",
  tags: ["accessibility", "keyboard"],
  source: "curated",
  brief: `Make the tabs work for mouse, keyboard and screen-reader users.

- Clicking a tab selects it: \`aria-selected="true"\` on it and \`"false"\` on the others; its panel (from \`aria-controls\`) is shown and the other panels are \`hidden\`.
- Only the selected tab is in the tab order (\`tabindex="0"\`, the others \`-1\`).
- **ArrowRight / ArrowLeft** select and focus the next / previous tab, wrapping around. **Home / End** go to the first / last tab.`,
  starter: files(
    TABS_HTML,
    TABS_CSS,
    `
const tabs = Array.from(document.querySelectorAll('[role="tab"]'));

function select(tab, moveFocus = false) {
  // TODO: update aria-selected, tabindex and which panel is hidden
}

// TODO: clicks, and ArrowLeft / ArrowRight / Home / End on the tabs`,
  ),
  reference: files(
    TABS_HTML,
    TABS_CSS,
    `
const tabs = Array.from(document.querySelectorAll('[role="tab"]'));

function select(tab, moveFocus = false) {
  tabs.forEach((t) => {
    const selected = t === tab;
    t.setAttribute("aria-selected", String(selected));
    t.tabIndex = selected ? 0 : -1;
    document.getElementById(t.getAttribute("aria-controls")).hidden = !selected;
  });
  if (moveFocus) tab.focus();
}

tabs.forEach((tab, i) => {
  tab.addEventListener("click", () => select(tab));
  tab.addEventListener("keydown", (event) => {
    let next = null;
    if (event.key === "ArrowRight") next = tabs[(i + 1) % tabs.length];
    else if (event.key === "ArrowLeft") next = tabs[(i - 1 + tabs.length) % tabs.length];
    else if (event.key === "Home") next = tabs[0];
    else if (event.key === "End") next = tabs[tabs.length - 1];
    if (!next) return;
    event.preventDefault();
    select(next, true);
  });
});`,
  ),
  ...TABS,
  stretch: "Make the tab list vertical on narrow screens and switch the arrow keys to Up / Down there (and update aria-orientation).",
};

// ───────────────────────────── 6. modal ─────────────────────────────

const MODAL_HTML = `
<main class="page">
  <h1>Account</h1>
  <p>Change the email address we use to contact you.</p>
  <button id="open" type="button">Change email</button>
</main>
<div id="backdrop" class="backdrop" hidden>
  <div id="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
    <h2 id="dialog-title">Change email</h2>
    <label for="email">New email</label>
    <input id="email" type="email" autocomplete="off" />
    <div class="actions">
      <button id="cancel" type="button">Cancel</button>
      <button id="save" type="button">Save</button>
    </div>
    <button id="close" type="button" aria-label="Close">×</button>
  </div>
</div>`;

const MODAL_CSS = `
body { background: #f6f6f8; padding: 32px 16px; }
.page { max-width: 420px; margin: 0 auto; }
h1 { margin: 0 0 4px; font-size: 22px; letter-spacing: -0.02em; }
button { height: 36px; padding: 0 14px; border: 1px solid #ddd; border-radius: 999px; background: #fff; font: inherit; cursor: pointer; }
#open, #save { background: #635bff; border-color: #635bff; color: #fff; }
.backdrop { position: fixed; inset: 0; display: grid; place-items: center; background: rgb(0 0 0 / .35); }
#dialog { position: relative; width: min(360px, calc(100vw - 32px)); display: grid; gap: 8px; padding: 20px; border-radius: 20px; background: #fff; box-shadow: 0 24px 64px -16px rgb(0 0 0 / .4); }
#dialog h2 { margin: 0 0 4px; font-size: 17px; }
#email { height: 38px; padding: 0 12px; border: 1px solid #ddd; border-radius: 10px; font: inherit; }
.actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 8px; }
#close { position: absolute; top: 10px; right: 10px; width: 32px; padding: 0; border: 0; font-size: 20px; }`;

const MODAL = tests([
  {
    name: "Opens and focuses the first field",
    code: `
click("#open");
assert(visible("#dialog"), "The dialog should be visible after clicking #open");
assertEqual(active() && active().id, "email", "Focus should move to the first focusable element in the dialog");`,
    hint: "In open(), remove the hidden attribute from #backdrop, then focus() the first focusable element inside #dialog.",
  },
  {
    name: "Escape closes and returns focus",
    code: `
click("#open");
press(active(), "Escape");
assert(!visible("#dialog"), "Escape should close the dialog");
assertEqual(active() && active().id, "open", "Focus should go back to the button that opened it");`,
    hint: "Listen for keydown while open; on Escape call close(), which hides the backdrop and focuses #open again.",
  },
  {
    name: "Tab wraps from the last control to the first",
    code: `
click("#open");
focus("#close");
const event = press("#close", "Tab");
assertEqual(active() && active().id, "email", "Tab on the last control should wrap to the first");
assert(event.defaultPrevented, "Prevent the browser's own Tab move when you wrap");`,
    hint: "On Tab, if document.activeElement is the last focusable element, preventDefault() and focus the first.",
  },
  {
    name: "Shift+Tab wraps from the first control to the last",
    code: `
click("#open");
focus("#email");
press("#email", "Tab", { shift: true });
assertEqual(active() && active().id, "close", "Shift+Tab on the first control should wrap to the last");`,
    hint: "Check event.shiftKey: on the first focusable element, preventDefault() and focus the last one.",
  },
  {
    name: "Close button and backdrop close it",
    code: `
click("#open");
click("#close");
assert(!visible("#dialog"), "The × button should close the dialog");
assertEqual(active() && active().id, "open");
click("#open");
click("#backdrop");
assert(!visible("#dialog"), "A click on the backdrop (outside the dialog) should close it");
click("#open");
click("#dialog h2");
assert(visible("#dialog"), "A click inside the dialog must not close it");`,
    hint: "Close on #close and #cancel clicks; for the backdrop, close only when event.target is the backdrop itself.",
  },
]);

const modal: FrontendTaskSpec = {
  id: "modal-focus-trap",
  title: "Modal with a focus trap",
  difficulty: "hard",
  tags: ["accessibility", "keyboard", "focus"],
  source: "curated",
  brief: `Build an accessible modal dialog.

- \`#open\` shows the dialog (remove \`hidden\` from \`#backdrop\`) and moves focus to the first focusable element inside \`#dialog\`.
- While it's open, focus stays inside: **Tab** on the last focusable element wraps to the first, **Shift+Tab** on the first wraps to the last.
- **Escape**, \`#close\`, \`#cancel\` or a click on the backdrop (outside the dialog) closes it. Clicks inside the dialog don't.
- On close, focus returns to \`#open\`.`,
  starter: files(
    MODAL_HTML,
    MODAL_CSS,
    `
const openButton = document.querySelector("#open");
const backdrop = document.querySelector("#backdrop");
const dialog = document.querySelector("#dialog");
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function open() {
  // TODO: show the dialog and move focus into it
}

function close() {
  // TODO: hide the dialog and give focus back to the button that opened it
}

// TODO: Escape, Tab / Shift+Tab wrapping, the close buttons and backdrop clicks

openButton.addEventListener("click", open);`,
  ),
  reference: files(
    MODAL_HTML,
    MODAL_CSS,
    `
const openButton = document.querySelector("#open");
const backdrop = document.querySelector("#backdrop");
const dialog = document.querySelector("#dialog");
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusables() {
  return Array.from(dialog.querySelectorAll(FOCUSABLE));
}

function onKeydown(event) {
  if (event.key === "Escape") {
    event.preventDefault();
    close();
    return;
  }
  if (event.key !== "Tab") return;
  const items = focusables();
  const first = items[0];
  const last = items[items.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function open() {
  backdrop.hidden = false;
  document.addEventListener("keydown", onKeydown);
  const first = focusables()[0];
  if (first) first.focus();
}

function close() {
  backdrop.hidden = true;
  document.removeEventListener("keydown", onKeydown);
  openButton.focus();
}

document.querySelector("#close").addEventListener("click", close);
document.querySelector("#cancel").addEventListener("click", close);
backdrop.addEventListener("click", (event) => {
  if (event.target === backdrop) close();
});
openButton.addEventListener("click", open);`,
  ),
  ...MODAL,
  stretch: "Make the rest of the page inert while the dialog is open (the inert attribute), and animate it in without breaking the focus move.",
};

// ───────────────────────────── catalog ─────────────────────────────

export const CURATED_TASKS: FrontendTaskSpec[] = [counter, starRating, todo, search, tabs, modal];

const BY_ID = new Map(CURATED_TASKS.map((t) => [t.id, t]));

export function curatedTask(id: string): FrontendTaskSpec | null {
  return BY_ID.get(id) ?? null;
}
