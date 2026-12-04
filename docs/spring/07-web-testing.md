# Web, validation & testing: 8 puzzles

<div class="ab-page" data-topic="web" data-kind="cards"></div>

!!! tip "How to use this page"
    Each card takes about **2 minutes**. Read the puzzle, **commit to an answer out loud**, then click **Reveal the answer**. Open **Read more** only if you want the full story. In format **C**, one card also has a step-through animation: use **Next** and **Back** at your own pace.

---

## Card 1 · Who runs first? 🏃

A request hits a Spring MVC app with: a security **filter**, a logging **HandlerInterceptor**, the **controller**, and Jackson converting the JSON body.

**Predict:** in what order do they run?

<div class="anim" data-anim="request-flow"></div>

??? success "👀 Reveal the answer"
    **Filter → DispatcherServlet → (HandlerMapping) → interceptor `preHandle` → Jackson reads the body → controller → Jackson writes the response → interceptor `postHandle`/`afterCompletion`.**

    Filters run in the servlet container **before** Spring MVC, which is why a request rejected by security never reaches an interceptor or controller.

    > 🎤 **Say it:** "Filters wrap everything, interceptors wrap the chosen handler, message converters handle JSON in and out."

    ??? info "📖 Read more: the request flow"
        1. **Servlet filters** run first, inside the web server (Tomcat), before any Spring MVC code: Spring Security's filter chain, request logging, compression. A filter can reject the request outright.
        2. The **`DispatcherServlet`** is Spring MVC's single *front controller*: every request comes through it, and it coordinates the rest.
        3. It asks the **`HandlerMapping`** which controller method (the *handler*) matches the URL, HTTP method and headers, using your `@GetMapping`, `@PostMapping` and similar annotations. No match → 404.
        4. **`HandlerInterceptor.preHandle()`** runs for that handler. It can stop the request by returning `false`.
        5. **Argument resolution**: an **`HttpMessageConverter`** (Jackson, for JSON) converts the request body into your DTO for `@RequestBody`; path variables, query parameters and headers are converted to their types; `@Valid` arguments are validated.
        6. Your **controller method** runs and returns a value (a DTO, a `ResponseEntity`).
        7. The message converter **serialises** the return value to JSON, choosing the format from the request's `Accept` header.
        8. **`postHandle()`** and **`afterCompletion()`** run on the interceptors. `afterCompletion` runs even when an exception occurred, so it is useful for cleanup and timing.
        9. The response goes back out through the filters to the client.

---

## Card 2 · Filter, interceptor or aspect? 🧰

Pick the right tool:

1. Add a correlation-id header to **every** request, including 404s.
2. Time each controller method, and read a custom annotation on it.
3. Retry a **service** method on failure.

**Predict:** filter, interceptor or AOP aspect for each?

??? success "👀 Reveal the answer"
    **1 → filter** (runs for every request, even ones that never reach a controller), **2 → interceptor** (knows which handler matched and its annotations), **3 → AOP aspect** (works on any bean method, not just web code).

    > 🎤 **Say it:** "Filter for all requests, interceptor for handler-aware logic, aspect for service-level cross-cutting concerns."

    ??? info "📖 Read more: filter vs interceptor vs AOP"
        Three ways to run code "around" request handling, at different levels:

        | | Servlet Filter | HandlerInterceptor | AOP aspect |
        |---|---|---|---|
        | Level | Servlet container, **before** Spring MVC: it wraps the whole `DispatcherServlet`. | Spring MVC, around the **chosen handler**. | **Any Spring bean method**, not just web code. |
        | Sees | The raw request and response (it can wrap or replace them, e.g. to cache the body). Doesn't know which controller will handle the request. | The request **plus which handler matched** (the controller class and method, and its annotations). | The method's arguments and return value, as Java objects. |
        | Good for | Security, CORS, request/response logging, compression, correlation ids: things that apply to *every* request, including those that never reach a controller. | Per-handler checks driven by annotations on the controller method, timing per endpoint, locale or tenant resolution. | Transactions, caching, retries, metrics on **service** methods, independent of HTTP. |

---

## Card 3 · Validation that never ran ✅

```java
public record CreateUser(@NotBlank String name, @Email String email) {}

@PostMapping("/users")
UserDto create(@RequestBody CreateUser req) { ... }
```

A client sends `{"name": "", "email": "nope"}`.

**Predict:** 400 or 200?

