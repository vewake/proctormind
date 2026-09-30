import "server-only";
import type { CodeReviewTask, ReviewCategory, ReviewIssue, ReviewSeverity } from "@/lib/formats";
import type { Difficulty } from "@/lib/types";
import { findAnchorLine, unifiedDiff, visibleNewLines } from "./diff";

/*
 * Curated code-review tasks — the offline set. Each is a small pull request written as before/after sources;
 * the unified diff and every issue's line numbers are computed from them (an issue is located by an anchor
 * snippet of the new code), so nothing is hand-counted. buildReviewTask() is shared with the generator.
 */

export interface IssueDef {
  /** text on the (first) line of the new file the issue is about */
  anchor: string;
  /** extra lines the issue spans below the anchor */
  span?: number;
  severity: ReviewSeverity;
  category: ReviewCategory;
  title: string;
  explanation: string;
  keywords: string[];
}

export interface ReviewDef {
  id: string;
  title: string;
  language: string;
  path: string;
  difficulty: Difficulty;
  context: string;
  before: string;
  after: string;
  issues: IssueDef[];
}

/** Lines of context around each change — generous, so reviewers see the code an issue depends on. */
const CONTEXT = 5;

/** Diff + located issues; throws when an anchor can't be found or isn't visible in the diff. */
export function buildReviewTask(def: ReviewDef, source: "curated" | "generated" = "curated"): CodeReviewTask {
  const diff = unifiedDiff(def.before, def.after, def.path, CONTEXT);
  if (!diff) throw new Error(`${def.id}: before and after are identical`);
  const visible = visibleNewLines(diff);
  const issues: ReviewIssue[] = def.issues.map((d, i) => {
    const line = findAnchorLine(def.after, d.anchor);
    if (line === null) throw new Error(`${def.id}: anchor not found: ${d.anchor}`);
    if (!visible.has(line)) throw new Error(`${def.id}: anchor line ${line} is not visible in the diff: ${d.anchor}`);
    let endLine = line + Math.max(0, d.span ?? 0);
    while (endLine > line && !visible.has(endLine)) endLine--;
    return {
      id: `i${i + 1}`,
      file: def.path,
      line,
      endLine,
      severity: d.severity,
      category: d.category,
      title: d.title,
      explanation: d.explanation,
      keywords: d.keywords.map((k) => k.toLowerCase()),
    };
  });
  return {
    id: def.id,
    title: def.title,
    language: def.language,
    context: def.context.trim(),
    diff,
    issues,
    difficulty: def.difficulty,
    source,
  };
}

// ───────────────────────────── 1. orders pagination (Python / Flask) ─────────────────────────────

const ordersBefore = `from flask import Blueprint, jsonify, request

from .auth import current_user, login_required
from .db import get_db

bp = Blueprint("orders", __name__)


@bp.get("/api/orders/<int:order_id>")
@login_required
def get_order(order_id):
    db = get_db()
    row = db.execute(
        "SELECT * FROM orders WHERE id = ? AND user_id = ?",
        (order_id, current_user().id),
    ).fetchone()
    if row is None:
        return jsonify(error="not found"), 404
    return jsonify(dict(row))
`;

const ordersAfter = `${ordersBefore}

@bp.get("/api/orders")
@login_required
def list_orders():
    user_id = request.args.get("user_id", current_user().id)
    page = int(request.args.get("page", 1))
    size = int(request.args.get("size", 20))
    status = request.args.get("status", "all")

    query = f"SELECT * FROM orders WHERE user_id = {user_id}"
    if status != "all":
        query += f" AND status = '{status}'"
    query += f" ORDER BY created_at DESC LIMIT {size} OFFSET {page * size}"

    rows = get_db().execute(query).fetchall()
    return jsonify(orders=[dict(r) for r in rows], page=page)
`;

