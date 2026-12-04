# Collections internals: 10 puzzles

<div class="ab-page" data-topic="collections" data-kind="cards"></div>

!!! tip "How to use this page"
    Each card takes about **2 minutes**. Read the puzzle, **commit to an answer out loud**, then click **Reveal the answer**. Open **Read more** only if you want the full story. In format **C**, one card also has a step-through animation: use **Next** and **Back** at your own pace.

---

## Card 1 · Is a Map a Collection? 🗂️

`List`, `Set` and `Queue` all extend `Collection`.

**Predict:** does `Map` extend `Collection` too? And what is a `HashSet` built from?

??? success "👀 Reveal the answer"
    **No, `Map` is not a `Collection`.** And **a `HashSet` is a `HashMap` in disguise.**

    **Why:** a `Collection` holds single elements, with methods like `add(E e)`. A map holds *pairs*, so `add(e)` makes no sense (add a key or a value?). Instead a map gives you *views*: `keySet()`, `values()`, `entrySet()`.

    A `HashSet<E>` stores each element as a **key** in a hidden `HashMap<E, Object>`, with the same dummy value for every key. Map keys are unique, so set elements are unique for free. Likewise `TreeSet` wraps a `TreeMap`, and `LinkedHashSet` wraps a `LinkedHashMap`.

    > 🎤 **Say it:** "Map isn't a Collection because it stores pairs; and the Set implementations are thin wrappers over the matching Map."

    ??? info "📖 Read more: the whole family"
        What each interface promises:

        - **`List`**: ordered by position, duplicates allowed, access by index (`get(3)`).
        - **`Set`**: no duplicates (as judged by `equals`, or by `compareTo` for sorted sets).
        - **`Queue`**: elements are taken from a "head" (`poll`, `peek`), usually first-in-first-out, or by priority for `PriorityQueue`.
        - **`Deque`** ("double-ended queue", pronounced "deck"): add and remove at both ends, so it works as a queue *and* a stack.
        - **`Map`**: key → value pairs with unique keys.

        `Map` does **not** extend `Collection`, because a map is a set of *pairs*, and `Collection` methods like `add(E element)` don't make sense for it (add what, a key or a value?). You get collection views instead: `keySet()`, `values()`, `entrySet()`.

        **`HashSet` is a `HashMap` underneath.** A `HashSet<E>` stores each element as a *key* in an internal `HashMap<E, Object>` whose values are all the same shared dummy object (`PRESENT`). Since map keys are unique, set elements are unique for free. In the same way, `TreeSet` is backed by a `TreeMap` and `LinkedHashSet` by a `LinkedHashMap`. So everything below about maps also explains sets.

---

## Card 2 · How big is the map now? 📏

```java
Map<Integer, String> m = new HashMap<>();
for (int i = 0; i < 13; i++) m.put(i, "v" + i);
```

**Predict:** how many buckets does `m` have now: 16, 24, 32 or 64?

<div class="anim" data-anim="hashmap-resize"></div>

