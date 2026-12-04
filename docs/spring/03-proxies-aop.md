# Proxies & AOP: 8 puzzles

<div class="ab-page" data-topic="proxies" data-kind="cards"></div>

!!! tip "How to use this page"
    Each card takes about **2 minutes**. Read the puzzle, **commit to an answer out loud**, then click **Reveal the answer**. Open **Read more** only if you want the full story. In format **C**, one card also has a step-through animation: use **Next** and **Back** at your own pace.

---

## Card 1 · The transaction that never started 👻

```java
@Service
public class ReportService {
    public void generateAll() {
        for (long id : ids) generate(id);        // calls its own method
    }
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void generate(long id) { ... }
}
```

A controller calls `reportService.generateAll()`.

**Predict:** does each report run in its own new transaction?

<div class="anim" data-anim="proxy-bypass"></div>

??? success "👀 Reveal the answer"
    **No. `@Transactional` on `generate` is silently ignored.**

    **Why:** the controller doesn't hold your `ReportService`; it holds a **proxy**, a generated wrapper that runs the transaction logic and then calls your real object. Inside your object, `generate(id)` means `this.generate(id)`, and `this` is the real object, **not the proxy**. The call never passes the proxy, so nothing starts a transaction.

    > 🎤 **Say it:** "@Transactional, @Async and @Cacheable are applied by a proxy, so they only work for calls that come in through the proxy from another bean, not this.method() calls."

    ??? info "📖 Read more: the proxy mental model"
        When another bean injects `OrderService`, it does not get your `OrderService` object. It gets the **proxy**, which looks like an `OrderService` (same type, same methods) and holds a reference to your real object, the **target**. When the controller calls `placeOrder()`:

        1. The call lands on the **proxy**, which runs its "before" logic: begin a transaction, check a permission, start a timer.
        2. The proxy calls `placeOrder()` on the **target**, your actual code.
        3. Inside the target, `this` refers to the **target itself, not the proxy**. So when `placeOrder()` calls `this.audit()`, that is a plain Java method call on the same object, and the proxy never sees it. Any `@Transactional`, `@Async` or `@Cacheable` on `audit()` is ignored.
        4. When the target returns (or throws), control comes back to the proxy, which runs its "after" logic: commit or roll back, record the timing.

        The proxy can only intercept calls that **pass through it from outside**. Everything else in this page follows from that.

---

## Card 2 · The bean that isn't its own class 🎭

```java
public interface OrderService { void place(Order o); }

@Service @Transactional
public class OrderServiceImpl implements OrderService { ... }

@Autowired OrderServiceImpl service;   // inject the CLASS, not the interface
```

**Predict:** in plain Spring with JDK proxies, does this injection work? And in Spring Boot?

??? success "👀 Reveal the answer"
    **Plain Spring with JDK proxies: it fails** ("bean is not of required type"). **Spring Boot: it works.**

    **Why:** a **JDK dynamic proxy** implements the bean's *interfaces*. It *is* an `OrderService`, but it is **not** an `OrderServiceImpl`. A **CGLIB proxy** is a generated *subclass* of your class, so it is both. Spring Boot uses CGLIB by default (`spring.aop.proxy-target-class=true`) precisely to avoid this surprise.

    > 🎤 **Say it:** "JDK proxies implement interfaces only; CGLIB subclasses the class. Boot defaults to CGLIB, so injection by class or interface both work."

    ??? info "📖 Read more: JDK dynamic proxy vs CGLIB"
        Spring can create a proxy in two ways:

        | | JDK dynamic proxy | CGLIB |
        |---|---|---|
        | How | The JDK (`java.lang.reflect.Proxy`) generates a new class at runtime that **implements the same interfaces** as your bean. Every interface method call is forwarded to a handler, which runs the advice and then calls the target. | The CGLIB library generates a **subclass** of your bean class at runtime and **overrides** its methods; each override runs the advice and then calls the target. |
        | Requires | The bean must implement at least one **interface**. | The class must be **non-final** (so it can be subclassed). |
        | Can't intercept | Methods that aren't declared on an interface: the proxy simply doesn't have them. | **`final` methods** (can't be overridden) and **`private` methods** (not visible to the subclass). **`final` classes can't be proxied at all.** Static methods aren't intercepted by either kind. |
        | Spring Boot default | No | **Yes** (`spring.aop.proxy-target-class=true` since Boot 2.0) |

        **Why Boot defaults to CGLIB.** A JDK proxy *is* an instance of the interface but **not** of your concrete class. So if `OrderServiceImpl implements OrderService` is proxied with a JDK proxy, injecting `OrderService` works, but injecting `OrderServiceImpl` fails with "bean is not of required type / is a JDK proxy". A CGLIB proxy is a subclass, so it is an instance of both, and injection by interface or by class always works. Boot defaults to CGLIB to avoid that surprise.

        **`final` methods are a silent trap.** The class is still proxied (only the class needs to be non-final), but CGLIB can't override the `final` method, so a call to it runs the **inherited** method body directly **on the proxy object itself** instead of on the target. Two bad things follow: no advice runs (no transaction, no security check) and there's no warning. Worse, the proxy object was created without running your constructor and its fields were never injected (they belong to the target), so if the method reads a field, you get `null` and often a `NullPointerException`. (Kotlin classes and methods are `final` by default, which is why the `kotlin-spring` compiler plugin automatically makes classes annotated with Spring annotations `open`.)

