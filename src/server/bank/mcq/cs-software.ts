import type { McqQuestion } from "@/lib/types";
import { randInt } from "../rng";
import { buildMcq, generatedMcq, numericDistractors, staticMcq } from "./_kit";

// ───────────────────────────── OOP ─────────────────────────────

const OOP = { category: "oop" as const };

export const oopMcqs: McqQuestion[] = [
  staticMcq({
    ...OOP,
    id: "mcq-oop-dynamic-dispatch",
    title: "Dynamic dispatch",
    difficulty: 1,
    topics: ["polymorphism", "inheritance"],
    tags: ["oop", "java"],
    prompt: `What does this Java program print?

\`\`\`java
class Notifier { String send() { return "generic"; } }
class SmsNotifier extends Notifier { @Override String send() { return "sms"; } }

Notifier n = new SmsNotifier();
System.out.println(n.send());
\`\`\``,
    correct: "sms",
    distractors: ["generic", "It does not compile", "It throws a ClassCastException"],
    explanation:
      "Overridden instance methods are dispatched on the runtime type of the object (SmsNotifier), not the declared type of the variable (Notifier).",
  }),
  staticMcq({
    ...OOP,
    id: "mcq-oop-liskov",
    title: "SOLID: square and rectangle",
    difficulty: 3,
    topics: ["solid", "design-principles"],
    tags: ["oop", "system-design"],
    prompt:
      "`Square extends Rectangle` and overrides `setWidth` so that it also changes the height. Code that sets a rectangle's width to 5 and height to 4 and expects an area of 20 now gets 16 for squares. Which principle is violated?",
    correct: "Liskov Substitution Principle",
    distractors: ["Single Responsibility Principle", "Open/Closed Principle", "Interface Segregation Principle"],
    explanation:
      "LSP says subtypes must be usable wherever the base type is expected without breaking its contract. A Square cannot honour Rectangle's independent width/height contract.",
  }),
  staticMcq({
    ...OOP,
    id: "mcq-oop-composition",
    title: "Composition vs inheritance",
    difficulty: 1,
    topics: ["composition", "inheritance"],
    tags: ["oop"],
    prompt: "Which relationship is best modelled with composition rather than inheritance?",
    correct: "An HTTP client has a retry policy",
    distractors: ["A SavingsAccount is an Account", "A Circle is a Shape", "An AdminUser is a User"],
    explanation:
      "“Has-a” relationships call for composition: the client holds a RetryPolicy object that can be swapped. The others are genuine “is-a” relationships.",
  }),
  staticMcq({
    ...OOP,
    id: "mcq-oop-overloading",
    title: "Overloading vs overriding",
    difficulty: 2,
    topics: ["polymorphism"],
    tags: ["oop", "java", "cpp"],
    prompt: "In Java or C++, which of these is resolved at compile time?",
    correct: "Choosing between overloaded methods with different parameter types",
    distractors: [
      "Calling an overridden method through a base-class reference",
      "Calling a virtual function through a pointer to the base class",
      "Calling an interface method implemented by several classes",
    ],
    explanation:
      "Overload resolution uses the static types of the arguments at compile time (static polymorphism). Overridden/virtual/interface calls are dispatched at runtime.",
  }),
  staticMcq({
    ...OOP,
    id: "mcq-oop-abstract-vs-interface",
    title: "Abstract class vs interface",
    difficulty: 2,
    topics: ["abstraction", "interfaces"],
    tags: ["oop", "java"],
    prompt: "In modern Java (8+), which statement is correct?",
    correct: "An abstract class can have instance fields and constructors; an interface cannot have instance fields",
    distractors: [
      "Interfaces cannot contain any method bodies",
      "A class can extend several abstract classes",
      "Abstract classes cannot contain implemented methods",
    ],
    explanation:
      "Interfaces may have default and static methods but no instance state; a class can implement many interfaces but extend only one class. Abstract classes can carry state, constructors and concrete methods.",
  }),
  staticMcq({
    ...OOP,
    id: "mcq-oop-dependency-inversion",
    title: "Dependency inversion",
    difficulty: 3,
    topics: ["solid", "dependency-injection"],
    tags: ["oop", "testing", "backend"],
    prompt:
      "`OrderService` creates `new MySqlOrderRepository()` inside its constructor, which makes it hard to unit-test. Which change applies the Dependency Inversion Principle?",
    correct: "Make OrderService depend on an OrderRepository interface passed in through its constructor",
    distractors: [
      "Make MySqlOrderRepository a singleton",
      "Move the SQL queries into OrderService",
      "Make OrderService extend MySqlOrderRepository",
    ],
    explanation:
      "High-level modules should depend on abstractions, not concrete implementations. Injecting an interface lets tests pass an in-memory fake and lets production swap databases.",
  }),
  staticMcq({
    ...OOP,
    id: "mcq-oop-python-mro",
    title: "Multiple inheritance and super()",
    difficulty: 4,
    topics: ["inheritance", "mro"],
    tags: ["oop", "python"],
    prompt: `What does this Python program print?

\`\`\`python
class A:
    def who(self): return "A"
class B(A):
    def who(self): return "B" + super().who()
class C(A):
    def who(self): return "C" + super().who()
class D(B, C):
    def who(self): return "D" + super().who()

print(D().who())
\`\`\``,
    correct: "DBCA",
    distractors: ["DBA", "DBACA", "DCBA"],
    explanation:
      "super() follows the method resolution order of the instance's class, not the parent of the class it's written in. D's MRO (C3 linearization) is D, B, C, A, so B's super() call goes to C, and A appears once.",
  }),
];

