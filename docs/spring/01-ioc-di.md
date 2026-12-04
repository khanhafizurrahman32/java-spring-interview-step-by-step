# IoC, DI & bean lifecycle: 8 puzzles

<div class="ab-page" data-topic="ioc" data-kind="cards"></div>

!!! tip "How to use this page"
    Each card takes about **2 minutes**. Read the puzzle, **commit to an answer out loud**, then click **Reveal the answer**. Open **Read more** only if you want the full story. In format **C**, one card also has a step-through animation: use **Next** and **Back** at your own pace.

---

## Card 1 · The transaction in @PostConstruct ⏳

```java
@Service
public class CacheWarmer {
    @PostConstruct
    @Transactional
    public void warm() { repo.findAll().forEach(cache::put); }
}
```

**Predict:** does `warm()` run inside a transaction?

<div class="anim" data-anim="lifecycle"></div>

??? success "👀 Reveal the answer"
    **No.**

    **Why:** Spring creates a bean in stages: constructor → inject dependencies → **`@PostConstruct`** → **post-processors wrap it in a proxy** → ready. `@PostConstruct` runs on the raw object *before* the transactional proxy exists. Move the work to an `ApplicationReadyEvent` listener, or call a `@Transactional` method on another bean.

    > 🎤 **Say it:** "Proxies are created after initialization, so @PostConstruct runs without @Transactional, @Async or other proxy features."

    ??? info "📖 Read more: the bean lifecycle step by step"
        Step by step:

        1. **Bean definition loaded.** Before creating anything, Spring collects *definitions*: the class, scope, dependencies and init/destroy methods of every bean, from component scanning, `@Bean` methods and Boot auto-configuration. Definitions are metadata, not objects yet.
        2. **Instantiate.** Spring calls the constructor. With constructor injection, the dependencies are resolved (created first if needed) and passed in here.
        3. **Populate.** Spring sets `@Autowired` fields and calls `@Autowired` setters.
        4. **Aware callbacks.** If the bean implements `BeanNameAware`, `ApplicationContextAware` and similar interfaces, Spring passes it its bean name, the application context, and so on. Rarely needed in application code.
        5. **`postProcessBeforeInitialization`** of every registered `BeanPostProcessor`: a hook that can inspect or modify every bean before its init methods run.
        6. **Init methods**, in this order: the `@PostConstruct` method, then `InitializingBean.afterPropertiesSet()`, then a custom `initMethod` declared on `@Bean`. At this point all dependencies are set, so this is the place for validation or warming a cache. (Technically `@PostConstruct` is itself invoked by a built-in `BeanPostProcessor` during step 5, but it always runs before the other two.)
        7. **`postProcessAfterInitialization`**: the hook where Spring's infrastructure post-processors **wrap the bean in a proxy** if it needs one (`@Transactional`, `@Async`, `@Cacheable`, aspects). Whatever this step returns is what gets stored in the container and injected everywhere else.
        8. **Ready.** The bean is available.
        9. **Shutdown.** When the context closes (e.g. on SIGTERM), Spring calls `@PreDestroy`, then `DisposableBean.destroy()`, then a custom `destroyMethod`, **for singletons only**, to release resources such as thread pools and connections.

        Key point: **the object you get injected is often a proxy** (a generated wrapper class that intercepts method calls), created by a `BeanPostProcessor` *after* initialization. The proxy runs the extra behaviour (begin a transaction, check a permission) and then calls your real object, the *target*. That's why `@Transactional`, `@Async`, `@Cacheable` and `@PreAuthorize` only work for calls that **go through the proxy**: a call from one method of the bean to another method of the same bean (`this.other()`) goes straight to the target and skips the proxy. See [Proxies & AOP](03-proxies-aop.md).

---

## Card 2 · The counter that miscounts 🔢

```java
@Service
public class StatsService {
    private int requests = 0;
    public void record() { requests++; }
}
```

**Predict:** under load, is `requests` accurate?

