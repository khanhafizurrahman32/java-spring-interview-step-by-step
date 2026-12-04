# Concurrency: 9 puzzles

<div class="ab-page" data-topic="concurrency" data-kind="cards"></div>

!!! tip "How to use this page"
    Each card takes about **2 minutes**. Read the puzzle, **commit to an answer out loud**, then click **Reveal the answer**. Open **Read more** only if you want the full story. In format **C**, one card also has a step-through animation: use **Next** and **Back** at your own pace.

---

## Card 1 · The lost increments ➕

```java
volatile int counter = 0;
// Two threads each run this 1,000 times:
counter++;
```

**Predict:** final value of `counter`: always 2000, always 1000, or "something up to 2000"?

<div class="anim" data-anim="race"></div>

??? success "👀 Reveal the answer"
    **Something up to 2000.** Increments get lost.

    **Why:** `counter++` is really **three steps**: read, add 1, write back. If both threads read 5, both write 6, and one increment vanishes. `volatile` makes each read and write *visible* to other threads, but it can't stop another thread from slipping in **between** the steps. Use `AtomicInteger.incrementAndGet()`, `LongAdder`, or a lock.

    > 🎤 **Say it:** "volatile gives visibility and ordering, not atomicity; compound actions like ++ need atomics or locks."

    ??? info "📖 Read more: volatile vs synchronized vs atomic"
        | | Visibility | Atomic compound ops | Blocking | Typical use |
        |---|---|---|---|---|
        | `volatile` | Yes | **No**: `count++` is still unsafe. | No | Stop flags, publishing a fully built object, the double-checked locking field. |
        | `synchronized` | Yes | Yes, for everything inside the block. | Yes: other threads wait for the lock. | Critical sections, especially when an invariant spans **several fields** (e.g. `balance` and `history` must change together). |
        | `AtomicInteger`, `AtomicLong`, `AtomicReference` | Yes | Yes, but only for **one variable**, via CAS. | No: a failed update just retries. | Counters, ID sequences, swapping a single reference. |
        | `LongAdder` | Yes | Increments/adds only. | No | **High-contention** counters: spreads updates across several internal cells, summed on read. |

        **Why `count++` is unsafe with only `volatile`.** It is three separate steps: read the current value, add one, write it back. Suppose `count` is 5. Thread A reads 5; Thread B reads 5; A writes 6; B writes 6. Two increments happened, but the value only went up by one, so an update was *lost*. `volatile` makes each individual read and write visible, but cannot stop another thread from running between them. Atomicity needs a lock or CAS.

---

## Card 2 · The loop that never ends ♾️

```java
boolean running = true;            // NOT volatile
// Thread A:
while (running) { }
// Thread B, a second later:
running = false;
```

**Predict:** does Thread A stop?

