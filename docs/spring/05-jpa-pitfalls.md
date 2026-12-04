# JPA & Hibernate pitfalls: 9 puzzles

<div class="ab-page" data-topic="jpa" data-kind="cards"></div>

!!! tip "How to use this page"
    Each card takes about **2 minutes**. Read the puzzle, **commit to an answer out loud**, then click **Reveal the answer**. Open **Read more** only if you want the full story. In format **C**, one card also has a step-through animation: use **Next** and **Back** at your own pace.

---

## Card 1 · How many queries? 🔢

```java
List<Order> orders = orderRepo.findAll();          // 100 orders
for (Order o : orders) {
    System.out.println(o.getCustomer().getName()); // customer is LAZY
}
```

**Predict:** how many SQL queries run?

<div class="anim" data-anim="n-plus-one"></div>

??? success "👀 Reveal the answer"
    **101:** 1 for the orders, then 1 per order to load its customer. This is the **N+1 problem**. It's fast with 10 rows in development and painful with 10,000 in production.

    **Fixes:** `join fetch o.customer` in the query, `@EntityGraph(attributePaths = "customer")`, a DTO projection, or `hibernate.default_batch_fetch_size=50` as a safety net, which turns the 100 queries into about 2.

    > 🎤 **Say it:** "N+1 is one query for the list plus one per row; fix it with fetch joins, entity graphs, projections or batch fetching, and assert query counts in tests."

    ??? info "📖 Read more: the N+1 problem"
        ```java
        List<Order> orders = orderRepo.findAll();              // 1 query: SELECT * FROM orders  → say 100 rows
        for (Order o : orders) o.getCustomer().getName();      // +N queries: each lazy customer proxy runs SELECT ... WHERE id = ?
        ```

        You run **1** query to get the list, then **N** more, one per row, to load an association: 101 round trips instead of 1 or 2. Each query is fast, so it looks fine with 10 rows in development and becomes a disaster with 10,000 rows in production, because latency grows with the data.

        Fixes:

        | Fix | Example | Notes |
        |---|---|---|
        | JOIN FETCH | `select o from Order o join fetch o.customer` | Loads orders *and* their customers in **one SQL join** and fills in the associations. Per-query and explicit: only this query pays for the join. |
        | `@EntityGraph` | `@EntityGraph(attributePaths = "customer") List<Order> findByStatus(...)` | Declares "also fetch these associations" on a repository method. Works with Spring Data **derived queries** (method-name queries), where you can't write JPQL. |
        | Batch fetching | `spring.jpa.properties.hibernate.default_batch_fetch_size=50` | When one lazy proxy is initialised, Hibernate loads up to 50 pending proxies of the same type at once with `WHERE id IN (?, ?, ...)`. N queries become about N/50. It needs no code changes, which makes it a good **global safety net**. |
        | DTO projection | `select new com.acme.OrderView(o.id, c.name) from Order o join o.customer c` | Selects only the columns needed, directly into a plain object (a class or record). **Best for read-only screens**: no entities, so no persistence-context tracking, no dirty checking, and no lazy-loading surprises later. |

        **Detect it**: enable SQL logging in development (`spring.jpa.show-sql=true` or the `org.hibernate.SQL` logger) and look for repeated identical queries, or turn on `hibernate.generate_statistics=true` in tests and **assert the query count** for important use cases, so a future change that introduces an N+1 fails the build.

---

## Card 2 · Lazy by default? 😴

**Predict:** which of these associations are loaded **eagerly** by default: `@ManyToOne`, `@OneToOne`, `@OneToMany`, `@ManyToMany`?