??? success "👀 Reveal the answer"
    **No.** Increments are lost.

    **Why:** beans are **singletons by default**: one instance shared by every request thread. `requests++` from many threads at once is a race. "Singleton" means "one per container", not "thread-safe". Use `AtomicLong`, `LongAdder` or a Micrometer counter, and keep per-request data out of fields.

    > 🎤 **Say it:** "Default scope is singleton, shared by all threads, so beans must be stateless or thread-safe."

    ??? info "📖 Read more: making singleton beans safe"
        **Why singletons at all?** Creating objects once at startup is cheap and predictable, and most services are naturally stateless: they hold only their dependencies (repositories, clients) and work on method parameters.

        **Safe patterns:**

        - **Fields hold only dependencies**, ideally `final` and set through the constructor. They never change after startup, so sharing them is safe.
        - **Per-request data lives in local variables and parameters**, which belong to each thread's own stack.
        - **Shared counters and caches use thread-safe types**: `AtomicLong`/`LongAdder`, `ConcurrentHashMap`, or a proper cache library. For metrics, prefer Micrometer (`meterRegistry.counter("requests").increment()`), which is thread-safe and exported for you.

        **Unsafe patterns to spot in code review:** a field like `currentUser`, `lastRequest`, `List<Item> items` or a mutable `SimpleDateFormat` in a `@Service` or `@Controller`. Under load, one request overwrites another's data, and the bug only appears in production.

        This is also why Spring keeps per-request state (the current transaction, the security context) in `ThreadLocal`s instead of bean fields.

---

## Card 3 · The prototype that wasn't 🧬

```java
@Component @Scope("prototype") class ShoppingCart { ... }

@Service class CheckoutService {
    private final ShoppingCart cart;
    CheckoutService(ShoppingCart cart) { this.cart = cart; }
}
```

**Predict:** does each checkout get a fresh cart?

??? success "👀 Reveal the answer"
    **No. Every checkout shares one cart.**

    **Why:** injection happens **once**, when the singleton `CheckoutService` is created. Spring makes one `ShoppingCart` at that moment, and the service keeps it forever. To get a new one each time, inject `ObjectProvider<ShoppingCart>` and call `getObject()`.

    > 🎤 **Say it:** "A prototype injected into a singleton is created once; use ObjectProvider, @Lookup, or a scoped proxy."

    ??? info "📖 Read more: scopes and the prototype trap"
        A bean's **scope** decides how many instances exist and how long each lives.

        | Scope | Lifetime |
        |---|---|
        | **singleton** (default) | One instance per container, created at startup and shared by every caller and thread until shutdown. Note this is "one per Spring container", not the GoF Singleton pattern (one per JVM): two contexts mean two instances. |
        | prototype | A **new instance every time** it is requested (each injection point or `getBean` call). Spring creates and initializes it, then hands it over and forgets it, so **it does not manage its destruction**: `@PreDestroy` is never called. If it holds resources, the caller must clean them up. |
        | request / session / application | Web scopes: one instance per HTTP request, per HTTP session, or per `ServletContext`. |
        | websocket | One per WebSocket session. |

        **Prototype-in-singleton trap.** Injection happens **once**, when the singleton is created. So a prototype injected into a singleton's constructor or field is created exactly once and then reused for the singleton's entire life, which defeats the purpose of making it a prototype. To get a fresh instance each time:

        - inject `ObjectProvider<T>` and call `getObject()` whenever you need a new one (the simplest option);
        - annotate an abstract-style method with `@Lookup`, and Spring overrides it to return a new bean on each call;
        - or declare the bean with a **scoped proxy** (`@Scope(value = "prototype", proxyMode = ScopedProxyMode.TARGET_CLASS)`), so the singleton holds a proxy that fetches a fresh target on every method call. This is also how request- and session-scoped beans can be injected into singletons.

        **Singleton ≠ thread-safe.** A singleton `@Service` is one object, and under load dozens of request threads call its methods **at the same time**. If it stores per-request data in a field (`this.currentUser = ...`), one request overwrites another's data. Keep per-request state in local variables and method parameters, keep fields to immutable dependencies, and if shared mutable state is genuinely needed, use thread-safe types (`ConcurrentHashMap`, atomics).

---

## Card 4 · Two candidates, one slot 🎯

Two beans implement `Notifier`: `EmailNotifier` (annotated `@Primary`) and `SmsNotifier`. One injection point says `@Qualifier("smsNotifier") Notifier n`.

**Predict:** which bean does that injection point get?