??? success "👀 Reveal the answer"
    **Maybe never.**

    **Why:** Thread A never writes `running` inside the loop, so the JIT compiler may legally read it once, keep it in a CPU register, and turn the loop into `while (true)`. Thread B's write sits in memory that Thread A never looks at again. Declaring `running` **`volatile`** forces every read to fetch the latest value.

    > 🎤 **Say it:** "Without a happens-before relationship, another thread may see a stale value forever; volatile, locks, start and join create those edges."

    ??? info "📖 Read more: the Java Memory Model and happens-before"
        Each CPU core has its own registers and caches, and the JIT compiler is free to keep a variable in a register instead of re-reading memory. So a write made by one thread can sit in that core's cache for a while, and another thread can keep reading an old copy. Both hardware and compiler also **reorder** independent instructions for speed. None of this is visible within a single thread (the result is always as if your code ran in order), but it is visible across threads.

        The **Java Memory Model (JMM)** is the contract that says when one thread is *guaranteed* to see another thread's writes. The answer is: only when there is a **happens-before** relationship between the write and the read. Without one, Thread 2 is allowed to see a stale value **forever**. The classic example:

        ```java
        boolean running = true;        // NOT volatile
        // Thread A: while (running) { }   ← may loop forever
        // Thread B: running = false;
        ```

        Thread A never writes `running` inside the loop, so the JIT may legally read it once, keep it in a register and turn the loop into `while (true)`. Thread B's write then never reaches Thread A.

        Make `running` `volatile` and the loop stops: every read of a volatile field must actually fetch the latest written value, and the compiler is not allowed to hoist it out of the loop.

        **Happens-before rules (memorise these)**

        "A happens-before B" means: everything A did (including all writes before A) is visible to B, and A is ordered before B. These are the rules that create such edges:

        1. **Program order**: within one thread, each action happens-before every later action in that same thread. (This is why single-threaded code behaves as written.)
        2. **Monitor lock**: releasing a lock (leaving a `synchronized` block) happens-before every later acquisition of the *same* lock. So whatever a thread wrote inside or before a `synchronized` block is visible to the next thread that enters a block on the same object.
        3. **Volatile**: a write to a volatile field happens-before every later read of that same field.
        4. **Thread start**: `t.start()` happens-before any action in thread `t`. So values set before starting a thread are visible inside it.
        5. **Thread join**: all actions in thread `t` happen-before `t.join()` returns in the waiting thread. So after `join()`, you see everything `t` wrote.
        6. **Transitivity**: if A happens-before B and B happens-before C, then A happens-before C.

        Rules 1, 3 and 6 combine into the most useful trick: **writes made before a volatile write become visible to any thread that later reads that volatile and sees the new value.** That is why a volatile "ready" flag can safely publish other, non-volatile data:

        ```java
        int data;                 // plain field
        volatile boolean ready;   // the "publication" flag
        // Writer: data = 42; ready = true;     (data write → program order → volatile write)
        // Reader: if (ready) use(data);        (volatile read → program order → data read) — guaranteed to see 42
        ```

        Other common sources of happens-before you get for free: `final` fields are safely visible once the constructor finishes, and putting an object into a concurrent collection (or `BlockingQueue`) happens-before another thread takes it out.

---

## Card 3 · Sleep vs wait 😴

Thread A is inside `synchronized (lockA)` and calls `Thread.sleep(5000)`. Thread B is inside `synchronized (lockB)` and calls `lockB.wait()`.

**Predict:** while they wait, can other threads take `lockA`? Can they take `lockB`?

??? success "👀 Reveal the answer"
    **`lockA`: no. `lockB`: yes.** `wait()` releases the monitor of `lockB` while waiting and takes it back before returning. `sleep()` releases **nothing**: every lock the thread holds stays held, and anyone who needs them waits the full 5 seconds.

    Always call `wait()` inside `synchronized` on the same object and **in a `while` loop** that re-checks the condition, because of *spurious wakeups* and conditions changing before you reacquire the lock.

    > 🎤 **Say it:** "wait releases the monitor it's called on; sleep keeps every lock."

    ??? info "📖 Read more: synchronized, wait/notify and reentrancy"
        - **What gets locked.** Every Java object has a built-in lock called its **monitor**. A `synchronized` instance method locks `this`; a `static synchronized` method locks the class's `Class` object (e.g. `Counter.class`); a `synchronized (obj) { ... }` block locks `obj`. Instance and static methods use **different** locks, so a `synchronized` instance method and a `static synchronized` method of the same class can run at the same time, and they do *not* protect shared static data from each other.
        - **Reentrant.** A thread that already holds a lock can acquire it again without deadlocking itself; the JVM keeps a hold count and releases the lock when it drops to zero. That is what lets one `synchronized` method call another `synchronized` method on the same object.
        - **`wait()`/`notify()`** are how threads wait for a condition protected by a monitor. A thread calls `obj.wait()` to release `obj`'s lock and sleep until another thread calls `obj.notify()` or `notifyAll()`.
            - They must be called while **holding** that object's monitor (inside `synchronized (obj)`), otherwise they throw `IllegalMonitorStateException`. This rule exists because checking the condition and starting to wait must be atomic; otherwise a `notify` could arrive in the gap between your check and your `wait` and be lost forever.
            - Always call `wait()` in a **`while` loop that re-checks the condition**, never in an `if`. Two reasons: the JVM may wake a thread for no reason at all (**spurious wakeup**, allowed by the spec), and even after a genuine `notify`, another thread may grab the lock first and change the condition before you get the lock back.

            ```java
            synchronized (lock) {
                while (queue.isEmpty()) lock.wait();   // re-check after every wakeup
                return queue.remove();
            }
            ```

        - **`sleep()` keeps the lock, `wait()` releases it.** `Thread.sleep` just pauses the current thread and knows nothing about monitors, so any locks you hold stay held, and every other thread that needs them stays blocked. `wait()` exists specifically to give the lock up while waiting and take it back before returning.

