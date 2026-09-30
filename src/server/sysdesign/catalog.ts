import "server-only";
import type { SysDesignSpec } from "./types";

/*
 * Hand-written system-design questions with a staged answer key. They are the offline fallback for generated
 * questions and the ground truth for the quick (keyword) check, so every point carries keywords a candidate
 * would naturally write, and diagram kinds where a box on the board is evidence enough.
 */

export const CURATED_PROMPTS: SysDesignSpec[] = [
  {
    id: "url-shortener",
    title: "Design a URL shortener",
    brief:
      "Build a service like bit.ly: people paste a long link and get a short one back; anyone opening the short link is redirected to the original. Links can optionally expire.",
    constraints: [
      "100 million new links a month",
      "Reads outnumber writes about 100 to 1",
      "Redirects should take well under 50 ms at the server",
    ],
    level: "junior",
    roleIds: ["swe", "backend", "fullstack", "security"],
    source: "curated",
    stages: {
      requirements: {
        ask: "What must it do on day one, and what can wait? Custom aliases, expiry, click stats?",
        points: [
          { text: "Core flows: create a short link and redirect to the original", keywords: ["redirect", "shorten", "short link", "short url", "create link"] },
          { text: "Redirects must be fast and highly available", keywords: ["latency", "availability", "available", "uptime", "fast", "low latency"] },
          { text: "Scope decisions: custom aliases, expiry, click analytics", keywords: ["custom alias", "alias", "expir", "ttl", "analytics", "click count", "clicks"] },
          { text: "Recognises a read-heavy workload", keywords: ["read-heavy", "read heavy", "100:1", "100 to 1", "reads outnumber", "mostly reads"] },
        ],
      },
      estimates: {
        ask: "How many redirects per second at peak? How much storage over five years?",
        points: [
          { text: "Writes: about 40 new links per second on average", keywords: ["40/s", "40 per second", "40 writes", "~40", "40 qps", "writes per second"] },
          { text: "Reads: thousands of redirects per second, more at peak", keywords: ["4000", "4k", "4,000", "reads per second", "peak", "qps", "rps"] },
          { text: "Storage: ~6 billion links, a few terabytes over five years", keywords: ["6 billion", "billion", "tb", "terabyte", "five years", "5 years"] },
          { text: "Code length: 7 base-62 characters give ~3.5 trillion codes", keywords: ["base62", "base 62", "base-62", "62^7", "7 char", "seven char", "trillion"] },
        ],
      },
      high_level: {
        ask: "Draw the path of a create request and of a redirect.",
        points: [
          { text: "Stateless app servers behind a load balancer", keywords: ["load balancer", "stateless", "horizontal"], kinds: ["lb"] },
          { text: "A key-value or SQL store mapping code → long URL", keywords: ["key-value", "key value", "dynamo", "cassandra", "postgres", "mysql", "database"], kinds: ["database"] },
          { text: "A cache in front of the store for hot links", keywords: ["cache", "redis", "memcache"], kinds: ["cache"] },
          { text: "The redirect is an HTTP 301/302 with a Location header", keywords: ["301", "302", "http redirect", "location header"] },
        ],
      },
      deep_dive: {
        ask: "How do you generate short codes without collisions? How is lookup kept fast?",
        points: [
          { text: "Collision-free codes: a counter + base-62, ID ranges per server, or hash with retry", keywords: ["counter", "base62", "base 62", "hash", "collision", "snowflake", "ticket server", "id range", "unique id", "zookeeper"] },
          { text: "Lookup path: cache first, then the store; an eviction policy such as LRU", keywords: ["cache-aside", "cache aside", "read-through", "read through", "lru", "evict", "cache miss", "cache hit"] },
          { text: "Data model and partitioning by short code", keywords: ["shard", "partition", "primary key", "schema", "index", "consistent hashing"] },
          { text: "Expiry and cleanup of old links", keywords: ["expir", "ttl", "cleanup", "clean up", "lazy delet", "background job", "cron"] },
        ],
      },
      tradeoffs: {
        ask: "What breaks first at 10x traffic, and what would you give up?",
        points: [
          { text: "301 vs 302: cacheable redirects vs accurate click counts", keywords: ["301 vs 302", "permanent", "temporary", "browser cache"] },
          { text: "Sequential codes are guessable; random codes cost collision checks", keywords: ["predictable", "sequential", "enumerat", "guess", "random code"] },
          { text: "Replication and consistency for new links across regions", keywords: ["replica", "replication", "multi-region", "eventual", "consisten"] },
          { text: "Abuse controls: rate limits and malicious-link checks", keywords: ["rate limit", "abuse", "spam", "malicious", "phishing", "blocklist"] },
        ],
      },
    },
    deepDives: [
      "Two app servers hand out a short code at the same moment. How do you guarantee they never collide?",
      "A celebrity posts one of your links and it gets 50,000 hits a second. What happens to your cache and database?",
      "How would you add click analytics without slowing redirects down?",
    ],
  },
  {
    id: "rate-limiter",
    title: "Design an API rate limiter",
    brief:
      "Every request to a public API goes through a rate limiter that allows each client, say, 100 requests a minute and rejects the rest. It runs in front of many API servers.",
    constraints: ["50,000 requests per second across the fleet", "Adds at most a few milliseconds per request", "Limits per API key and per IP"],
    level: "mid",
    roleIds: ["backend", "devops", "security", "swe"],
    source: "curated",
    stages: {
      requirements: {
        ask: "Who is limited, by what key, and what happens to a rejected request?",
        points: [
          { text: "Limits keyed by API key, user or IP, with per-endpoint rules", keywords: ["api key", "per user", "per ip", "per client", "per endpoint", "ip address"] },
          { text: "Rejected requests get HTTP 429 with Retry-After / limit headers", keywords: ["429", "retry-after", "retry after", "x-ratelimit", "too many requests"] },
          { text: "Low added latency and no single point of failure", keywords: ["latency", "overhead", "milliseconds", "single point of failure", "available"] },
          { text: "Decides whether limits are exact or approximately right", keywords: ["approximate", "exact", "strict", "soft limit", "accuracy", "burst"] },
        ],
      },
      estimates: {
        ask: "How many counters live at once, and how many checks per second hit the store?",
        points: [
          { text: "~50k checks per second means an in-memory store", keywords: ["50k", "50,000", "50000", "per second", "qps", "rps"] },
          { text: "Counter memory: millions of keys × tens of bytes fits in RAM", keywords: ["million keys", "bytes", "memory", "mb", "gb", "ram"] },
          { text: "Keys expire after the window, bounding memory", keywords: ["expire", "ttl", "window"] },
        ],
      },
      high_level: {
        ask: "Where does the limiter sit, and where do the counters live?",
        points: [
          { text: "Limiter as middleware or at the API gateway / load balancer", keywords: ["gateway", "middleware", "sidecar", "reverse proxy", "envoy", "nginx"], kinds: ["lb"] },
          { text: "Shared counters in a fast store such as Redis", keywords: ["redis", "memcache", "in-memory", "shared counter"], kinds: ["cache"] },
          { text: "Rules stored centrally and pushed to or cached by the limiters", keywords: ["rules", "config", "configuration", "policy store"] },
          { text: "API servers behind the limiter", keywords: ["api server", "backend", "service"], kinds: ["service"] },
        ],
      },
      deep_dive: {
        ask: "Which algorithm, and how do you keep counts correct with many limiter instances?",
        points: [
          { text: "Chooses an algorithm: token bucket, leaky bucket, fixed or sliding window", keywords: ["token bucket", "leaky bucket", "fixed window", "sliding window", "sliding log", "gcra"] },
          { text: "Atomic updates: INCR with expiry or a Lua script, avoiding race conditions", keywords: ["atomic", "incr", "lua", "race condition", "compare-and-set", "cas", "transaction"] },
          { text: "Handles the fixed-window edge burst", keywords: ["boundary", "edge of the window", "double burst", "2x", "window edge"] },
          { text: "Local counters with periodic sync to cut store round trips", keywords: ["local cache", "local counter", "sync", "batch", "in-process"] },
        ],
      },
      tradeoffs: {
        ask: "What if the counter store is slow or down? What do you trade for speed?",
        points: [
          { text: "Fail open vs fail closed when the store is unavailable", keywords: ["fail open", "fail-open", "fail closed", "fail-closed", "fallback"] },
          { text: "Accuracy vs latency: local approximations vs a central round trip", keywords: ["accuracy", "approximate", "eventual", "trade-off", "tradeoff"] },
          { text: "Hot keys and sharding the counter store", keywords: ["hot key", "shard", "partition", "consistent hashing", "cluster"] },
          { text: "Multi-region limits: global vs per-region counts", keywords: ["region", "global limit", "multi-region", "geo"] },
        ],
      },
    },
    deepDives: [
      "Two limiter instances read the same counter at the same moment. How do you stop both letting a request through at the limit?",
      "Redis goes down for thirty seconds. What does your limiter do, and why?",
      "A customer complains they got 429s while under their quota. How would you investigate?",
    ],
  },
  {
    id: "news-feed",
    title: "Design a social news feed",
    brief:
      "Users follow other users and see a home feed of recent posts from the people they follow, newest or most relevant first. Posts can contain text and images.",
    constraints: ["200 million daily active users", "Average user follows 200 accounts; some accounts have 50 million followers", "Feed loads in under 300 ms"],
    level: "senior",
    roleIds: ["backend", "fullstack", "swe", "mobile"],
    source: "curated",
    stages: {
      requirements: {
        ask: "Which features are in scope (posting, following, ranking, media), and what matters most: freshness or speed?",
        points: [
          { text: "Core: publish a post, follow users, read a home feed", keywords: ["publish", "post", "follow", "home feed", "timeline"] },
          { text: "Feed ordering: chronological vs ranked", keywords: ["chronological", "ranked", "ranking", "relevance", "newest"] },
          { text: "Fast feed reads; slightly stale feeds are acceptable", keywords: ["latency", "fast", "eventual", "stale", "freshness"] },
          { text: "Media uploads handled separately from the feed", keywords: ["image", "media", "photo", "upload"] },
        ],
      },
      estimates: {
        ask: "How many feed reads and new posts per second? How big is fan-out?",
        points: [
          { text: "Feed reads: tens of thousands per second at peak", keywords: ["reads per second", "qps", "rps", "peak", "per second"] },
          { text: "Fan-out: each post goes to hundreds of followers on average", keywords: ["fan-out", "fanout", "fan out", "200 followers", "followers"] },
          { text: "Storage for posts and media per day", keywords: ["tb", "gb", "storage", "per day", "petabyte"] },
        ],
      },
      high_level: {
        ask: "Draw the write path of a post and the read path of a feed.",
        points: [
          { text: "Post service writing to a posts store", keywords: ["post service", "posts table", "posts db", "database"], kinds: ["database"] },
          { text: "Fan-out workers fed by a queue", keywords: ["queue", "kafka", "worker", "fan-out service", "async"], kinds: ["queue"] },
          { text: "Precomputed feeds held in a cache", keywords: ["feed cache", "redis", "cache", "timeline cache"], kinds: ["cache"] },
          { text: "Media in object storage served through a CDN", keywords: ["s3", "object storage", "blob", "cdn"], kinds: ["storage", "cdn"] },
        ],
      },
      deep_dive: {
        ask: "Push (fan-out on write) or pull (fan-out on read)? What about celebrities?",
        points: [
          { text: "Fan-out on write for normal users: push post ids into followers' feeds", keywords: ["fan-out on write", "fanout on write", "push model", "push"] },
          { text: "Fan-out on read for celebrities, merged at read time (hybrid)", keywords: ["fan-out on read", "pull model", "pull", "celebrit", "hybrid", "merge"] },
          { text: "Feed stores only post ids; posts are hydrated in bulk", keywords: ["post id", "hydrat", "multi-get", "batch get", "ids only"] },
          { text: "Pagination with a cursor, not offsets", keywords: ["cursor", "pagination", "paginat", "since_id", "max_id"] },
        ],
      },
      tradeoffs: {
        ask: "What do you trade between write cost, read latency and freshness?",
        points: [
          { text: "Push is fast to read but expensive to write for big accounts", keywords: ["write amplification", "expensive writes", "trade-off", "tradeoff"] },
          { text: "Inactive users: skip or lazily build their feeds", keywords: ["inactive", "lazy", "on demand", "cold users"] },
          { text: "Ranking adds latency and needs a fallback", keywords: ["ranking model", "ml ranking", "fallback", "timeout"] },
          { text: "Consistency: deleted or edited posts in precomputed feeds", keywords: ["delete", "edit", "tombstone", "consisten", "invalidat"] },
        ],
      },
    },
    deepDives: [
      "An account with 50 million followers posts. Walk me through exactly what happens in your system.",
      "A user deletes a post that is already in ten million cached feeds. How does it disappear?",
      "How would you add ranking without breaking your 300 millisecond budget?",
    ],
  },
  {
    id: "chat-app",
    title: "Design a chat app",
    brief:
      "One-to-one and small group chat, like WhatsApp: messages arrive in real time, show sent / delivered / read ticks, and sync to a phone that was offline.",
    constraints: ["50 million daily active users", "Groups of up to 100 people", "Messages must never be lost or reordered within a chat"],
    level: "mid",
    roleIds: ["mobile", "fullstack", "backend", "frontend"],
    source: "curated",
    stages: {
      requirements: {
        ask: "Which features are in scope, and what guarantees do messages need?",
        points: [
          { text: "One-to-one and group messaging in real time", keywords: ["one-to-one", "1:1", "group", "real time", "real-time"] },
          { text: "Delivery states: sent, delivered, read", keywords: ["delivered", "read receipt", "ticks", "sent", "seen"] },
          { text: "Offline users receive messages when they reconnect", keywords: ["offline", "reconnect", "sync", "catch up"] },
          { text: "Ordering and no message loss", keywords: ["order", "no loss", "durab", "at-least-once", "exactly once"] },
        ],
      },
      estimates: {
        ask: "How many concurrent connections and messages per second?",
        points: [
          { text: "Millions of concurrent connections to hold open", keywords: ["concurrent", "connections", "million connections"] },
          { text: "Messages per second at peak", keywords: ["messages per second", "per second", "qps", "peak"] },
          { text: "Message storage per day", keywords: ["storage", "tb", "gb", "per day"] },
        ],
      },
      high_level: {
        ask: "How does a message get from one phone to another?",
        points: [
          { text: "Persistent connections (WebSocket) to gateway / chat servers", keywords: ["websocket", "web socket", "persistent connection", "long poll", "mqtt", "gateway"], kinds: ["lb"] },
          { text: "Message store written before acknowledging", keywords: ["message store", "cassandra", "database", "hbase", "persist"], kinds: ["database"] },
          { text: "Routing: which server holds each user's connection (presence / session registry)", keywords: ["session registry", "presence", "routing", "which server", "connection map"], kinds: ["cache"] },
          { text: "Push notifications for users who are offline", keywords: ["push notification", "apns", "fcm", "notification"], kinds: ["external"] },
        ],
      },
      deep_dive: {
        ask: "How do you keep messages ordered, delivered once, and synced across devices?",
        points: [
          { text: "Per-chat sequence numbers for ordering", keywords: ["sequence number", "seq", "monotonic", "per-chat", "ordering"] },
          { text: "Client-generated message ids to deduplicate retries", keywords: ["idempot", "dedup", "message id", "client id", "uuid"] },
          { text: "Sync by asking for everything after the last seen sequence number", keywords: ["last seen", "cursor", "since", "sync", "inbox"] },
          { text: "Group fan-out through a queue", keywords: ["fan-out", "fanout", "queue", "kafka"], kinds: ["queue"] },
        ],
      },
      tradeoffs: {
        ask: "What would you give up, and what fails when a chat server dies?",
        points: [
          { text: "Server failure: clients reconnect elsewhere and resync", keywords: ["reconnect", "failover", "server dies", "crash"] },
          { text: "End-to-end encryption limits server-side features", keywords: ["end-to-end", "e2e", "encrypt"] },
          { text: "Read receipts in big groups are costly; batch or cap them", keywords: ["batch", "cap", "large group", "expensive"] },
          { text: "Push vs pull for delivery; battery and data on mobile", keywords: ["battery", "mobile data", "pull", "polling"] },
        ],
      },
    },
    deepDives: [
      "A phone was offline for a week in twenty busy groups. How does it catch up without downloading everything twice?",
      "The chat server holding Alice's connection crashes mid-message. What does Alice see, and what does Bob see?",
      "How would you show 'typing…' without overloading the servers?",
    ],
  },
  {
    id: "typeahead",
    title: "Design search autocomplete",
    brief:
      "As someone types in a search box, show the top 5 suggestions for what they have typed so far, ranked by popularity. Suggestions should appear as they type.",
    constraints: ["10 million searches a day", "Suggestions visible within ~100 ms of a keystroke", "Popular queries change over the day"],
    level: "mid",
    roleIds: ["frontend", "fullstack", "swe", "backend"],
    source: "curated",
    stages: {
      requirements: {
        ask: "What does the box show, how fast, and how fresh do suggestions need to be?",
        points: [
          { text: "Top-k suggestions for a prefix, ranked by popularity", keywords: ["prefix", "top 5", "top-k", "top k", "popular", "ranked"] },
          { text: "Very low latency per keystroke", keywords: ["latency", "100 ms", "fast", "per keystroke"] },
          { text: "Freshness: trending queries appear within minutes or hours", keywords: ["trending", "fresh", "hourly", "update"] },
          { text: "Keyboard and screen-reader friendly suggestion list", keywords: ["keyboard", "arrow key", "aria", "accessib", "combobox", "screen reader"] },
        ],
      },
      estimates: {
        ask: "How many suggestion requests per second, and how big is the index?",
        points: [
          { text: "Several requests per search (one per keystroke, minus debouncing)", keywords: ["per keystroke", "keystrokes", "requests per search", "debounce"] },
          { text: "Suggestion QPS in the thousands", keywords: ["qps", "per second", "rps", "thousand"] },
          { text: "Index size: millions of prefixes fit in memory", keywords: ["memory", "gb", "million prefixes", "in-memory"] },
        ],
      },
      high_level: {
        ask: "Draw the path from a keystroke to rendered suggestions, and how the index is rebuilt.",
        points: [
          { text: "Client debounces input and caches recent prefixes", keywords: ["debounce", "client cache", "browser cache", "memo"], kinds: ["client"] },
          { text: "Suggestion service serving from an in-memory trie or prefix index", keywords: ["trie", "prefix index", "prefix tree", "in-memory"], kinds: ["service"] },
          { text: "Offline pipeline aggregating query logs into the index", keywords: ["query log", "aggregat", "batch job", "pipeline", "spark"], kinds: ["queue", "storage"] },
          { text: "CDN or cache for the hottest prefixes", keywords: ["cdn", "cache", "redis"], kinds: ["cdn", "cache"] },
        ],
      },
      deep_dive: {
        ask: "How is top-k per prefix computed quickly, and how does the client stay correct?",
        points: [
          { text: "Store the precomputed top-k at each trie node", keywords: ["top-k at each node", "precomput", "cached top", "each node"] },
          { text: "Ignore out-of-order responses (request ids or cancellation)", keywords: ["out of order", "race", "abortcontroller", "abort", "cancel", "stale response", "latest request"] },
          { text: "Shard the index by prefix range", keywords: ["shard", "partition", "prefix range"] },
          { text: "Filter offensive or unsafe suggestions", keywords: ["filter", "blocklist", "offensive", "unsafe", "moderat"] },
        ],
      },
      tradeoffs: {
        ask: "Freshness vs cost, and client work vs server work: where do you land?",
        points: [
          { text: "Debounce delay trades responsiveness for fewer requests", keywords: ["debounce", "trade-off", "tradeoff", "responsive"] },
          { text: "Rebuild frequency: freshness vs rebuild cost", keywords: ["rebuild", "incremental", "freshness", "hourly", "daily"] },
          { text: "Personalised suggestions cost cache hit rate", keywords: ["personali", "per user", "hit rate"] },
        ],
      },
    },
    deepDives: [
      "The user types 'sys' quickly and the response for 's' arrives last. What does your UI show, and how do you prevent a flicker?",
      "A news event makes a brand-new query trend in minutes. How does it reach the suggestions?",
      "How would you make the suggestion list fully usable with a keyboard and a screen reader?",
    ],
  },
  {
    id: "feature-store",
    title: "Design a feature store",
    brief:
      "Build the shared platform ML teams use to define features once, compute them from raw data, and serve the same values to model training (historical) and to live predictions (low latency).",
    constraints: ["Hundreds of features across 20 teams", "Online reads under 10 ms for live predictions", "Training sets need point-in-time correct values"],
    level: "senior",
    roleIds: ["ml", "data-engineer", "data-scientist"],
    source: "curated",
    stages: {
      requirements: {
        ask: "Who uses it for what? What must be true of training data vs live data?",
        points: [
          { text: "Offline store for training, online store for serving", keywords: ["offline store", "online store", "training", "serving"] },
          { text: "Same feature definition used for training and serving (no skew)", keywords: ["training-serving skew", "skew", "same definition", "consisten", "single definition"] },
          { text: "Point-in-time correct training data (no leakage)", keywords: ["point-in-time", "point in time", "leakage", "as of", "time travel"] },
          { text: "Feature registry: discovery, ownership, versioning", keywords: ["registry", "catalog", "metadata", "version", "owner", "lineage"] },
        ],
      },
      estimates: {
        ask: "How many online reads per second, and how much offline data?",
        points: [
          { text: "Online read QPS and the latency budget per prediction", keywords: ["qps", "per second", "10 ms", "latency budget", "p99"] },
          { text: "Offline history size: entities × features × time", keywords: ["tb", "entities", "history", "rows", "billion"] },
          { text: "Freshness per feature: batch (daily) vs streaming (seconds)", keywords: ["freshness", "daily", "hourly", "seconds", "streaming", "real-time"] },
        ],
      },
      high_level: {
        ask: "Draw how raw data becomes features in both stores, and how a model reads them.",
        points: [
          { text: "Batch pipelines from the warehouse / data lake", keywords: ["batch", "spark", "warehouse", "data lake", "airflow", "dbt"], kinds: ["storage"] },
          { text: "Streaming pipelines from event streams for fresh features", keywords: ["stream", "kafka", "flink", "kinesis"], kinds: ["queue"] },
          { text: "Online store: a low-latency key-value store", keywords: ["redis", "dynamo", "cassandra", "key-value", "online store"], kinds: ["cache", "database"] },
          { text: "Serving API used by the model service", keywords: ["feature server", "serving api", "get features", "model service"], kinds: ["service"] },
        ],
      },
      deep_dive: {
        ask: "How do you build a point-in-time correct training set, and keep online values in sync?",
        points: [
          { text: "Point-in-time join on event timestamps", keywords: ["point-in-time join", "as-of join", "timestamp", "event time"] },
          { text: "Materialize from offline to online on a schedule (or stream both)", keywords: ["materializ", "backfill", "sync", "dual write", "write to both"] },
          { text: "Entity keys and feature versioning", keywords: ["entity", "key", "version"] },
          { text: "Monitoring: freshness, nulls and distribution drift", keywords: ["monitor", "drift", "freshness", "null", "data quality"] },
        ],
      },
      tradeoffs: {
        ask: "What would you build vs buy, and what do you trade for freshness?",
        points: [
          { text: "Streaming freshness vs batch simplicity and cost", keywords: ["streaming vs batch", "cost", "complexity", "trade-off", "tradeoff"] },
          { text: "Online store cost: only serve features models actually use", keywords: ["cost", "ttl", "only serve", "memory"] },
          { text: "Build vs buy (Feast, Tecton, a managed store)", keywords: ["feast", "tecton", "managed", "build vs buy", "vertex", "sagemaker"] },
        ],
      },
    },
    deepDives: [
      "A model does great offline and badly in production. How would your feature store help you find out whether it is training-serving skew?",
      "Walk me through building a training set for events from last March with the feature values as they were then.",
      "A streaming job falls two hours behind. What do live predictions see, and what should they see?",
    ],
  },
  {
    id: "model-serving",
    title: "Design a model-serving system",
    brief:
      "Serve predictions from trained models behind an API for several product teams: roll out new model versions safely, keep latency low, and control GPU cost.",
    constraints: ["5,000 predictions per second at peak", "p99 latency under 100 ms", "New model versions ship weekly"],
    level: "mid",
    roleIds: ["ml", "devops", "backend"],
    source: "curated",
    stages: {
      requirements: {
        ask: "What does a caller send and get back, and what does 'safe rollout' mean here?",
        points: [
          { text: "Online prediction API (plus batch predictions where latency doesn't matter)", keywords: ["prediction api", "online", "batch prediction", "endpoint", "rest", "grpc"] },
          { text: "Latency and throughput targets", keywords: ["latency", "p99", "throughput", "per second"] },
          { text: "Versioned models with safe rollout and rollback", keywords: ["version", "rollback", "roll back", "rollout", "canary"] },
          { text: "Monitoring of model quality, not just uptime", keywords: ["monitor", "drift", "accuracy", "quality"] },
        ],
      },
      estimates: {
        ask: "How many replicas or GPUs does 5,000 predictions a second need?",
        points: [
          { text: "Per-replica throughput → number of replicas", keywords: ["replicas", "per replica", "per gpu", "instances", "throughput"] },
          { text: "Model size and memory per replica", keywords: ["gb", "memory", "model size", "vram"] },
          { text: "Headroom for peaks and failures", keywords: ["headroom", "peak", "n+1", "buffer"] },
        ],
      },
      high_level: {
        ask: "Draw the request path and where models come from.",
        points: [
          { text: "Gateway / load balancer routing to model servers", keywords: ["gateway", "load balancer", "router"], kinds: ["lb"] },
          { text: "Model servers (e.g. Triton, TorchServe) running containers", keywords: ["model server", "triton", "torchserve", "tf serving", "container", "kubernetes"], kinds: ["service"] },
          { text: "Model registry / artifact store holding versions", keywords: ["registry", "mlflow", "artifact", "s3"], kinds: ["storage"] },
          { text: "Features fetched from a feature store or passed by the caller", keywords: ["feature store", "features"], kinds: ["database", "cache"] },
        ],
      },
      deep_dive: {
        ask: "How do you hit the latency target, and how does a new version go live?",
        points: [
          { text: "Dynamic batching on GPUs", keywords: ["batching", "dynamic batch", "micro-batch", "batch size"] },
          { text: "Canary or shadow deployment with automatic rollback", keywords: ["canary", "shadow", "a/b", "traffic split", "blue-green", "blue green"] },
          { text: "Autoscaling on queue depth or latency", keywords: ["autoscal", "hpa", "scale out", "queue depth"] },
          { text: "Faster models: quantization, distillation, caching results", keywords: ["quantiz", "distill", "onnx", "tensorrt", "cache"] },
        ],
      },
      tradeoffs: {
        ask: "GPU vs CPU, batching vs latency, freshness vs safety: what do you choose?",
        points: [
          { text: "Bigger batches raise throughput but add latency", keywords: ["batch", "latency", "throughput", "trade-off", "tradeoff"] },
          { text: "GPU cost vs CPU for small models", keywords: ["gpu", "cpu", "cost"] },
          { text: "Fallback when a model is slow or down (default or previous model)", keywords: ["fallback", "timeout", "default prediction", "previous model", "degrade"] },
        ],
      },
    },
    deepDives: [
      "Your new model version is 2% more accurate offline but p99 latency doubled. How do you decide whether to ship it?",
      "Walk me through a canary rollout that automatically rolls back. What metrics trigger it?",
      "Traffic triples during a sale. What scales, how fast, and what breaks first?",
    ],
  },
  {
    id: "clickstream",
    title: "Design a real-time clickstream analytics pipeline",
    brief:
      "Collect page views and clicks from a website and apps, and power a live dashboard (active users, top pages in the last 5 minutes) plus daily reports for analysts.",
    constraints: ["1 billion events a day, 3x at peak hours", "Dashboard lags reality by under a minute", "Analysts query months of history with SQL"],
    level: "mid",
    roleIds: ["data-engineer", "data-scientist", "backend"],
    source: "curated",
    stages: {
      requirements: {
        ask: "Which questions must the live view answer vs the daily reports, and how accurate must they be?",
        points: [
          { text: "Real-time metrics and historical SQL analysis are separate needs", keywords: ["real-time", "real time", "historical", "batch", "sql"] },
          { text: "Freshness target for the dashboard", keywords: ["under a minute", "latency", "freshness", "seconds"] },
          { text: "Event schema and late or duplicate events", keywords: ["schema", "late", "duplicate", "out of order"] },
          { text: "Privacy: PII handling and retention", keywords: ["pii", "privacy", "gdpr", "retention", "anonymi"] },
        ],
      },
      estimates: {
        ask: "Events per second at peak, bytes per event, storage per day?",
        points: [
          { text: "~12k events/s average, ~35k at peak", keywords: ["12k", "12,000", "35k", "per second", "events/s", "eps"] },
          { text: "Bytes per event → GB/TB per day", keywords: ["bytes", "gb per day", "tb", "per day"] },
          { text: "Retention and compression in the warehouse", keywords: ["retention", "compress", "parquet", "columnar"] },
        ],
      },
      high_level: {
        ask: "Draw the path from a click to the dashboard and to the warehouse.",
        points: [
          { text: "Collection endpoint that validates and batches events", keywords: ["collector", "ingest", "tracking endpoint", "beacon"], kinds: ["service"] },
          { text: "Durable event log (Kafka / Kinesis)", keywords: ["kafka", "kinesis", "pubsub", "pub/sub", "event log"], kinds: ["queue"] },
          { text: "Stream processor computing windowed aggregates", keywords: ["flink", "spark streaming", "stream processor", "window"], kinds: ["service"] },
          { text: "Warehouse / lake for history (object storage + SQL engine)", keywords: ["warehouse", "bigquery", "snowflake", "s3", "data lake", "parquet"], kinds: ["storage", "database"] },
        ],
      },
      deep_dive: {
        ask: "How are 'last 5 minutes' metrics computed correctly with late and duplicate events?",
        points: [
          { text: "Event-time windows with watermarks for late data", keywords: ["event time", "watermark", "late data", "tumbling", "sliding window"] },
          { text: "Deduplication by event id", keywords: ["dedup", "event id", "idempot", "exactly-once", "exactly once"] },
          { text: "Approximate distinct counts (HyperLogLog) for active users", keywords: ["hyperloglog", "hll", "approximate", "distinct count"] },
          { text: "Partitioning by time (and key) in storage", keywords: ["partition", "by date", "by hour", "bucket"] },
        ],
      },
      tradeoffs: {
        ask: "Lambda vs kappa, exact vs approximate: what do you pick?",
        points: [
          { text: "Separate batch + stream paths vs one streaming path", keywords: ["lambda", "kappa", "batch layer", "single pipeline"] },
          { text: "Approximate counts trade accuracy for memory", keywords: ["approximate", "accuracy", "memory", "trade-off", "tradeoff"] },
          { text: "Backpressure and replay when a consumer falls behind", keywords: ["backpressure", "replay", "lag", "consumer lag", "retention"] },
        ],
      },
    },
    deepDives: [
      "Mobile apps batch events and upload them hours later. How do they show up in your 5-minute window and your daily report?",
      "Your stream job crashes and restarts. How do you avoid double counting?",
      "An analyst's daily numbers disagree with the dashboard by 3%. Where would you look first?",
    ],
  },
  {
    id: "metrics-alerting",
    title: "Design a metrics and alerting system",
    brief:
      "Collect metrics (CPU, latency, error rates) from thousands of servers, show them on dashboards, and page the on-call engineer when something is wrong — without paging them for noise.",
    constraints: ["10,000 hosts, each sending 500 metrics every 10 seconds", "Dashboards over the last 30 days", "Alerts fire within a minute"],
    level: "senior",
    roleIds: ["devops", "backend", "swe"],
    source: "curated",
    stages: {
      requirements: {
        ask: "What gets collected, how long is it kept, and what makes a good alert?",
        points: [
          { text: "Time-series metrics with labels (host, service, region)", keywords: ["time series", "time-series", "labels", "tags", "dimensions"] },
          { text: "Retention with downsampling of old data", keywords: ["retention", "downsampl", "rollup", "roll-up"] },
          { text: "Alert rules with thresholds and durations; routing to on-call", keywords: ["alert rule", "threshold", "on-call", "pagerduty", "routing"] },
          { text: "Avoid alert fatigue: dedup, grouping, silencing", keywords: ["fatigue", "noise", "dedup", "group", "silenc", "inhibit"] },
        ],
      },
      estimates: {
        ask: "Data points per second, and storage for 30 days?",
        points: [
          { text: "~500k data points per second", keywords: ["500k", "500,000", "points per second", "samples per second"] },
          { text: "Bytes per point after compression → storage per day", keywords: ["bytes per", "compress", "gorilla", "tb", "gb per day"] },
          { text: "Cardinality: number of distinct series", keywords: ["cardinality", "series", "distinct"] },
        ],
      },
      high_level: {
        ask: "Draw how a metric travels from a host to a dashboard and to a page.",
        points: [
          { text: "Agents on hosts pushing (or a scraper pulling)", keywords: ["agent", "scrape", "pull", "push", "exporter", "prometheus"], kinds: ["client"] },
          { text: "Ingestion tier with a buffer / queue", keywords: ["ingest", "kafka", "buffer", "queue"], kinds: ["queue"] },
          { text: "Time-series database", keywords: ["tsdb", "time-series database", "influx", "prometheus", "m3", "victoriametrics", "database"], kinds: ["database"] },
          { text: "Alert evaluator and notification service", keywords: ["alertmanager", "alert evaluator", "rule engine", "notification", "pager"], kinds: ["service", "external"] },
        ],
      },
      deep_dive: {
        ask: "How do you store and query series efficiently, and evaluate alerts reliably?",
        points: [
          { text: "Compression (delta-of-delta, XOR) and time-partitioned blocks", keywords: ["delta", "xor", "gorilla", "block", "chunk"] },
          { text: "Sharding series by hash of labels", keywords: ["shard", "hash", "partition", "consistent hashing"] },
          { text: "Alert evaluation with 'for' durations and hysteresis", keywords: ["for duration", "hysteresis", "flapping", "sustained", "for 5 minutes"] },
          { text: "Meta-monitoring: alert when the pipeline itself is broken", keywords: ["meta-monitor", "dead man", "watchdog", "heartbeat", "monitor the monitor"] },
        ],
      },
      tradeoffs: {
        ask: "Push vs pull, resolution vs cost, availability of alerting vs dashboards?",
        points: [
          { text: "Push vs pull collection", keywords: ["push vs pull", "pull model", "push model"] },
          { text: "High cardinality labels explode cost", keywords: ["cardinality", "user id label", "cost"] },
          { text: "Alerting must stay up even when dashboards are degraded", keywords: ["separate", "independent", "degrad", "availability"] },
        ],
      },
    },
    deepDives: [
      "A developer adds a user-id label to a request metric and the database falls over. What happened, and how do you prevent it?",
      "Your alerting pipeline itself goes down at 3 a.m. How does anyone find out?",
      "How would you turn a CPU alert that flaps every few minutes into one that pages only when it matters?",
    ],
  },
];

const BY_ID = new Map(CURATED_PROMPTS.map((p) => [p.id, p]));

export function curatedPrompt(id: string): SysDesignSpec | null {
  return BY_ID.get(id) ?? null;
}