??? success "👀 Reveal the answer"
    **200. Nothing is validated.**

    Two things are missing: **`@Valid`** on the parameter (`@Valid @RequestBody CreateUser req`), and the **`spring-boot-starter-validation`** dependency. Without them, constraint annotations are silently ignored. With both, Spring throws `MethodArgumentNotValidException` → **400** before your method runs. Nested objects also need `@Valid` on the field.

    > 🎤 **Say it:** "Validation needs the starter and @Valid; failures become 400 via MethodArgumentNotValidException."

    ??? info "📖 Read more: validation"
        ```java
        public record CreateUserRequest(
                @NotBlank @Size(max = 100) String name,   // not null, not only whitespace, at most 100 characters
                @Email @NotBlank String email,            // must look like an email address (and be present: @Email alone accepts null)
                @Min(18) int age) {}

        @PostMapping("/users")
        ResponseEntity<UserDto> create(@Valid @RequestBody CreateUserRequest req) { ... } // @Valid: validate before the method runs
        ```

        - **It needs `spring-boot-starter-validation`**, which brings Jakarta Bean Validation with Hibernate Validator as the implementation. Without it, the annotations are silently ignored and invalid data passes straight through, a common surprise because `spring-boot-starter-web` no longer includes it.
        - **A failed `@Valid @RequestBody` throws `MethodArgumentNotValidException` → 400** by default, before your method body runs. The exception lists every field error, which you can turn into a helpful response in your `@RestControllerAdvice`.
        - **Nested objects need `@Valid` on the field to cascade.** Validation only checks the constraints of the object it was asked to validate. If `CreateOrderRequest` has an `Address address` field, the address's own `@NotBlank` constraints are only checked if the field is annotated `@Valid Address address`. The same applies to collection elements: `List<@Valid Item> items`.
        - **Validating `@PathVariable` / `@RequestParam`** (e.g. `@Min(1) @PathVariable long id`) works when the controller is annotated `@Validated`, or, since Spring 6.1, through built-in method validation. Failures appear as a different exception (`HandlerMethodValidationException`, or `ConstraintViolationException` on older versions), so handle both.
        - **Custom rules**: write your own annotation plus a `ConstraintValidator` (e.g. `@ValidIban`), or a class-level constraint for cross-field rules ("end date after start date"). **Validation groups** let the same DTO be validated differently in different situations (e.g. `id` required on update but not on create).

---

## Card 4 · The stack trace in the response 🧾

When an order isn't found, the API returns a 500 with a Java stack trace and an SQL message in the body.

**Predict:** what should it return instead, and where do you code that once?

??? success "👀 Reveal the answer"
    **A 404 in the standard `ProblemDetail` format** (RFC 9457: `type`, `title`, `status`, `detail`), produced by an `@ExceptionHandler` in one central **`@RestControllerAdvice`**.

    Never leak stack traces or SQL: they reveal class names, versions and table names. Log the details server-side with a correlation id instead.

    > 🎤 **Say it:** "Central @RestControllerAdvice mapping exceptions to ProblemDetail, with correct status codes and no internals leaked."

    ??? info "📖 Read more: central error handling"
        ```java
        @RestControllerAdvice                                            // applies to all controllers; return values are written as the response body
        class ApiErrors {
            @ExceptionHandler(OrderNotFoundException.class)              // called whenever any controller throws this exception
            ProblemDetail notFound(OrderNotFoundException e) {
                ProblemDetail pd = ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, e.getMessage()); // status 404 + human-readable detail
                pd.setTitle("Order not found");                          // short summary, the same for every occurrence of this error type
                pd.setProperty("orderId", e.orderId());                  // extra machine-readable field for clients
                return pd;
            }
        }
        ```

        `@RestControllerAdvice` gathers exception-to-response mapping in **one class** instead of `try/catch` in every controller, so every endpoint reports the same error the same way.

        - **`ProblemDetail`** (Spring 6) implements the standard **Problem Details** JSON format, RFC 9457 (formerly 7807), served as `application/problem+json`: `type` (a URI identifying the kind of error), `title`, `status`, `detail` (specific to this occurrence), `instance` (the request path), plus any custom properties. Using a standard means clients and API gateways can parse your errors without custom code.
        - **`spring.mvc.problemdetails.enabled=true`** makes Spring's **built-in** exceptions (validation failures, unsupported media type, missing parameters, 404s for unmapped URLs) produce the same format, so your own and the framework's errors look alike. Alternatively, extend `ResponseEntityExceptionHandler` in your advice.
        - **Never leak stack traces or SQL messages to clients.** They reveal internal class names, library versions, table and column names, which helps attackers. Log the details server-side with a correlation id, and return a generic message plus that id. Add a catch-all `@ExceptionHandler(Exception.class)` that returns a plain 500.

---

## Card 5 · Charged twice 💳

A client POSTs "create payment", the response times out, and the client retries.

