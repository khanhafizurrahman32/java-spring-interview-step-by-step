# Spring Security: 8 puzzles

<div class="ab-page" data-topic="security" data-kind="cards"></div>

!!! tip "How to use this page"
    Each card takes about **2 minutes**. Read the puzzle, **commit to an answer out loud**, then click **Reveal the answer**. Open **Read more** only if you want the full story. In format **C**, one card also has a step-through animation: use **Next** and **Back** at your own pace.

---

## Card 1 · 401 or 403? 🚦

1. A request arrives with an **expired** JWT.
2. A logged-in user **without** the ADMIN role calls an admin endpoint.

**Predict:** which status code for each?

<div class="anim" data-anim="filter-chain"></div>

??? success "👀 Reveal the answer"
    **1 → 401, 2 → 403.**

    - **401 Unauthorized** really means *unauthenticated*: "I don't know who you are; authenticate and try again."
    - **403 Forbidden** means "I know who you are, and you're not allowed." Re-authenticating won't help.

    Both are decided by filters that run **before** any controller.

    > 🎤 **Say it:** "401 is not authenticated, 403 is authenticated but not permitted; security runs as a filter chain before the controller."

    ??? info "📖 Read more: the filter chain and authentication flow"
        A **servlet filter** is code that runs before (and after) the request reaches the servlet, and can modify the request, reject it, or pass it on. Security is implemented as filters so it runs **before any of your code**, and an unauthorised request never reaches a controller.

        - **`DelegatingFilterProxy`**: a plain servlet filter registered with the web server (Tomcat). The server knows nothing about Spring beans, so this filter's only job is to hand each request to a Spring-managed bean.
        - **`FilterChainProxy`**: that Spring bean. It holds one or more **`SecurityFilterChain`s**, picks the **first** one whose request matcher fits the URL, and runs that chain's filters in order.
        - The filters, in order:
            - **`CorsFilter`**: handles cross-origin rules and answers browser preflight requests (below).
            - **`CsrfFilter`**: for state-changing requests (POST, PUT, DELETE), checks that a valid CSRF token is present (below).
            - **Authentication filter(s)**: look for credentials in the request (a login form, an HTTP Basic header, a `Bearer` token) and, if present, try to authenticate. If there are no credentials, they let the request through as anonymous; the authorization step decides whether that's OK.
            - **`ExceptionTranslationFilter`**: catches security exceptions thrown further down and turns them into HTTP responses: **401** (or a redirect to the login page) if the user isn't authenticated, **403** if they are but lack permission.
            - **`AuthorizationFilter`**: checks the URL rules (`authorizeHttpRequests`) against the current user. If they fail, it throws, and the exception translation filter produces the response.
        - Only then does the request reach Spring MVC's **`DispatcherServlet`** and your controller.

        **Authentication flow**

        1. The authentication filter wraps the credentials it found in an **unauthenticated** `Authentication` object, here a `UsernamePasswordAuthenticationToken` holding the username and raw password, and passes it to the **`AuthenticationManager`**.
        2. The standard implementation, **`ProviderManager`**, holds a list of **`AuthenticationProvider`s** (one per way of authenticating: database passwords, LDAP, JWT...). It asks each one "do you `support` this kind of token?" and hands the token to the first that does.
        3. **`DaoAuthenticationProvider`** (for username/password) calls your **`UserDetailsService.loadUserByUsername()`** to load the stored user: username, **encoded** password hash, enabled/locked flags and authorities.
        4. It calls **`PasswordEncoder.matches(raw, encoded)`**, which hashes the submitted password the same way and compares it with the stored hash. The stored password is never decrypted, because a proper hash can't be.
        5. On success, it returns a new, **authenticated** `Authentication` containing the user (the *principal*) and their **authorities** (permissions), with the password erased. On failure, it throws an `AuthenticationException` (e.g. `BadCredentialsException`).
        6. The filter stores the authenticated object in the **`SecurityContextHolder`**, so authorization checks and your code can ask "who is the current user?" for the rest of the request.

