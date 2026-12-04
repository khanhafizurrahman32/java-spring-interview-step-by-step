# Modern Java (8 to 21+): 8 puzzles

<div class="ab-page" data-topic="modern" data-kind="cards"></div>

!!! tip "How to use this page"
    Each card takes about **2 minutes**. Read the puzzle, **commit to an answer out loud**, then click **Reveal the answer**. Open **Read more** only if you want the full story. In format **C**, one card also has a step-through animation: use **Next** and **Back** at your own pace.

---

## Card 1 · Name that version 📅

Match each feature to the **first LTS** release where it was final: lambdas & streams, `var`, records, sealed classes, virtual threads.

**Predict:** 8, 10/11, 16/17 or 21 for each?

??? success "👀 Reveal the answer"
    - **Lambdas & streams → 8**
    - **`var` → 10** (the first LTS with it is 11)
    - **Records → 16** (first LTS: 17)
    - **Sealed classes → 17**
    - **Virtual threads → 21** (previewed in 19 and 20)

    LTS releases are 8, 11, 17, 21 and 25. Spring Boot 3 requires **17+**.

    > 🎤 **Say it:** "LTS is 8, 11, 17, 21, 25; records 16, sealed 17, virtual threads and pattern switch 21; Boot 3 needs 17."

    ??? info "📖 Read more: the full timeline"
        Since Java 9, a new version ships every six months (March and September), and every two years one of them is LTS. A feature usually appears as a **preview** (usable with `--enable-preview`, may still change) in one or more versions before becoming **final** (standard). The table lists the version where each feature became final.

        | Version | Headline features |
        |---|---|
        | **8 (LTS, 2014)** | **Lambdas** and method references; the **Streams** API; **`Optional`**; **default and static methods in interfaces** (so interfaces like `Collection` could gain `stream()` without breaking every existing implementation); the **`java.time`** date/time API, which replaces the mutable, error-prone `Date`/`Calendar`; **`CompletableFuture`**; **Metaspace** replaces PermGen for class metadata (see [Memory](../jvm/01-memory.md)). |
        | 9 | **Modules (JPMS)**: `module-info.java` declares what a JAR exports and requires; **`List.of`/`Set.of`/`Map.of`** immutable factories; **JShell**, an interactive REPL; **G1 becomes the default garbage collector**; **private interface methods**, to share code between default methods. |
        | 10 | **`var`** for local variables: the compiler infers the type from the initializer. |
        | **11 (LTS, 2018)** | Standard **`HttpClient`** (HTTP/2, async) in `java.net.http`; new `String` methods **`isBlank`**, **`strip`** (Unicode-aware `trim`), **`lines`**, **`repeat`**; run a single-file program directly with **`java File.java`**, with no separate `javac` step. |
        | 14 | **Switch expressions** become standard: `switch` can return a value and uses `case X ->` with no fall-through. **Helpful NullPointerException messages** (on by default from 15). |
        | 15 | **Text blocks** (`"""` multi-line strings); **ZGC** becomes production-ready. |
        | 16 | **Records**; **pattern matching for `instanceof`**; **`Stream.toList()`**. |
        | **17 (LTS, 2021)** | **Sealed classes**; **strong encapsulation of JDK internals**: code can no longer reflectively access internal APIs like `sun.misc` classes without explicit `--add-opens`, which broke some old libraries and is a common upgrade pain point. |
        | **21 (LTS, 2023)** | **Virtual threads**; **pattern matching for `switch`**; **record patterns** (deconstruct a record in a pattern); **sequenced collections**; **generational ZGC** (opt-in with `-XX:+ZGenerational`). |
        | 22 | **Unnamed variables `_`** for values you must declare but don't use (`catch (Exception _)`); the **Foreign Function & Memory API**, a safer replacement for JNI to call native code and manage off-heap memory. |
        | 24 | Virtual threads no longer **pin** their carrier thread when blocking inside `synchronized` (JEP 491; see [Concurrency](03-concurrency.md)). |
        | **25 (LTS, 2025)** | **Scoped values** (an immutable, bounded alternative to `ThreadLocal` that suits virtual threads); **compact source files and instance `main` methods** (`void main() { ... }` with no class declaration, for scripts and teaching); **flexible constructor bodies** (statements such as argument validation are allowed before `super(...)`); **module import declarations** (`import module java.base;` imports every package the module exports). |

        **Spring Boot 3.x (and 4.x) requires Java 17+**, because Spring Framework 6 moved its baseline to Java 17 and to the Jakarta EE 9+ `jakarta.*` package names. That is why many teams' "upgrade Spring Boot" project is also an "upgrade to Java 17" project.