---

## Card 3 · The final method 🔐

```java
@Service
public class PaymentService {
    @Autowired private PaymentRepository repo;

    @Transactional
    public final void pay(Payment p) { repo.save(p); }
}
```

Another bean calls `paymentService.pay(p)`.

**Predict:** what happens?

??? success "👀 Reveal the answer"
    **No transaction, and probably a `NullPointerException` on `repo`.**

    **Why:** CGLIB works by **overriding** methods, and a `final` method can't be overridden. So the call runs the original method body **on the proxy object itself**. The proxy was created without running your constructor or injection, so its own `repo` field is `null`. No warning at startup.

    > 🎤 **Say it:** "CGLIB can't intercept final or private methods, and final classes can't be proxied at all."

    ??? info "📖 Read more: why the proxy's fields are null"
        A CGLIB proxy is a separate object of a generated subclass, created with a library (Objenesis) that **skips constructors**, so none of its fields are set and nothing is injected into it. Normally that doesn't matter: every overridden method just forwards to the real target object, which *does* have its fields.

        A `final` method isn't overridden, so the inherited body runs with `this` pointing at the proxy, and every field it touches is `null` (or `0`). The same applies to `private` methods, which subclasses can't see. Static methods aren't intercepted by either kind of proxy.

        **Kotlin note:** classes and methods are `final` by default in Kotlin, which is why the `kotlin-spring` (all-open) compiler plugin opens classes annotated with Spring annotations automatically.

---

## Card 4 · The async method that wasn't 🐌

```java
@Service
public class Mailer {
    public void sendAll(List<User> users) {
        users.forEach(u -> sendOne(u));     // internal call
    }
    @Async
    public void sendOne(User u) { ... }      // takes 1 second each
}
```

**Predict:** with 60 users, does `sendAll` return quickly?

??? success "👀 Reveal the answer"
    **No. It takes about 60 seconds.**

    **Why:** `@Async` is a proxy feature too. The proxy would hand the call to a thread pool, but `sendOne` is called through `this`, so it runs **synchronously on the caller's thread**, one after another. Same root cause as Card 1, different annotation.

    > 🎤 **Say it:** "Every proxy-based annotation (@Transactional, @Async, @Cacheable, @Retryable, @PreAuthorize) shares the same blind spots."

    ??? info "📖 Read more: which annotations are proxy-based"
        All of these share the same limitations: the method must be called **from another bean** (through the proxy), must be overridable (not `private`, `final` or `static`), and the object must be a **Spring-managed bean**:

        `@Transactional`, `@Async`, `@Cacheable` / `@CachePut` / `@CacheEvict`, `@Retryable`, `@PreAuthorize` / `@PostAuthorize` / `@Secured`, `@Validated` method validation, `@Timed` / `@Observed`.

        Historically these required **public** methods. Since Spring Framework 6, class-based (CGLIB) proxies also handle `protected` and package-private methods for `@Transactional`, but making such methods public remains the safe convention, and `private` methods are never intercepted.

---

## Card 5 · The advice that ate the method 🍴

```java
@Around("execution(* com.acme..service..*(..))")
public Object time(ProceedingJoinPoint pjp) {
    long start = System.nanoTime();
    log.info("took {} ns", System.nanoTime() - start);
    return null;
}
```

**Predict:** what happens when a service method is called?