---

## Card 4 · The pool that never grows 🏊

```java
new ThreadPoolExecutor(2, 10, 60, TimeUnit.SECONDS, new LinkedBlockingQueue<>());
```

Core 2, max 10, unbounded queue. 1,000 tasks arrive at once.

**Predict:** how many threads run?

??? success "👀 Reveal the answer"
    **2.**

    **Why:** the executor's order is **core threads → queue → extra threads → reject**. It only creates threads beyond the core when the queue **refuses** a task. An unbounded queue never refuses, so `max = 10` is never reached, and the 998 waiting tasks pile up in memory. That's also the hidden danger of `Executors.newFixedThreadPool`.

    > 🎤 **Say it:** "The queue fills before extra threads are created; with an unbounded queue, max pool size is ignored. Use a bounded queue and a rejection policy."

    ??? info "📖 Read more: how ThreadPoolExecutor decides, and sizing"
        Creating a thread is expensive (it reserves a stack, typically ~1 MB, and makes an OS call), so servers reuse a fixed set of threads from a **pool**. `ThreadPoolExecutor` decides what to do with each submitted task like this:

        - **`corePoolSize`**: threads kept alive even when idle.
        - **`maximumPoolSize`**: hard upper limit on threads. Extra (non-core) threads die after `keepAliveTime` idle.
        - **Work queue**: where tasks wait when all core threads are busy.

        The surprising part: **the queue fills before extra threads are created.** The executor prefers queueing over growing. So with an **unbounded** queue (one that never says "full"), the "queue accepts task?" step always answers yes, and `maximumPoolSize` is never reached: you get exactly `corePoolSize` threads, no matter how high `max` is set.

        | Factory | Hidden danger |
        |---|---|
        | `Executors.newFixedThreadPool(n)` | Uses an unbounded `LinkedBlockingQueue`. If tasks arrive faster than `n` threads finish them, the queue grows without limit until the heap runs out (**OOM**), and latency grows with it. |
        | `Executors.newCachedThreadPool()` | No queue capacity (a `SynchronousQueue`) and max threads = `Integer.MAX_VALUE`. Under load it creates a new thread for every waiting task: thousands of threads, each with its own stack, until the OS or memory gives out. |
        | `Executors.newSingleThreadExecutor()` | One thread with an unbounded queue: the same OOM risk as the fixed pool. |

        In production, build `ThreadPoolExecutor` yourself with a **bounded** queue (e.g. `new ArrayBlockingQueue<>(1000)`) and an explicit **rejection policy**, which decides what happens when both the queue and the threads are full:

        - `AbortPolicy` (the default): throw `RejectedExecutionException`, so the caller can fail fast or return "503 busy".
        - `CallerRunsPolicy`: the thread that submitted the task runs it itself. That slows the submitter down, so it automatically produces less work: natural **back-pressure**.
        - `DiscardPolicy` / `DiscardOldestPolicy`: silently drop the new task or the oldest queued one. Only for work that is safe to lose.

        **Sizing rule of thumb.**

        - **CPU-bound work** (computation, no waiting): about the **number of cores** (+1 to cover the occasional pause). More threads than cores just adds context-switching.
        - **I/O-bound work** (mostly waiting for databases or HTTP calls): **cores × (1 + wait time / compute time)**. If each task waits 90 ms and computes 10 ms, on 8 cores that is 8 × (1 + 9) = 80 threads, because each thread is idle 90 % of the time and other threads can use the CPU meanwhile.

        Treat these as starting points and measure, because the real limit is often the downstream system (a 20-connection database pool makes 200 threads pointless).

        **Always shut executors down.** Pool threads are by default non-daemon, so a forgotten executor keeps the JVM from exiting, and in tests and app restarts it leaks threads. Call `shutdown()` (finish queued tasks, accept no new ones) and `awaitTermination(...)`, or, since Java 19, use try-with-resources: `ExecutorService` is `AutoCloseable` and `close()` shuts down and waits.

---

## Card 5 · map or flatMap for futures? 🔗

```java
CompletableFuture<User> user = loadUser(id);
// loadOrders(User) returns CompletableFuture<List<Order>>
var orders = user.thenApply(u -> loadOrders(u));
```

**Predict:** what's the type of `orders`?