---

## Card 2 · The immutable record that changed 🧊

```java
record Team(String name, List<String> members) {}

List<String> m = new ArrayList<>(List.of("Ana"));
Team t = new Team("core", m);
m.add("Bo");
System.out.println(t.members());
```

**Predict:** `[Ana]` or `[Ana, Bo]`?

??? success "👀 Reveal the answer"
    **`[Ana, Bo]`.**

    **Why:** records are only **shallowly** immutable. The field `members` can't be reassigned, but it points to *your* `ArrayList`, which you can still change. Fix it with a defensive copy in the **compact constructor**:

    ```java
    record Team(String name, List<String> members) {
        Team { members = List.copyOf(members); }
    }
    ```

    > 🎤 **Say it:** "Records are final with final fields, but only shallowly immutable; copy mutable components in the compact constructor."

    ??? info "📖 Read more: everything about records"
        A **record** is a class whose whole purpose is to carry a fixed set of values. You list the values (the *components*) in the header, and the compiler generates the constructor, fields, accessors, `equals`, `hashCode` and `toString` for you.

        ```java
        public record Money(String currency, BigDecimal amount) {
            public Money {                                  // compact constructor: no parameter list, runs before fields are assigned
                Objects.requireNonNull(currency);           // validate: reject invalid state at construction time
                if (amount.signum() < 0) throw new IllegalArgumentException("negative");
                amount = amount.setScale(2, RoundingMode.HALF_EVEN); // normalise: reassigns the PARAMETER, which is then stored in the field
            }
            public Money plus(Money other) { return new Money(currency, amount.add(other.amount)); } // "modify" by returning a new record
            public static Money zero(String c) { return new Money(c, BigDecimal.ZERO); }             // static factories are allowed
        }
        ```

        The **compact constructor** is the place for validation and normalisation. You write no parameter list and no field assignments; the compiler adds `this.currency = currency; this.amount = amount;` at the end automatically, so reassigning a parameter (as with `amount` above) changes what gets stored. Normalising the scale here also means two `Money` values for the same amount are always `equals` (avoiding the `BigDecimal` scale trap from [Core language traps](01-core-language.md)).

        - **Implicitly `final`**: no class can extend a record. Each component becomes a **`private final` field** with a public accessor method named after the component, **`currency()`**, not `getCurrency()`. Frameworks like Jackson and Spring understand this naming; some older libraries that expect JavaBean getters do not.
        - **`equals`, `hashCode` and `toString` are generated from all components**: two records are equal exactly when all their components are equal, and `toString` prints `Money[currency=EUR, amount=10.00]`. You may override them, but you rarely should.
        - **What records can and cannot do.** They *can* implement interfaces, add instance and static methods, declare static fields, have extra constructors (which must delegate to the canonical one) and be generic. They *cannot* extend another class, because every record already implicitly extends `java.lang.Record`, and Java has single inheritance. They *cannot* declare extra instance fields, because the state of a record is by definition exactly its components; extra hidden state would break the generated `equals`/`hashCode`.
        - **Only shallowly immutable.** The fields are `final`, so a field can't be pointed at a different object, but if a component is a mutable object like an `ArrayList`, its *contents* can still change, through the caller's reference or through the accessor. Make a defensive copy in the compact constructor: `items = List.copyOf(items);`. Now the record holds its own unmodifiable list.
        - **Good for**: DTOs (request/response bodies), value objects (`Money`, `Range`), map keys (correct `equals`/`hashCode` for free), and intermediate results in streams (`record WordCount(String word, long count)`). **Not for JPA entities**: Hibernate needs a no-argument constructor to instantiate entities, mutable fields to set loaded values and track changes, and non-final classes to create lazy-loading proxies. Records provide none of these. They are fine for JPA *projections* (read-only query results).