??? success "👀 Reveal the answer"
    **The real method never runs, and every caller gets `null`.**

    **Why:** with `@Around`, your advice **replaces** the call. The target runs only if you call `pjp.proceed()`, and the caller receives whatever the advice returns. The fix is `Object result = pjp.proceed(); … return result;` (in a `try/finally` so timing is logged on exceptions too). If the method returns a primitive like `int`, returning `null` throws `AopInvocationException`.

    > 🎤 **Say it:** "@Around is the most powerful advice: it can skip, retry or change the call, so forgetting proceed silently skips the target."

    ??? info "📖 Read more: AOP vocabulary and advice types"
        **AOP (aspect-oriented programming)** is a way to add *cross-cutting* behaviour, logic needed in many places like logging, timing, transactions or security, without copying it into every method. You write it once in an *aspect* and declare *where* it applies.

        | Term | Meaning |
        |---|---|
        | Aspect | A class holding cross-cutting logic, annotated `@Aspect` (and registered as a bean, e.g. with `@Component`). |
        | Join point | A point during execution where an aspect *could* run. In Spring AOP it is always **a method execution on a Spring bean**. Full AspectJ also supports constructor calls, field reads and writes, and more. |
        | Pointcut | An expression that **selects** join points, e.g. `execution(* com.acme..service..*(..))` ("any method, any return type, in any class under a `service` package below `com.acme`, any arguments") or `@annotation(com.acme.Audited)` ("any method annotated `@Audited`"). |
        | Advice | The code that runs at the selected join points, and *when*: `@Before` (before the method), `@AfterReturning` (after a normal return, with access to the result), `@AfterThrowing` (after an exception), `@After` (after either, like `finally`), `@Around` (wraps the whole call; you decide if and when to call the method). |
        | Weaving | Linking aspects to their targets. Spring AOP does it **at runtime, with proxies**. AspectJ weaves at compile time or class-load time by modifying bytecode. |

        ```java
        @Aspect
        @Component                                              // the aspect must itself be a Spring bean to be picked up
        public class TimingAspect {
            @Around("execution(* com.acme..service..*(..))")   // pointcut: every method in any ..service.. package under com.acme
            public Object time(ProceedingJoinPoint pjp) throws Throwable {
                long start = System.nanoTime();
                try {
                    return pjp.proceed();                       // call the real method (and any inner advice); forget this and the method never runs
                } finally {                                     // finally: log the time on success AND on exception
                    log.info("{} took {} µs", pjp.getSignature(), (System.nanoTime() - start) / 1000);
                }
            }
        }
        ```

        - **`@Around` is the most powerful advice**: it can change the arguments (`pjp.proceed(newArgs)`), replace the return value, skip the call entirely (caching), call it several times (retrying) or translate exceptions. Because *you* decide whether the method runs, **forgetting `proceed()` silently skips the target**: the caller receives whatever the advice returns (often `null`). Use the simplest advice type that does the job.
        - **Spring AOP only advises Spring-managed beans.** Proxies are created by the container while it creates beans, so an object you create yourself with `new OrderService()` is a plain object, and no annotation on it does anything.
        - **Multiple aspects on one method**: control their nesting with `@Order` on the aspect classes. A **lower value means outer**: it runs first on the way in and last on the way out. For example, a security aspect with a lower order than a transaction aspect checks permissions before a transaction is even opened.
        - **Spring AOP vs AspectJ**: AspectJ can advise constructors, field access, `private` and `static` methods and self-calls, and objects not managed by Spring, because it changes the bytecode itself. The cost is a weaving step (a compiler plugin or a `-javaagent`). Spring AOP covers the common case, public methods called between beans, with no build changes.

---

## Card 6 · The object nobody wrapped 📦

```java
OrderService s = new OrderService();      // created by you, not by Spring
s.placeOrder(order);                      // placeOrder is @Transactional
```

**Predict:** transaction or not?

??? success "👀 Reveal the answer"
    **No transaction.**

    **Why:** proxies are created by the **Spring container** while it creates beans. An object you build with `new` never passes through the container, so it's a plain object: no proxy, no injection, no annotations applied.

    > 🎤 **Say it:** "Spring AOP only advises Spring-managed beans; objects created with new are invisible to it."

    ??? info "📖 Read more: getting a Spring-managed instance"
        The fix is to let Spring create the object and inject it where you need it, usually through a constructor parameter. If you need a **new instance each time** (for example, something with per-use state), declare it with `@Scope("prototype")` and inject an `ObjectProvider<OrderService>`; each `getObject()` returns a fresh, fully proxied bean.

        If you truly must advise objects created with `new` (domain objects, for instance), that needs **AspectJ weaving**, which modifies the class's bytecode at compile time or load time instead of wrapping objects in proxies. Spring supports it (`@Configurable` with load-time weaving), but it's rarely worth the build complexity.

---

## Card 7 · Pick the best fix 🛠️

Back to Card 1's `this.generate(id)`. Four fixes are proposed:

1. Make `generate` `private`.
2. Move `generate` into a separate `ReportGenerator` bean and inject it.
3. Inject the service into itself with `@Lazy` and call `self.generate(id)`.
4. Use `AopContext.currentProxy()`.