const orders: ReviewDef = {
  id: "review-orders-pagination",
  title: "Paginated order history",
  language: "Python",
  path: "shop/orders_api.py",
  difficulty: 2,
  context: `
**Add \`GET /api/orders\` — paginated order history**

The mobile app needs the signed-in customer's order history, newest first, 20 per page, optionally filtered by
status (\`?status=delivered\`). Pages start at 1.
`,
  before: ordersBefore,
  after: ordersAfter,
  issues: [
    {
      anchor: `query = f"SELECT * FROM orders WHERE user_id = {user_id}"`,
      span: 2,
      severity: "high",
      category: "security",
      title: "SQL injection",
      explanation:
        "`status` and `user_id` come straight from the query string and are pasted into the SQL text, so `?status=x' OR '1'='1` reads every order in the table. Use `?` placeholders like `get_order` does.",
      keywords: ["inject", "sql injection", "placeholder", "parameter", "f-string", "sanitize", "escape", "bind"],
    },
    {
      anchor: `user_id = request.args.get("user_id", current_user().id)`,
      severity: "high",
      category: "security",
      title: "Anyone can read anyone's orders",
      explanation:
        "The user id is taken from the request when present, so a signed-in customer can pass `?user_id=42` and see someone else's history. Always use `current_user().id`.",
      keywords: ["authoriz", "access", "other user", "idor", "someone else", "current_user", "permission", "any user", "spoof"],
    },
    {
      anchor: "OFFSET {page * size}",
      severity: "medium",
      category: "bug",
      title: "First page is skipped",
      explanation: "Pages start at 1, so page 1 should have offset 0. `page * size` skips the newest 20 orders; use `(page - 1) * size`.",
      keywords: ["offset", "off by one", "off-by-one", "page - 1", "first page", "skip", "page 1"],
    },
    {
      anchor: `size = int(request.args.get("size", 20))`,
      severity: "medium",
      category: "performance",
      title: "No limit on page size (and bad input crashes)",
      explanation:
        "`?size=1000000` loads the whole table in one request, and a non-numeric `page` or `size` raises a 500. Validate and cap them (e.g. 1–100).",
      keywords: ["limit", "cap", "max", "bound", "validate", "huge", "large", "500", "valueerror", "int("],
    },
  ],
};

// ───────────────────────────── 2. search box (TypeScript / React) ─────────────────────────────

const searchAfter = `import { useEffect, useState } from "react";

interface Result {
  id: string;
  title: string;
}

export function SearchBox() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Result[]>([]);

  useEffect(() => {
    const timer = setTimeout(async () => {
      const res = await fetch(\`/api/search?q=\${query}\`);
      const data = await res.json();
      setResults(data.results);
    }, 300);
  }, [query]);

  return (
    <div>
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" />
      <ul>
        {results.map((r, i) => (
          <li key={i} dangerouslySetInnerHTML={{ __html: r.title }} />
        ))}
      </ul>
    </div>
  );
}
`;

