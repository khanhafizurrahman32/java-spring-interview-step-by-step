# JVM memory & class loading: 9 puzzles

<div class="ab-page" data-topic="memory" data-kind="cards"></div>

!!! tip "How to use this page"
    Each card takes about **2 minutes**. Read the puzzle, **commit to an answer out loud**, then click **Reveal the answer**. Open **Read more** only if you want the full story. In format **C**, one card also has a step-through animation: use **Next** and **Back** at your own pace.

---

## Card 1 · Where does it live? 🏠

```java
void handle() {
    int count = 3;
    User u = new User("Ana");
}
```

**Predict:** where do `count`, the variable `u`, and the `User` object each live: stack or heap? And what happens to them when `handle()` returns?

<div class="anim" data-anim="stack-heap"></div>

??? success "👀 Reveal the answer"
    - **`count`** → the **stack**, inside `handle()`'s frame.
    - **the reference `u`** → also the **stack** frame.
    - **the `User` object** → the **heap**.

    When `handle()` returns, its whole frame is popped at once: `count` and `u` vanish instantly, with no GC needed. The `User` object stays on the heap until nothing references it, and then the garbage collector reclaims it.

    > 🎤 **Say it:** "Locals and references live in the thread's stack frame; objects live on the shared heap; class metadata lives in Metaspace."

    ??? info "📖 Read more: all the runtime memory areas"
        What each area is for:

        - **Heap**: every object and array created with `new`. Shared, so any thread holding a reference can reach the object. This is the only area the garbage collector manages in the usual sense.
        - **Metaspace**: the description of each loaded class (its fields, methods, bytecode, constant pool). There is one copy per loaded class, not per object.
        - **Code cache**: machine code produced when the JIT compiler turns hot methods into native instructions (see [JIT & troubleshooting](03-performance-troubleshooting.md)).
        - **JVM stack** (per thread): one frame per method call that is currently running. A frame holds the method's local variables, a small *operand stack* the bytecode uses as scratch space for calculations, and where to return to.
        - **PC register** (per thread): the address of the bytecode instruction the thread is currently executing, so each thread can be paused and resumed at its own position.
        - **Native method stack** (per thread): the stack used when Java calls into C/C++ code (JNI).

        ```java
        void handle() {
            int count = 3;                   // primitive local → lives directly in this method's stack frame
            User u = new User("Ana");        // the reference u → stack frame; the User object itself → heap
            String s = "hello";              // the reference s → stack frame; the literal "hello" → string pool (on the heap)
        }                                    // frame is popped: count, u, s disappear; the User object becomes garbage if nothing else references it
        ```

        A frame lives exactly as long as its method call, which is why stack memory needs no garbage collector: when the method returns, the whole frame is discarded at once. Objects on the heap outlive the call that created them for as long as something still references them, so they need the GC.

---

## Card 2 · The error your catch block missed 🪤

```java
try {
    recurse(1);                         // calls itself forever
} catch (Exception e) {
    System.out.println("caught");
}
```

**Predict:** does it print `caught`?

??? success "👀 Reveal the answer"
    **No.** The program dies with **`StackOverflowError`**.

    **Why:** every call adds a frame to the thread's fixed-size stack (`-Xss`, about 1 MB) until it's full. `StackOverflowError` is an **`Error`**, not an `Exception`, so `catch (Exception e)` doesn't catch it. Errors mean the JVM itself is in trouble.

    > 🎤 **Say it:** "Deep recursion fills the thread stack; StackOverflowError is an Error, so catch Exception won't catch it."

    ??? info "📖 Read more: the stack"
        - **One per thread**, sized with **`-Xss`** (default about 1 MB on 64-bit Linux). Each method call pushes a **frame** containing its local variables, its operand stack and a return address; returning pops it. Stack allocation and cleanup are therefore free, but the size is fixed when the thread starts, which is why huge numbers of platform threads cost a lot of memory (virtual threads keep their stacks on the heap instead; see [Concurrency](../java/03-concurrency.md)).
        - **Primitives and references that are local variables live here; the objects they point to do not.** `int count` stores the number 3 right in the frame. `User u` stores only a reference; the `User` object is on the heap. Primitive *fields* of an object live inside that object on the heap.
        - **Deep or infinite recursion → `StackOverflowError`.** Every nested call adds a frame, and when the thread's stack is full, the JVM throws `StackOverflowError`. It is an **`Error`, not an `Exception`**, so `catch (Exception e)` does not catch it. Errors mean the JVM is in trouble and you normally shouldn't try to recover. The usual fix is to turn the recursion into a loop or fix the missing base case; `-Xss` can raise the limit for legitimately deep recursion.