??? success "👀 Reveal the answer"
    **`@ManyToOne` and `@OneToOne`** (the "to-one" ones). The "to-many" ones are LAZY.

    EAGER is set on the mapping, so it applies to **every** query and can't be switched off per query. Make everything `fetch = FetchType.LAZY` and fetch explicitly per use case.

    > 🎤 **Say it:** "To-one associations default to EAGER; make them LAZY and fetch per query."

    ??? info "📖 Read more: default fetch types"
        When you load an entity, its associations can be loaded right away (**EAGER**) or only when you first access them (**LAZY**). A lazy association is a placeholder **proxy** (or, for collections, a wrapper) that runs a query the first time you touch it.

        | Relationship | Default |
        |---|---|
        | `@ManyToOne` | **EAGER** |
        | `@OneToOne` | **EAGER** |
        | `@OneToMany` | LAZY |
        | `@ManyToMany` | LAZY |

        The rule of thumb behind the defaults: an association pointing to **one** entity is EAGER, an association pointing to **many** is LAZY. The JPA spec chose this, not Hibernate, and it's widely considered the wrong default for the `*ToOne` cases.

        **Make everything LAZY** (`@ManyToOne(fetch = FetchType.LAZY)`) and fetch explicitly per query. EAGER is a property of the *mapping*, so it applies **everywhere** the entity is loaded, by every query, and **can't be switched off for an individual query**. Loading 100 orders with an EAGER `customer` (when the query doesn't join it) triggers up to 100 extra queries for customers, even on screens that never show the customer: a surprise N+1. LAZY lets each use case decide what it needs.

---

## Card 3 · The save() you didn't write 💾

```java
@Transactional
public void rename(long id, String name) {
    User u = userRepo.findById(id).orElseThrow();
    u.setName(name);
}                                                   // no save() call
```

**Predict:** is the new name stored?

??? success "👀 Reveal the answer"
    **Yes.**

    **Why:** `u` is a **managed** entity. Hibernate kept a snapshot of it when it was loaded, and at flush (before commit) it compares the two, sees `name` changed, and issues an `UPDATE`. This is **dirty checking**. Calling `save()` on a managed entity is harmless but unnecessary.

    > 🎤 **Say it:** "Managed entities are dirty-checked and flushed at commit; save is only needed for new or detached entities."

    ??? info "📖 Read more: what save() really does"
        Spring Data's `repository.save(entity)` decides between two JPA operations:

        - **New entity** (its id is `null`, or, if it has a `@Version` field of a wrapper type, the version is `null`) → **`persist`**: the object itself becomes managed and an `INSERT` is scheduled.
        - **Otherwise** → **`merge`**: JPA loads the current row (or uses the managed instance if already loaded), **copies your object's state onto a managed instance**, and **returns that managed instance**, which is a *different object* from the one you passed in. Your original stays detached. So always use the return value: `entity = repo.save(entity);`. Changes made afterwards to the old reference are not tracked. Note that if you assign ids yourself (e.g. UUIDs set in code), every `save` of a new entity looks "not new" and takes the slower `merge` path, with an extra `SELECT`; implement `Persistable<ID>` to tell Spring Data when an entity is new.
        - **Calling `save()` on an already *managed* entity is redundant**: dirty checking will write the changes anyway at flush. It does no harm, but it suggests the developer expected `save()` to be what writes the update.

---

## Card 4 · LazyInitializationException 💥

A controller returns an `Order` entity straight to Jackson, with `spring.jpa.open-in-view=false`. It crashes with `LazyInitializationException` on `order.items`.

**Predict:** best fix?

??? success "👀 Reveal the answer"
    **Fetch what you need inside the service transaction, or return a DTO.**

    The lazy `items` collection needs a database session to load, and that session closed when the `@Transactional` service method returned. Don't "fix" it with EAGER (it slows every query everywhere) or by turning open-in-view back on (it hides the problem and holds a connection for the whole request).

    > 🎤 **Say it:** "Load what the use case needs inside the transaction and map to DTOs; don't fix lazy loading with EAGER or open-in-view."

    ??? info "📖 Read more: LazyInitializationException and open-in-view"
        It happens when you access a lazy association **after** the persistence context has closed, i.e. outside the transaction. The proxy needs a database session to run its query, and the session is gone. Typical places: in a **controller** after the `@Transactional` service method has returned, or during **JSON serialization** when Jackson walks the entity's getters.

        **Fixes**: fetch everything the use case needs **inside** the service transaction (JOIN FETCH, entity graph), or, better, return **DTOs** from the service, so nothing lazy ever leaves the transaction and the API shape is decoupled from the database model. **Don't fix it with EAGER**: that makes the error go away for this screen by loading the association for *every* query everywhere.

        **Open Session in View (OSIV)**: Spring Boot sets `spring.jpa.open-in-view=true` by default (and logs a warning about it at startup). It opens the persistence context at the start of each web request and keeps it open until the response is written, so lazy loading works in controllers and during serialization. The costs: it **hides** lazy-loading problems (N+1 queries now silently happen during JSON rendering, outside any transaction), and it **holds a database connection for the whole request**, including slow serialization and network writes, which reduces the throughput of the connection pool. Most teams set it to **`false`** and fix the fetching properly.