const search: ReviewDef = {
  id: "review-search-box",
  title: "Live search box",
  language: "TypeScript",
  path: "web/components/SearchBox.tsx",
  difficulty: 3,
  context: `
**New \`SearchBox\` component**

Shows results while the user types. To avoid hammering the API, it waits 300 ms after the last keystroke
before searching. Result titles come from the search service.
`,
  before: "",
  after: searchAfter,
  issues: [
    {
      anchor: "const timer = setTimeout(async () => {",
      severity: "medium",
      category: "performance",
      title: "The debounce never cancels",
      explanation:
        "The effect doesn't return a cleanup that clears the timer, so every keystroke still fires its own request 300 ms later. Return `() => clearTimeout(timer)`.",
      keywords: ["cleanup", "cleartimeout", "clear", "debounce", "return", "every keystroke", "cancel"],
    },
    {
      anchor: "setResults(data.results);",
      severity: "medium",
      category: "bug",
      title: "Old responses can overwrite newer ones",
      explanation:
        "Requests can finish out of order: a slow response for \"re\" may arrive after the one for \"react\" and replace the right results. Abort the previous request (AbortController) or ignore stale responses.",
      keywords: ["race", "stale", "out of order", "abort", "abortcontroller", "older", "overwrite", "ignore"],
    },
    {
      anchor: "fetch(`/api/search?q=${query}`)",
      severity: "medium",
      category: "bug",
      title: "Query isn't URL-encoded",
      explanation: "Searching for `c++` or `a&b` sends a broken URL. Use `encodeURIComponent(query)` or `URLSearchParams`.",
      keywords: ["encode", "encodeuricomponent", "urlsearchparams", "escape", "special character", "&"],
    },
    {
      anchor: "dangerouslySetInnerHTML",
      severity: "high",
      category: "security",
      title: "Rendering titles as HTML (XSS)",
      explanation:
        "Result titles are inserted as raw HTML, so a title containing `<img onerror=…>` runs script in the user's session. Render `{r.title}` as text, or sanitize.",
      keywords: ["xss", "html", "script", "inject", "sanitize", "dangerously", "escape", "innerhtml"],
    },
    {
      anchor: "<li key={i}",
      severity: "low",
      category: "maintainability",
      title: "Index used as the list key",
      explanation: "Keys should be stable per item; with `key={i}` React reuses the wrong elements when results change. Use `r.id`.",
      keywords: ["key", "index", "r.id", "stable", "reconcil"],
    },
  ],
};

// ───────────────────────────── 3. payment retries (Python) ─────────────────────────────

const payBefore = `import requests

API = "https://payments.internal/v1"


def charge(customer_id, amount_cents, currency="USD"):
    resp = requests.post(
        f"{API}/charges",
        json={"customer": customer_id, "amount": amount_cents, "currency": currency},
        timeout=10,
    )
    resp.raise_for_status()
    return resp.json()["id"]
`;

const payAfter = `import time

import requests

API = "https://payments.internal/v1"


def with_retries(fn, attempts=5, errors=[]):
    for attempt in range(attempts):
        try:
            return fn()
        except Exception as exc:
            errors.append(exc)
            time.sleep(1)
    raise RuntimeError(f"failed after {attempts} attempts: {errors}")


def charge(customer_id, amount_cents, currency="USD"):
    def call():
        resp = requests.post(
            f"{API}/charges",
            json={"customer": customer_id, "amount": amount_cents, "currency": currency},
            timeout=10,
        )
        resp.raise_for_status()
        return resp.json()["id"]

    return with_retries(call)
`;

const payments: ReviewDef = {
  id: "review-payment-retries",
  title: "Retries for card charges",
  language: "Python",
  path: "billing/payments.py",
  difficulty: 3,
  context: `
**Retry failed charges**

The payment service occasionally times out or returns a 503 during deploys. This wraps \`charge\` in a
generic retry helper so checkout doesn't fail on a blip.
`,
  before: payBefore,
  after: payAfter,
  issues: [
    {
      anchor: "return with_retries(call)",
      severity: "high",
      category: "bug",
      title: "Retrying a charge can bill the customer twice",
      explanation:
        "A POST that timed out may still have succeeded. Retrying it without an idempotency key creates a second charge. Send one idempotency key per checkout and reuse it on every attempt.",
      keywords: ["idempot", "twice", "double", "duplicate", "charged again", "second charge", "key"],
    },
    {
      anchor: "def with_retries(fn, attempts=5, errors=[]):",
      severity: "medium",
      category: "bug",
      title: "Shared mutable default argument",
      explanation:
        "`errors=[]` is created once and shared by every call, so errors from earlier charges pile up forever and show up in later messages. Default to `None` and create the list inside.",
      keywords: ["mutable", "default", "shared", "errors=[]", "none", "list"],
    },
    {
      anchor: "except Exception as exc:",
      severity: "medium",
      category: "reliability",
      title: "Retries errors that will never succeed",
      explanation:
        "Every exception is retried — including 4xx responses such as a declined card or a bad request — which just adds 5 seconds of delay. Retry only timeouts, connection errors, 429 and 5xx.",
      keywords: ["4xx", "400", "402", "declin", "client error", "transient", "broad", "specific", "every exception", "all exception"],
    },
    {
      anchor: "time.sleep(1)",
      severity: "low",
      category: "performance",
      title: "Fixed delay, no backoff",
      explanation:
        "Sleeping a fixed second (even after the last attempt) hammers a struggling service in lockstep with every other client. Use exponential backoff with jitter and don't sleep after the final try.",
      keywords: ["backoff", "exponential", "jitter", "sleep", "last attempt", "fixed"],
    },
  ],
};