---

## Card 3 · PermGen is gone ⚰️

You upgrade from Java 7 to Java 8. Your old flag `-XX:MaxPermSize=256m` no longer does anything.

**Predict:** where does class metadata live now, and why the change?

??? success "👀 Reveal the answer"
    **In Metaspace, which is native memory outside the heap.**

    **Why:** PermGen was a small, fixed-size area that was hard to size, and apps that loaded many classes crashed with `OutOfMemoryError: PermGen space`. Metaspace grows automatically. Cap it with `-XX:MaxMetaspaceSize` so a classloader leak fails fast instead of eating the whole machine.

    > 🎤 **Say it:** "Java 8 replaced PermGen with native Metaspace; leaks there usually come from classloaders that can't be unloaded."

    ??? info "📖 Read more: Metaspace and classloader leaks"
        - **It replaced PermGen in Java 8.** PermGen ("permanent generation") was part of the heap with a fixed maximum, `-XX:MaxPermSize`, which was hard to size and caused frequent `OutOfMemoryError: PermGen space`. Metaspace lives in **native memory** and **grows automatically** as more classes are loaded, limited only by available memory unless you cap it with `-XX:MaxMetaspaceSize`. A cap is recommended in production, so a leak fails fast with a clear error instead of slowly eating all of the machine's or container's memory.
        - **Leaks usually come from classloader leaks.** Class metadata can only be freed when the **classloader that loaded the class** becomes unreachable, and a classloader stays alive as long as *any* single object of *any* of its classes is reachable. Typical causes:
            - **Redeploying an application in an app server** (Tomcat, WildFly) without restarting the JVM: if anything outside the app (a JDBC driver registry, a static field in a shared library, a thread that never stops, a `ThreadLocal`) still references one object from the old deployment, the whole old classloader and all its classes stay in Metaspace. After a few redeploys: `OutOfMemoryError: Metaspace`.
            - **Libraries that generate classes at runtime** (CGLIB and ByteBuddy proxies, scripting engines, some serialization frameworks): if they create a new class per call or per request instead of caching them, Metaspace grows without limit.

---

## Card 4 · The container that keeps getting killed 🔪

A service runs in a 2 GB container with `-Xmx2g`. Heap usage looks fine, yet Kubernetes keeps OOM-killing the pod.

**Predict:** why?