??? success "👀 Reveal the answer"
    **`SmsNotifier`.**

    `@Qualifier` is an explicit, local request and **beats** `@Primary`, which is only the default when nothing more specific is asked for. Without either, startup would fail with `NoUniqueBeanDefinitionException`.

    **Bonus:** inject `List<Notifier>` to get **all** implementations, the natural way to build a strategy pattern.

    > 🎤 **Say it:** "@Qualifier at the injection point beats @Primary; inject a List to get every implementation."

    ??? info "📖 Read more: choosing between candidates"
        - **Two beans of the same type → `NoUniqueBeanDefinitionException`** at startup, when something injects that type: Spring refuses to guess which one you meant. (If the parameter name matches one bean's name, Spring uses that as a fallback tie-breaker, but relying on it is fragile.)
        - **`@Primary`** on one bean marks it as the **default** whenever the type is ambiguous. **`@Qualifier("name")`** at the **injection point** asks for one specific bean by name or qualifier value. **The qualifier wins over primary**: `@Primary` is a general default, while `@Qualifier` is an explicit, local request, and the specific request takes precedence.
        - **Inject `List<PaymentGateway>` or `Map<String, PaymentGateway>` to get *all* implementations.** Spring fills the list with every bean of that type (ordered by `@Order` / `Ordered` if present), or the map with bean name → bean. This is the natural way to implement the **strategy pattern**: adding a new implementation is just adding a new `@Component`, with no `if/else` to edit (see the code below).
        - **Optional dependencies**: inject `Optional<T>` (empty if no such bean exists) or `ObjectProvider<T>`, which adds `getIfAvailable()`, `getIfUnique()` and lazy, repeated `getObject()` calls. `@Autowired(required = false)` also works for fields and setters.

---

## Card 5 · The chicken and the egg 🐔🥚

```java
@Service class A { A(B b) { } }
@Service class B { B(A a) { } }
```

**Predict:** what happens at startup in Spring Boot 3?

??? success "👀 Reveal the answer"
    **Startup fails** with a circular reference error (`BeanCurrentlyInCreationException`).

    **Why:** to build A, Spring needs a finished B, and to build B it needs a finished A. No order works. Since Boot 2.6, even field/setter cycles are blocked by default. Fix the design: extract the shared logic into a third bean, or use events. `@Lazy` is a last resort.

    > 🎤 **Say it:** "Circular references fail by default since Boot 2.6; a cycle usually means a missing third class."

    ??? info "📖 Read more: circular dependencies"
        - **Constructor injection cycles always fail**: to construct A, Spring needs a finished B; to construct B it needs a finished A. There is no order that works, so startup fails with `BeanCurrentlyInCreationException` ("Requested bean is currently in creation: Is there an unresolvable circular reference?").
        - **Field/setter cycles** *could* technically be resolved: Spring creates A with its constructor, exposes the half-built A early, creates B and injects the early A, then finishes A. But that means beans can see each other half-initialized, and it hides a design problem. **Since Spring Boot 2.6 even these fail by default** (`spring.main.allow-circular-references=false`). You can switch the property to `true`, but treat that as temporary.
        - **Fix the design**: a cycle usually means two classes each hold part of one responsibility.
            - **Extract** the logic both need into a third bean that both depend on (A → C ← B).
            - **Use events**: A publishes an event that B listens to, so A no longer depends on B directly.
            - **Last resort: `@Lazy`** on one injection point. Spring injects a lazy *proxy* instead of the real bean, and resolves the real bean on first method call, which breaks the cycle at startup. It works, but the cycle is still there.

---

## Card 6 · Why constructor injection? 🏗️

```java
@Service class OrderService {
    @Autowired private OrderRepository repo;        // field injection
}
```

**Predict:** name two concrete problems with field injection.

??? success "👀 Reveal the answer"
    Any two of:

    - **Can't be `final`**, so the dependency could be missing or reassigned.
    - **Hard to unit test:** you can't just call `new OrderService(fakeRepo)`.
    - **Hidden dependencies:** nothing in the signature shows what the class needs.
    - **Fails late:** a missing dependency shows up as a `null` at runtime.

    With a **single constructor**, Spring injects it automatically; no `@Autowired` needed.

    > 🎤 **Say it:** "Constructor injection gives final fields, explicit dependencies, plain unit tests and fail-fast startup."

    ??? info "📖 Read more: injection styles"
        | Style | Verdict |
        |---|---|
        | **Constructor** | **Preferred.** Every dependency appears in the constructor signature, so it's explicit what the class needs. Fields can be `final`, so they can never be reassigned or left `null`, and the object is never seen half-built. In unit tests you just call `new MyService(fakeRepo)`, with no Spring needed. A missing bean fails fast at startup. If the class has a **single constructor, no `@Autowired` is needed**; Spring uses it automatically. A constructor with very many parameters is a useful warning that the class does too much. |
        | Setter | For genuinely **optional** dependencies or ones that may be changed later. The object is created first and dependencies are set afterwards, so it can briefly exist without them. |
        | Field (`@Autowired` on a field) | **Discouraged.** Dependencies are hidden inside the class body; the fields can't be `final`; the class can't be constructed correctly without Spring (in tests you need reflection or a Spring context to set private fields); and it makes it easy to keep adding dependencies unnoticed. Acceptable in test classes. |

---

## Card 7 · One clock or three? ⏰

```java
@Configuration
class AppConfig {
    @Bean Clock clock() { return Clock.systemUTC(); }
    @Bean Service a() { return new Service(clock()); }
    @Bean Service b() { return new Service(clock()); }
}
```

**Predict:** how many `Clock` objects exist? What if it's `@Configuration(proxyBeanMethods = false)`?

??? success "👀 Reveal the answer"
    **Default: one. With `proxyBeanMethods = false`: three.**

    **Why:** Spring subclasses `@Configuration` classes (CGLIB) so that calling `clock()` returns the existing singleton instead of running the method again. Without that subclass, `clock()` is a plain Java call that creates a new object each time. In lite mode, take dependencies as parameters instead: `@Bean Service a(Clock clock)`.

    > 🎤 **Say it:** "Full @Configuration proxies @Bean methods to keep singletons; lite mode needs method parameters instead of direct calls."

    ??? info "📖 Read more: full vs lite mode"
        ```java
        @Configuration                       // proxyBeanMethods = true by default ("full" mode)
        class AppConfig {
            @Bean Clock clock() { return Clock.systemUTC(); }
            @Bean Service a() { return new Service(clock()); }  // looks like a new call, but returns the SAME singleton clock
            @Bean Service b() { return new Service(clock()); }  // same instance again
        }
        ```

        In plain Java, calling `clock()` twice would run the method twice and create two `Clock` objects. Spring makes it return the singleton anyway: at startup it **subclasses** a `@Configuration` class with CGLIB (a bytecode-generation library) and overrides every `@Bean` method. The override first checks "does the container already have this bean?" and returns the existing one if so; only the first call actually runs your method. That keeps the "one instance per container" promise even when `@Bean` methods call each other.

        With `@Configuration(proxyBeanMethods = false)` (or with `@Bean` methods inside a plain `@Component`, which is called **lite mode**) there is no subclass, so `clock()` is a normal Java method call and creates a **new** `Clock` every time it is called. Spring still registers one `clock` bean, but `a` and `b` would each get their own private extra instance. In lite mode, express dependencies as method parameters instead: `@Bean Service a(Clock clock)`, which Spring resolves from the container. Boot's own auto-configurations use `proxyBeanMethods = false` because skipping CGLIB subclass generation makes startup faster and works with GraalVM native images.

---

## Card 8 · The prototype that never closed 🚪

A `@Scope("prototype")` bean opens a file in its constructor and closes it in `@PreDestroy`.

**Predict:** when does Spring call that `@PreDestroy`?

??? success "👀 Reveal the answer"
    **Never.**

    Spring creates and initializes prototype beans, hands them to you, and then forgets them, so it never calls their destruction callbacks. Releasing resources is the caller's job. Only singletons get `@PreDestroy` at shutdown.

    > 🎤 **Say it:** "Spring doesn't manage the end of a prototype's life; @PreDestroy runs for singletons only."

    ??? info "📖 Read more: the traps checklist"
        - "Beans are created when first used." Singletons are created **eagerly** at startup by the `ApplicationContext`, so wiring errors fail fast, unless the bean is marked `@Lazy`.
        - "Spring calls `@PreDestroy` on prototype beans." **It doesn't.** Spring hands prototypes over and stops tracking them, so their cleanup is the caller's job.
        - "`@Primary` beats `@Qualifier`." **`@Qualifier` wins**: an explicit request at the injection point overrides the global default.
        - "Singleton beans are thread-safe." Only if you make them so: one instance is shared by all request threads, so no mutable per-request state in fields.
        - "`@PostConstruct` runs on the proxy." It runs on the **target object, before the proxy exists** (proxies are created in the after-initialization step), so `@Transactional`, `@Async` and other proxy-based features do **not** apply to code inside `@PostConstruct`. Use `ApplicationReadyEvent`, or call another bean's proxied method.

---

## 🏁 Score yourself

- **7–8:** this page is done; move on.
- **5–6:** reread only the cards you missed, tomorrow.
- **0–4:** redo the page in 2 days. Spaced repetition beats rereading.

## Related

- [Proxies & AOP](03-proxies-aop.md): how the proxies created at the end of the lifecycle work.
- [Boot internals](02-boot-internals.md): auto-configuration and conditional beans.