**Predict:** which is the cleanest, and which one makes things worse?

??? success "👀 Reveal the answer"
    **Cleanest: 2. Worse: 1.**

    **Why:** moving the method to another bean makes the call cross that bean's proxy. It's plain Spring with no tricks, and usually a better design (one job per class). A `TransactionTemplate` is an equally good alternative. Options 3 and 4 work but are confusing hacks that tie your code to proxy internals. Option 1 makes the method impossible to proxy at all.

    > 🎤 **Say it:** "First choice is moving the method into another bean; for transactions specifically, TransactionTemplate makes the boundary explicit."

    ??? info "📖 Read more: all five fixes, best to worst"
        ```java
        @Service
        public class ReportService {
            public void generateAll() {
                for (var id : ids) generate(id);       // really this.generate(id): `this` is the target, so the proxy is bypassed
            }
            @Transactional(propagation = Propagation.REQUIRES_NEW)
            public void generate(long id) { ... }      // REQUIRES_NEW is silently ignored here: no new transaction per report
        }
        ```

        The intent was one independent transaction per report, so one failing report wouldn't roll back the others. But `generateAll()` calls `generate()` on `this`, and the annotation is only honoured by the proxy. Every report therefore runs in whatever transaction `generateAll` has (or none), and there's no error to tell you.

        Fixes, from best to worst:

        1. **Move the method to another bean** and call it through injection: `reportGenerator.generate(id)`. The call now crosses a proxy. This is the cleanest, because it is plain Spring with no tricks, and it often improves the design (each class gets one job).
        2. **Use programmatic control**: inject a `TransactionTemplate` and wrap the work yourself, `txTemplate.execute(status -> { ... })`. There's no proxy involved, so self-invocation doesn't matter, and the transaction boundary is visible in the code. (Configure it with `setPropagationBehavior(PROPAGATION_REQUIRES_NEW)` for this example.)
        3. **Inject the proxy of yourself**: a `@Lazy` self-reference (`@Lazy @Autowired ReportService self;` then `self.generate(id)`) or an `ObjectProvider<ReportService>`. It works, because `self` is the proxy, but it's confusing to read, and `@Lazy` is needed to avoid a circular-reference startup error.
        4. **`AopContext.currentProxy()`**, after enabling `@EnableAspectJAutoProxy(exposeProxy = true)`: `((ReportService) AopContext.currentProxy()).generate(id)`. It works, but couples your business code to Spring AOP internals, and it only works inside an advised call.
        5. **Switch to AspectJ compile-time or load-time weaving**. Instead of wrapping the object in a proxy, AspectJ inserts the advice **directly into your class's bytecode**, so every call, including `this.generate()`, is advised. That needs an extra build plugin or a Java agent at startup, which is heavy machinery for this problem.

---

## Card 8 · Who goes first? 🥇

A security aspect has `@Order(1)` and a transaction aspect has `@Order(2)`. Both apply to `placeOrder()`.

**Predict:** is the permission check done before or after the transaction opens?

??? success "👀 Reveal the answer"
    **Before.** The lower `@Order` value is the **outer** layer.

    **Why:** aspects nest like layers of an onion. The outermost (lowest order) runs **first on the way in** and **last on the way out**. So security checks the caller before a transaction (and a database connection) is even acquired, and a rejected call costs nothing.

    > 🎤 **Say it:** "Lower @Order means outer: first in, last out."

    ??? info "📖 Read more: thinking in layers"
        Picture the call passing through nested wrappers:

        ```text
        security (order 1) → transaction (order 2) → your method
        your method → transaction commits → security's "after" logic
        ```

        That's why order matters for correctness, not just style:

        - **Security outside transactions:** rejected requests never touch the database.
        - **Retry outside transactions:** each retry gets a *fresh* transaction. If the retry aspect were inside, it would retry within a transaction that's already marked rollback-only, and every attempt would fail.
        - **Metrics/timing outermost:** measures the full cost including the transaction commit.

        Spring's own infrastructure aspects have default orders (`@EnableTransactionManagement(order = ...)` lets you set the transaction one), and aspects without an explicit order run in an undefined relative order. When two aspects interact, always set `@Order` on both.

---

## 🏁 Score yourself

- **7–8:** this page is done; move on.
- **5–6:** reread only the cards you missed, tomorrow.
- **0–4:** redo the page in 2 days. Spaced repetition beats rereading.

## Related

- [Transactions](04-transactions.md): what the transactional proxy does once the call reaches it.
- [IoC & DI](01-ioc-di.md): the lifecycle step where proxies are created.