// ───────────────────────────── DSA ─────────────────────────────

const DSA = { category: "dsa" as const };

export const dsaMcqs: McqQuestion[] = [
  staticMcq({
    ...DSA,
    id: "mcq-dsa-build-heap",
    title: "Building a heap",
    difficulty: 3,
    topics: ["heap", "complexity"],
    tags: ["data-structures", "heap", "algorithms"],
    prompt: "What is the time complexity of building a binary heap from n unsorted elements with bottom-up heapify (sift-down from the last internal node to the root)?",
    correct: "O(n)",
    distractors: ["O(n log n)", "O(log n)", "O(n²)"],
    explanation:
      "Most nodes are near the bottom and sift down only a short distance; summing the heights gives O(n). Inserting elements one at a time would be O(n log n).",
  }),
  staticMcq({
    ...DSA,
    id: "mcq-dsa-priority-queue",
    title: "Choosing a data structure",
    difficulty: 1,
    topics: ["heap", "data-structure-choice"],
    tags: ["data-structures", "heap", "scheduling"],
    prompt:
      "A job scheduler repeatedly needs the job with the earliest deadline, while new jobs keep arriving. Which structure fits best?",
    correct: "A min-heap (priority queue) keyed by deadline",
    distractors: ["A hash map keyed by job id", "A stack", "An unsorted array scanned each time"],
    explanation: "A min-heap gives O(log n) insert and O(log n) extract-min, and O(1) peek at the earliest deadline.",
  }),
  staticMcq({
    ...DSA,
    id: "mcq-dsa-bst-worst-case",
    title: "Unbalanced BST",
    difficulty: 2,
    topics: ["trees", "binary-search-tree", "complexity"],
    tags: ["data-structures", "trees"],
    prompt: "Keys 1, 2, 3, …, n are inserted in that order into a plain (non-self-balancing) binary search tree. What is the worst-case time to search for a key?",
    correct: "O(n)",
    distractors: ["O(log n)", "O(1)", "O(n log n)"],
    explanation:
      "Sorted insertions make every node a right child, so the tree degenerates into a linked list of height n. Self-balancing trees (AVL, red-black) keep it O(log n).",
  }),
  staticMcq({
    ...DSA,
    id: "mcq-dsa-stable-sort",
    title: "Stable sorting",
    difficulty: 2,
    topics: ["sorting"],
    tags: ["algorithms", "sorting"],
    prompt:
      "You sort orders by customer after they were already sorted by timestamp, and need orders of the same customer to stay in timestamp order. Which algorithm is stable in its standard form?",
    correct: "Merge sort",
    distractors: ["Quicksort", "Heapsort", "Selection sort"],
    explanation:
      "A stable sort keeps equal keys in their original relative order. Merge sort (and insertion sort, TimSort) are stable; standard quicksort, heapsort and selection sort are not.",
  }),
  staticMcq({
    ...DSA,
    id: "mcq-dsa-hash-table",
    title: "Hash table lookups",
    difficulty: 2,
    topics: ["hashing", "complexity"],
    tags: ["data-structures", "hashing"],
    prompt: "For a hash table with a good hash function and a bounded load factor, what are the average and worst-case lookup times?",
    correct: "O(1) average, O(n) worst case",
    distractors: ["O(1) average and worst case", "O(log n) average, O(n) worst case", "O(n) average, O(n) worst case"],
    explanation:
      "On average each bucket holds O(1) keys, but if many keys collide into one bucket a lookup can degrade to scanning all n (some implementations switch long chains to trees to cap it at O(log n)).",
  }),
  staticMcq({
    ...DSA,
    id: "mcq-dsa-bfs-shortest-path",
    title: "Shortest path in an unweighted graph",
    difficulty: 2,
    topics: ["graphs", "bfs"],
    tags: ["algorithms", "graphs"],
    prompt: "What is the most efficient standard way to find the fewest hops between two users in an unweighted social graph?",
    correct: "Breadth-first search from the source",
    distractors: ["Depth-first search from the source", "Dijkstra's algorithm with a Fibonacci heap", "Sorting the vertices by degree"],
    explanation:
      "BFS explores vertices in order of distance, so the first time it reaches the target is via a shortest path, in O(V + E). Dijkstra works but is unnecessary overhead when all edges weigh 1.",
  }),
  staticMcq({
    ...DSA,
    id: "mcq-dsa-amortized-append",
    title: "Dynamic array appends",
    difficulty: 3,
    topics: ["amortized-analysis", "arrays"],
    tags: ["data-structures", "arrays", "algorithms"],
    prompt: "A dynamic array (like a Python list or Java ArrayList) doubles its capacity whenever it is full. What is the total cost of appending n items to an initially empty array?",
    correct: "O(n) total — amortized O(1) per append",
    distractors: ["O(n log n) total", "O(n²) total", "O(log n) total"],
    explanation:
      "Copies happen at sizes 1, 2, 4, …, n, and 1 + 2 + 4 + … + n < 2n, so all resizes together cost O(n). Growing by a constant amount (e.g. +10) instead would make it O(n²).",
  }),
  staticMcq({
    ...DSA,
    id: "mcq-dsa-quickselect",
    title: "k-th smallest element",
    difficulty: 4,
    topics: ["selection", "divide-and-conquer"],
    tags: ["algorithms", "sorting", "data-structures"],
    prompt: "You need the k-th smallest of n unsorted numbers, for an arbitrary k. Which approach runs in O(n) expected time?",
    correct: "Quickselect: partition around a random pivot and recurse into one side only",
    distractors: [
      "Sort the array and read index k − 1",
      "Insert everything into a balanced BST and do an in-order walk to position k",
      "Heapify all n numbers into a min-heap and pop k times",
    ],
    explanation:
      "Quickselect's expected work is n + n/2 + n/4 + … = O(n) (median-of-medians makes it worst-case linear). Sorting and BSTs are O(n log n); heapify + k pops is O(n + k log n), which is O(n log n) for k near n/2.",
  }),
  generatedMcq({
    ...DSA,
    id: "mcq-dsa-heap-indexing",
    title: "Array-backed heap indices",
    difficulty: 2,
    topics: ["heap", "arrays"],
    tags: ["data-structures", "heap"],
    generate: (rng) => {
      const i = randInt(rng, 3, 60);
      const askParent = rng() < 0.5;
      const ans = askParent ? Math.floor((i - 1) / 2) : 2 * i + 1;
      return buildMcq(
        rng,
        `A binary heap is stored in a 0-indexed array. What is the index of the ${askParent ? "parent" : "left child"} of the element at index ${i}?`,
        String(ans),
        numericDistractors(ans, askParent ? [Math.floor(i / 2), Math.floor((i + 1) / 2), i - 1, 2 * i + 1] : [2 * i, 2 * i + 2, 2 * i - 1, Math.floor((i - 1) / 2)]).map(String),
        `With 0-based indexing, the children of index k are 2k + 1 and 2k + 2, and the parent is ⌊(k − 1)/2⌋. ${askParent ? `⌊(${i} − 1)/2⌋ = ${ans}` : `2·${i} + 1 = ${ans}`}.`,
      );
    },
  }),
];