// ───────────────────────────── 4. profile cache (Java) ─────────────────────────────

const profileBefore = `package com.acme.profile;

import java.util.HashMap;
import java.util.Map;

public class ProfileService {
    private final ProfileRepository repository;

    public ProfileService(ProfileRepository repository) {
        this.repository = repository;
    }

    public Profile getProfile(long userId) {
        return repository.findById(userId);
    }

    public void updateProfile(long userId, ProfileUpdate update) {
        repository.save(userId, update);
    }
}
`;

const profileAfter = `package com.acme.profile;

import java.util.HashMap;
import java.util.Map;

public class ProfileService {
    private final ProfileRepository repository;
    private final Map<Long, Profile> cache = new HashMap<>();

    public ProfileService(ProfileRepository repository) {
        this.repository = repository;
    }

    public Profile getProfile(long userId) {
        Profile cached = cache.get(userId);
        if (cached != null) {
            return cached;
        }
        Profile profile = repository.findById(userId);
        cache.put(userId, profile);
        return profile;
    }

    public void updateProfile(long userId, ProfileUpdate update) {
        repository.save(userId, update);
    }
}
`;

const profiles: ReviewDef = {
  id: "review-profile-cache",
  title: "Cache user profiles",
  language: "Java",
  path: "src/main/java/com/acme/profile/ProfileService.java",
  difficulty: 3,
  context: `
**Cache profiles in memory**

\`getProfile\` is the hottest query in the service (every page load). \`ProfileService\` is a singleton shared
by all request threads. This adds an in-memory cache in front of the repository.
`,
  before: profileBefore,
  after: profileAfter,
  issues: [
    {
      anchor: "private final Map<Long, Profile> cache = new HashMap<>();",
      severity: "high",
      category: "concurrency",
      title: "HashMap shared across threads",
      explanation:
        "The service is used by many request threads at once, and HashMap isn't thread-safe: concurrent puts can lose entries or corrupt the map. Use a ConcurrentHashMap (e.g. with `computeIfAbsent`).",
      keywords: ["thread", "concurrent", "synchron", "race", "concurrenthashmap", "thread-safe", "threadsafe", "lock"],
    },
    {
      anchor: "repository.save(userId, update);",
      severity: "high",
      category: "bug",
      title: "Updates never reach the cache",
      explanation: "After `updateProfile` the old profile stays cached, so users keep seeing stale data until the process restarts. Evict (or refresh) the entry on update.",
      keywords: ["stale", "invalidat", "evict", "update", "outdated", "remove", "refresh", "old data"],
    },
    {
      anchor: "cache.put(userId, profile);",
      severity: "medium",
      category: "performance",
      title: "The cache grows without bound",
      explanation: "Every profile ever read stays in memory forever. Bound it (size limit / LRU) and give entries a time-to-live.",
      keywords: ["unbounded", "memory", "evict", "ttl", "size", "grow", "leak", "lru", "expire", "bound"],
    },
  ],
};

export const REVIEW_BANK: CodeReviewTask[] = [orders, search, payments, profiles].map((d) => buildReviewTask(d));

const BY_ID = new Map(REVIEW_BANK.map((t) => [t.id, t]));

export function curatedReviewTask(id: string): CodeReviewTask | null {
  return BY_ID.get(id) ?? null;
}
