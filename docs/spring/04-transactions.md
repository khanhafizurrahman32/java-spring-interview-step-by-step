# Transactions: 10 puzzles

<div class="ab-page" data-topic="transactions" data-kind="cards"></div>

!!! tip "How to use this page"
    Each card takes about **2 minutes**. Read the puzzle, **commit to an answer out loud**, then click **Reveal the answer**. Open **Read more** only if you want the full story. In format **C**, one card also has a step-through animation: use **Next** and **Back** at your own pace.

---

## Card 1 · The exception that committed 📁

```java
@Transactional
public void importOrders(Path file) throws IOException {
    orderRepo.save(new Order("A-1"));
    throw new IOException("disk read failed");
}
```

**Predict:** after the exception, is order `A-1` in the database?

??? success "👀 Reveal the answer"
    **Yes, it's committed.**

    **Why:** by default Spring rolls back **only on unchecked exceptions** (`RuntimeException` and `Error`). `IOException` is *checked*, which Spring treats as an expected business outcome, so the proxy **commits** and then rethrows. Fix: `@Transactional(rollbackFor = Exception.class)`.

    **Follow-up:** what if the method catches its own `RuntimeException` and returns normally? **Also commits.** The proxy only sees what leaves the method.

    > 🎤 **Say it:** "Default rollback is for unchecked exceptions and errors only. Checked exceptions commit unless you set rollbackFor."

    ??? info "📖 Read more: all the rollback rules"
        | Thrown from the method | Default outcome |
        |---|---|
        | `RuntimeException` (unchecked) | **Rollback.** Unchecked exceptions usually mean a bug or an unexpected failure, so the data may be inconsistent. |
        | `Error` | **Rollback.** `OutOfMemoryError` and the like mean the JVM is in trouble. |
        | Checked `Exception` (e.g. `IOException`, `SQLException` thrown directly) | **Commit.** Spring follows the old EJB convention that checked exceptions are expected *business* outcomes the caller should handle, not failures of the unit of work. This surprises almost everyone. |
        | Exception caught inside the method and not rethrown | **Commit.** The proxy only sees what leaves the method, and if you swallow the exception, as far as it knows everything succeeded. |

        ```java
        @Transactional(rollbackFor = Exception.class)          // roll back on checked exceptions too (a common team-wide convention)
        public void importFile(Path p) throws IOException { ... }

        @Transactional(noRollbackFor = DuplicateEmailException.class) // this runtime exception is an expected outcome: keep the other changes
        public void register(User u) { ... }
        ```

        Note that Spring's own data-access exceptions (`DataAccessException` and its subclasses) are unchecked, so failures from repositories and `JdbcTemplate` roll back by default.

---

## Card 2 · "I caught it, so we're fine" 🎣

```java
@Transactional                                // REQUIRED
public void outer() {
    try { inner.save(); }                     // ANOTHER bean, @Transactional (REQUIRED), throws RuntimeException
    catch (RuntimeException e) { log.warn("ignored"); }
}
```

**Predict:** `outer()` returns normally. Does it commit?

<div class="anim" data-anim="rollback-only"></div>