// ───────────────────────────── Web ─────────────────────────────

const WEB = { category: "web" as const };

export const webMcqs: McqQuestion[] = [
  staticMcq({
    ...WEB,
    id: "mcq-web-cache-control",
    title: "Cache-Control directives",
    difficulty: 3,
    topics: ["http-caching"],
    tags: ["web-performance", "caching", "frontend", "backend"],
    prompt: "Which `Cache-Control` directive lets a browser store a response but requires it to revalidate with the server before every reuse?",
    correct: "no-cache",
    distractors: ["no-store", "immutable", "public"],
    explanation:
      "no-cache = store it, but check with the origin (e.g. via ETag) before using it. no-store = never store it. immutable = reuse without revalidation while fresh. public = shared caches may store it.",
  }),
  staticMcq({
    ...WEB,
    id: "mcq-web-etag-304",
    title: "Conditional requests",
    difficulty: 2,
    topics: ["http-caching", "http"],
    tags: ["web-performance", "caching", "rest-api"],
    prompt: "A browser sends `If-None-Match` with an ETag that still matches the current version of the resource. How should the server respond?",
    correct: "304 Not Modified with no body",
    distractors: ["200 OK with the full body", "204 No Content", "412 Precondition Failed"],
    explanation:
      "A matching ETag means the cached copy is still valid, so the server replies 304 and the browser reuses its copy — saving the body transfer.",
  }),
  staticMcq({
    ...WEB,
    id: "mcq-web-cors-preflight",
    title: "CORS preflight",
    difficulty: 3,
    topics: ["cors", "security"],
    tags: ["frontend", "security", "javascript", "rest-api"],
    prompt: "Which cross-origin request made with `fetch()` triggers a CORS preflight (`OPTIONS`) request?",
    correct: "A PUT request with Content-Type: application/json",
    distractors: [
      "A GET request with no custom headers",
      "A POST with Content-Type: application/x-www-form-urlencoded",
      "An <img> tag loading a picture from another origin",
    ],
    explanation:
      "Only “simple” requests (GET/HEAD/POST with safelisted headers and form/text content types) skip preflight. PUT, custom headers or a JSON content type require the browser to ask permission first.",
  }),
  staticMcq({
    ...WEB,
    id: "mcq-web-rest-created",
    title: "REST response for creation",
    difficulty: 1,
    topics: ["rest", "http"],
    tags: ["rest-api", "backend"],
    prompt: "`POST /projects` successfully creates a new project. What is the most appropriate response?",
    correct: "201 Created with a Location header pointing to the new project",
    distractors: ["200 OK with an empty body", "202 Accepted with no further information", "204 No Content with the new id in a cookie"],
    explanation: "201 signals that a resource was created; the Location header (and usually the representation in the body) tells the client where it lives.",
  }),
  staticMcq({
    ...WEB,
    id: "mcq-web-httponly",
    title: "Cookie attributes",
    difficulty: 2,
    topics: ["cookies", "security"],
    tags: ["security", "auth", "frontend", "backend"],
    prompt: "Which cookie attribute stops JavaScript running in the page from reading a session cookie through `document.cookie`?",
    correct: "HttpOnly",
    distractors: ["Secure", "SameSite=Strict", "Domain"],
    explanation:
      "HttpOnly hides the cookie from scripts, limiting damage from XSS. Secure restricts it to HTTPS; SameSite controls cross-site sending (CSRF); Domain controls which hosts receive it.",
  }),
  staticMcq({
    ...WEB,
    id: "mcq-web-samesite-lax",
    title: "SameSite=Lax behaviour",
    difficulty: 4,
    topics: ["cookies", "csrf", "security"],
    tags: ["security", "auth", "frontend", "backend"],
    prompt: "Your session cookie is set with `SameSite=Lax`. On which cross-site request will the browser still attach it?",
    correct: "A top-level GET navigation when a user clicks a link from another site to yours",
    distractors: [
      "A cross-site HTML form POST to your site",
      "A fetch() from another origin with credentials: 'include'",
      "An <img> tag on another site that points at your API",
    ],
    explanation:
      "Lax cookies are withheld on cross-site subresource requests and non-safe methods, but sent on top-level navigations with safe methods (GET). That's why state-changing GET endpoints remain a CSRF risk even with Lax.",
  }),
  staticMcq({
    ...WEB,
    id: "mcq-web-jwt",
    title: "What a signed JWT guarantees",
    difficulty: 3,
    topics: ["jwt", "authentication"],
    tags: ["auth", "security", "backend"],
    prompt: "Which statement about a standard signed JWT (JWS) is true?",
    correct: "Anyone holding the token can read its claims; the signature only detects tampering",
    distractors: [
      "The payload is encrypted, so claims are hidden from the client",
      "It can be revoked instantly without any server-side state",
      "The signature proves the request came over HTTPS",
    ],
    explanation:
      "A JWS payload is just base64url-encoded JSON. The signature lets the server verify integrity and issuer, not confidentiality. Revocation needs short expiry, a denylist, or rotating keys.",
  }),
];