---

## Card 2 · The mysterious 403 on POST 📮

A brand-new Spring Boot app with Spring Security. GET requests from curl work with valid Basic credentials, but **every POST returns 403**.

**Predict:** why?

??? success "👀 Reveal the answer"
    **CSRF protection.** It's on by default and requires a CSRF token on state-changing requests (POST/PUT/DELETE). curl and Postman don't send one, so `CsrfFilter` rejects them with 403 even though the login was fine.

    Keep CSRF for cookie/session apps. For a **stateless API** using `Authorization: Bearer` tokens, it's safe to disable, because browsers never attach that header automatically.

    > 🎤 **Say it:** "A 403 on every POST in a fresh app is almost always CSRF; disable it only for stateless token APIs."

    ??? info "📖 Read more: CSRF and CORS"
        - **CSRF (cross-site request forgery)**: browsers automatically attach your cookies to every request sent to a site, **even when the request was triggered by a different, malicious site**. If you're logged in to `bank.com` via a session cookie, a hidden form on `evil.com` can submit `POST bank.com/transfer`, and your browser helpfully adds the session cookie, so the bank sees an authenticated request. The defence is a **CSRF token**: a random value the server puts in its own pages and requires on every state-changing request. `evil.com` can't read it (the same-origin policy prevents that), so it can't forge it.
            - **Keep CSRF protection enabled for cookie- or session-based browser apps.**
            - It's **safe to disable for stateless APIs** that authenticate with an **`Authorization: Bearer <token>`** header, because the browser **never attaches that header automatically**: the attacker's page would have to know the token, and if it knew the token, CSRF would be the least of your problems. If you store a token in a *cookie*, CSRF applies again.
        - **CORS (cross-origin resource sharing)**: by default, a browser blocks JavaScript on `app.example.com` from reading responses from `api.example.com`, a different *origin* (scheme + host + port). CORS is how the API **opts in**: it sends headers such as `Access-Control-Allow-Origin: https://app.example.com`. For non-simple requests (custom headers like `Authorization`, JSON bodies, PUT and DELETE) the browser first sends a **preflight** `OPTIONS` request to ask permission. CORS is a **browser** rule: it doesn't protect your API from curl or other servers, and it is not an authentication mechanism.
            - Configure it **in Spring Security** (`http.cors(...)` plus a `CorsConfigurationSource` bean). The preflight `OPTIONS` request carries **no credentials**, so if CORS is only configured in Spring MVC (`@CrossOrigin`, `WebMvcConfigurer`), the security filters run first, see an unauthenticated request, and reject it with 401 before MVC can answer it, so the browser reports a CORS error.

---

## Card 3 · ROLE_ or not ROLE_? 🏷️

A user has the authority `ADMIN`. The endpoint is protected with `hasRole("ADMIN")`.

**Predict:** allowed or 403?

??? success "👀 Reveal the answer"
    **403.**

    `hasRole("ADMIN")` adds the prefix and checks for the authority **`ROLE_ADMIN`**. The user has plain `ADMIN`. Either store `ROLE_ADMIN` or use `hasAuthority("ADMIN")`. Writing `hasRole("ROLE_ADMIN")` is rejected, because the prefix would be doubled.

    > 🎤 **Say it:** "hasRole adds ROLE_, hasAuthority checks the exact string."

    ??? info "📖 Read more: roles vs authorities"
        - An **authority** (`GrantedAuthority`) is any permission string, such as `orders:write` or `SCOPE_read`. A **role** is just an authority whose name starts with the prefix **`ROLE_`**, e.g. `ROLE_ADMIN`. Spring Security has no separate "role" type; the prefix is purely a naming convention.
        - **`hasRole("ADMIN")` checks for the authority `ROLE_ADMIN`**: it adds the prefix for you. **`hasAuthority("ADMIN")`** checks for exactly `ADMIN`, with nothing added. Mixing them up is a classic 403 bug: users stored with authority `ADMIN` fail a `hasRole("ADMIN")` check (which wants `ROLE_ADMIN`), and `hasRole("ROLE_ADMIN")` is rejected because the prefix would be doubled. Also note that JWT scopes are mapped to authorities with a `SCOPE_` prefix by default (`hasAuthority("SCOPE_orders.read")`).