??? success "👀 Reveal the answer"
    **No. Everything rolls back and the caller gets `UnexpectedRollbackException`.**

    **Why:** `inner.save()` **joined** `outer`'s transaction, so there's only one. When it threw, `inner`'s proxy couldn't roll back a transaction it didn't start, so it **marked it rollback-only**: "poisoned, must not commit." Catching the exception doesn't remove the mark. When `outer`'s proxy tries to commit, the manager rolls back and throws, so you can't mistake the rollback for a success.

    > 🎤 **Say it:** "An inner REQUIRED method that fails marks the shared transaction rollback-only; swallowing the exception leads to UnexpectedRollbackException at commit."

    ??? info "📖 Read more: step by step, and the fixes"
        ```java
        @Transactional
        public void outer() {
            try {
                inner.save();          // inner is ANOTHER bean, @Transactional REQUIRED: joins outer's transaction; throws RuntimeException
            } catch (RuntimeException e) {
                log.warn("ignored");   // we "handle" it...
            }
        }   // ...but commit fails: UnexpectedRollbackException
        ```

        What happens, step by step:

        1. `inner.save()` goes through `inner`'s transactional proxy and **joins** the existing transaction (REQUIRED). There is only one physical transaction.
        2. `save()` throws a `RuntimeException`. `inner`'s proxy follows the rollback rules, but it didn't start the transaction, so it can't roll it back by itself. Instead it **marks the shared transaction rollback-only**: "this transaction is poisoned; it must not commit".
        3. `outer()` catches the exception and returns normally, so its proxy tries to **commit**.
        4. The transaction manager sees the rollback-only flag, rolls back **everything** (including `outer`'s own successful changes), and throws `UnexpectedRollbackException` to tell the caller "you asked for a commit, but I rolled back", since silently rolling back would hide data loss.

        Catching the exception in `outer()` does not undo the rollback-only mark. Fixes:

        - If the inner work really should be **independent** (its failure shouldn't affect the outer work), make the inner method `REQUIRES_NEW`, so its failure rolls back only its own transaction.
        - If it shouldn't be independent, **don't swallow the exception**: let it propagate, so the whole operation fails cleanly.
        - If the inner method only *might* fail and that's normal, check the condition before calling it, instead of using exceptions for control flow.

        (If `save()` were a method of the *same* class, called via `this`, there would be no inner proxy, no rollback-only mark, and `outer` would commit; that's the self-invocation case from [Proxies & AOP](03-proxies-aop.md).)

---

## Card 3 · The audit log that must survive 📝

A payment fails and its transaction rolls back. But you must keep an audit row saying "payment attempted".

**Predict:** which propagation should the audit method use: `REQUIRED`, `SUPPORTS`, `REQUIRES_NEW` or `MANDATORY`?

??? success "👀 Reveal the answer"
    **`REQUIRES_NEW`.**

    **Why:** it **suspends** the payment transaction and runs the audit insert in a completely separate transaction, which commits on its own. `REQUIRED`, `SUPPORTS` and `MANDATORY` would all *join* the payment transaction and be rolled back with it. The audit method must live in another bean so the call goes through its proxy.

    **Catch:** the suspended transaction still holds its database connection, and the new one needs a **second** connection. Ten requests on a 10-connection pool can each hold one and wait forever for another: a pool deadlock.

    > 🎤 **Say it:** "REQUIRES_NEW commits independently, which is right for audit logs, but it needs a second connection, so watch the pool size."

    ??? info "📖 Read more: all seven propagation modes"
        **Propagation** answers the question: "when a transactional method is called, and a transaction may *already* be running on this thread, what should happen?"

        | Propagation | Existing transaction | No transaction |
        |---|---|---|
        | **REQUIRED** (default) | **Join it**: the method's work becomes part of the caller's transaction and commits or rolls back with it. | Start a new one. |
        | **REQUIRES_NEW** | **Suspend** it (park it, still open, on the side) and start a completely independent one, which commits or rolls back on its own. Then resume the outer one. | Start a new one. |
        | **NESTED** | Create a **savepoint** inside the existing transaction. If the inner method fails, only its work is undone (back to the savepoint) and the outer transaction can carry on; if the outer one rolls back later, the inner work is undone too. | Start a new one. |
        | SUPPORTS | Join it. | Run without a transaction. ("I don't care either way.") |
        | NOT_SUPPORTED | Suspend it and run without a transaction. | Run without a transaction. |
        | MANDATORY | Join it. | **Throw** `IllegalTransactionStateException`: this method must only be called from inside a transaction. |
        | NEVER | **Throw**: this method must never run inside a transaction. | Run without a transaction. |

        **REQUIRES_NEW commits independently of the outer transaction.** That's what you want for audit logs or failure records that must be kept even when the business operation fails and rolls back. But while the outer transaction is suspended, it still **holds its database connection**, and the inner transaction needs a **second connection**. With a small pool and many concurrent requests this can **deadlock the pool**: say the pool has 10 connections and 10 requests each hold one in their outer transaction, all now waiting for a second connection that will never be freed. Size the pool for it, or avoid REQUIRES_NEW on hot paths.

        **NESTED** relies on JDBC **savepoints** (markers inside a transaction you can roll back to). It works with `DataSourceTransactionManager` (plain JDBC, `JdbcTemplate`), but `JpaTransactionManager` supports it only for JDBC access, not for JPA operations, because Hibernate's in-memory persistence context can't be rolled back to a savepoint.

---

## Card 4 · The async write 🧵

```java
@Transactional
public void placeOrder(Order o) {
    orders.save(o);
    stats.recordAsync(o);    // another bean, @Async, writes to the DB
    throw new IllegalStateException("out of stock");
}
```

**Predict:** the transaction rolls back. Is the stats row also rolled back?

??? success "👀 Reveal the answer"
    **No. The async write is not part of the transaction.**

    **Why:** a Spring transaction (and its connection) is bound to the **current thread** through a `ThreadLocal`. `@Async` runs `recordAsync` on a different thread, which has no transaction bound to it, so its write commits independently. It may even run before the order is committed and not see it.

    > 🎤 **Say it:** "Transactions are thread-bound; @Async, CompletableFuture and parallel streams run outside the caller's transaction."

    ??? info "📖 Read more: what the transactional proxy actually does"
        1. The caller invokes `transfer()` on the **proxy**, not directly on your service.
        2. The proxy asks the **`PlatformTransactionManager`** (the component that knows how to start and end transactions for your technology, e.g. `JpaTransactionManager` or `DataSourceTransactionManager`) for a transaction matching the annotation's settings (propagation, isolation, timeout, read-only).
        3. The transaction manager takes a connection from the pool, turns off auto-commit, and **binds the connection to the current thread**. Every repository or `JdbcTemplate` call made on this thread during the method automatically uses that same connection, which is how separate repository calls end up in one transaction without passing anything around.
        4. Your method runs.
        5. If it **returns normally** or throws a **checked** exception, the proxy commits. If it throws a `RuntimeException` or `Error`, the proxy rolls back. Then the exception (if any) continues to the caller.

        Because the transaction (and its connection) is stored in a **`ThreadLocal`**, i.e. attached to one thread, code running on **another thread** (`@Async` methods, `CompletableFuture.supplyAsync`, parallel streams, your own executors) does **not** see it. That code gets no transaction, or its own separate one, and its writes commit or fail independently of the caller.

---

## Card 5 · The vanishing deposit 💸

Two transactions run at the same time on PostgreSQL (READ COMMITTED). Each reads a balance of **100**, adds **10** in Java, and saves.

**Predict:** final balance?

??? success "👀 Reveal the answer"
    **110, not 120.** One deposit is lost.

    **Why:** this is a **lost update**. Both read 100 before either wrote; the second write overwrites the first. READ COMMITTED (the default on PostgreSQL, Oracle and SQL Server) doesn't prevent it.

    **Fixes:** optimistic locking with a `@Version` column (the second commit fails and retries), a pessimistic `SELECT … FOR UPDATE`, or an atomic SQL update: `UPDATE account SET balance = balance + 10`.

    > 🎤 **Say it:** "Raising isolation is rarely the fix for lost updates; use optimistic locking, row locks, or an atomic update."

    ??? info "📖 Read more: isolation levels and anomalies"
        **Isolation** controls how much concurrent transactions can see of each other's uncommitted or freshly committed changes. The anomalies:

        - **Dirty read**: you read data another transaction has written but **not yet committed**, and it may still roll back, so you saw data that never existed.
        - **Non-repeatable read**: you read the same row twice in one transaction and get **different values**, because another transaction updated and committed it in between.
        - **Phantom read**: you run the same *query* twice (e.g. `WHERE status = 'NEW'`) and get **a different set of rows**, because another transaction inserted or deleted matching rows in between.

        | Level | Dirty read | Non-repeatable read | Phantom read |
        |---|---|---|---|
        | READ_UNCOMMITTED | possible | possible | possible |
        | **READ_COMMITTED** | prevented | possible | possible |
        | REPEATABLE_READ | prevented | prevented | possible (by the SQL standard) |
        | SERIALIZABLE | prevented | prevented | prevented |

        - **`Isolation.DEFAULT`** (what you get without setting it) means "use the **database's** default": **PostgreSQL, Oracle and SQL Server use READ COMMITTED**; MySQL InnoDB uses REPEATABLE READ. Real databases often do better than the standard's minimum: PostgreSQL's REPEATABLE READ is snapshot isolation and also prevents phantoms. Check your database's documentation, not just the table.
        - **Higher isolation means fewer anomalies but more cost**: more locking (waiting) or, in snapshot-based databases, more **serialization failures**, transactions aborted with an error that you must **retry**. Use the lowest level that keeps your data correct.
        - **Lost updates** are the anomaly that bites most applications: two transactions both read a balance of 100, both add 10, and both write 110, so one update is lost. READ COMMITTED does not prevent this. It is usually solved not by raising isolation but with **optimistic locking** (a `@Version` column; the second writer gets an exception and retries) or **pessimistic locking** (`SELECT ... FOR UPDATE` locks the row so the second reader waits). See [JPA pitfalls](05-jpa-pitfalls.md). An atomic SQL update (`UPDATE account SET balance = balance + 10`) also avoids it.

---

## Card 6 · Read-only, but… 🔒

```java
@Transactional(readOnly = true)
public void cleanup() {
    em.createNativeQuery("DELETE FROM temp_data").executeUpdate();
}
```

**Predict:** is the delete guaranteed to be blocked?

??? success "👀 Reveal the answer"
    **No. It may well run.**

    **Why:** `readOnly = true` is a **performance hint**, not a permission system. With Hibernate it turns off dirty checking and flushing (saving memory and CPU), and some setups route it to a read replica. Whether a native write is refused depends on the JDBC driver and database. Never rely on it for security.

    > 🎤 **Say it:** "readOnly is an optimisation: no dirty checking, no flush, maybe a replica. It doesn't guarantee writes are blocked."

    ??? info "📖 Read more: readOnly, timeout and where to put @Transactional"
        - **`@Transactional(readOnly = true)`**: with Hibernate, Spring sets the session's **flush mode to manual** and marks it read-only. Hibernate then doesn't keep a snapshot copy of each loaded entity for **dirty checking** (comparing entities to their original state at commit to find changes), and doesn't flush at the end, which saves memory and CPU on large reads. Some setups also use it to **route the query to a read replica** (via a routing `DataSource`). It is a **performance hint, not a security guarantee**: a native `UPDATE` query in a read-only transaction may still execute, depending on the driver and database.
        - **`timeout = 5`** (in seconds): if the transaction runs longer, it is marked for rollback and the next statement fails, which protects the database from runaway transactions that hold locks.
        - **Put `@Transactional` on *service* methods** that represent one business unit of work ("place order" = save order + reserve stock + record payment), not on controllers (too broad: the transaction would span JSON serialization and the whole web layer) or repositories (too narrow: each call would commit separately, so a failure halfway leaves partial data). An annotation on the **class** applies to all its public methods; an annotation on a **method** overrides the class-level settings for that method.
        - **Private methods are never transactional**, because no proxy can intercept them. With class-based (CGLIB) proxies, Spring 6 also handles protected and package-private methods, but keep transactional entry points public to stay clear.
        - **Spring Data JPA repositories are already transactional**: the default implementation (`SimpleJpaRepository`) is annotated `readOnly = true` for read methods, and its write methods (`save`, `delete`) are annotated with a normal read-write transaction. If a service method already has a transaction, repository calls simply join it (REQUIRED).

---

## Card 7 · The email for an order that doesn't exist 📧

```java
@Transactional
public void placeOrder(Order o) {
    orders.save(o);
    mailer.sendConfirmation(o);   // sends immediately
}                                  // commit fails here: unique constraint violation
```

**Predict:** does the customer get an email?

??? success "👀 Reveal the answer"
    **Yes, for an order that was rolled back.**

    **Why:** the email went out before the commit, and you can't unsend it. Calling remote services inside a transaction also holds a database connection while you wait on the network.

    **Fix:** publish an event and handle it with `@TransactionalEventListener`, whose default phase is `AFTER_COMMIT`, so it only runs if the commit succeeded. For messages that must never be lost, use the **outbox pattern**.

    > 🎤 **Say it:** "Side effects belong after commit: @TransactionalEventListener for best effort, a transactional outbox when it must be reliable."

    ??? info "📖 Read more: keeping transactions short"
        Don't call **remote services**, send **emails**, or publish **messages** to a broker inside a transaction:

        - **It exhausts the pool.** The transaction holds a database connection for its whole duration. If it waits 2 seconds on an HTTP call, that connection is idle but unavailable for 2 seconds, and under load all connections end up waiting on remote calls while other requests queue (see the HikariCP pattern in [JIT & troubleshooting](../jvm/03-performance-troubleshooting.md)). Long transactions also hold row locks longer.
        - **Side effects can't be rolled back.** If you send the confirmation email and the transaction then rolls back (a constraint violation at commit, say), the customer has an email for an order that doesn't exist. You can't unsend it. The reverse problem exists too: commit succeeds but the message publish failed.

        Instead, use **`@TransactionalEventListener`** (default phase `AFTER_COMMIT`) to act only **after** a successful commit, or the **transactional outbox** pattern for messaging that must be reliable: in the same transaction, insert the message into an `outbox` table, so the business data and the message commit or roll back together, and a separate process reads the table and publishes to the broker.

        ```java
        @Transactional
        public void placeOrder(Order o) {
            orders.save(o);
            events.publishEvent(new OrderPlaced(o.id()));     // held back by Spring; delivered only if the commit succeeds
        }

        @TransactionalEventListener                           // phase = AFTER_COMMIT by default
        void onPlaced(OrderPlaced e) { mailer.sendConfirmation(e.orderId()); } // runs after commit; skipped entirely on rollback
        ```

        Two details worth knowing. If the event is published with **no transaction active**, the listener is **not called at all** unless you set `fallbackExecution = true`. And an `AFTER_COMMIT` listener that itself needs to write to the database must use a **new** transaction (`@Transactional(propagation = REQUIRES_NEW)` on the listener), because the original one has already committed.

        Also note this is not fully reliable: if the app crashes right after commit, the email is never sent. When that matters, use the outbox.

---

## Card 8 · One bad record ruins the batch 📦

You import 1,000 records in a loop. Record 517 is invalid. You want the other 999 saved. The loop calls `this.importOne(r)`, annotated `@Transactional(propagation = REQUIRES_NEW)`.

**Predict:** does each record get its own transaction?

??? success "👀 Reveal the answer"
    **No.** `this.importOne(r)` skips the proxy, so `REQUIRES_NEW` is ignored.

    **Why:** the annotation only works for calls that go through the Spring proxy, and `this` is the plain object (see [Proxies & AOP](03-proxies-aop.md)).

    **Fix:** move `importOne` to another bean, or wrap each record with a `TransactionTemplate` configured with `PROPAGATION_REQUIRES_NEW`. That's explicit, visible in the code, and has no proxy to bypass.

    > 🎤 **Say it:** "Self-invocation bypasses @Transactional; TransactionTemplate makes the boundary explicit."

    ??? info "📖 Read more: programmatic transactions"
        ```java
        transactionTemplate.executeWithoutResult(status -> {   // begins a transaction, runs the lambda, then commits
            repo.save(entity);
            if (invalid) status.setRollbackOnly();             // ask for rollback without throwing an exception
        });                                                     // an exception thrown from the lambda also rolls back
        ```

        `TransactionTemplate` gives you the same transaction management as `@Transactional`, but with explicit, visible boundaries in code. Useful for:

        - **Self-invocation** cases, where an annotation on a method of the same class wouldn't be applied.
        - **Loops where each item needs its own transaction**, so one bad record doesn't roll back the whole batch (configure the template with `PROPAGATION_REQUIRES_NEW`, or call it outside any transaction).
        - **Fine-grained control**: a transaction around only part of a method, keeping slow work (like a remote call) outside it.

---

## Card 9 · Green in tests, red in production 🧪

A `@Transactional` test saves two users with the same email. The `email` column is `UNIQUE`. The test expects an exception… and fails because **none is thrown**.

**Predict:** why?

??? success "👀 Reveal the answer"
    **The `INSERT`s were never sent to the database.**

    **Why:** in tests, `@Transactional` **rolls back** after each test. Hibernate delays SQL until it **flushes** (usually at commit), and a rollback without a flush means the database never saw the duplicate, so the constraint never fired. Call `entityManager.flush()` in the test to force the SQL out.

    > 🎤 **Say it:** "Test transactions roll back by default, which can hide errors that only appear at flush or commit; flush explicitly."

    ??? info "📖 Read more: transactions in tests"
        `@Transactional` on a **test** method (or test class) behaves differently from production: Spring's test framework **rolls the transaction back after each test by default**, so tests don't leave data behind and don't affect each other. Use `@Commit` (or `@Rollback(false)`) to keep the changes.

        Beware: this can **hide bugs that only appear on flush or commit**. Hibernate delays SQL until it *flushes* (usually at commit). If the test rolls back without ever flushing, the `INSERT` is never sent to the database, so constraint violations (unique keys, not-null columns, foreign keys) never fire and the test passes while production fails. Call `entityManager.flush()` in such tests to force the SQL out and surface the errors. Also, code under test that runs on other threads (or uses REQUIRES_NEW) is *not* rolled back.

---

## Card 10 · Who's in charge of the transaction? 🎛️

Spot the default: `@Transactional` with no attributes uses which **propagation** and which **isolation**?

??? success "👀 Reveal the answer"
    **Propagation `REQUIRED`, isolation `DEFAULT`.**

    - **REQUIRED:** join the current transaction if there is one, otherwise start one.
    - **DEFAULT:** Spring doesn't set an isolation level, so the **database's** default applies: READ COMMITTED on PostgreSQL, Oracle and SQL Server; REPEATABLE READ on MySQL InnoDB.

    > 🎤 **Say it:** "Defaults are REQUIRED and the database's own isolation, plus rollback only on unchecked exceptions."

    ??? info "📖 Read more: the traps checklist"
        - "Any exception rolls back." By default only **unchecked exceptions and errors** do; a checked exception leaving the method **commits**. Use `rollbackFor` to change it.
        - "Catching the inner exception saves the outer transaction." Not if the inner call went through a proxy and **joined** the transaction: it's already marked rollback-only, and the commit ends in `UnexpectedRollbackException`.
        - "`REQUIRES_NEW` is free." It suspends the outer transaction, which still holds its connection, and takes a **second connection** from the pool, which can deadlock a small pool under load.
        - "`@Async` methods share the caller's transaction." Transactions are bound to a thread, and `@Async` runs on a **different thread**, so it gets no transaction or its own.
        - "`readOnly = true` prevents writes." It is an **optimisation hint** (skip dirty checking and flushing, maybe route to a replica), not an enforced permission.
        - "Default isolation is SERIALIZABLE." `Isolation.DEFAULT` means the **database's** default, usually READ COMMITTED (REPEATABLE READ on MySQL InnoDB).

---

## 🏁 Score yourself

- **9–10:** this page is done; move on.
- **6–8:** reread only the cards you missed, tomorrow.
- **0–5:** redo the page in 2 days. Spaced repetition beats rereading.

## Related

- [Proxies & AOP](03-proxies-aop.md): why `@Transactional` needs the call to go through a proxy.
- [JPA pitfalls](05-jpa-pitfalls.md): flushing, dirty checking and optimistic locking.
