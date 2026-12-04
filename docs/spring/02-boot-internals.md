# Spring Boot internals: 8 puzzles

<div class="ab-page" data-topic="boot" data-kind="cards"></div>

!!! tip "How to use this page"
    Each card takes about **2 minutes**. Read the puzzle, **commit to an answer out loud**, then click **Reveal the answer**. Open **Read more** only if you want the full story. In format **C**, one card also has a step-through animation: use **Next** and **Back** at your own pace.

---

## Card 1 · Your bean vs Boot's bean 🥊

You add `spring-boot-starter-data-jpa` and declare your own `DataSource` bean.

**Predict:** do you end up with two `DataSource` beans, a startup error, or just yours?

<div class="anim" data-anim="autoconfig"></div>

??? success "👀 Reveal the answer"
    **Just yours.**

    **Why:** Boot's auto-configuration is a set of ordinary configuration classes guarded by **conditions**. The `DataSource` one is marked `@ConditionalOnMissingBean`, and your configuration is processed **first**, so when Boot checks "is there already a DataSource?", the answer is yes, and it **backs off**.

    > 🎤 **Say it:** "Auto-configuration is conditional configuration that backs off when you define your own bean; --debug shows why each one matched."

    ??? info "📖 Read more: how auto-configuration is discovered"
        - **Boot 2.7+ / 3.x**: each auto-configure JAR lists its auto-configuration classes, one per line, in `META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports`. At startup Boot reads these files from every JAR on the classpath. That is how simply *adding a dependency* can add beans: the JAR brings its own list.
        - **Older versions** used `META-INF/spring.factories` under the key `EnableAutoConfiguration`. Boot 3 no longer reads auto-configurations from there, which matters when upgrading custom starters.
        - **Each class is annotated `@AutoConfiguration`** (a `@Configuration` with `proxyBeanMethods = false` that also supports ordering via `before`/`after`) and guarded by conditions.

        ```java
        @AutoConfiguration
        @ConditionalOnClass(DataSource.class)                    // skip this whole class unless DataSource is on the classpath
        @ConditionalOnProperty(prefix = "app.ds", name = "enabled", matchIfMissing = true) // on by default; app.ds.enabled=false turns it off
        public class MyDataSourceAutoConfiguration {
            @Bean
            @ConditionalOnMissingBean                             // back off if the user already defined a DataSource bean
            DataSource dataSource(DataSourceProperties props) { ... }
        }
        ```

        `@ConditionalOnClass` can safely reference a class that might not be on the classpath, because Boot reads the annotation's metadata from the bytecode without loading the class. That is how one auto-configure JAR can contain configurations for dozens of optional libraries.

        | Condition | Matches when |
        |---|---|
        | `@ConditionalOnClass` / `@ConditionalOnMissingClass` | A given class is / isn't on the classpath. Usually: "did the user add this library?" |
        | `@ConditionalOnBean` / `@ConditionalOnMissingBean` | A bean of the given type (or name) already exists / doesn't exist. `OnMissingBean` is what lets your bean replace Boot's default. |
        | `@ConditionalOnProperty` | A property has a given value (or exists). `matchIfMissing = true` means "on unless explicitly turned off". |
        | `@ConditionalOnWebApplication` | The app is a servlet or reactive web application. |
        | `@Profile` | A given profile is active (Spring core's own condition, also usable on your own beans). |

        **Disable an auto-configuration** you don't want, e.g. you have a database driver on the classpath but don't want Boot to create a `DataSource`: `@SpringBootApplication(exclude = DataSourceAutoConfiguration.class)` or the property `spring.autoconfigure.exclude=org.springframework.boot.autoconfigure.jdbc.DataSourceAutoConfiguration`.

        **Debug it**: start with `--debug` (or set `debug=true`) to print the **conditions evaluation report**. It lists every auto-configuration under "Positive matches" (applied, with the reason) or "Negative matches" (skipped, with the exact failing condition, e.g. `@ConditionalOnClass did not find required class 'com.zaxxer.hikari.HikariDataSource'`). In a running app, the `/actuator/conditions` endpoint shows the same report.

---

## Card 2 · The service nobody found 🔍

```text
com.acme.app.Application      ← @SpringBootApplication
com.acme.billing.BillingService ← @Service
```

**Predict:** is `BillingService` registered as a bean?

??? success "👀 Reveal the answer"
    **No.**

    `@SpringBootApplication` scans **its own package and sub-packages**: `com.acme.app` and below. `com.acme.billing` is a *sibling*, so it's never scanned, and injecting it fails with "No qualifying bean". Move the main class up to `com.acme`.

    > 🎤 **Say it:** "@SpringBootApplication = configuration + auto-configuration + component scan of the main class's package and below."

    ??? info "📖 Read more: what @SpringBootApplication contains"
        It is a shortcut that combines three annotations:

        - **`@SpringBootConfiguration`**: a specialised `@Configuration`, so the main class can contain `@Bean` methods. Tests use it to find the application's configuration automatically.
        - **`@EnableAutoConfiguration`**: turns on the auto-configuration mechanism described below.
        - **`@ComponentScan`** of **the package of the annotated class and all its sub-packages**: every `@Component`, `@Service`, `@Repository`, `@Controller` and `@Configuration` found there is registered as a bean.

        Classes **outside** that package tree are not scanned. With the main class in `com.acme.app`, a `@Service` in `com.acme.billing` is a *sibling* package, not a sub-package, so it's ignored, and you get "No qualifying bean of type ... available" at startup. That's a classic "my bean isn't found" bug. The fix is to put the main class in the **root package** (`com.acme`), so everything is below it, rather than adding `scanBasePackages` workarounds.

---

## Card 3 · Three ports, one winner 🔌

- `application.properties`: `server.port=8080`
- Environment variable: `SERVER_PORT=9090`
- Command line: `--server.port=7070`

**Predict:** which port does the app use?

??? success "👀 Reveal the answer"
    **7070.**

    The closer a setting is to *this particular run*, the higher its priority: **command line > system properties > environment variables > config files** (outside the JAR beating inside it). Without the command-line flag, the answer would be 9090.

    > 🎤 **Say it:** "Command-line args beat env vars, which beat config files; values packaged in the JAR are the lowest-priority defaults."

    ??? info "📖 Read more: the full precedence order"
        Boot reads the same property from many sources, and when several define it, **the source higher in this list wins** (simplified to the common sources):

        1. **Test properties** (`@TestPropertySource`, `@SpringBootTest(properties = ...)`): tests must be able to override anything.
        2. **Command-line arguments** (`--server.port=9000`): the most deliberate, per-run choice.
        3. **`SPRING_APPLICATION_JSON`**: a JSON blob of properties in an environment variable or system property.
        4. **Java system properties** (`-Dserver.port=9000`).
        5. **OS environment variables** (`SERVER_PORT=9000`): the standard way to configure containers and Kubernetes pods.
        6. **Config files**, in this order (higher wins):
            1. profile-specific file **outside** the JAR (`./application-prod.yml`, or in `./config/`)
            2. `application.yml` / `.properties` **outside** the JAR
            3. profile-specific file **inside** the JAR (`classpath:application-prod.yml`)
            4. `application.yml` / `.properties` **inside** the JAR
        7. **`@PropertySource`** on `@Configuration` classes (applied late, so it can't configure early things like logging).
        8. **Default properties** (`SpringApplication.setDefaultProperties`).

        The logic: the closer a setting is to the specific deployment and run, the higher its priority. Values packaged in the JAR are defaults, files next to the JAR override them per server, environment variables override them per container, and command-line arguments override everything for a single run. Note that a file *outside* the JAR beats even a profile-specific file *inside* it.

        **Relaxed binding** means Boot accepts several spellings of the same property name. `SPRING_DATASOURCE_URL` maps to `spring.datasource.url` (environment variables can't contain dots or dashes, so the convention is uppercase with `_` for `.`), and `my.max-retries`, `my.maxRetries`, `my.max_retries` and `MY_MAXRETRIES` all bind to the same property. The canonical form in files is lowercase kebab-case: `my.max-retries`.

---

## Card 4 · @Value or @ConfigurationProperties? ⚙️

You need 6 related settings for a payment gateway: URL, timeout, retries, API key, and two feature flags. A typo in the URL should **stop the app at startup**.

**Predict:** which tool fits better?

??? success "👀 Reveal the answer"
    **`@ConfigurationProperties`** (with `@Validated`).

    It binds the whole `payment.*` group into one typed object (a record works great), converts types like `5s` → `Duration`, supports relaxed names (`PAYMENT_GATEWAY_URL` env var), and validates at startup. `@Value` is fine for one-off values, but scatters strings across classes and can't validate.

    > 🎤 **Say it:** "@ConfigurationProperties for grouped, typed, validated settings; @Value for a single simple value or SpEL."

    ??? info "📖 Read more: @ConfigurationProperties vs @Value"
        ```java
        @ConfigurationProperties(prefix = "payment")   // binds payment.gateway-url, payment.timeout, payment.max-retries
        @Validated                                     // run Bean Validation at startup: a blank URL stops the app
        public record PaymentProperties(@NotBlank String gatewayUrl, Duration timeout, int maxRetries) {}
        // enable with @EnableConfigurationProperties(PaymentProperties.class) or @ConfigurationPropertiesScan
        ```

        Boot binds every property under `payment.` to the matching component and converts types for you: `payment.timeout=5s` becomes a `Duration`, `10MB` a `DataSize`, and so on. Then you inject `PaymentProperties` like any other bean. A record makes the configuration immutable.

        | | `@ConfigurationProperties` | `@Value("${payment.timeout}")` |
        |---|---|---|
        | Grouped, type-safe | **Yes**: one object holds the whole group, with real types and IDE autocompletion (via the configuration processor). | **No**: one string expression per field, scattered across classes. A typo in the key fails at runtime. |
        | Relaxed binding | **Yes**, fully. | **Limited**: it works with the canonical kebab-case form only. |
        | Validation | **Yes**, with `@Validated` plus constraints, checked at startup, so a misconfigured app fails fast. | **No.** |
        | SpEL | No. | **Yes**: `@Value("#{systemProperties['user.region'] ?: 'EU'}")` can compute values. |

        Prefer `@ConfigurationProperties` for anything beyond a single, simple value.

---

## Card 5 · The fake payment gateway in production 💳

```java
@Component @Profile("!prod")
class FakePaymentGateway implements PaymentGateway { ... }
```

**Predict:** when is this bean active? And how do you activate the `prod` profile in Kubernetes?

??? success "👀 Reveal the answer"
    **In every profile except `prod`.** `!` means "not". In Kubernetes, set the environment variable **`SPRING_PROFILES_ACTIVE=prod`** (or pass `--spring.profiles.active=prod`). Active profiles also load `application-prod.yml` on top of `application.yml`.

    > 🎤 **Say it:** "Profiles switch configuration and beans per environment; activate with SPRING_PROFILES_ACTIVE."

    ??? info "📖 Read more: profiles"
        A **profile** is a named set of configuration and beans that you switch on per environment (`dev`, `test`, `prod`).

        - **Activate** with `spring.profiles.active=prod`, as a property, the environment variable `SPRING_PROFILES_ACTIVE=prod`, or `--spring.profiles.active=prod` on the command line. Active profiles load the matching `application-{profile}.yml` on top of the base file, and enable beans annotated with that profile.
        - **`@Profile("!prod")`** on a bean means "every profile *except* prod", which is useful for things like a fake payment gateway or a data seeder that must never run in production.
        - **Profile groups**: `spring.profiles.group.prod=db,metrics` makes activating `prod` also activate `db` and `metrics`, so you can split configuration into reusable pieces.

---

## Card 6 · What can the world see? 👀

You add `spring-boot-starter-actuator` with no other configuration.

**Predict:** which endpoints can someone reach over HTTP?

??? success "👀 Reveal the answer"
    **Only `/actuator/health`.**

    Everything else (`env`, `metrics`, `heapdump`…) must be listed in `management.endpoints.web.exposure.include`. Never expose `env` or `heapdump` publicly: they can leak secrets. A separate management port keeps them off the public ingress.

    > 🎤 **Say it:** "Actuator exposes only health over HTTP by default; expose the rest deliberately, on a separate management port."

    ??? info "📖 Read more: Actuator"
        `spring-boot-starter-actuator` adds operational endpoints under `/actuator`:

        - **Production endpoints**: `health` (is the app and its dependencies OK?), `info` (build and git info), `metrics` (JVM, HTTP, pool metrics via Micrometer), `env` (all properties), `loggers` (view and change log levels at runtime), `threaddump`, `heapdump`, and `prometheus` (metrics in Prometheus format, when the Micrometer Prometheus registry is on the classpath).
        - **Only `health` is exposed over HTTP by default**, because the others reveal internals. Expose more explicitly with `management.endpoints.web.exposure.include=health,info,prometheus`. **Never expose `env` or `heapdump` publicly**: `env` lists configuration (values are masked by default in Boot 3, but masking is easy to misconfigure), and a heap dump contains everything in memory, including passwords, tokens and customer data.
        - **Kubernetes probes**: `/actuator/health/liveness` ("is the process healthy, or should it be restarted?") and `/actuator/health/readiness` ("can it accept traffic right now?"). Keep external dependencies like the database out of *liveness*: a database outage would otherwise make Kubernetes restart every pod, which doesn't fix the database.
        - **Put management on a separate port**: `management.server.port=8081`, so actuator endpoints can be reachable from inside the cluster (for Prometheus and probes) but not exposed through the public ingress.

---

## Card 7 · The upgrade that broke every import 📦

You upgrade from Spring Boot 2.7 to 3.x. Hundreds of `import javax.persistence.Entity;` lines no longer compile.

**Predict:** why, and what else does Boot 3 require?

??? success "👀 Reveal the answer"
    **Java EE became Jakarta EE**, and the packages were renamed from `javax.*` to **`jakarta.*`** (persistence, servlet, validation). Boot 3 also requires **Java 17+**, and brings `ProblemDetail` error responses, Micrometer Observation for tracing, and native-image support.

    > 🎤 **Say it:** "Boot 3 means Java 17, jakarta.* packages, Spring Framework 6, ProblemDetail and Micrometer tracing."

    ??? info "📖 Read more: what Boot 3 changed"
        - **Requires Java 17+** and is built on **Spring Framework 6**.
        - **`javax.*` → `jakarta.*` packages**: when Java EE moved to the Eclipse Foundation as Jakarta EE, Oracle kept the `javax` trademark, so the APIs were renamed. Imports for servlet, persistence (JPA) and validation change from `javax.servlet`, `javax.persistence` and `javax.validation` to `jakarta.*`. Libraries compiled against `javax` won't work, which is the biggest effort in a 2.x → 3.x migration.
        - **Observability via the Micrometer Observation API** and Micrometer Tracing, replacing **Spring Cloud Sleuth**: one instrumentation produces metrics *and* distributed traces (exported via OpenTelemetry or Brave).
        - **Built-in support for RFC 9457 Problem Details** (`ProblemDetail`): a standard JSON error format (`type`, `title`, `status`, `detail`, `instance`), enabled with `spring.mvc.problemdetails.enabled=true`. See [Web & testing](07-web-testing.md).
        - **AOT processing and GraalVM native images**: Boot can analyse the application at build time and compile it into a native executable that starts in tens of milliseconds with lower memory use, at the cost of longer builds and restrictions on runtime reflection.

        Spring Boot 4 (late 2025) keeps the Java 17 baseline and moves to Spring Framework 7; the concepts on this page carry over unchanged.

---

## Card 8 · Deploys that drop requests 🚧

During every rolling deploy, a few users get errors for requests that were in progress when the old pod stopped.

**Predict:** which Boot setting helps?

??? success "👀 Reveal the answer"
    **Graceful shutdown**: `server.shutdown=graceful` (default since Boot 3.4) plus `spring.lifecycle.timeout-per-shutdown-phase=30s`.

    On SIGTERM the server stops accepting new requests but lets in-flight ones finish. Keep the timeout below Kubernetes' `terminationGracePeriodSeconds` (30 s by default).

    > 🎤 **Say it:** "Graceful shutdown finishes in-flight requests on SIGTERM; tune it under the pod's termination grace period."

    ??? info "📖 Read more: graceful shutdown"
        With graceful shutdown, when the app receives a stop signal (SIGTERM from Kubernetes during a rolling deploy), the web server **stops accepting new requests but lets in-flight requests finish**, waiting up to a timeout before forcing the shutdown. Without it, requests being processed at that instant would be cut off with errors. Configure it with `server.shutdown=graceful` (the default since Boot 3.4) and `spring.lifecycle.timeout-per-shutdown-phase=30s`. Keep the timeout below Kubernetes' `terminationGracePeriodSeconds`, which defaults to 30 seconds, or the pod is killed before the app finishes.

---

## 🏁 Score yourself

- **7–8:** this page is done; move on.
- **5–6:** reread only the cards you missed, tomorrow.
- **0–4:** redo the page in 2 days. Spaced repetition beats rereading.

## Related

- [IoC & DI](01-ioc-di.md): how bean definitions become beans.
- [Web & testing](07-web-testing.md): Problem Details errors and test slices.