---

## Card 4 · The rule that never fires 📜

```java
.authorizeHttpRequests(auth -> auth
    .requestMatchers("/api/**").authenticated()
    .requestMatchers("/api/public/**").permitAll()
    .anyRequest().denyAll())
```

**Predict:** can an anonymous user call `/api/public/info`?

??? success "👀 Reveal the answer"
    **No. They get 401.**

    Rules are checked **top to bottom and the first match wins**. `/api/public/info` already matches `/api/**` (authenticated), so the `permitAll` rule is never reached. Put specific rules **before** general ones, and `anyRequest()` last.

    > 🎤 **Say it:** "Request matchers are first-match-wins, so specific rules go first and anyRequest goes last."

    ??? info "📖 Read more: a typical stateless API configuration"
        ```java
        @Configuration
        @EnableMethodSecurity                       // enables @PreAuthorize / @PostAuthorize on bean methods
        class SecurityConfig {

            @Bean
            SecurityFilterChain api(HttpSecurity http) throws Exception {
                return http
                    .csrf(csrf -> csrf.disable())                         // stateless token API: no session cookies, so CSRF can't happen
                    .cors(Customizer.withDefaults())                      // use the CorsConfigurationSource bean for cross-origin rules
                    .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS)) // never create an HTTP session
                    .authorizeHttpRequests(auth -> auth                   // URL rules, checked top to bottom, first match wins
                        .requestMatchers("/actuator/health", "/auth/**").permitAll()      // public endpoints
                        .requestMatchers(HttpMethod.DELETE, "/api/**").hasRole("ADMIN")   // deletes need ROLE_ADMIN
                        .requestMatchers("/api/**").authenticated()                       // any other API call needs a logged-in user
                        .anyRequest().denyAll())                                          // everything not listed is refused (safe default)
                    .oauth2ResourceServer(o -> o.jwt(Customizer.withDefaults()))   // authenticate requests via JWT bearer tokens
                    .build();
            }

            @Bean
            PasswordEncoder passwordEncoder() {
                return PasswordEncoderFactories.createDelegatingPasswordEncoder(); // BCrypt by default; stores "{bcrypt}..."
            }
        }
        ```

        - **Order matters:** request matchers are checked **top to bottom and the first match wins**, so later rules are never consulted for a URL that already matched. Put specific rules (`/api/public/**`) before general ones (`/api/**`), and `anyRequest()` last (Spring Security throws at startup if anything comes after `anyRequest()`). Ending with `denyAll()` means a forgotten endpoint is closed by default rather than open.
        - **Multiple `SecurityFilterChain` beans can coexist**, e.g. a stateless JWT chain for `/api/**` and a session-based form-login chain for an admin UI. Give each a `securityMatcher("/api/**")` and order them with `@Order`; each request is handled by the **first** chain whose matcher fits, and only that chain.
        - **Spring Security 6 removed `antMatchers`/`mvcMatchers`**: use `requestMatchers(...)`, which picks the right matching strategy automatically.

---

## Card 5 · The stolen token ⏰

A JWT access token is valid for 24 hours. It leaks at hour 1.

**Predict:** can you make the server reject it right away?