??? success "👀 Reveal the answer"
    **The JVM uses much more than the heap.**

    `-Xmx` only limits the heap. On top of it come Metaspace, thread stacks (~1 MB per thread), the JIT code cache, GC bookkeeping and direct (off-heap) buffers. The kernel kills the container based on **total** process memory. Give the heap 50–75% of the container limit, or set `-XX:MaxRAMPercentage=75`.

    > 🎤 **Say it:** "Container limit must exceed -Xmx; native memory for stacks, Metaspace, code cache and direct buffers needs headroom."

    ??? info "📖 Read more: other native memory"
        The JVM also uses native memory outside both the heap and Metaspace:

        - **Direct buffers** (`ByteBuffer.allocateDirect`, used heavily by Netty and NIO): memory allocated outside the heap so the OS can read and write network or file data straight into it without an extra copy. They are freed only when the small `ByteBuffer` object that owns them is garbage-collected, or explicitly by libraries like Netty's pooled allocator. The total is limited by **`-XX:MaxDirectMemorySize`** (by default about the same as `-Xmx`).
        - **Thread stacks** (about 1 MB each × number of threads), the **code cache**, **GC data structures** (G1's remembered sets can be several percent of the heap), symbol tables and memory used by native libraries.

        This is why **a container's memory limit must be larger than `-Xmx`**. The kernel's OOM killer looks at the *whole* process's memory, so a JVM with `-Xmx` equal to the container limit will be killed as soon as native memory pushes it over. A common rule: give the heap 50–75 % of the container limit and leave the rest as headroom.

---

## Card 5 · How big is an Integer? ⚖️

**Predict:** on a 64-bit JVM with default settings, how many bytes does one `Integer` object take, compared with a plain `int`?

??? success "👀 Reveal the answer"
    **16 bytes vs 4.**

    **Why:** every object has a 12-byte **header** (mark word plus class pointer), then its fields (a 4-byte `int`), padded to a multiple of 8. So a million boxed `Integer`s in a list cost about 20 MB (object plus reference each), while an `int[]` of the same values costs 4 MB.

    > 🎤 **Say it:** "Object headers make boxing expensive; use primitive arrays and IntStream for big numeric data."

    ??? info "📖 Read more: object layout and compressed pointers"
        Every object on the heap starts with a **header** used by the JVM itself, followed by its fields:

        - **Header** (12 bytes by default):
            - **Mark word** (8 bytes): stores the identity hash code once computed, the **lock state** (used by `synchronized`), and the **GC age** (how many young collections the object has survived).
            - **Class pointer** (4 bytes with *compressed class pointers*, the default): points to the class metadata in Metaspace, which is how the JVM knows the object's type.
        - **Fields**, then **padding** up to a multiple of 8 bytes, because objects are aligned to 8-byte boundaries for fast memory access.
        - **Sizes to remember.** `new Object()` has 12 bytes of header and no fields, padded to **16 bytes**. An `Integer` is 12 bytes of header plus a 4-byte `int` field = **16 bytes**, versus **4** for a plain `int`, and a `List<Integer>` additionally stores a 4-byte reference to each one. So a list of a million boxed integers takes roughly 20 MB, while an `int[]` of the same values takes 4 MB. That is why boxing large collections is expensive and why `IntStream` and primitive arrays matter for big data. (Java 25 adds optional *compact object headers*, `-XX:+UseCompactObjectHeaders`, which shrink the header to 8 bytes.)
        - **Compressed oops** ("ordinary object pointers"): on a 64-bit JVM a reference would naturally be 8 bytes. Because objects are 8-byte aligned, the last 3 bits of every address are always 0, so the JVM can store `address / 8` in 32 bits and reach 2³² × 8 bytes = **32 GB**. This is on by default for heaps under about 32 GB and makes every reference 4 bytes instead of 8. Once `-Xmx` crosses that limit, compression switches off and every reference doubles in size. Since references are a large share of a typical heap, a 33 GB heap can actually hold **less** data than a 31 GB one; you typically need roughly 40+ GB to break even. So don't set `-Xmx` slightly above 32 GB.

---

## Card 6 · The constant that skips initialization 🚪

```java
class Config {
    static final int MAX = 10;
    static { System.out.println("Config loaded"); }
}
// elsewhere:
System.out.println(Config.MAX);
```

**Predict:** does `Config loaded` print?

??? success "👀 Reveal the answer"
    **No. Only `10` prints.**

    **Why:** `MAX` is a **compile-time constant**, so the compiler copies the value `10` straight into the caller's bytecode. At runtime the caller never touches `Config`, so its static block never runs. With `static final int MAX = compute();` it *would* run.

    > 🎤 **Say it:** "Class initialization is lazy and triggered by active use; reading a compile-time constant doesn't count because it's inlined."

    ??? info "📖 Read more: class loading and parent delegation"
        Before a class can be used, the JVM must find its bytecode, check it and set it up. That happens in these phases:

        1. **Loading**: a classloader finds the `.class` bytes (in a JAR, a directory, over the network, or generated in memory) and creates the class's internal representation in Metaspace.
        2. **Verification**: the bytecode is checked to be well-formed and type-safe (no jumping into the middle of an instruction, no treating an `int` as a reference). This protects the JVM from corrupt or malicious class files.
        3. **Preparation**: memory for **static fields** is allocated and set to **default values** (`0`, `false`, `null`), *not* yet to the values in your code.
        4. **Resolution**: symbolic references in the class (the *name* `"java/util/List"`) are replaced with direct pointers to the loaded classes, methods and fields. HotSpot does this lazily, on first use of each reference.
        5. **Initialization**: static field initializers and `static { }` blocks run, in source order. Only now does `static int MAX = compute();` get its real value. The JVM guarantees this happens exactly once, even with many threads, which is what makes the holder-class singleton idiom thread-safe.

        **Parent-delegation model.** When a classloader is asked to load a class, it first asks its **parent** loader, and only tries to load the class itself if the parent can't find it.

        | Loader | Loads |
        |---|---|
        | Bootstrap | The core JDK classes (`java.lang.*`, `java.util.*`). Built into the JVM, written in native code; in Java it shows up as `null` (e.g. `String.class.getClassLoader()` returns `null`). |
        | Platform (Java 9+; was the "Extension" loader before) | Other JDK modules such as `java.sql` and `java.xml.crypto`. |
        | Application (System) | Your application's classpath or module path: your code and its JAR dependencies. |

        Why delegation matters:

        - **Security and consistency.** If you put your own `java/lang/String.class` on the classpath, the application loader first asks its parent, the bootstrap loader already provides the real `String`, and yours is never used. Core classes cannot be replaced by user code.
        - **No duplicates.** Each class is loaded once, by the highest loader that can see it, so everyone shares the same `String` class.
        - **A class's identity is its name *plus* its defining classloader.** The same `.class` file loaded by two different loaders produces two **different, incompatible** types. That is the source of the confusing `ClassCastException: com.x.Foo cannot be cast to com.x.Foo`, typically in app servers, plugin systems, or with Spring Boot DevTools, which uses a separate *restart* classloader for your code.

        **Initialization is lazy.** A class is initialized on its **first active use**: creating an instance, calling a static method, reading or writing a non-constant static field, initializing a subclass, or reflection like `Class.forName("X")`. It is *not* initialized just because it is mentioned in a variable declaration or a method signature. Reading a `static final` **compile-time constant** (a primitive or `String` initialized with a constant expression, like `static final int MAX = 10;`) does **not** trigger initialization, because the compiler copies (*inlines*) the value `10` into the calling class's bytecode, so at runtime the caller never touches the class at all. A side effect: if you change the constant and recompile only its own class, callers keep the old value until they are recompiled too.

---

## Card 7 · Foo cannot be cast to Foo 🤯

```text
ClassCastException: com.acme.Foo cannot be cast to com.acme.Foo
```

**Predict:** how can a class not be castable to itself?

??? success "👀 Reveal the answer"
    **The class was loaded twice, by two different classloaders.**

    At runtime a type's identity is its **name plus its defining classloader**. Two loaders loading the same `.class` file produce two different, incompatible types. It's typical in app servers, plugin systems, and with Spring Boot DevTools' restart classloader.

    > 🎤 **Say it:** "Class identity is name plus classloader, which is why the same class loaded twice can't be cast."

    ??? info "📖 Read more: why one class can exist twice"
        Classloaders form a tree: **bootstrap** (core JDK) → **platform** (other JDK modules) → **application** (your classpath). With **parent delegation**, a loader first asks its parent, so `java.lang.String` always comes from the bootstrap loader and can't be replaced.

        But frameworks deliberately create **extra loaders**: app servers give each deployed app its own, plugin systems give each plugin its own, and Spring Boot DevTools loads your code with a *restart* loader that it can throw away on each code change. If one object was created by a class from loader X and is cast to the "same" class from loader Y, the JVM sees two unrelated types.

        **How to fix it:** make sure the shared class is loaded only by a common parent (put it in a shared library), or avoid passing objects across loader boundaries (serialize to JSON or use interfaces from a shared parent). With DevTools, the usual fix is to exclude a library from the restart loader, or to stop caching objects across restarts.

---

## Card 8 · A leak in a garbage-collected language 🚰

```java
class Cache {
    static final Map<String, Report> REPORTS = new HashMap<>();
    static Report get(String id) { return REPORTS.computeIfAbsent(id, Report::load); }
}
```

**Predict:** with a new `id` on most requests, what happens over a few days?

??? success "👀 Reveal the answer"
    **The heap fills up: a memory leak.**

    **Why:** the GC only frees **unreachable** objects. A `static` map lives as long as its class, and everything in it stays reachable forever. Nothing is ever removed, so it grows until `OutOfMemoryError`. Use a bounded cache with size limits and expiry, such as Caffeine.

    > 🎤 **Say it:** "A Java memory leak is something still referenced that you no longer need: static caches, ThreadLocals in pools, unremoved listeners."

    ??? info "📖 Read more: common memory leaks"
        The GC frees objects that are **unreachable**: no chain of references leads to them from a *GC root* (local variables of running threads, static fields, JNI references). It cannot know whether you still *need* a reachable object. So a Java memory leak is an object you no longer need that is still **reachable**, and therefore never collected:

        - **Static collections and caches that only grow.** A `static Map` used as a cache lives as long as its class, and if entries are added and never removed, it grows until the heap is full. Use a bounded cache with size limits and expiry, such as Caffeine.
        - **`ThreadLocal` values in pooled threads never `remove()`d.** Pool threads live forever, and so do their thread-local values (see [Concurrency](../java/03-concurrency.md)).
        - **Listeners and callbacks registered but never unregistered.** The event source holds a reference to the listener, and through it to everything the listener references.
        - **Non-static inner classes or lambdas capturing a large outer object.** An inner class instance silently holds a reference to its outer object, and a lambda that uses `this` (or any field) captures it. Storing such a callback somewhere long-lived keeps the whole outer object alive.
        - **Keys with broken `equals`/`hashCode` in a `HashMap`.** If equal keys don't produce equal hash codes, `put` with a "same" key never finds the existing entry and adds a new one every time, so the map keeps growing with duplicates (see [Core language traps](../java/01-core-language.md)).
        - **Unclosed resources** (streams, JDBC connections, sockets) often hold native memory or OS handles that the GC can't see or reclaim promptly. Use try-with-resources.

---

## Card 9 · Read the error message 🩺

Match each message to its most likely cause:

1. `OutOfMemoryError: Metaspace`
2. `OutOfMemoryError: unable to create native thread`
3. `OutOfMemoryError: Direct buffer memory`

Causes: (a) Netty buffers never released, (b) an app redeployed 20 times in the same server, (c) executors created per request and never shut down.

**Predict:** match them.

??? success "👀 Reveal the answer"
    **1 → (b), 2 → (c), 3 → (a).**

    - **Metaspace:** every redeploy loads the classes again; if something still references the old classloader, its classes are never unloaded.
    - **Native thread:** the operating system refused another thread. That's not about the heap at all.
    - **Direct buffer memory:** off-heap NIO buffers hit `MaxDirectMemorySize`, usually because buffers aren't released.

    > 🎤 **Say it:** "The OOM message names the area that ran out, which points straight at the cause; always enable HeapDumpOnOutOfMemoryError."

    ??? info "📖 Read more: every OutOfMemoryError variant"
        `OutOfMemoryError` (OOM) is thrown when the JVM cannot get memory it needs. The message tells you **which** area ran out, which points straight at the cause:

        | Message | Meaning | First thing to check |
        |---|---|---|
        | `Java heap space` | An allocation didn't fit in the heap, even after a full GC. | Take a heap dump and check: is something growing without bound (a leak), or is the live data genuinely bigger than `-Xmx` (heap too small)? |
        | `GC overhead limit exceeded` | (Parallel GC) The JVM spent about **98 %** of its time in GC while recovering less than **2 %** of the heap. The heap is not technically full, but the application is making no progress, so the JVM gives up instead of crawling forever. | The same as above: the heap is nearly full of live objects. |
        | `Metaspace` | Too much class metadata, more than `MaxMetaspaceSize` or the available native memory. | A classloader leak (redeploys) or code generating classes on every call (dynamic proxies, scripting). |
        | `unable to create native thread` | The **operating system** refused to create another thread. This is not about the heap at all. | A thread leak (executors never shut down), the OS per-user process limit (`ulimit -u`), the container's PID limit, or not enough native memory for another thread stack. |
        | `Direct buffer memory` | Off-heap NIO buffers have reached `MaxDirectMemorySize`. | Netty/NIO buffers that aren't released (Netty's leak detector helps), or a limit set too low for the workload. |
        | `Requested array size exceeds VM limit` | Code tried to create an array larger than the JVM's maximum (about `Integer.MAX_VALUE` elements). | Almost always a bug, such as a size computed from corrupted input or an overflowed length. |

        Add `-XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=/dumps` in production, so the evidence is captured automatically at the moment of failure.

---

## 🏁 Score yourself

- **8–9:** this page is done; move on.
- **5–7:** reread only the cards you missed, tomorrow.
- **0–4:** redo the page in 2 days. Spaced repetition beats rereading.

## Related

- [Garbage collection](02-garbage-collection.md): how the young and old generations are collected.
- [JIT & troubleshooting](03-performance-troubleshooting.md): heap dumps and Native Memory Tracking.