??? success "👀 Reveal the answer"
    **`CompletableFuture<CompletableFuture<List<Order>>>`:** a future inside a future.

    **Why:** `thenApply` is like `map`: it wraps whatever the function returns. Because `loadOrders` already returns a future, you get a nested one. **`thenCompose`** is the `flatMap` of futures: it waits for the inner future and gives a flat `CompletableFuture<List<Order>>`.

    **Bonus trap:** `supplyAsync(task)` with no executor runs on the shared `ForkJoinPool.commonPool()`. Don't block there.

    > 🎤 **Say it:** "thenApply maps, thenCompose flat-maps, thenCombine joins two independent futures."

    ??? info "📖 Read more: CompletableFuture in depth"
        - **`Future`** represents a result that will be available later. Its only way to get the value is `get()`, which **blocks** the calling thread until the task completes, so you cannot say "when it's done, do X" without tying up a thread. **`CompletableFuture`** lets you attach the next step as a callback and **compose** steps into a pipeline without blocking.
        - **Composition methods**, using stream vocabulary:
            - `thenApply(f)`: like `map`. Transform the result with a plain function `T -> U`.
            - `thenCompose(f)`: like `flatMap`. Use it when `f` itself returns a `CompletableFuture` (e.g. "after loading the user, call another async service"). With `thenApply` you would end up with a nested `CompletableFuture<CompletableFuture<U>>`.
            - `thenCombine(other, f)`: wait for **two independent** futures running in parallel and merge their results.
            - `allOf(...)` completes when all given futures complete; `anyOf(...)` when the first one does.
        - **Error handling**: an exception in any stage skips the following "normal" stages until one of these handles it:
            - `exceptionally(ex -> fallback)`: runs **only on failure** and replaces the error with a recovery value.
            - `handle((result, ex) -> ...)`: runs **always**, receives either the result or the exception, and returns a new value. Good for "map success and failure into one response".
            - `whenComplete((result, ex) -> ...)`: runs always, for **side effects** like logging or metrics. It does **not** change the result: an exception passes through unchanged.
        - **Where async stages run.** `*Async` methods called without an executor (`supplyAsync(task)`, `thenApplyAsync(f)`) run on **`ForkJoinPool.commonPool()`**, a JVM-wide shared pool sized to about *(cores − 1)* threads. It is meant for short CPU work. If you put blocking I/O there, a handful of slow HTTP calls can occupy every thread in it, and everything else that uses the common pool, including **parallel streams** anywhere in the application, stalls. Pass your own executor for anything that blocks.
        - **`join()` vs `get()`.** Both wait for the result. `get()` throws checked exceptions (`ExecutionException`, `InterruptedException`), so it needs `try/catch`. `join()` wraps failures in the unchecked `CompletionException`, which is more convenient inside lambdas and streams. In both cases the original exception is available via `getCause()`.

        ```java
        CompletableFuture<User> user = CompletableFuture.supplyAsync(() -> userClient.get(id), ioPool);           // starts now, on ioPool
        CompletableFuture<List<Order>> orders = CompletableFuture.supplyAsync(() -> orderClient.list(id), ioPool); // runs in parallel with the user call
        CompletableFuture<Profile> profile = user.thenCombine(orders, Profile::new) // when BOTH finish, build the Profile
                .orTimeout(2, TimeUnit.SECONDS)                                     // Java 9+: fail with TimeoutException if not done in 2 s
                .exceptionally(ex -> Profile.empty());                              // on any failure (including timeout), return a fallback
        ```

        The two remote calls run concurrently, so the total latency is roughly the slower of the two rather than their sum.

---

## Card 6 · Pick the right gate 🚧

Match each need to a tool:

1. The main thread waits until 5 services have started.
2. 4 workers must all finish step *k* before any starts step *k+1*, every round.
3. At most 10 threads may call a fragile API at the same time.

**Predict:** `CountDownLatch`, `CyclicBarrier` or `Semaphore` for each?