??? success "👀 Reveal the answer"
    **Not easily.** That's the price of statelessness.

    The server validates a JWT by checking its signature and expiry, with no session lookup, so a stolen token stays valid until it expires. Mitigations: **short-lived access tokens** (5–15 min) plus revocable **refresh tokens**, and a deny-list for emergencies. Always validate `iss`, `aud` and `exp`, and never accept `alg: none`.

    > 🎤 **Say it:** "JWTs scale because they're stateless, which also makes them hard to revoke; keep them short-lived with refresh tokens."

    ??? info "📖 Read more: JWT, briefly"
        A **JWT (JSON Web Token)** is a signed token with three Base64-encoded parts, `header.payload.signature`. The payload holds **claims**: who the user is (`sub`), who issued the token (`iss`), who it is for (`aud`), when it expires (`exp`), plus roles or scopes. Anyone can *read* the payload (it is only encoded, not encrypted), but nobody can *change* it without invalidating the signature.

        - **Stateless**: to authenticate a request, the server just verifies the signature and checks the expiry. **No session lookup** and no shared session store are needed, so any instance can handle any request, and the service **scales horizontally** easily.
        - **Hard to revoke**: since the server stores nothing, a stolen or no-longer-valid token stays valid until it expires. Mitigations: **short-lived access tokens** (5–15 minutes) plus longer-lived **refresh tokens** (which *are* checked against the server and can be revoked) to get new ones, and a **deny-list** of token ids for emergencies (which reintroduces some state).
        - **Validate everything**: the signature, `iss` (a trusted issuer), `aud` (meant for *this* API, not some other service), and `exp`. **Never accept `alg: none`** (an unsigned token: a classic attack is to change the header to "none" and strip the signature). When tokens come from an identity provider (Keycloak, Auth0, Okta, Entra ID), prefer **asymmetric** signatures (RS256/ES256): the provider signs with its private key, and your API verifies with the public key published at a **JWKS** endpoint. That way your API holds no secret that could be used to mint tokens. Spring's resource server does all this when you set `spring.security.oauth2.resourceserver.jwt.issuer-uri`.
        - **Storage in browsers**: `localStorage` is readable by any JavaScript on the page, so one **XSS** (injected script) vulnerability can steal the token. An **`HttpOnly`** (invisible to JavaScript), **`Secure`** (HTTPS only), **`SameSite`** (not sent on most cross-site requests) cookie avoids that, but because cookies are sent automatically, it **brings CSRF back into scope**. Many teams use a backend-for-frontend that keeps tokens server-side and gives the browser only a session cookie.

---

## Card 6 · Users can only see their own orders 🔒

URL rules can't express "a user may only read **their own** orders".

**Predict:** what Spring Security feature does, and what's its blind spot?

??? success "👀 Reveal the answer"
    **Method security:** `@PreAuthorize("#userId == authentication.name or hasRole('ADMIN')")` on the service method, enabled with `@EnableMethodSecurity`.

    **Blind spot:** it's **proxy-based**, like `@Transactional`. Self-invocation (`this.getOrders(...)`), `private` methods and objects created with `new` skip the check silently, and a skipped security check is a vulnerability.

    > 🎤 **Say it:** "@PreAuthorize handles data-dependent rules; it's proxy-based, so self-calls bypass it."

    ??? info "📖 Read more: method security"
        ```java
        @PreAuthorize("hasRole('ADMIN') or #userId == authentication.name")  // checked BEFORE the method runs; #userId refers to the parameter
        public UserDto getUser(String userId) { ... }                         // admins can read anyone; users only themselves

        @PostAuthorize("returnObject.ownerId == authentication.name")        // checked AFTER: the method runs, then the result is inspected
        public Document load(long id) { ... }                                 // throws AccessDeniedException (403) if it's not the caller's document
        ```

        URL rules can't express "users may only read their *own* records", because that depends on the data. **Method security** expresses such rules in SpEL (Spring Expression Language) directly on service methods: `authentication` is the current user, `#paramName` refers to method arguments, and `returnObject` is the result (in `@PostAuthorize`). Note that `@PostAuthorize` still executes the method, so it must not have side effects.

        Enable it with **`@EnableMethodSecurity`**. It is **proxy-based**, exactly like `@Transactional`, so **self-invocation bypasses it**, and so do `private` methods and objects not managed by Spring (see [Proxies & AOP](03-proxies-aop.md)). A security check that silently doesn't run is a vulnerability, so put these annotations on methods called from other beans, typically service entry points.