---

## Card 3 · getName() or name()? 🏷️

```java
record User(String name, int age) {}
User u = new User("Ana", 30);
```

**Predict:** which compiles: `u.getName()` or `u.name()`? And can `User` extend another class?

??? success "👀 Reveal the answer"
    **`u.name()`**: accessors are named after the component. **No, it can't extend a class**: every record already extends `java.lang.Record`, and Java allows only one superclass. It *can* implement interfaces.

    > 🎤 **Say it:** "Record accessors are x(), records can implement interfaces but never extend a class, and they can't add instance fields."

    ??? info "📖 Read more: what records can and can't do"
        Records **can**: implement interfaces, add instance and static methods, declare static fields, have extra constructors (which must delegate to the canonical one), be generic, and be nested or local.

        Records **cannot**: extend a class (they already extend `java.lang.Record`), declare extra **instance** fields (a record's state is exactly its components, or the generated `equals`/`hashCode` would be wrong), or be extended (they're implicitly `final`).

        **Not for JPA entities:** Hibernate needs a no-argument constructor, mutable fields and non-final classes for lazy proxies. Records are great for DTOs, value objects, map keys and JPA *projections*.

---

## Card 4 · The switch with no default 🎛️

```java
sealed interface Payment permits Card, Cash {}
record Card(String last4) implements Payment {}
record Cash(long cents) implements Payment {}

String describe(Payment p) {
    return switch (p) {
        case Card c -> "card " + c.last4();
        case Cash c -> "cash " + c.cents();
    };
}
```

**Predict:** does it compile without a `default`? And what happens when someone adds `record Voucher(...) implements Payment` to the `permits` list?

<div class="anim" data-anim="sealed-switch"></div>