---

## Card 5 · Paging a fetch join 📄

```java
@Query("select o from Order o join fetch o.items")
Page<Order> findAllWithItems(Pageable p);            // page 0, size 20
```

**Predict:** does Hibernate add `LIMIT 20` to the SQL?

??? success "👀 Reveal the answer"
    **No. It loads every row and paginates in memory**, logging warning HHH90003004.

    **Why:** a collection join returns one SQL row per **item**, so `LIMIT 20` on rows wouldn't mean 20 orders. Fix: page the order **ids** first, then fetch-join just those ids, or rely on batch fetching.

    > 🎤 **Say it:** "Collection fetch join plus paging means in-memory pagination; page ids first, then fetch."

    ??? info "📖 Read more: fetch-join pitfalls"
        - **Pagination + collection fetch join**: joining a `@OneToMany` collection returns **one SQL row per child**: an order with 5 items appears 5 times. A SQL `LIMIT 10` would therefore cut off after 10 *rows*, maybe 2 orders, one of them with half its items. So Hibernate refuses to apply `LIMIT` in SQL: it fetches **all** matching rows, then paginates **in memory**, logging warning HHH90003004 ("firstResult/maxResults specified with collection fetch; applying in memory"). On a large table that means loading everything into the heap. Fixes: first query just one page of **parent ids** (`select o.id from Order o ... ` with `Pageable`), then fetch-join those parents with `where o.id in (:ids)`; or skip the fetch join and rely on batch fetching.
        - **`MultipleBagFetchException`**: a *bag* is Hibernate's name for an unordered `List` collection with no index column. Fetch-joining **two bags** at once (e.g. `order.items` and `order.payments`, both `List`) is rejected, because the join produces a **cartesian product** (every item paired with every payment: 10 × 10 = 100 rows per order), and with bags Hibernate cannot tell genuine duplicates from join duplicates. Use `Set` for one of them, or, better, **fetch them in separate queries**, which also avoids the cartesian explosion even when `Set` would make it legal.

---

## Card 6 · Why are inserts so slow? 🐌

Saving 100,000 entities with `@GeneratedValue(strategy = GenerationType.IDENTITY)` and `hibernate.jdbc.batch_size=50`.

**Predict:** does Hibernate send inserts in batches of 50?

