# Garbage collection: 8 puzzles

<div class="ab-page" data-topic="gc" data-kind="cards"></div>

!!! tip "How to use this page"
    Each card takes about **2 minutes**. Read the puzzle, **commit to an answer out loud**, then click **Reveal the answer**. Open **Read more** only if you want the full story. In format **C**, one card also has a step-through animation: use **Next** and **Back** at your own pace.

---

## Card 1 · The couple nobody visits 💑

```java
class Node { Node other; }
Node a = new Node(), b = new Node();
a.other = b; b.other = a;
a = null; b = null;
```

**Predict:** `a` and `b` still point at each other. Can the GC collect them?

??? success "👀 Reveal the answer"
    **Yes.**

    **Why:** Java's GC doesn't count references. It starts from **GC roots** (local variables of running threads, static fields, active threads) and marks everything reachable. Nothing reachable points to the two nodes anymore, so both are garbage, cycle or not. Reference counting (used by CPython and `shared_ptr`) would leak them.

    > 🎤 **Say it:** "The GC collects whatever is unreachable from GC roots, so cycles are no problem."

    ??? info "📖 Read more: reachability and GC roots"
        The GC never asks "is this object still needed?" (it can't know that). It asks "can the program still *reach* this object by following references from somewhere it is definitely using?" Those starting points are the **GC roots**:

        - **Local variables and parameters** in the frames of every live thread's stack (the code currently running can use them).
        - **Static fields** of loaded classes (any code can read them at any time).
        - **Active threads** themselves, and objects used as locks by `synchronized` blocks currently running.
        - **JNI references** held by native code.

        Everything reachable from a root by following references is *live*: in the diagram, `Order`, `Cache` and `User` (reachable two ways). `D` and `E` reference each other but **nothing reachable points to them**, so no code can ever use them again, and both are garbage.

        This is why Java does not need reference counting. A reference-counting system (as in CPython or C++'s `shared_ptr`) frees an object when its count drops to zero, but `D` and `E` each have a count of 1 from the other, so they would leak forever. Tracing from roots handles cycles naturally.

---

## Card 2 · Life of an object 🐣

A request creates 10,000 temporary objects. A cache creates 1 object that lives for days.

**Predict:** where is each born, and where does the cache object end up?

<div class="anim" data-anim="generations"></div>

??? success "👀 Reveal the answer"
    **All of them are born in Eden.** The 10,000 temporaries die young and are freed in the next cheap **minor GC**. The cache object survives, gets copied between the **survivor** spaces with its age increasing, and after enough survivals (at most 15) is **promoted** to the **old generation**.

    **Why split it up?** Most objects die young, so collecting the young generation often is cheap: its cost depends on the few **survivors**, not on all the garbage.

    > 🎤 **Say it:** "Generational GC: allocate in Eden, copy survivors, promote long-lived objects to old gen, because most objects die young."

    ??? info "📖 Read more: generational collection"
        The design rests on the **weak generational hypothesis**: most objects die very soon after they are created (a request's DTOs, temporary strings, iterators), and the few that survive a while tend to live a long time (caches, connection pools, Spring beans). So the GC focuses its effort where the garbage is.

        - **Minor (young) GC**: collects **Eden** and the in-use **survivor** space. It finds the live objects (usually only a small percentage) and **copies** them into the other, empty survivor space, incrementing each object's *age*; then the whole of Eden and the old survivor space are simply declared empty. The cost is proportional to the number of **live** objects, not to the size of Eden, so it is fast precisely because most objects are already dead. Objects whose age reaches the **tenuring threshold** (at most 15, because the age is stored in 4 bits of the object header) are **promoted** to the old generation. Very large objects may be allocated directly in the old generation, to avoid copying them repeatedly.
        - **Major/old GC**: collects the old generation. It is slower, because old regions are full of live objects that must all be traced. A **Full GC** collects the **whole heap** (and usually unloads unused classes from Metaspace too), typically single-pass and stop-the-world, and can take seconds on large heaps. These are the pauses you want to avoid. A Full GC in a G1 log usually means the collector fell behind (it ran out of space before its concurrent work finished).
        - **The basic algorithms**, which collectors combine:
            - **Mark**: trace from the GC roots and flag every reachable object as live.
            - **Sweep**: walk the heap and add the unmarked (dead) objects' memory to a free list. Fast, but leaves free memory scattered in small gaps (**fragmentation**), so a large allocation might fail even though plenty of total memory is free.
            - **Compact**: slide live objects together so that free memory becomes one contiguous block. It cures fragmentation, but every reference to a moved object must be updated.
            - **Copy**: move live objects into a separate empty area, which compacts as a side effect. Fast when few objects survive, but needs spare space to copy into (that is why there are two survivor spaces).
        - **Stop-the-world (STW) pauses** halt all application threads so the GC can work on a heap that isn't changing under it. Pause length is what users feel as latency spikes. Modern collectors do most of the expensive marking (and ZGC/Shenandoah even the compaction) **concurrently**, while the application keeps running, leaving only very short STW phases. The price is extra CPU and some overhead on the application's own reads and writes (*barriers*) to keep track of changes made during the concurrent phase.

---

## Card 3 · Which collector? 🧹

Match each workload to a collector: **G1**, **ZGC**, **Parallel**.

1. A nightly batch job; only total runtime matters.
2. A trading API on a 64 GB heap that needs sub-millisecond pauses.
3. A typical REST service.

**Predict:** match them.

??? success "👀 Reveal the answer"
    **1 → Parallel** (max throughput, pauses don't matter), **2 → ZGC** (concurrent compaction, ~1 ms pauses regardless of heap size), **3 → G1** (the default since Java 9, balancing throughput and pause time).

    CMS was removed in Java 14, so it's never the answer.

    > 🎤 **Say it:** "G1 is the balanced default, ZGC for very low latency on big heaps, Parallel for batch throughput."

    ??? info "📖 Read more: every collector compared"
        | Collector | Flag | Goal | Notes |
        |---|---|---|---|
        | Serial | `-XX:+UseSerialGC` | Small footprint | One GC thread, everything stop-the-world. Lowest memory and CPU overhead, fine for small heaps. The JVM picks it **automatically on small machines and containers** (see below). |
        | Parallel | `-XX:+UseParallelGC` | **Throughput** | Like Serial but with many GC threads, still fully stop-the-world. It maximises the share of time spent running your code, at the cost of longer individual pauses. It was the **default in Java 8**. Good for batch jobs and data processing, where nobody waits on a single request. |
        | **G1** ("Garbage First") | `-XX:+UseG1GC` | Balanced | **Default since Java 9.** Splits the heap into regions, marks concurrently, and tries to keep each pause under a target set with `-XX:MaxGCPauseMillis` (**default 200 ms**) by choosing how much to collect per pause. |
        | **ZGC** | `-XX:+UseZGC` | **Very low latency** | Does marking *and* compaction concurrently, so pauses are typically **under a millisecond** and don't grow with heap size (it scales to terabyte heaps). Costs more CPU and memory. Generational mode was added in 21 (`-XX:+ZGenerational`), became the default mode in 23, and the old non-generational mode was removed in 24. |
        | Shenandoah | `-XX:+UseShenandoahGC` | Low latency | Also concurrent compaction, with goals similar to ZGC; developed by Red Hat and included in many OpenJDK builds (not in Oracle's JDK). |
        | CMS (Concurrent Mark Sweep) | (removed) | Low latency | The original concurrent collector. It did not compact, so fragmentation eventually forced long Full GCs. **Deprecated in 9, removed in 14.** |
        | Epsilon | `-XX:+UseEpsilonGC` | None | Allocates memory but **never collects**; the JVM exits with OOM when the heap is full. Useful for performance testing (to measure an application without GC noise) and very short-lived jobs. |

---

## Card 4 · The giant array 🐘

G1 runs with 4 MB regions. Your code allocates a 3 MB `byte[]` on every request.

**Predict:** is this a normal allocation in Eden?

??? success "👀 Reveal the answer"
    **No. It's a humongous object.**

    In G1, any object of at least **half a region** (here ≥ 2 MB) is *humongous*: it skips Eden and gets one or more **contiguous** regions of its own. That's expensive, it wastes the leftover space, and it can force Full GCs when contiguous space runs out. Raise `-XX:G1HeapRegionSize` or avoid huge allocations.

    > 🎤 **Say it:** "In G1, objects of half a region or more are humongous and allocated in dedicated contiguous regions."

    ??? info "📖 Read more: how G1 works"
        - **Regions.** Instead of a few large, fixed generations, G1 divides the heap into many equal-sized **regions** (1 to 32 MB, chosen from the heap size, aiming for about 2048 regions). At any moment each region plays one role: **Eden**, **Survivor**, **Old** or **Humongous**. The generations still exist logically, but as *sets of regions*, so G1 can resize them freely.
        - **Humongous objects** are objects of at least **half a region** (e.g. ≥ 2 MB with 4 MB regions). They are allocated directly into one or more **contiguous** regions of their own. That is expensive: it needs contiguous free regions (fragmentation can force a Full GC), and the leftover space in their last region is wasted. Large arrays and big byte buffers are the usual cause. If GC logs show many humongous allocations, raise the region size (`-XX:G1HeapRegionSize`) or avoid allocating such large objects.
        - **"Garbage First".** G1 periodically runs a **concurrent marking** cycle (mostly while the application runs) to measure how much live data each old region still has. Then, during subsequent pauses, it runs **mixed collections**: all young regions *plus* the old regions with the most garbage, the ones that give the most free space per millisecond of copying. Collecting the emptiest regions first is what gives the collector its name.
        - **You set a pause *goal*, not a guarantee.** G1 uses statistics from previous pauses to decide how many regions it can collect within `MaxGCPauseMillis`. If the allocation rate is too high or live data too large, it will miss the target, and in the worst case it falls back to a Full GC. Setting the goal very low makes G1 collect less per pause, which means more frequent pauses and lower throughput.

---

## Card 5 · The weakest link 🔗

**Predict:** for each reference type, when is it cleared?

1. `SoftReference`
2. `WeakReference`
3. `PhantomReference`

??? success "👀 Reveal the answer"
    1. **Soft:** only when memory runs short (and always before an OOM).
    2. **Weak:** at the **next GC**, once nothing strong references the object. That's what powers `WeakHashMap`.
    3. **Phantom:** enqueued after the object is gone; `get()` always returns `null`. It's used for cleanup, as in `Cleaner`.

    > 🎤 **Say it:** "Soft clears under memory pressure, weak at the next GC, phantom is for post-mortem cleanup."

    ??? info "📖 Read more: reference types"
        Normally any reference keeps its target alive. `java.lang.ref` provides weaker references that let the GC reclaim the target under certain conditions:

        | Type | Cleared when | Use |
        |---|---|---|
        | Strong | Never, while the object is reachable through it. | All normal references (`User u = ...`). |
        | `SoftReference` | Only when memory runs short. The JVM guarantees all softly reachable objects are cleared **before** it throws `OutOfMemoryError`, and otherwise keeps recently used ones. | Memory-sensitive caches, in theory. In practice a real cache library with size limits (Caffeine) is more predictable, because soft references give you no control over *what* gets evicted or *when*, and can cause GC thrashing. |
        | `WeakReference` | At the **next GC** after the object becomes reachable only through weak references, regardless of free memory. | `WeakHashMap` keys (an entry disappears once nobody else holds its key), canonicalising maps, and metadata attached to objects you don't own, without keeping them alive. |
        | `PhantomReference` | Enqueued after the object has become unreachable (and any finalization has run). Its `get()` **always returns `null`**, so you can never resurrect the object. | Post-mortem cleanup: being notified that an object is gone in order to free an associated native resource. `java.lang.ref.Cleaner` is the friendly API built on it, and the replacement for `finalize()`. |

---

## Card 6 · The tiny default heap 🤏

A Spring Boot app runs in a container with a **2 GB** memory limit and no heap flags.

**Predict:** what's the default maximum heap?

??? success "👀 Reveal the answer"
    **About 512 MB.**

    **Why:** the JVM is container-aware and sees the 2 GB limit, but the default `MaxRAMPercentage` is **25%**. Most of the container's memory goes unused. Set `-XX:MaxRAMPercentage=70` to `75`. Also, with fewer than 2 CPUs or under ~1.8 GB, the JVM silently picks the single-threaded **Serial** GC.

    > 🎤 **Say it:** "In containers the default heap is 25% of the limit; set MaxRAMPercentage, and check which GC you actually got."

    ??? info "📖 Read more: containers and default sizing"
        - **The JVM is container-aware** (Java 10+, backported to 8u191). It reads the **cgroup** CPU and memory limits that Docker or Kubernetes set, instead of seeing the whole host machine. Before this, a JVM in a 1 GB container on a 64 GB host would size its heap for 64 GB and promptly get OOM-killed.
        - **The default max heap is 25 % of available memory** (`-XX:MaxRAMPercentage=25`). In a 1 GB container you get only about **256 MB** of heap unless you change it, which leaves most of the container's memory unused. (For very small memory sizes a different default, `MinRAMPercentage`, of 50 % applies.) For a container that runs only one JVM, a common setting is **`-XX:MaxRAMPercentage=70` to `75`**, leaving the rest for Metaspace, thread stacks and other native memory (see [Memory](01-memory.md)).
        - **With fewer than 2 CPUs or under about 1792 MB of memory, the JVM picks Serial GC.** The JVM only treats a machine as a *server-class machine* (and picks G1) if it has at least 2 processors and about 1.8 GB of memory. Many Kubernetes pods are given 1 CPU or 1 GB, so they silently run the single-threaded Serial collector. Check with `java -Xlog:gc -version` or `-XX:+PrintCommandLineFlags`, and set the collector explicitly if needed.

---

## Card 7 · Just call System.gc() 🙏

A teammate adds `System.gc()` after every large report "to free memory".

**Predict:** good idea?

??? success "👀 Reveal the answer"
    **No.**

    `System.gc()` is only a **hint**. When honoured it usually triggers a **Full GC**, the longest stop-the-world pause there is, and it can be ignored entirely with `-XX:+DisableExplicitGC`. The GC already knows when to collect. The real fix is allocating less.

    > 🎤 **Say it:** "System.gc is a hint that usually causes a Full GC; tune allocation and the collector instead."

    ??? info "📖 Read more: how to actually tune GC"
        1. **Define the goal**: p99 latency (how slow the slowest 1 % of requests are), throughput (work done per second or total batch time), or memory footprint. They trade off against each other, so you can't optimise all three at once.
        2. **Turn on GC logs and measure** under realistic load. Tools such as GCeasy or GCViewer visualise GC logs; Java Flight Recorder (JFR) also shows allocation hot spots. Look at pause times, GC frequency, allocation rate and how full the old generation stays after collections.
        3. **Fix allocation first.** The cheapest garbage is garbage you never create: excessive temporary objects in hot loops, boxing (`List<Integer>` instead of `int[]`), huge collections, string concatenation in loops, unbounded caches. Halving the allocation rate roughly halves GC work, no matter which collector you use.
        4. **Only then change the collector or sizes, one knob at a time**, and re-measure after each change, otherwise you can't tell which change helped.

        **`System.gc()` is only a hint.** The JVM may run a **Full GC** (a long stop-the-world pause, exactly what you are trying to avoid), or ignore it entirely when started with `-XX:+DisableExplicitGC`. Libraries sometimes call it (old RMI versions did periodically), which is a common source of mysterious Full GCs in logs.

---

## Card 8 · The flags you'll be asked about 🚩

**Predict:** what does each flag do?

```text
-Xms2g -Xmx2g
-XX:MaxGCPauseMillis=100
-XX:+HeapDumpOnOutOfMemoryError
-XX:+ExitOnOutOfMemoryError
```

??? success "👀 Reveal the answer"
    - **`-Xms2g -Xmx2g`:** initial = maximum heap, so no resize pauses.
    - **`MaxGCPauseMillis=100`:** G1's pause **goal** (default 200 ms), not a guarantee.
    - **`HeapDumpOnOutOfMemoryError`:** writes a heap dump at the moment of OOM, for later analysis.
    - **`ExitOnOutOfMemoryError`:** exits on OOM so Kubernetes restarts a clean pod instead of keeping a half-broken one.

    > 🎤 **Say it:** "In production I set the heap explicitly, enable heap dumps on OOM, GC logging, and exit on OOM so the orchestrator restarts the pod."

    ??? info "📖 Read more: useful flags"
        ```text
        -Xms2g -Xmx2g                         # initial = maximum heap: no pauses to grow/shrink the heap on servers
        -XX:+UseG1GC -XX:MaxGCPauseMillis=100 # choose G1 explicitly and aim for 100 ms pauses (a goal, not a guarantee)
        -XX:MaxRAMPercentage=75               # in containers, size the heap as a % of the memory limit instead of a fixed -Xmx
        -XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=/dumps   # write a heap dump at the moment of OOM, for later analysis
        -Xlog:gc*:file=gc.log:time,uptime     # unified GC logging (Java 9+): every GC event, with wall-clock time and JVM uptime
        -XX:+ExitOnOutOfMemoryError           # exit on the first OOM so the orchestrator restarts a pod that is now in an unknown state
        ```

        The last flag matters because after an `OutOfMemoryError`, threads may have died halfway through their work and the application can be half-broken while still answering health checks. Exiting lets Kubernetes replace it with a clean instance.

---

## 🏁 Score yourself

- **7–8:** this page is done; move on.
- **5–6:** reread only the cards you missed, tomorrow.
- **0–4:** redo the page in 2 days. Spaced repetition beats rereading.

## Related

- [JVM memory](01-memory.md): heap layout, Metaspace and the OutOfMemoryError variants.
- [JIT & troubleshooting](03-performance-troubleshooting.md): reading GC logs, heap dumps and JFR.