---

## Card 7 · Who am I in @Async? 👤

Inside an `@Async` method, `SecurityContextHolder.getContext().getAuthentication()` returns `null`, although the request was authenticated.

**Predict:** why?

??? success "👀 Reveal the answer"
    **The security context is thread-local.** It lives on the request thread, and `@Async` runs on another thread that has an empty context. Wrap the executor in `DelegatingSecurityContextAsyncTaskExecutor` (or use context propagation) to copy it across.

    > 🎤 **Say it:** "SecurityContext is a ThreadLocal; propagate it explicitly to async threads."

    ??? info "📖 Read more: SecurityContext and threads"
        - The `SecurityContext` is stored in a **`ThreadLocal`** by default, so every piece of code running on the request's thread can find the current user without passing it around. Code on **another thread** (`@Async` methods, executors, `CompletableFuture.supplyAsync`, parallel streams) sees **no authentication** (`getAuthentication()` returns `null`) unless you **propagate** it explicitly: wrap the executor in `DelegatingSecurityContextExecutor` / `DelegatingSecurityContextAsyncTaskExecutor`, or use the Micrometer context-propagation support.
        - **Getting the current user**: `SecurityContextHolder.getContext().getAuthentication()` anywhere on the request thread, or, more cleanly in controllers, a parameter annotated **`@AuthenticationPrincipal`** (e.g. `@AuthenticationPrincipal Jwt jwt` or your own `UserDetails` type), which is also easy to supply in tests.

---

## Card 8 · Storing passwords 🔑

**Predict:** which is the right choice: SHA-256, AES encryption, MD5, or BCrypt via `DelegatingPasswordEncoder`?

??? success "👀 Reveal the answer"
    **BCrypt via `DelegatingPasswordEncoder`.**

    BCrypt is **slow on purpose** (so stolen hashes are expensive to crack), **salted** (identical passwords get different hashes) and has a tunable cost. The delegating encoder stores `{bcrypt}` with each hash, so you can upgrade the algorithm later. SHA-256 and MD5 are far too fast; AES is reversible, so one leaked key exposes everything.

    > 🎤 **Say it:** "Hash passwords with a slow, salted, adaptive algorithm like BCrypt, via DelegatingPasswordEncoder."

    ??? info "📖 Read more: passwords"
        - Use **BCrypt** (or **Argon2**, **SCrypt**, **PBKDF2**). These are password hashing functions designed to be:
            - **slow**: deliberately expensive (BCrypt's *work factor*), so an attacker who steals the database can only try thousands of guesses per second instead of billions;
            - **salted**: a random value is generated per password and stored with the hash, so two users with the same password get different hashes, and precomputed lookup ("rainbow") tables are useless;
            - **adaptive**: the cost can be raised over time as hardware gets faster.
        - **Never use MD5/SHA-1/SHA-256 alone**: they are designed to be *fast*, so GPUs can try billions per second. **Never use reversible encryption** (like AES): if the key leaks, every password leaks, and there is no reason the server ever needs the original password back.
        - **`DelegatingPasswordEncoder`** prefixes each stored hash with its algorithm id, e.g. `{bcrypt}$2a$10$...`. When checking a password, it reads the prefix and uses the matching encoder. That lets you **upgrade algorithms later**: new passwords are hashed with the new default, old ones still verify, and they can be re-hashed when users next log in.

---

## 🏁 Score yourself

- **7–8:** this page is done; move on.
- **5–6:** reread only the cards you missed, tomorrow.
- **0–4:** redo the page in 2 days. Spaced repetition beats rereading.

## Related

- [Proxies & AOP](03-proxies-aop.md): method security is proxy-based.
- [Web & testing](07-web-testing.md): testing secured endpoints with `@WithMockUser`.