??? success "👀 Reveal the answer"
    **1 → `CountDownLatch`** (one-shot: counts down to zero, then stays open).
    **2 → `CyclicBarrier`** (everyone waits for everyone, then it resets for the next round).
    **3 → `Semaphore(10)`** (a pool of 10 permits: acquire before, release after).

    > 🎤 **Say it:** "Latch is one-shot waiting, barrier is reusable meeting, semaphore limits concurrency."

    ??? info "📖 Read more: all the coordination utilities"
        | Utility | What it does | Example |
        |---|---|---|
        | `CountDownLatch(n)` | A counter starting at `n`. Threads call `countDown()`; threads calling `await()` block until it reaches 0. It is **one-shot**: once at zero it stays open and cannot be reset. | The main thread waits until 5 services have finished starting. |
        | `CyclicBarrier(n)` | `n` threads each call `await()` and all block until the last one arrives; then all are released together and the barrier **resets automatically** for the next round. It can run an optional action each time it trips. | Simulation workers that must all finish step *k* before anyone starts step *k+1*. |
        | `Semaphore(n)` | A pool of `n` **permits**. `acquire()` takes one (waiting if none are left) and `release()` returns it. It limits how many threads do something at the same time. | Allow at most 10 concurrent calls to a fragile downstream API. |
        | `Phaser` | A reusable barrier where the number of participating threads can change between phases (`register`/`arriveAndDeregister`). | Multi-stage jobs where workers join or leave mid-way. |
        | `BlockingQueue` | A thread-safe queue whose `put` waits when full and `take` waits when empty. That waiting is the **back-pressure**: fast producers are slowed down to the speed of the consumers instead of exhausting memory. | Producer/consumer hand-off, the buffer below. |

---

## Card 7 · A million threads 🧵

```java
try (var exec = Executors.newVirtualThreadPerTaskExecutor()) {
    for (int i = 0; i < 1_000_000; i++) exec.submit(() -> { Thread.sleep(1000); return null; });
}
```

**Predict:** does this finish in roughly 1 second, or crash with out of memory?

??? success "👀 Reveal the answer"
    **It finishes in about a second** (Java 21+).

    **Why:** virtual threads are lightweight threads managed by the JVM, with small stacks on the heap. When one blocks (here `sleep`, usually I/O), the JVM **unmounts** it and runs another on the same OS thread. A million platform threads would need ~1 TB of stack; a million virtual threads are cheap.

    **But:** they don't make CPU-heavy work faster, you shouldn't pool them, and on Java 21–23 blocking inside `synchronized` **pins** the carrier thread.

    > 🎤 **Say it:** "Virtual threads make blocking I/O cheap at huge scale; they don't add CPU, and on 21 avoid blocking inside synchronized."

    ??? info "📖 Read more: virtual threads"
        - **What they are.** A normal (*platform*) thread is a thin wrapper around an OS thread: expensive to create, with a big fixed stack, so you can only have a few thousand. A **virtual thread** is a lightweight thread managed by the JVM: its stack lives on the heap and grows as needed, so you can have millions. The JVM runs virtual threads on a small pool of platform threads called **carriers** (by default one per core). When a virtual thread makes a blocking call such as a socket read, the JVM **unmounts** it: it saves its stack and frees the carrier to run another virtual thread. When the data arrives, the virtual thread is mounted again, possibly on a different carrier.
        - **Great for I/O-bound, thread-per-request code.** A service that spends most of its time waiting on databases and HTTP calls can use one simple, blocking-style thread per request and still handle huge concurrency, without callbacks or reactive code. They do **not** make CPU-bound code faster: computation still needs a real core, and there are no more cores than before.
        - **Don't pool them.** Pools exist because platform threads are expensive; virtual threads are cheap, so a pool only adds limits and overhead. Create one per task with `Executors.newVirtualThreadPerTaskExecutor()` or `Thread.ofVirtual().start(...)`.
        - **Pinning.** In JDK 21–23, if a virtual thread blocks while inside a `synchronized` block or method, the JVM cannot unmount it (the monitor implementation is tied to the carrier thread), so it **pins** the carrier: that platform thread is stuck doing nothing until the blocking call returns. With few carriers, a few pinned threads can stall the whole application. JDK 24 (JEP 491) removed this limitation for `synchronized`. On 21, use `ReentrantLock` around blocking calls (it is built on `LockSupport.park`, which unmounts correctly) and diagnose with `-Djdk.tracePinnedThreads=full`.
        - **Be careful with large `ThreadLocal` values.** Every thread gets its own copy of a `ThreadLocal` value. With 200 platform threads, a 1 MB per-thread cache costs 200 MB; with a million virtual threads it costs a terabyte. Keep thread-locals small, or use `ScopedValue` where available.
        - **Limit scarce resources with a `Semaphore`, not with pool size.** With platform threads, a 50-thread pool implicitly limited you to 50 concurrent database calls. With unlimited virtual threads that implicit limit disappears, so 10,000 requests would all try to grab one of your 20 database connections. Guard the resource explicitly: `semaphore.acquire()` before the call, `release()` in `finally`.
        - **Spring Boot 3.2+**: set `spring.threads.virtual.enabled=true` and Tomcat request handling, `@Async` and other executors switch to virtual threads.