**Predict:** what can go wrong, and how do APIs prevent it?

??? success "👀 Reveal the answer"
    **The payment can be created twice.** POST isn't **idempotent**: doing it twice has two effects. The usual fix is an **idempotency key**: the client sends a unique id per logical operation, and the server stores processed keys and returns the original result for a repeat.

    GET, PUT and DELETE should be idempotent by design, so retrying them is safe.

    > 🎤 **Say it:** "POST isn't idempotent, so retries need idempotency keys; use correct status codes like 201 with Location."

    ??? info "📖 Read more: controllers and status codes"
        - **`@RestController` = `@Controller` + `@ResponseBody` on every method**: return values are written straight into the response body (as JSON), instead of being treated as the name of a view template to render.
        - **Return `ResponseEntity` for full control** over status code and headers: `ResponseEntity.created(location).body(dto)` returns **201** with a `Location` header pointing at the new resource. Returning a plain DTO always gives 200 (unless you use `@ResponseStatus`).
        - **Use correct status codes**, so clients and tools can react without parsing messages:
            - **201 Created** + `Location` header for successful creates.
            - **204 No Content** for successful requests with no body (typical for DELETE).
            - **400 Bad Request** for malformed input or failed validation.
            - **404 Not Found** when the resource doesn't exist.
            - **409 Conflict** when the request conflicts with the current state (a duplicate email, an optimistic-locking version mismatch).
            - **422 Unprocessable Content**: the input is well-formed but semantically invalid. Whether to use 400 or 422 for validation is a team convention; just be consistent.
        - **Remember idempotency**: an operation is *idempotent* if doing it twice has the same effect as doing it once. GET, PUT ("set the resource to this") and DELETE should be idempotent, so clients and proxies can safely retry them after a timeout. POST ("create a new one") is **not**: retrying a timed-out "create payment" could charge twice. For such operations, have the client send an **idempotency key** header (a unique id per logical operation); the server stores the keys it has processed and returns the original result for a repeat instead of executing again.

---

## Card 6 · The test that couldn't start 🧪

```java
@WebMvcTest(OrderController.class)
class OrderControllerTest {
    @Autowired MockMvc mvc;
    // OrderController's constructor needs OrderService
}
```

**Predict:** does the test context start?

??? success "👀 Reveal the answer"
    **No:** `NoSuchBeanDefinitionException` for `OrderService`.

    `@WebMvcTest` is a **slice**: it loads only the web layer (controllers, advice, filters, Jackson, security config), **not** services or repositories. Provide a mock with `@MockitoBean OrderService service;` (or `@MockBean` before Boot 3.4).

    > 🎤 **Say it:** "@WebMvcTest loads only the web layer, so mock the services; @DataJpaTest only JPA; @SpringBootTest everything."

    ??? info "📖 Read more: which test annotation?"
        | Annotation | Loads | Use for |
        |---|---|---|
        | Plain JUnit + Mockito | Nothing: no Spring at all. You construct the class with `new` and pass mocks. | **Most** service logic. These run in milliseconds, which is one more benefit of constructor injection. |
        | `@WebMvcTest(UserController.class)` | **Only the MVC layer**: the controller(s), `@RestControllerAdvice`, filters, converters, Jackson config, security config. **Not** services or repositories; you must mock them. Provides a `MockMvc` for sending fake requests without a real server. | Request mapping, validation, status codes, error responses, JSON shape, security rules on URLs. |
        | `@DataJpaTest` | JPA repositories, `EntityManager`, Flyway/Liquibase migrations, and an embedded database by default. Each test **runs in a transaction that rolls back** afterwards. | Custom queries, entity mappings, constraints. |
        | `@JsonTest` | Only Jackson configuration (`ObjectMapper`, `@JsonComponent`s). | Serialisation and deserialisation details: date formats, field names, polymorphic types. |
        | `@SpringBootTest` | The **full** application context, everything. Add `webEnvironment = RANDOM_PORT` to start a real server on a free port and call it over real HTTP. | Integration tests of whole flows. The slowest option, so use it sparingly. |

        The `@WebMvcTest`, `@DataJpaTest` and `@JsonTest` annotations are called **test slices**: each enables only the auto-configuration relevant to one layer, so the context starts fast and a failure points at that layer.

        ```java
        @WebMvcTest(UserController.class)                  // MVC slice: only UserController and web infrastructure
        class UserControllerTest {
            @Autowired MockMvc mvc;                         // sends requests through the full MVC stack, without a real server
            @MockitoBean UserService service;               // Boot 3.4+ (Spring 6.2): a Mockito mock registered as a bean; earlier versions use @MockBean

            @Test
            void rejectsInvalidEmail() throws Exception {
                mvc.perform(post("/users").contentType(APPLICATION_JSON)
                        .content("""
                            {"name":"Ana","email":"not-an-email","age":30}
                            """))
                   .andExpect(status().isBadRequest());     // validation failed before the controller ran; the service was never called
            }
        }
        ```

        The test proves the URL mapping, JSON parsing, validation annotations and error handling together, without touching a database. If security is configured, `@WebMvcTest` includes it, so add `@WithMockUser` (or a JWT request post-processor) to simulate an authenticated user, and `.with(csrf())` for POSTs in session-based apps.