??? success "👀 Reveal the answer"
    **32.**

    **Why:** a default `HashMap` has **16** buckets and a load factor of **0.75**, so it resizes once it holds more than 16 × 0.75 = **12** entries. The 13th `put` doubles it to **32**. Capacity is always a power of two, which is why 24 is impossible.

    > 🎤 **Say it:** "Default capacity 16, load factor 0.75, so it doubles after the 12th entry."

    ??? info "📖 Read more: everything inside HashMap"
        Internally a `HashMap` is an array called `table`. Each slot is a **bucket** holding zero or more entries (`Node` objects with `hash`, `key`, `value`, `next`). To store a key, the map turns its `hashCode()` into an array index, and to find it again it computes the same index and searches only that one bucket. That is why average lookups are O(1): you go straight to one small bucket instead of scanning everything.

        | Fact | Value | Why |
        |---|---|---|
        | Default capacity | **16** buckets. The array is not created in the constructor but **lazily on the first `put`**. | Many maps are created and never used; lazy allocation avoids wasting memory on them. |
        | Default load factor | **0.75**. The map resizes when `size > capacity × 0.75`, which is **12** for 16 buckets. | Load factor is "how full may the table get". Higher means less memory but more collisions; lower means fewer collisions but more wasted slots. 0.75 is the measured sweet spot. |
        | Capacity | Always a **power of two** (16, 32, 64, …). Asking for 100 gives 128. | For a power of two `n`, `hash & (n - 1)` gives the same result as `hash % n` for non-negative hashes, but a bitwise AND is much cheaper than a division, and it never produces a negative index. |
        | Resize | Capacity **doubles**, and each node either stays at index `i` or moves to exactly `i + oldCap`. | Doubling adds one more bit to the mask. If that new bit of the node's hash is 0 the index is unchanged; if it is 1 the index grows by `oldCap`. So the map can split each bucket into two without recomputing anything else. |
        | Treeify | A bucket's list is converted into a red-black tree when it grows past **8** nodes (`TREEIFY_THRESHOLD`) **and** the table has at least **64** buckets (`MIN_TREEIFY_CAPACITY`). | Long chains mean many keys collide; a balanced tree makes searching that bucket O(log k) instead of O(k). Tree nodes use about twice the memory, so it is done only when needed. |
        | If capacity < 64 | The table **resizes** instead of treeifying. | In a small table, a long bucket is more likely caused by the table being too small than by truly identical hashes. Doubling spreads the keys out, which is cheaper and fixes the real cause. |
        | Untreeify | When a resize splits a tree bucket and a half ends up with **6** or fewer nodes, it goes back to a linked list (`UNTREEIFY_THRESHOLD`). | The gap between 8 and 6 (*hysteresis*) stops a bucket hovering around one size from converting back and forth on every insert/remove. |
        | Null | **One `null` key** (stored in bucket 0, since `null` is given hash 0) and any number of `null` values. | `HashMap` special-cases `null` rather than calling `hashCode()` on it. |
        | Complexity | **O(1)** average. Worst case per bucket is **O(log n)** since Java 8 (was O(n) before). | The worst case is many keys in one bucket, which used to be a long list and is now a tree. For the tree to help, keys should implement `Comparable`; otherwise the map falls back to a slower tie-breaking order. |

        **Why spread the hash?** The index uses only the *low* bits of the hash: with 16 buckets, `& 15` keeps just the bottom 4 bits. If a class's hash codes differ only in their high bits (common for things like floating-point keys or addresses), every key would land in the same bucket. `h ^ (h >>> 16)` XORs the top 16 bits into the bottom 16 so the high bits also influence the bucket choice. It costs one shift and one XOR, which is why it was chosen over a heavier mixing function.

        **Put, step by step:**

        1. Compute the spread hash of the key (`0` for a `null` key).
        2. If the table hasn't been allocated yet, allocate 16 buckets.
        3. Find the bucket: `index = (n - 1) & hash`.
        4. If the bucket is empty, place a new node there and go to step 7.
        5. Otherwise walk the bucket. For each node, first compare the stored hash (a cheap `int` comparison that rules out most non-matches), then compare keys with `==` or `equals`. If a node matches, **replace its value**, return the old value and stop (the size doesn't change).
        6. If no node matched, append a new node at the tail of the list (or insert it into the tree). If the list is now longer than 8, treeify the bucket (or resize, if the table is under 64).
        7. Increment `size` and `modCount` (the structural change counter used by fail-fast iterators). If `size` now exceeds the threshold (`capacity × loadFactor`), double the table.

        **Not thread-safe.** `HashMap` has no locking at all. If two threads `put` at the same time, both can read the same empty bucket and both write a node into it, so one entry is lost; or one thread can resize while another inserts into the old table, so writes vanish; and `size` can be wrong because `size++` is not atomic. The famous **infinite loop on resize** came from Java 7 inserting at the *head* of each list, which could reverse links during a concurrent resize and create a cycle that `get` would loop around forever. Java 8 inserts at the *tail* and preserves order on resize, so that particular loop is gone, but lost updates and corruption are still possible. For shared mutable maps use `ConcurrentHashMap`.

---

## Card 3 · The bucket that should have become a tree 🌳

A `HashMap` with **16 buckets** has one bucket holding 8 keys that all collide. You add a 9th colliding key.

**Predict:** does that bucket turn into a red-black tree?

??? success "👀 Reveal the answer"
    **No. The whole table resizes to 32 instead.**

    **Why:** a bucket only becomes a tree when its chain grows past **8** *and* the table already has at least **64** buckets. In a small table, a long chain more likely means "the table is too small" than "these keys really share a hash", so doubling the table (which spreads the keys out) is the cheaper fix. A tree bucket turns back into a list at **6** nodes. The gap between 8 and 6 stops it flipping back and forth.

    > 🎤 **Say it:** "Treeify needs chain length over 8 and capacity at least 64; below 64 the map resizes instead."

    ??? info "📖 Read more: why the numbers are 8, 64 and 6"
        A tree node uses about **twice the memory** of a list node, so the JDK only converts when it pays off. With a decent `hashCode`, the chance of 8 keys landing in one bucket by luck is tiny (the JDK's own comments estimate it at under one in ten million), so a long chain usually means one of two things:

        - **The table is too small.** Doubling it fixes that for every bucket at once, and it's what happens below 64 buckets.
        - **Many keys genuinely share a hash code**, from a bad `hashCode` or deliberately crafted input (a hash-flooding attack). Then only a tree helps: lookups in that bucket go from `O(k)` to `O(log k)`.

        For the tree to search efficiently, keys should implement `Comparable`; otherwise Java falls back to a slower tie-breaking order.

        The **6** for untreeifying (`UNTREEIFY_THRESHOLD`) is applied when a resize splits a tree bucket. The gap between 6 and 8 is *hysteresis*: a bucket hovering around 7 nodes won't convert on every insert and remove.

---

## Card 4 · The map that hates null 🚫

```java
Map<String, String> a = new HashMap<>();
Map<String, String> b = new ConcurrentHashMap<>();
a.put("k", null);
b.put("k", null);
```

**Predict:** which line throws?

??? success "👀 Reveal the answer"
    **`b.put("k", null)` throws `NullPointerException`.**

    **Why:** in a normal `HashMap`, `get(k) == null` is ambiguous (missing, or stored as `null`?), but you can check with `containsKey`. In a **concurrent** map, those two calls can be split by another thread changing the map, so the check is unreliable. Banning `null` keys and values makes `get` returning `null` **always** mean "absent", answered in one atomic call.

    **Follow-up:** two threads run `if (!map.containsKey(k)) map.put(k, new Counter());` on a `ConcurrentHashMap`. Can both put? **Yes:** each call is safe, but the gap between them isn't. Use `map.computeIfAbsent(k, x -> new Counter())`, which does both steps atomically.

    > 🎤 **Say it:** "ConcurrentHashMap has no nulls so a null result is unambiguous, and compound check-then-act needs computeIfAbsent or merge."

    ??? info "📖 Read more: how ConcurrentHashMap stays fast and safe"
        - **Fine-grained locking.** There is no lock for the whole map. Java 7 split the map into 16 *segments*, each with its own lock; Java 8 removed segments and goes further:
            - **Empty bucket:** the new node is installed with a **CAS** (compare-and-swap, a single CPU instruction that sets a slot only if it still holds the expected value, here `null`). If another thread got there first, the CAS fails and the thread retries. No lock is taken at all.
            - **Non-empty bucket:** the thread **synchronizes on the first node of that bucket only**. Threads writing to other buckets are not blocked, so throughput scales with the number of buckets rather than the number of segments.
        - **Reads (`get`) are lock-free** in almost all cases. The table slots and each node's `value` and `next` fields are read with *volatile* semantics, so a reader always sees a fully published node without taking any lock. Readers never block writers and writers never block readers.
        - **No `null` keys or values.** In a single-threaded `HashMap`, `get(k) == null` is ambiguous (absent, or present with value `null`?), but you can resolve it with `containsKey(k)`. In a concurrent map that two-step check is a race: another thread could change the map between the two calls. Banning `null` makes `get` returning `null` *always* mean "absent", so a single call gives a reliable answer. Inserting `null` throws `NullPointerException`.
        - **`size()` is an estimate under concurrency.** Keeping one shared counter would make every writer contend on it. Instead the count is spread across several counter cells (the same idea as `LongAdder`) and `size()` sums them. While other threads are writing, the sum can be momentarily stale. That is fine for monitoring but should not drive correctness logic. `mappingCount()` returns the same value as a `long`.
        - **Iterators are weakly consistent.** They never throw `ConcurrentModificationException`, they never return an element twice, and they reflect the state at some point at or after their creation, so they *may or may not* show changes made during iteration. This lets you iterate while other threads keep writing.
        - **Use atomic compound operations.** Each single method of `ConcurrentHashMap` is thread-safe, but a *sequence* of calls is not. In `if (!map.containsKey(k)) map.put(k, v)`, two threads can both see "absent" and both `put`, so one value overwrites the other. Methods like `computeIfAbsent`, `putIfAbsent`, `compute` and `merge` do the check and the update as one atomic step while holding the bucket's lock.

        ```java
        ConcurrentHashMap<String, LongAdder> counts = new ConcurrentHashMap<>();
        counts.computeIfAbsent(word, k -> new LongAdder()) // atomically creates the counter once per word, even under races
              .increment();                                 // LongAdder.increment is itself thread-safe and scales under contention
        ```

        Keep the function passed to `computeIfAbsent`/`compute` short, and never modify the same map from inside it: it runs while the bucket is locked, so slow work blocks other writers to that bucket, and recursive updates can throw `IllegalStateException` or deadlock.

        **`Hashtable` and `Collections.synchronizedMap`** make every method `synchronized` on a single lock, so only one thread can use the map at a time, even for reads. They are correct but scale badly under concurrency, and iterating them still requires you to lock manually (`synchronized (map) { for (...) }`), or you can get `ConcurrentModificationException`. They survive only in legacy code.

---

## Card 5 · The innocent loop 🐌

```java
List<Integer> list = new LinkedList<>(/* 100,000 elements */);
long sum = 0;
for (int i = 0; i < list.size(); i++) sum += list.get(i);
```

**Predict:** roughly how many node-to-node hops does this loop make in total: about 100 thousand, 1 million, or 2.5 billion?

??? success "👀 Reveal the answer"
    **About 2.5 billion.**

    **Why:** a `LinkedList` has no index. `get(i)` starts at whichever end is closer and walks node by node, so each call costs up to 50,000 hops, on average about 25,000. Do that 100,000 times and you get ~2.5 billion hops: the loop is **O(n²)**. The same loop over an `ArrayList` is 100,000 direct array reads.

    **Fix:** use a for-each loop (it uses the iterator, which walks once), or simply use `ArrayList`.

    > 🎤 **Say it:** "LinkedList.get(i) is O(n), so an index loop over it is O(n²). In practice ArrayList wins almost always, and ArrayDeque replaces LinkedList as a queue."

    ??? info "📖 Read more: ArrayList vs LinkedList in detail"
        | | ArrayList | LinkedList |
        |---|---|---|
        | Backing | One `Object[]` array holding references to the elements in order. | A chain of `Node` objects, each with `item`, `next` and `prev` references (doubly linked). |
        | `get(i)` | **O(1)**: compute the slot address directly. | **O(n)**: walk node by node from whichever end (head or tail) is closer. |
        | Add at end | **Amortised O(1)**: usually just writes the next slot; occasionally copies everything into a bigger array, but averaged over all adds that cost is constant. | **O(1)**: link a new node after the tail. |
        | Insert/remove in middle | **O(n)**: every later element is shifted one slot (`System.arraycopy`, which is fast in practice). | **O(1) once you are holding the node** (e.g. via a `ListIterator`), but finding position `i` first is O(n), so `list.add(i, x)` is O(n) overall. |
        | Memory | Compact: one reference per element plus some spare capacity. Elements are referenced from one contiguous block, so the CPU cache prefetches them well. | Each element costs a separate node object (header + 3 references, about 24 bytes with compressed pointers) scattered across the heap, so every step is a likely cache miss. |
        | Growth | Default capacity **10**, allocated on the first `add` (an empty `new ArrayList<>()` uses a shared empty array). When full, the capacity grows by **1.5×** (`old + old >> 1`) and elements are copied over. | Grows one node at a time; no copying. |

        **In practice `ArrayList` wins almost always.** Big-O hides constants: modern CPUs read memory in cache lines and prefetch sequential data, so shifting a contiguous array is often faster than following a few scattered pointers. Use `ArrayDeque` instead of `LinkedList` when you need a queue or stack. `LinkedList` mainly survives because it is the only `java.util` class that is both a `List` and a `Deque`. If you know the size in advance, `new ArrayList<>(expectedSize)` avoids repeated resizing.

---

## Card 6 · The set that lost a word 🔤

```java
Set<String> s = new TreeSet<>(String.CASE_INSENSITIVE_ORDER);
s.add("Java");
s.add("JAVA");
System.out.println(s);
```

**Predict:** what prints?

??? success "👀 Reveal the answer"
    **`[Java]`.** The second add is silently ignored.

    **Why:** a `TreeSet` never calls `equals`. It walks its tree asking the comparator "smaller, bigger or the same?", and the case-insensitive comparator says `"Java"` and `"JAVA"` are the same (returns 0). So `"JAVA"` counts as a duplicate. A `HashSet` would keep both, because `"Java".equals("JAVA")` is `false`.

    > 🎤 **Say it:** "Sorted sets and maps decide duplicates with compareTo or the comparator, not equals, so the comparator should be consistent with equals."

    ??? info "📖 Read more: LinkedHashMap, TreeMap and navigation"
        - **`LinkedHashMap`** is a `HashMap` whose entries are *also* threaded onto a doubly linked list, so it can iterate in a predictable order at the cost of two extra references per entry.
            - **Insertion order** (default): iteration returns keys in the order they were first put. Re-putting an existing key does not move it.
            - **Access order**: construct with `new LinkedHashMap<>(16, 0.75f, true)` (the third argument is `accessOrder`). Every `get` or `put` of a key moves that entry to the end of the list, so the *first* entry is always the least recently used.
            - **LRU cache:** after each insert, `LinkedHashMap` calls `removeEldestEntry(eldest)`. It returns `false` by default; override it to return `true` when the map is over capacity, and the eldest (least recently used) entry is evicted automatically. See the code below.
        - **`TreeMap`** stores entries in a **red-black tree**, a self-balancing binary search tree, so `get`/`put`/`remove` are **O(log n)** and keys are always kept in sorted order. The order comes from the keys' `Comparable` implementation (*natural ordering*) or from a `Comparator` passed to the constructor. Because it is sorted, it offers **navigation methods** a hash map cannot: `floorKey(k)` (greatest key ≤ k), `ceilingKey(k)` (smallest key ≥ k), `firstKey`/`lastKey`, `headMap(k)` (all keys < k), `tailMap(k)` (keys ≥ k), `subMap(a, b)`. These make it the natural choice for time ranges, price levels or "nearest value" lookups. With natural ordering, a `null` key throws `NullPointerException`, because inserting it would require calling `null.compareTo(...)`. A custom comparator that handles `null` can allow it.
        - **`TreeSet`/`TreeMap` use `compareTo` (or the comparator), not `equals`, to detect duplicates.** A tree finds a key by asking "is it smaller, larger or the same?" at each node, and "the same" means `compare(a, b) == 0`. `equals` is never called. If your comparator returns 0 for two items that are not `equals` (for example, comparing people only by age), the second one is treated as a duplicate and silently not added. That is why the Javadoc asks for comparators that are *consistent with equals*. The `BigDecimal` example from [Core language traps](01-core-language.md) is the classic case: `2.0` and `2.00` are two elements in a `HashSet` but one in a `TreeSet`.

---

## Card 7 · The queue that isn't sorted 📋

```java
PriorityQueue<Integer> pq = new PriorityQueue<>();
pq.add(5); pq.add(1); pq.add(3);
System.out.println(pq);
System.out.println(pq.poll());
```

**Predict:** both lines.

??? success "👀 Reveal the answer"
    **`[1, 5, 3]`, then `1`.**

    **Why:** a `PriorityQueue` is a **heap**: a tree stored in an array where each parent is ≤ its children. That guarantees the *smallest* element is first, but says nothing about the order of the rest. `toString` and the iterator just walk the array. Only `poll()` hands out elements in sorted order, one at a time.

    > 🎤 **Say it:** "PriorityQueue is a binary min-heap: peek is O(1), offer and poll are O(log n), and iteration order is not sorted."

    ??? info "📖 Read more: ArrayDeque, heaps and stacks"
        - **`ArrayDeque`** is a resizable **circular array**: it keeps `head` and `tail` indexes that wrap around the end of the array, so adding or removing at either end is O(1) with no shifting. It is the recommended implementation for both:
            - **Stack** (last-in-first-out): `push`, `pop`, `peek`. It replaces the legacy `Stack` class, which extends `Vector`, so every call pays for `synchronized`, and it exposes index-based methods that break stack semantics.
            - **Queue** (first-in-first-out): `offer`, `poll`, `peek`.

            It is faster than `LinkedList` because there are no per-element node objects. It does **not** allow `null` elements, because `poll()` and `peek()` return `null` to mean "the deque is empty", and a stored `null` would be indistinguishable from that.

        - **`PriorityQueue`** is a **binary min-heap** stored in an array: a tree flattened so the children of slot `i` sit at `2i+1` and `2i+2`, and every parent is ≤ its children. The smallest element (by natural order or a comparator) is always at index 0, so `peek` is **O(1)**. `offer` and `poll` are **O(log n)**, because they move one element up or down the tree to restore the heap rule. For a *max*-heap pass `Comparator.reverseOrder()`. The heap rule only orders parents relative to children, not siblings or cousins, so **its iterator (and `toString`) is not in sorted order**: it simply walks the underlying array. Only repeated `poll()` returns elements in priority order.
        - Blocking queues (`ArrayBlockingQueue`, `LinkedBlockingQueue`, `SynchronousQueue`), which make a producer or consumer thread wait when the queue is full or empty, are covered in [Concurrency](03-concurrency.md).

---

## Card 8 · Crash with only one thread 💥

```java
List<String> list = new ArrayList<>(List.of("a", "", "b"));
for (String s : list) {
    if (s.isEmpty()) list.remove(s);
}
```

**Predict:** works fine, or throws?

??? success "👀 Reveal the answer"
    **It throws `ConcurrentModificationException`,** even though there's only one thread.

    **Why:** a for-each loop secretly uses an `Iterator`. The list counts its structural changes (`modCount`), and the iterator remembers the count it started with. `list.remove(s)` bumps the count behind the iterator's back, so the next `next()` sees a mismatch and throws instead of returning a wrong element.

    **Fix:** `list.removeIf(String::isEmpty)`, or call `iterator.remove()`.

    > 🎤 **Say it:** "Fail-fast iterators throw CME when the collection is changed except through the iterator itself, most often in plain single-threaded loops."

    ??? info "📖 Read more: fail-fast vs weakly consistent vs snapshot"
        | Iterator type | Collections | On concurrent modification |
        |---|---|---|
        | **Fail-fast** | `ArrayList`, `HashMap`, most of `java.util` | Throws `ConcurrentModificationException`. **Best effort**: it detects the problem via `modCount`, but is not guaranteed to. |
        | **Weakly consistent** | `ConcurrentHashMap`, `ConcurrentLinkedQueue`, other `java.util.concurrent` collections | No exception; it may or may not see updates made after the iterator was created. |
        | **Snapshot** | `CopyOnWriteArrayList`, `CopyOnWriteArraySet` | Iterates over the array exactly as it was when the iterator was created; never sees later writes, never throws. |

        **How fail-fast works.** Each collection keeps an `int modCount` that is incremented on every *structural* change (add, remove, clear, resize; but not `set`, which replaces a value in place). An iterator copies `modCount` when it is created and checks it on every `next()`. If the numbers differ, someone changed the collection behind the iterator's back, so its position may now be wrong; it throws `ConcurrentModificationException` (CME) instead of returning garbage. It is "best effort" because the check is not synchronized: with real multithreading a change can go unnoticed, so CME is a bug detector, not a thread-safety mechanism.

        **How snapshot works.** `CopyOnWriteArrayList` never modifies its array. Every write copies the whole array, applies the change to the copy, and swaps the reference to the new array. An iterator holds on to whichever array was current when it started, which nobody will ever modify, so it needs no locks. The price is an O(n) copy on every write, so it only makes sense when reads vastly outnumber writes.

        **CME in one thread.** Despite the name, CME most often happens with **no concurrency at all**:

        ```java
        for (String s : list) {          // for-each uses an Iterator under the hood
            if (s.isEmpty()) list.remove(s);  // modifies the list directly, bumping modCount
        }                                  // the next hidden iterator.next() sees the mismatch and throws CME
        ```

        Fix it with `list.removeIf(String::isEmpty)`, or use the iterator explicitly and call `iterator.remove()`, which removes the current element *and* updates the iterator's expected `modCount`.

---

## Card 9 · The list that refuses to grow 🧱

```java
List<String> xs = Arrays.asList("a", "b");
xs.set(0, "z");
xs.add("c");
```

**Predict:** which line, if any, fails?

??? success "👀 Reveal the answer"
    **`xs.add("c")` throws `UnsupportedOperationException`.** `set` works.

    **Why:** `Arrays.asList` doesn't copy anything. It wraps the original array in a thin list view. You can overwrite slots (that writes into the array), but an array can't change length, so `add` and `remove` are impossible. It compiles fine because the `List` interface has an `add` method.

    > 🎤 **Say it:** "Arrays.asList is fixed-size and backed by the array; List.of is fully immutable and rejects nulls; unmodifiableList is only a read-only view."

    ??? info "📖 Read more: immutable vs unmodifiable, all the factories"
        These factories look alike but behave very differently:

        | Factory | Mutable? | Nulls? |
        |---|---|---|
        | `List.of(...)`, `Set.of(...)`, `Map.of(...)` (Java 9+) | **Fully immutable**: every mutator (`add`, `set`, `remove`, `put`) throws `UnsupportedOperationException`. Nothing can change it, because nobody else holds a reference to its internal storage. `Set.of` and `Map.of` also throw `IllegalArgumentException` on duplicate elements or keys. | **Throws NPE** on `null` elements, keys or values (and even `contains(null)` throws). |
        | `Arrays.asList(...)` | **Fixed-size**: `set(i, x)` works, but `add`/`remove` throw `UnsupportedOperationException`. It is a thin list wrapper *over the original array*, not a copy, so changing the list changes the array and vice versa, and an array cannot change length. | Allowed. |
        | `Collections.unmodifiableList(x)` | A read-only **view**: you cannot modify it through the view, but it reads straight through to `x`, so whoever still holds `x` can change it, and those changes show up in the view. | Allowed. |
        | `List.copyOf(x)` (Java 10+) | **Immutable copy** of `x`; later changes to `x` don't affect it. If `x` is already an immutable list from `List.of`, it may return `x` itself without copying. | NPE on `null`. |
        | `stream.toList()` (Java 16+) | **Unmodifiable** list. | Allowed (unlike `List.of`). `collect(Collectors.toList())` gives no guarantee and in practice returns a mutable `ArrayList`. |

        Rule of thumb: to hand out data that the receiver must not change *and* that you won't change behind their back, use `List.copyOf` / `List.of`. Use `unmodifiableList` only when you deliberately want a live read-only window onto changing data.

---

## Card 10 · The cache that remembers 🧠

```java
Map<String, Integer> m = new LinkedHashMap<>(16, 0.75f, true);
m.put("a", 1); m.put("b", 2); m.put("c", 3);
m.get("a");
System.out.println(m.keySet());
```

**Predict:** what prints?

??? success "👀 Reveal the answer"
    **`[b, c, a]`.**

    **Why:** the third constructor argument, `true`, switches `LinkedHashMap` from *insertion order* to **access order**: every `get` or `put` moves that entry to the end. So the first entry is always the **least recently used**, which is exactly what an LRU cache wants to evict.

    > 🎤 **Say it:** "An LRU cache is a LinkedHashMap with accessOrder true and removeEldestEntry overridden to evict when the size exceeds capacity."

    ??? info "📖 Read more: the LRU cache code"
        ```java
        class LruCache<K, V> extends LinkedHashMap<K, V> {
            private final int capacity;
            LruCache(int capacity) {
                super(16, 0.75f, true);          // initialCapacity, loadFactor, accessOrder = true:
                                                 // every get/put moves the entry to the end (most recently used)
                this.capacity = capacity;
            }
            @Override
            protected boolean removeEldestEntry(Map.Entry<K, V> eldest) {
                return size() > capacity;        // called after every put; true = evict the head (least recently used)
            }
        }
        ```

        With `accessOrder = true` the linked list is always ordered from least to most recently used, so the head (`eldest`) is exactly the entry an LRU cache should drop. After every insertion `LinkedHashMap` asks `removeEldestEntry` whether to evict, and returning `true` removes the head.

        This class is **not thread-safe**: in access-order mode even `get` modifies the linked list, so concurrent reads can corrupt it. For concurrent use wrap it in `Collections.synchronizedMap` (simple, but one lock for everything) or use a caching library such as Caffeine, which is built for concurrent eviction.

---

## 🏁 Score yourself

- **9–10:** this page is done; move on.
- **6–8:** reread only the cards you missed, tomorrow.
- **0–5:** redo the page in 2 days. Spaced repetition beats rereading.

## Related

- [Core language traps](01-core-language.md): the `equals`/`hashCode` contract that bucket lookup depends on.
- [Concurrency](03-concurrency.md): blocking queues, CAS, `volatile` and atomic map operations.