??? success "👀 Reveal the answer"
    **Yes, it compiles.** Because `Payment` is **sealed**, the compiler knows `Card` and `Cash` are the only possibilities, so the switch is **exhaustive**. When `Voucher` is added, this switch becomes a **compile error** until it handles `Voucher`. The compiler hands you a to-do list instead of a production bug.

    A `default` branch would silently swallow `Voucher`, which is why you should avoid `default` on sealed hierarchies.

    > 🎤 **Say it:** "Sealed types plus records plus pattern switch give exhaustiveness checking: add a case and every switch that misses it fails to compile."

    ??? info "📖 Read more: sealed types"
        A `sealed` class or interface states exactly which classes may extend or implement it. Normally anyone can implement a public interface; sealing **closes the hierarchy**, so the compiler knows the complete list of subtypes. That is what later lets `switch` check that you covered every case.

        ```java
        public sealed interface PaymentResult permits Approved, Declined, Pending {} // only these three may implement it
        public record Approved(String txId) implements PaymentResult {}
        public record Declined(String reason) implements PaymentResult {}
        public record Pending(Instant retryAt) implements PaymentResult {}
        ```

        Each permitted subclass must say how it continues the hierarchy by being one of:

        - **`final`**: nothing may extend it further.
        - **`sealed`**: it may be extended only by its own `permits` list.
        - **`non-sealed`**: it re-opens the hierarchy, and anyone may extend it. (This is a deliberate escape hatch; the compiler then can't be exhaustive below that point.)

        Records are implicitly `final`, which is why the three records above need no modifier. Permitted subclasses must live in the same module (or, if you don't use modules, the same package) as the sealed type. If they are all in the same source file, the `permits` clause can be omitted and the compiler infers it.

---

## Card 5 · Order matters in a switch 🔀

```java
return switch (r) {
    case Declined d -> "declined";
    case Declined(String reason) when reason.contains("fraud") -> "blocked";
    case Approved a -> "ok";
};
```

**Predict:** compiles?

??? success "👀 Reveal the answer"
    **No:** "this case label is dominated by a preceding case label."

    **Why:** cases are tried top to bottom. `case Declined d` matches *every* `Declined`, so the guarded case below it could never run. The compiler rejects dead cases. Put the **more specific** (guarded) case first.

    > 🎤 **Say it:** "Specific and guarded patterns go before general ones, or the compiler reports a dominated case."

    ??? info "📖 Read more: pattern matching"
        ```java
        // instanceof pattern (16): test the type AND bind a typed variable in one step
        if (obj instanceof String s && !s.isBlank()) { use(s); }   // s is in scope only where the test is known to be true

        // switch pattern + record deconstruction (21)
        String describe(PaymentResult r) {
            return switch (r) {
                case Approved(String txId)               -> "ok " + txId;          // record pattern: pulls out the component directly
                case Declined(String reason) when reason.contains("fraud") -> "blocked"; // guard: extra condition for this case
                case Declined d                           -> "declined: " + d.reason(); // every other Declined
                case Pending p                            -> "retry at " + p.retryAt();
            };   // no default needed: the sealed hierarchy is exhaustive
        }
        ```

        Before Java 16 you wrote `if (obj instanceof String) { String s = (String) obj; ... }`: a type test, then a cast that repeats the type. A pattern does both at once and cannot get the cast wrong. A **record pattern** like `Approved(String txId)` goes one step further and unpacks the record's components into variables. A **guard** (`when ...`) adds a condition, so one type can be split into several cases.

        - **Exhaustiveness is the point.** Because `PaymentResult` is sealed, the compiler knows these three types are the only possibilities and accepts the switch without a `default`. If you later add `record Refunded(...)` to the `permits` list, every exhaustive switch over `PaymentResult` **fails to compile** until it handles `Refunded`, so the compiler gives you a to-do list instead of a production bug. A `default` branch would silently swallow the new case, which is why you should avoid `default` on sealed hierarchies.
        - **More specific cases must come before general ones.** Cases are tried top to bottom. If `case Declined d` came before `case Declined(...) when ...`, the guarded case could never match. The compiler reports such a **dominated** case as an error instead of letting dead code through.
        - **`null` handling.** Traditionally a `switch` on a `null` value throws `NullPointerException`. You can now write **`case null ->`** (or `case null, default ->`) to handle it explicitly. Without that case, a `null` selector still throws NPE, so existing code doesn't change behaviour.
        - **Arrow form does not fall through.** With `case X ->`, exactly one branch runs, with no `break` needed. The old colon form (`case X:`) still *falls through* into the next case unless you write `break`, which is a classic source of bugs. Prefer arrows.

---

## Card 6 · Where can var go? 📦

Which of these compile?

```java
var a = new ArrayList<String>();   // (1) local variable
var b = null;                      // (2)
private var c = "x";               // (3) field
public var get() { return 1; }     // (4) return type
```

**Predict:** which numbers compile?

??? success "👀 Reveal the answer"
    **Only (1).**

    - **(2)** fails: `null` has no type to infer.
    - **(3)** and **(4)** fail: `var` is only for **local** variables. Fields and return types are part of a class's API, so they must be written out.

    `var` is still **statically typed**: the type is fixed at compile time.

    > 🎤 **Say it:** "var is local type inference, not dynamic typing; it needs an initializer with a type."

    ??? info "📖 Read more: var, text blocks, sequenced collections and more"
        - **`var`** lets the compiler infer the type of a **local variable** from its initializer: `var users = new ArrayList<User>();` is exactly `ArrayList<User> users = ...`. The variable is still **statically typed**: its type is fixed at compile time, and you can't later assign a `String` to it. It is allowed only for locals (including `for` loops and lambda parameters), not for fields, method parameters or return types, because those are part of a class's API and should be written out explicitly. `var x = null;` does not compile: `null` has no type to infer. `var` without an initializer doesn't either.
        - **Text blocks** (`"""`): multi-line string literals. The compiler removes the **incidental indentation** (the common leading whitespace that exists only because the code is indented) and normalises line endings, so embedded SQL, JSON or HTML in tests stays readable without `\n` and `+` everywhere.

            ```java
            String json = """
                {"name": "Ana", "age": 30}
                """;   // no escaping of the quotes needed; the closing """ position controls indentation
            ```

        - **Sequenced collections (21)**: a new `SequencedCollection` interface gives every collection with a defined order the same methods: `getFirst()`, `getLast()`, `addFirst()`, `addLast()`, `removeFirst()`, `removeLast()` and `reversed()` (a reversed *view*, not a copy). It applies to `List`, `Deque`, `LinkedHashSet` and sorted sets; `SequencedMap` gives `LinkedHashMap` and `TreeMap` `firstEntry()`, `lastEntry()` and `pollLastEntry()`. Before Java 21, getting the last element of a `LinkedHashSet` required iterating the whole set.
        - **Helpful NPEs**: instead of a bare `NullPointerException`, the message names exactly what was `null`, e.g. `Cannot invoke "String.length()" because "user.name" is null`. That matters for chained calls like `a.b().c().d()`, where the old message didn't say which link was null.
        - **Default method conflicts**: a default method is an interface method with a body. If a class implements two interfaces that both provide a default method with the same signature, the compiler cannot guess which one you want, so the class **must override** it. Inside the override it can delegate to a specific one with `A.super.method()`. (If a superclass provides the method, the class's version wins automatically: "classes win over interfaces".)

---

## Card 7 · Two defaults collide 💥

```java
interface A { default String hi() { return "A"; } }
interface B { default String hi() { return "B"; } }
class C implements A, B { }
```

**Predict:** compiles? If not, how do you fix it?

??? success "👀 Reveal the answer"
    **No.** `C` inherits two unrelated default methods with the same signature, and the compiler won't guess. `C` must override `hi()`, and can pick one explicitly:

    ```java
    class C implements A, B {
        public String hi() { return A.super.hi(); }
    }
    ```

    If a **superclass** provided `hi()`, it would win automatically: "classes win over interfaces".

    > 🎤 **Say it:** "Conflicting defaults must be overridden; delegate with InterfaceName.super.method()."

    ??? info "📖 Read more: default methods"
        A **default method** is an interface method with a body, added in Java 8 so interfaces like `Collection` could gain `stream()` without breaking every existing implementation.

        **Resolution rules** when several versions are inherited:

        1. **Classes win:** a method from a superclass (even an abstract one) beats any interface default.
        2. **More specific interfaces win:** if `B extends A` and both define the default, `B`'s version is used.
        3. **Otherwise it's ambiguous**, and the class must override the method, optionally delegating with `A.super.hi()`.

        Since Java 9, interfaces can also have **private methods**, to share code between default methods without exposing it.

---

## Card 8 · The NPE that tells you everything 🔍

```java
String city = order.getCustomer().getAddress().getCity().toUpperCase();
```

One link in the chain is `null`.

**Predict:** on Java 8 vs Java 17, what does the error message tell you?

??? success "👀 Reveal the answer"
    **Java 8:** a bare `NullPointerException` with just the line number. You don't know which of the four calls failed.

    **Java 14+** (on by default from 15): a **helpful NPE**, e.g. `Cannot invoke "Address.getCity()" because the return value of "Customer.getAddress()" is null`.

    > 🎤 **Say it:** "Helpful NPE messages since Java 14 name exactly which expression was null."

    ??? info "📖 Read more: the traps checklist"
        - "Records are deeply immutable." **Only shallowly**: the fields can't be reassigned, but a mutable component such as a `List` can still be modified. Copy it with `List.copyOf` in the compact constructor.
        - "Record accessors are `getX()`." They are `x()`: the accessor has the same name as the component.
        - "`var` makes Java dynamically typed." **No.** The type is inferred once at compile time and fixed; `var` only saves you from typing it.
        - "Sealed classes require `final` subclasses." Each permitted subclass may be `final`, `sealed` (with its own `permits` list) or `non-sealed` (re-opened to everyone).
        - "Virtual threads arrived in 17." **21** (previewed in 19 and 20).

---

## 🏁 Score yourself

- **7–8:** this page is done; move on.
- **5–6:** reread only the cards you missed, tomorrow.
- **0–4:** redo the page in 2 days. Spaced repetition beats rereading.

## Related

- [Core language traps](01-core-language.md): the `equals`/`hashCode` contract that records implement for you.
- [Concurrency](03-concurrency.md): virtual threads in depth, including pinning.