??? success "👀 Reveal the answer"
    **No. Batching is disabled for that entity.**

    With IDENTITY, the database assigns the id **during** the insert, and Hibernate needs the id immediately, so it must run each `INSERT` at once. Use a **SEQUENCE** with an allocation size, which hands out ids in blocks before inserting. And `flush()` + `clear()` every batch to keep memory flat.

    > 🎤 **Say it:** "IDENTITY ids disable JDBC insert batching; use a pooled SEQUENCE for bulk writes."

    ??? info "📖 Read more: id generation and batching"
        **JDBC batching** sends many `INSERT`s to the database in one network round trip instead of one each, which is often 10× faster for bulk writes. Whether Hibernate can batch depends on how ids are generated:

        - **`GenerationType.IDENTITY`** (an auto-increment column, `SERIAL` / `AUTO_INCREMENT`): the database assigns the id only when the row is inserted. But a managed entity *must* have an id (it's the key in the persistence context), so Hibernate has to execute each `INSERT` **immediately** at `persist()` to learn its id. It can't hold inserts back to send them together, so **JDBC batch inserts are disabled** for that entity.
        - **`GenerationType.SEQUENCE`** with an `allocationSize` (the *pooled* optimizer): Hibernate asks a database sequence for a **block** of ids, e.g. 50 at once, assigns them in memory without any database access, and can delay and batch the actual inserts. Turn batching on with `hibernate.jdbc.batch_size=50`, plus `hibernate.order_inserts=true` and `hibernate.order_updates=true`, which group statements by table so consecutive statements can share a batch. The `allocationSize` must match the sequence's `INCREMENT BY` in the database. (MySQL has no sequences, which is why it typically uses IDENTITY.)
        - **For bulk loads, flush and `clear()` the persistence context every batch.** Every entity you persist stays in the persistence context (plus its snapshot for dirty checking) until the transaction ends. Inserting a million rows in one transaction keeps a million entities in memory, and dirty checking gets slower with each one. Every `batch_size` entities, call `entityManager.flush()` (send the SQL) and `entityManager.clear()` (forget the entities).

---

## Card 7 · The link that wasn't saved 🔗

```java
@Entity class Customer { @OneToMany(mappedBy = "customer") List<Order> orders; }
@Entity class Order    { @ManyToOne Customer customer; }

customer.getOrders().add(order);     // only this
```

**Predict:** after commit, is `order.customer_id` set?

??? success "👀 Reveal the answer"
    **No.**

    **Why:** `mappedBy = "customer"` says the `orders` list is just a **mirror**. Only the **owning side**, `Order.customer`, which maps the foreign key column, is written. Set `order.setCustomer(customer)`, ideally in a helper that updates both sides.

    > 🎤 **Say it:** "Only the owning side, the one without mappedBy, writes the foreign key; keep both sides in sync with helper methods."

    ??? info "📖 Read more: relationships and cascades"
        - **The owning side** is the side that controls the **foreign key column**. In a bidirectional `Order`/`Customer` relationship, the `@ManyToOne Customer customer` field on `Order` maps the `orders.customer_id` column, so it is the owning side. The `@OneToMany(mappedBy = "customer") List<Order> orders` on `Customer` is the **inverse** side: `mappedBy` says "this is just a mirror of the `customer` field over there". **Only changes on the owning side are persisted.** If you only do `customer.getOrders().add(order)`, nothing tells Hibernate what to write into `customer_id`, so the link is **not saved**. (A unidirectional `@OneToMany` with no `mappedBy` is itself the owner, usually through a join table, but that mapping is generally less efficient.)
        - **Keep both sides in sync with helper methods**, so the in-memory object graph and the database always agree, and nobody has to remember to update both sides:

        ```java
        public void addItem(OrderItem item) { items.add(item); item.setOrder(this); }      // set the inverse side (list) AND the owning side (FK)
        public void removeItem(OrderItem item) { items.remove(item); item.setOrder(null); }
        ```

        - **`cascade = CascadeType.ALL` belongs on parent → child** (`Order` → `@OneToMany items`): an order *owns* its items, so persisting, merging or deleting the order should do the same to its items. **Never put it on `@ManyToOne`** (child → parent): `Order.customer` with `CascadeType.REMOVE` means deleting one order deletes the customer, and with it potentially the customer's other orders.
        - **`orphanRemoval = true`** deletes a child row when it is **removed from the parent's collection** (`order.removeItem(item)` issues a `DELETE` for the item), not just when the parent is deleted. Use it when children can't exist without their parent.

---

## Card 8 · The stale entity after a bulk update 🥖

```java
Product p = productRepo.findById(1L).orElseThrow();   // price 100
productRepo.raisePrices("books");                      // @Modifying JPQL: price = price * 1.1
System.out.println(productRepo.findById(1L).get().getPrice());
```

**Predict:** 100 or 110?

??? success "👀 Reveal the answer"
    **100. Stale data.**

    **Why:** a bulk JPQL `UPDATE` goes straight to the database and bypasses the persistence context. The already-loaded `Product` in memory still says 100, and `findById` returns that cached instance. Use `@Modifying(clearAutomatically = true)`.

    > 🎤 **Say it:** "Bulk updates bypass the persistence context, so loaded entities go stale; clear it afterwards."

    ??? info "📖 Read more: bulk operations"
        ```java
        @Modifying(clearAutomatically = true)   // @Modifying: this @Query changes data; clearAutomatically: clear the persistence context afterwards
        @Query("update Product p set p.price = p.price * 1.1 where p.category = :c")
        int raisePrices(@Param("c") String c);  // returns the number of rows updated
        ```

        A JPQL bulk `UPDATE` or `DELETE` is translated straight into one SQL statement and executed in the **database**. It doesn't go through the managed entities, so any `Product` entities **already loaded in memory** in this persistence context still hold the **old** prices: they are **stale**. Worse, if one of them is later modified, its stale values could be written back. `clearAutomatically = true` clears the persistence context after the update, so later reads fetch fresh data. Bulk statements also skip lifecycle callbacks (`@PreUpdate`), entity listeners, cascades and optimistic version checks.

        Also: **`deleteAll()` loads every entity and deletes them one by one**. It runs a `SELECT` of all rows, then one `DELETE` per entity, so that cascades and lifecycle callbacks run for each. That is very slow for big tables. **`deleteAllInBatch()`** issues a single `DELETE FROM` statement, which is fast, but for exactly that reason **skips cascades and lifecycle callbacks**, so child rows aren't removed by JPA (rely on database `ON DELETE CASCADE`, or delete the children first).

---

## Card 9 · Two editors, one record ✍️✍️

Two users open the same product page, both edit the description, and both click Save.

**Predict:** without any locking, what happens? What's the simplest JPA fix?

??? success "👀 Reveal the answer"
    **The second save silently overwrites the first: a lost update.**

    **Fix:** add a `@Version` field. Every update then checks `WHERE version = ?`; the second save matches 0 rows and throws `ObjectOptimisticLockingFailureException`, so you can show "this record was changed by someone else". For hot rows updated constantly, use pessimistic locking (`SELECT … FOR UPDATE`).

    > 🎤 **Say it:** "@Version gives optimistic locking for low contention; PESSIMISTIC_WRITE for hot rows."

    ??? info "📖 Read more: optimistic vs pessimistic locking"
        A **lost update** happens when two transactions read the same row, both modify it based on what they read, and the second write silently overwrites the first. Two users both load a balance of 100; one adds 50, the other subtracts 30; the final value is 70 or 150 instead of 120.

        ```java
        @Entity class Account {
            @Id Long id;
            @Version Long version;     // optimistic locking: Hibernate increments it on every update
            BigDecimal balance;
        }
        ```

        - **Optimistic locking (`@Version`)**: Hibernate includes the version it originally read in every update, `UPDATE account SET balance = ?, version = version + 1 WHERE id = ? AND version = ?`. If another transaction has updated the row in the meantime, the version no longer matches, **0 rows** are updated, and Hibernate throws, which Spring translates to `ObjectOptimisticLockingFailureException`. Then you **retry** (re-read and re-apply the change) or report a conflict to the user ("this record was changed by someone else"). It takes no locks, so it is **best for low contention**, where conflicts are rare and retries cheap.
        - **Pessimistic locking**: `@Lock(LockModeType.PESSIMISTIC_WRITE)` on a repository method makes Hibernate read with **`SELECT ... FOR UPDATE`**, which locks the row in the database until the transaction ends, so any other transaction trying to lock it **waits**. Best for **high-contention hot rows** (a wallet balance updated many times per second, a limited stock counter) where optimistic retries would keep failing. Keep these transactions **short** (other transactions are waiting), and when locking several rows, always acquire them **in a consistent order** (e.g. by id) to avoid deadlocks (see [Concurrency](../java/03-concurrency.md)).

---

## 🏁 Score yourself

- **8–9:** this page is done; move on.
- **5–7:** reread only the cards you missed, tomorrow.
- **0–4:** redo the page in 2 days. Spaced repetition beats rereading.

## Related

- [Transactions](04-transactions.md): when the persistence context opens, flushes and closes.
- [Boot internals](02-boot-internals.md): `spring.jpa.*` properties and the open-in-view default.