---

## Card 7 · Green on H2, red on Postgres 🐘

Repository tests pass with `@DataJpaTest`, but a native query using a Postgres JSON operator fails in production.

**Predict:** why didn't the tests catch it?

??? success "👀 Reveal the answer"
    **`@DataJpaTest` swapped your database for embedded H2**, which doesn't support Postgres-specific SQL, types or locking behaviour the same way. Test against the real engine with **Testcontainers**: `@AutoConfigureTestDatabase(replace = NONE)` plus a `PostgreSQLContainer` with `@ServiceConnection`.

    > 🎤 **Say it:** "Test engine-specific SQL against the real database in Testcontainers, not H2."

    ??? info "📖 Read more: real databases with Testcontainers"
        **Testcontainers** is a library that starts real services (PostgreSQL, Kafka, Redis...) in throwaway Docker containers during tests, so you test against the same engine as production.

        ```java
        @SpringBootTest
        @Testcontainers                                   // JUnit extension: start/stop the @Container fields around the tests
        class OrderFlowIT {
            @Container
            @ServiceConnection                            // Boot 3.1+: points spring.datasource.* at this container automatically
            static PostgreSQLContainer<?> db = new PostgreSQLContainer<>("postgres:16-alpine"); // static: one container for all tests in the class
        }
        ```

        Before `@ServiceConnection`, you had to copy the container's random port, username and password into Spring properties yourself with `@DynamicPropertySource`.

        - **`@DataJpaTest` replaces your datasource with an embedded database** (H2, HSQLDB or Derby, whichever is on the classpath) by default. To test against the real engine, annotate the test with **`@AutoConfigureTestDatabase(replace = NONE)`** and provide a Testcontainers database. It matters because **Postgres behaves differently from H2**: SQL dialect and functions, JSON and array types, case sensitivity, locking and isolation behaviour, constraint error messages, and native queries. An H2 test can pass while the same query fails in production.
        - **Spring caches application contexts between tests** with the same configuration: starting a context takes seconds, so the test framework reuses an already-started one whenever a test class asks for an identical setup. But the cache key includes the **set of mocked beans**, active profiles and properties, so each different combination of `@MockitoBean`s creates (and starts) a **new context**, and large suites become very slow. Keep test configurations consistent, e.g. by moving shared mocks into a common base class or configuration.

---

## Card 8 · The slow test suite 🐌

A suite has 40 `@SpringBootTest` classes, each mocking a slightly different set of beans. It takes 15 minutes.

**Predict:** what's the main cause?

??? success "👀 Reveal the answer"
    **Spring can't reuse its cached application context.**

    Spring caches a started context and reuses it for test classes with an **identical** configuration, and the set of mocked beans is part of that key. Forty different mock sets mean up to forty full context startups. Share mock configurations, and prefer plain unit tests and slices.

    > 🎤 **Say it:** "Different mocks mean different contexts; keep test configurations consistent so the context cache works."

    ??? info "📖 Read more: the testing pyramid"
        From bottom (many, fast, cheap) to top (few, slow, expensive):

        1. **Many fast unit tests**: plain JUnit + Mockito for business logic, run in milliseconds, pinpoint failures exactly.
        2. **Some slice tests**: `@WebMvcTest` for each controller's contract, and `@DataJpaTest` (with Testcontainers) for repositories with custom queries.
        3. **A few full integration tests** with `@SpringBootTest` + Testcontainers, covering the main flows end to end through real infrastructure.
        4. **A handful of end-to-end or contract tests** across services, e.g. Spring Cloud Contract or Pact, to check that your API still matches what consumers expect.

        The shape keeps the suite fast while still catching integration problems that unit tests can't see.

---

## 🏁 Score yourself

- **7–8:** this page is done; move on.
- **5–6:** reread only the cards you missed, tomorrow.
- **0–4:** redo the page in 2 days. Spaced repetition beats rereading.

## Related

- [Security](06-security.md): the security filters that run before the `DispatcherServlet`.
- [Boot internals](02-boot-internals.md): auto-configuration, which test slices enable only partially.