---

## Card 8 · The transfer deadlock 💀

```java
void transfer(Account from, Account to, long amt) {
    synchronized (from) { synchronized (to) { ... } }
}
// Thread 1: transfer(a, b, 10)    Thread 2: transfer(b, a, 20)
```

**Predict:** what can happen, and what's the simplest fix?

??? success "👀 Reveal the answer"
    **Deadlock.** Thread 1 holds `a` and waits for `b`; Thread 2 holds `b` and waits for `a`. Neither can ever continue.

    **Fix:** always lock in **one global order**, for example the lower account id first. Then a cycle can't form. Alternatively, use `tryLock` with a timeout and back off.

    > 🎤 **Say it:** "Deadlock needs a circular wait; a consistent lock order breaks it. jstack reports Java-level deadlocks."

    ??? info "📖 Read more: the four conditions and how to detect deadlock"
        A **deadlock** happens when threads wait for each other in a cycle, so none can ever proceed: Thread 1 holds lock A and waits for B, while Thread 2 holds B and waits for A. Four conditions must **all** hold for a deadlock (the Coffman conditions):

        1. **Mutual exclusion**: a resource can be held by only one thread at a time.
        2. **Hold and wait**: a thread holds one resource while waiting for another.
        3. **No preemption**: a resource cannot be taken away from a thread; it must be released voluntarily.
        4. **Circular wait**: there is a cycle of threads each waiting for the next one's resource.

        Break any one condition and deadlock becomes impossible. The most practical fixes:

        - **Always acquire locks in one global order** (e.g. by account ID: always lock the lower ID first). With a consistent order, a cycle cannot form, which breaks condition 4.
        - **Use `tryLock` with a timeout**: if you can't get the second lock, release the first and retry later, which breaks condition 2.

        To detect one, take a thread dump with `jstack <pid>` (or `jcmd <pid> Thread.print`). The JVM checks for monitor and `ReentrantLock` cycles and prints "Found one Java-level deadlock", listing which thread holds which lock.

---

## Card 9 · The user who wasn't you 🕵️

A web app stores the current user in a `ThreadLocal`. Requests run on a Tomcat thread pool. The code sets the value at the start of each request but never removes it.

**Predict:** what bug appears?

??? success "👀 Reveal the answer"
    **One request can see another request's user**, and memory leaks.

    **Why:** pool threads are reused forever. If request A sets the user and doesn't clean up, the same thread later serves request B, which still finds A's user wherever B didn't set one itself. Always `remove()` in `finally`.

    > 🎤 **Say it:** "ThreadLocal plus thread pools means always remove in finally, or you leak memory and data between requests."

    ??? info "📖 Read more: ThreadLocal"
        `ThreadLocal<T>` gives **each thread its own independent copy** of a value. Typical uses: request-scoped context (the current user, a trace ID, Spring's transaction and security context), or reusing an object that is not thread-safe, such as `SimpleDateFormat`, without locking.

        The trap is **thread pools**: pool threads are reused for many tasks and never die, so a value set during one request is still there when the same thread picks up the next request. That causes two problems. **Memory leaks**: the values are never collected (and in app servers they can pin a whole old class loader after a redeploy). **Data leaks**: request B can see request A's user ID. Always clear it in `finally`:

        ```java
        CURRENT_USER.set(user);
        try { handle(request); } finally { CURRENT_USER.remove(); }
        ```

---

## 🏁 Score yourself

- **8–9:** this page is done; move on.
- **5–7:** reread only the cards you missed, tomorrow.
- **0–4:** redo the page in 2 days. Spaced repetition beats rereading.

## Related

- [Collections internals](02-collections-internals.md): how `ConcurrentHashMap` uses CAS and per-bucket locks.
- [Streams](04-streams.md): parallel streams share the common pool with `CompletableFuture`.
