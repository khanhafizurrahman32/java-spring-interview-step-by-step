# Core language traps

<div class="ab-page" data-topic="core" data-kind="long"></div>

> **TL;DR** Java passes **everything by value**; for objects, the value copied is the *reference*. `==` asks "same object?", `equals` asks "same meaning?". Override `equals` and you **must** override `hashCode`, because hash collections pick a bucket with `hashCode` before they ever call `equals`. Most "what does this print?" MCQs come from the traps on this page: the Integer cache, the string pool, floating-point money, overflow, `finally`, overloading and generics.

## The vanishing key

Your teammate writes a class for map keys:

```java
class Key {
    String id;
    Key(String id) { this.id = id; }
    @Override public boolean equals(Object o) {
        return o instanceof Key k && k.id.equals(id);
    }
}

Map<Key, String> m = new HashMap<>();
m.put(new Key("A"), "found");
System.out.println(m.get(new Key("A")));
```

**Result: `null`.** No error, no warning.

**Why:** a HashMap finds keys in two steps:

1. `hashCode()` picks a **drawer** (bucket).
2. `equals()` checks the few items in that drawer.

`hashCode` wasn't overridden, so each `Key` gets a random identity-based hash. The second `Key("A")` opens a *different drawer*, and `equals` never even runs.

**Follow-up:** so must *different* objects have *different* hash codes? **No.** `"Aa".hashCode()` and `"BB".hashCode()` are both `2112`. That has to happen: an `int` has only ~4.3 billion values, but there are infinitely many possible strings. When two keys share a drawer, `equals` tells them apart. A collision costs a bit of speed, never correctness.

> 🎤 **Say it:** "Equal objects must have equal hash codes, or lookups go to the wrong bucket. The reverse can't be required because there are more possible objects than int values; collisions are resolved by `equals`."

### In depth: the full equals/hashCode contract

**The two rules, and where they come from.** Both follow from the two-step lookup:

- **Equal ⇒ same hash.** If two equal objects had different hash codes, the lookup would go to a different bucket from the one where the entry was stored, so `get` returns `null` and a `HashSet` happily stores "duplicates" (`new HashSet<>(List.of(new Key("A"), new Key("A"))).size()` is `2`).
- **Same hash ⇏ equal.** This is the *pigeonhole principle*: more items than boxes means some box holds two items. Even a class with two `long` fields has 2¹²⁸ possible states, squeezed into 2³² hash values. So a rule demanding unique hash codes would be impossible to satisfy.

**Collisions only hurt speed.** If many keys share one bucket, lookups slow down because more `equals` calls are needed. Java 8+ turns a crowded bucket into a red-black tree, so the worst case is `O(log n)` instead of `O(n)` (see [Collections internals](02-collections-internals.md)). That's why a *good* `hashCode` spreads values out, but a *correct* one only has to obey rule 1. Even `return 42;` is legal, just slow.

**`equals` must behave like real equality.** The Javadoc requires five properties:

| Property | Meaning | What breaks if you violate it |
|---|---|---|
| Reflexive | `x.equals(x)` is `true` | A set can fail to find an object you just added. |
| Symmetric | `x.equals(y)` ⇔ `y.equals(x)` | Results depend on which side calls `equals`. Typical cause: a subclass that adds a field and compares it only one way. |
| Transitive | `x.equals(y)` and `y.equals(z)` ⇒ `x.equals(z)` | Sorting and deduplication give order-dependent results. |
| Consistent | Same answer on repeated calls while nothing changes | Lookups succeed sometimes and fail other times. |
| Non-null | `x.equals(null)` is `false`, never throws | Comparing against a possibly-null value crashes. |

**The code you should be able to write:**

```java
public final class Point {                          // final: no subclass can break symmetry
    private final int x, y;                          // immutable: safe as a map key
    public Point(int x, int y) { this.x = x; this.y = y; }

    @Override public boolean equals(Object o) {
        if (this == o) return true;                  // same object is always equal
        if (!(o instanceof Point p)) return false;   // also handles null
        return x == p.x && y == p.y;
    }
    @Override public int hashCode() { return Objects.hash(x, y); } // SAME fields as equals
}
```

The discipline: **`hashCode` may only use fields that `equals` also uses.** Using fewer just causes more collisions; using a field `equals` ignores can give two equal objects different hash codes.

**The easy way:** a `record` generates `equals` and `hashCode` from all its components, so the contract holds automatically: `record Money(String currency, long minorUnits) {}`.

## The key that moved

```java
Set<List<String>> seen = new HashSet<>();
List<String> key = new ArrayList<>(List.of("a"));
seen.add(key);
key.add("b");
System.out.println(seen.contains(key));
System.out.println(seen.size());
```

**Result: `false`, then `1`.**

**Why:** the set filed `key` in a drawer based on its hash **at insertion time**. Changing the list changed its hash, so `contains` now looks in a different drawer. The element is still in the set (size 1), but it can't be found or removed. It's stranded.

> 🎤 **Say it:** "Map and set keys must be immutable, or at least never changed while they're in the collection."

### In depth: why the map can't fix itself

A `HashMap` (and the `HashSet` built on it) computes the key's hash **once**, at `put`/`add` time, and stores the entry in that bucket. It has no way of knowing that you later changed the object, so it never moves the entry.

After the change, every lookup computes the **new** hash and looks in the **new** bucket, where the entry isn't. The entry still exists: it shows up when you iterate over the set, and it still counts towards `size()`. But `contains`, `get` and `remove` by key all fail. In long-running services this becomes a slow memory leak, because stranded entries can never be removed.

**How to avoid it:**

- Use immutable keys: `String`, `Integer`, `UUID`, records with immutable components, `List.copyOf(...)`.
- If an object must be mutable, don't put it in a hash-based collection, or make sure the fields used by `hashCode` never change.
- The same trap appears with JPA entities whose `hashCode` uses a database-generated id, which changes from `null` to a number on save (see [JPA pitfalls](../spring/05-jpa-pitfalls.md)).

## 127 vs 128

```java
Integer a = 127, b = 127;
Integer c = 128, d = 128;
System.out.println(a == b);
System.out.println(c == d);
```

**Result: `true`, then `false`.**

**Why:** `Integer a = 127` secretly calls `Integer.valueOf(127)`, which returns a **shared cached object** for -128 to 127. 128 is outside the cache, so you get two separate objects. `==` on objects asks "same object?", not "same number?".

> 🎤 **Say it:** "Never compare wrappers with `==`. Use `equals`, because the Integer cache makes `==` work by accident only for small numbers."

### In depth: autoboxing and every wrapper cache

**Autoboxing** is the compiler silently converting a primitive into its wrapper object. `Integer a = 127;` compiles to `Integer a = Integer.valueOf(127);`. Small numbers are used constantly, so `valueOf` keeps a pre-built array of `Integer` objects for -128..127 and hands out the same objects every time, which saves allocations.

Other wrappers with caches:

| Wrapper | Cached values |
|---|---|
| `Boolean` | both (`TRUE`, `FALSE`) |
| `Byte` | all 256 values |
| `Character` | 0–127 |
| `Short`, `Integer`, `Long` | -128 to 127 |
| `Float`, `Double` | none: there's no small, commonly used set of floating-point values worth sharing |

The `Integer` upper bound can even be raised with `-XX:AutoBoxCacheMax`, which is one more reason never to rely on `==`: the same code can behave differently on another JVM configuration.

**Correct comparisons:** `a.equals(b)`, `Objects.equals(a, b)` (null-safe), or unbox first: `a.intValue() == b.intValue()`. Note that comparing a wrapper with a primitive (`a == 128` where `a` is `Integer`) unboxes `a` and compares numbers, so that one works, and it throws NPE if `a` is `null` (see Card 4).

## The crash on a line with no method call

```java
Map<String, Integer> stock = new HashMap<>();
int n = stock.get("apples");
```

**Result: No value: it throws `NullPointerException`.**

**Why:** the compiler rewrote the line as `stock.get("apples").intValue()`. The key is missing, so `get` returns `null`, and `null.intValue()` crashes. That method call is invisible in your code, which is why this bug confuses people.

**Fix:** `stock.getOrDefault("apples", 0)`.

### In depth: where hidden unboxing hides

**Unboxing** is the reverse of autoboxing: whenever a wrapper is used where a primitive is needed, the compiler inserts `.intValue()`, `.longValue()`, `.booleanValue()` and so on. Each insertion is a place where a `null` wrapper explodes. Common spots:

- Assigning to a primitive: `int n = map.get(k);`
- Arithmetic: `total += map.get(k);`
- Conditions: `if (user.isActive())` where `isActive()` returns `Boolean`, not `boolean`.
- Method parameters: passing an `Integer` field to a method that takes `int`.
- Ternaries that mix types: `Integer x = flag ? map.get(k) : 0;` unboxes `map.get(k)` because the other branch is a primitive, so it can throw even though you assign to an `Integer`.

Since Java 14, the **helpful NPE message** names the culprit, e.g. `Cannot invoke "java.lang.Integer.intValue()" because the return value of "java.util.Map.get(Object)" is null`, which is your hint that unboxing was involved.

**Prevention:** use `getOrDefault`, keep the value as `Integer` and check for `null`, or use `Optional`. In entities and DTOs, prefer primitives (`int`, `boolean`) for fields that can never be missing.

## Four strings walk into a bar

```java
String s1 = "hi";
String s2 = new String("hi");
final String x = "a";
String y = "a";

System.out.println(s1 == s2);           // ?
System.out.println(s1 == s2.intern());  // ?
System.out.println(x + "b" == "ab");    // ?
System.out.println(y + "b" == "ab");    // ?
```

**Result: `false`, `true`, `true`, `false`.**

**Why:**

- Literals like `"hi"` live once in the **string pool**, and `new String` always makes a fresh copy → different objects.
- `intern()` returns the pooled one → the same object as `s1`.
- `x` is `final` with a literal value, so it's a **compile-time constant**. The *compiler* glues `x + "b"` into the pooled literal `"ab"`.
- `y` isn't final, so the gluing happens at runtime and produces a new object.

> 🎤 **Say it:** "Always compare strings with `equals`. `==` only tells you whether two references happen to point at the same pooled object."

### In depth: the string pool and why strings are immutable

**The string pool.** Every string *literal* in your code is stored once in a JVM-wide table, and every occurrence of the same literal points at that one object. Programs repeat literals constantly, so this saves a lot of memory. Since Java 7 the pool lives on the normal heap (before that it was in PermGen, a small fixed-size area that could run out), so unused pooled strings are garbage-collected.

**`new String("hi")` creates two objects:** the pooled literal `"hi"` (if not already there) and a fresh heap copy. There's almost never a reason to write it.

**Constant folding.** If every part of a `+` expression is a compile-time constant (a literal, or a `final` variable initialized with a literal), the compiler does the concatenation itself and writes the result into the `.class` file as a literal. If any part is a normal variable, its value is only known at runtime, so the concatenation runs then and creates a new, unpooled object.

**Why strings are immutable** (a favourite interview question):

- **Security:** a validated file path or class name can't be changed between the check and the use.
- **Thread safety:** an object that never changes can be shared between threads without locks.
- **Hashing:** a string's hash can never change, so it's a safe map key (no Card 2 problem), and `String` caches its hash after the first call.
- **The pool itself:** many variables can share one pooled object only because none of them can change it under the others.

**Building strings in a loop:** because strings are immutable, `s += x` creates a new string and copies all previous characters on every iteration, which is `O(n²)`. `StringBuilder` appends into one growable buffer, which is `O(n)`. `StringBuffer` does the same but synchronizes every call, wasted cost when only one thread builds the string, so it survives only in legacy code.

## The bank error

```java
System.out.println(0.1 + 0.2 == 0.3);
System.out.println(new BigDecimal("2.0").equals(new BigDecimal("2.00")));
```

**Result: `false`, `false`.** Both are surprises.

**Why:**

- `double` is binary, and 0.1 can't be stored exactly (just as 1/3 can't be written exactly in decimal). The sum is `0.30000000000000004`.
- `BigDecimal.equals` compares the value **and the number of decimal places** (scale): `2.0` has 1, `2.00` has 2. Use `compareTo(...) == 0` to compare amounts.

**Bonus trap:** `new BigDecimal(0.1)` gives `0.1000000000000000055511…`, because it copies the already-broken double. Always build money from a **String**.

### In depth: doing money right

**Why binary can't hold 0.1.** A `double` stores a number as a sum of powers of two (½, ¼, ⅛, …). 0.1 would need an infinite series of them, so it's rounded to the nearest representable value. Each rounding error is tiny, but they add up, which is why `0.1 + 0.2` lands slightly above `0.3`. Never use `float`/`double` for money; use `BigDecimal`, or store amounts as whole minor units (`long` cents).

**Three ways to create a `BigDecimal`:**

| Code | Result |
|---|---|
| `new BigDecimal("0.1")` | exactly 0.1 ✅ |
| `BigDecimal.valueOf(0.1)` | exactly 0.1 ✅ (goes through `Double.toString`, which yields `"0.1"`) |
| `new BigDecimal(0.1)` | `0.1000000000000000055511151231257827…` ❌ |

**Scale.** A `BigDecimal` is an unscaled integer plus a scale: `2.0` is `20` with scale 1, `2.00` is `200` with scale 2. `equals` treats them as different because they carry different precision. `compareTo` compares only the numeric value. A consequence that shows up in MCQs: a `HashSet<BigDecimal>` (uses `equals`) can hold both `2.0` and `2.00`, while a `TreeSet` (uses `compareTo`) keeps only one.

**Practical rule:** normalise the scale when you create amounts (`amount.setScale(2, RoundingMode.HALF_EVEN)`), and you can then use `equals` safely, for example as map keys.

## Math that lies

```java
System.out.println(Integer.MAX_VALUE + 1);
System.out.println(Math.abs(Integer.MIN_VALUE));
System.out.println(-7 / 2);
System.out.println(-7 % 2);
```

**Result: `-2147483648`, `-2147483648`, `-3`, `-1`.**

**Why:**

- `int` overflow **wraps around silently**, like a car odometer.
- +2,147,483,648 doesn't fit in an `int`, so `abs` wraps back to the same negative number.
- Integer division **cuts off toward zero** (-3.5 → -3); it doesn't round down.
- The remainder keeps the sign of the left side. So `n % 2 == 1` is a **broken** odd-number check for negative numbers; use `n % 2 != 0`.

**Fix for overflow:** `Math.addExact(a, b)` throws instead of wrapping.

### In depth: two's complement and safe arithmetic

**Why it wraps.** `int` is 32-bit *two's complement*: the range is -2,147,483,648 to +2,147,483,647. There's one more negative number than positive, which is why `Math.abs(Integer.MIN_VALUE)` has no positive result to return. Adding 1 to the maximum flips the top (sign) bit, landing on the minimum. The JVM does no overflow check, for speed.

**Where it bites in real code:** counters and IDs that grow forever, `a * b` when computing sizes or money in cents, `(low + high) / 2` in binary search (overflows for large indexes; use `low + (high - low) / 2` or `(low + high) >>> 1`), and converting a `long` to `int` with a cast, which silently keeps only the low 32 bits.

**Safe alternatives:** `Math.addExact`, `subtractExact`, `multiplyExact`, `incrementExact` and `toIntExact` all throw `ArithmeticException` on overflow. Use `long` or `BigInteger` when values can genuinely get large.

**Division and remainder.** Java guarantees `(a / b) * b + (a % b) == a`. Since `-7 / 2` is `-3`, the remainder must be `-7 - (-3 × 2) = -1`. If you need mathematical "floor" behaviour (e.g. for wrapping an index around a circular buffer), use `Math.floorDiv(-7, 2)` = `-4` and `Math.floorMod(-7, 2)` = `1`.

## The method that couldn't replace you

```java
static void rename(Person p)  { p.name = "Zed"; }
static void replace(Person p) { p = new Person("Q"); }

Person ana = new Person("Ana");
rename(ana);   System.out.println(ana.name);  // ?
replace(ana);  System.out.println(ana.name);  // ?
```

**Result: `Zed`, then `Zed`.**

**Why:** Java copies the *reference* (think: a note with the object's address) into `p`.

- `rename` follows the address and edits the real object → you see the change.
- `replace` just writes a new address on **its own copy of the note**. Your `ana` note is untouched.

> 🎤 **Say it:** "Java is always pass-by-value. For objects, the value copied is the reference, so you can mutate the object but not reassign the caller's variable."

### In depth: stack, heap and the proof

```text
  STACK (method frames)              HEAP
┌────────────────────────┐
│ main:    ana ──────────┼──┐
└────────────────────────┘  │     ┌──────────────────────┐
┌────────────────────────┐  ├────►│ Person{name="Zed"}   │
│ rename:  p  (a copy) ──┼──┘     └──────────────────────┘
└────────────────────────┘
```

A variable of an object type doesn't hold the object; it holds a **reference**, a small value telling the JVM where the object lives on the heap. Calling a method copies that value into the parameter, so `ana` and `p` are two separate variables holding the same address.

**The proof that it isn't pass-by-reference:** in a true pass-by-reference language (C++ with `Person&`, C# with `ref`), `replace` would make the caller's variable point at the new `Person("Q")`. In Java it never does, for any type.

**Practical consequences:**

- A method can't "return" a new object through a parameter. Return it instead.
- Passing a mutable object (a `List`, an entity) lets the method change it behind your back. That's why immutable types and defensive copies (`List.copyOf`) matter.
- Primitives behave the same way: the method gets a copy of the number, so changing it never affects the caller.

## The finally that ate the answer

```java
static int f() {
    try { return 1; }
    finally { return 2; }
}

static int g() {
    int x = 1;
    try { return x; }
    finally { x = 5; }
}
```

**Result: `2` and `1`.**

**Why:**

- In `f`, the value of `return 1` is saved, then `finally` runs, and its own `return 2` **replaces** it. If `try` had thrown an exception, a `return` in `finally` would silently **swallow** it too. Never return from `finally`.
- In `g`, the value `1` was already saved when `return x` ran. Changing the variable afterwards doesn't touch the saved copy.

**When does `finally` *not* run?** Only if the JVM itself stops: `System.exit()`, a killed process, or a crash.

### In depth: what really happens on the way out

**The order of events** for `return expr;` inside `try`:

1. Evaluate `expr` and store the result in a hidden slot.
2. Run the `finally` block.
3. Return the value in the hidden slot, unless `finally` itself returned or threw, in which case that wins.

That's why `g()` returns `1`: the slot already holds `1` before `x = 5` runs. But if the saved value is a **reference** to a mutable object, and `finally` mutates that object (e.g. `list.add("x")`), the caller *does* see the change, because the slot and the variable point at the same object.

**Why `return` in `finally` is dangerous:** if the `try` threw an exception, the JVM was about to propagate it. A `return` in `finally` discards the exception, so the caller sees a normal result and never learns something failed. Throwing from `finally` has the same effect: the new exception replaces the original. Most linters flag both.

**`finally` runs on** normal completion, `return`, `break`, `continue` and exceptions. **It does not run** when the JVM stops: `System.exit()`, `Runtime.halt()`, `kill -9`, power loss, a fatal JVM crash. If data must survive those, write it to durable storage; don't rely on `finally`.

**Checked vs unchecked exceptions, in one paragraph:** checked exceptions (`IOException`, `SQLException`) must be caught or declared, because they're expected failures a caller can recover from. Unchecked ones (`RuntimeException` and subclasses, plus `Error`) don't, because they usually mean bugs or JVM trouble. Spring rolls back transactions only on unchecked exceptions by default (see [Transactions](../spring/04-transactions.md)). And `catch` blocks are checked top to bottom, so catching `Exception` before `IOException` is a compile error: the second block could never run.

## Who gets the null?

```java
void m(Object o) { System.out.println("Object"); }
void m(String s) { System.out.println("String"); }

m(null);
```

**Result: `String`.**

**Why:** `null` fits both, so the compiler picks the **most specific**: `String` is a kind of `Object`. If the overloads were `m(String)` and `m(Integer)`, neither is more specific, so the call is a **compile error** (ambiguous).

**Sibling trap:** static methods aren't overridden but *hidden*. With `Parent p = new Child(); p.staticMethod()`, **Parent's** version runs, because the compiler decides from the declared type.

### In depth: compile-time vs runtime choice

**Overloading** = same name, different parameter lists, usually in the same class. The **compiler** picks one, using the **declared** types of the arguments. So `Object o = "hi"; m(o);` calls `m(Object)`, even though the object really is a `String`: the compiler only sees `Object`.

**Overriding** = a subclass replaces an inherited instance method with the same signature. The **JVM** picks the implementation **at runtime**, from the actual object's class (*dynamic dispatch*). So `Animal a = new Dog(); a.speak();` runs `Dog.speak()`.

**Static methods are hidden.** They belong to the class, not an object, so there's no object to dispatch on: the declared type decides. Putting `@Override` on a static method is a compile error, which is a quick way to prove it.

**Fields are never polymorphic.** If parent and child both declare a field `name`, `parentRef.name` reads the parent's field, because field access is also resolved from the declared type. One more reason to keep fields `private` and expose them through methods.

**Fixing an ambiguous call:** cast the argument to pick an overload, `m((String) null)`.

**A real-world cousin of this trap:** `List<Integer>.remove(1)` removes the element at **index 1**, not the value 1. The `int` argument matches `remove(int index)` exactly, without boxing, so the compiler prefers it over `remove(Object)`. Write `list.remove(Integer.valueOf(1))` to remove the value.

## The overloads that can't exist

```java
void process(List<String> xs) {}
void process(List<Integer> xs) {}
```

**Result: No:** "Both methods have the same erasure."

**Why:** generic types exist only for the compiler. After checking, it **erases** them, so both methods become `process(List)` in the bytecode, a duplicate. For the same reason `new T()` and `instanceof List<String>` are impossible: at runtime nobody knows what `T` was.

**Quick-fire:** which list can you **add** an `Integer` to: `List<? extends Number>` or `List<? super Integer>`?
→ **`? super Integer`**. Remember **PECS**: *Producer Extends* (you read from it), *Consumer Super* (you write into it).

### In depth: erasure, invariance and PECS

**Why erasure exists.** Generics arrived in Java 5. Erasing them meant code compiled before generics kept working with the new generic libraries, with no change to the JVM. The compiler checks types, then removes them and inserts casts where you read elements.

**What you can't do because the runtime doesn't know `T`:**

- Overload on type arguments (this card).
- `new T()`: pass a `Supplier<T>` or `Class<T>` instead.
- `instanceof List<String>`: only `instanceof List<?>` is allowed.
- `new T[10]`: generic arrays can't be created directly.

**Generics are invariant: `List<String>` is not a `List<Object>`.** If it were, you could write `List<Object> objs = strings; objs.add(42);` and a number would sneak into a list of strings. The compiler forbids the assignment.

**Arrays are covariant**, an older design choice: `String[]` *is* an `Object[]`. So Java checks every array store at runtime instead. `Object[] arr = new String[1]; arr[0] = 1;` compiles but throws `ArrayStoreException`.

**PECS in detail:**

- `List<? extends Number>` = "a list of *some* subtype of `Number`" (maybe `List<Integer>`, maybe `List<Double>`). **Reading** is safe (you always get a `Number`). **Adding** is rejected (except `null`), because the compiler can't know which type the real list holds.
- `List<? super Integer>` = "a list of `Integer` or a supertype" (`List<Integer>`, `List<Number>`, `List<Object>`). **Adding an `Integer`** is safe, since all of them can hold one. **Reading** gives only `Object`.

```java
static double sum(List<? extends Number> xs) {   // producer: we only read
    return xs.stream().mapToDouble(Number::doubleValue).sum();
}
static void fill(List<? super Integer> out) {     // consumer: we only write
    out.add(42);
}
```

The JDK's textbook example: `Collections.copy(List<? super T> dest, List<? extends T> src)`.

## Two exceptions, one winner

A try-with-resources body throws `IOException("body")`, and then `close()` throws `IOException("close")`.

**Result: `"body"`.** `"close"` is attached to it as a **suppressed** exception (`e.getSuppressed()`).

**Why:** the body's exception is the real problem; the close failure is a side effect. Nothing is lost. (The old manual `try/finally { close(); }` got this backwards and hid the real error.) Resources also close in **reverse** order, because later ones depend on earlier ones.

### In depth: how try-with-resources works

Any object implementing `AutoCloseable` declared in `try (...)` is closed automatically when the block ends, normally or by exception:

```java
try (Connection c = ds.getConnection();
     PreparedStatement ps = c.prepareStatement(sql)) {   // ps depends on c
    ...
}   // closes ps first, then c
```

**Reverse order** matters because later resources are often built from earlier ones: closing the connection first would leave the statement pointing at a dead connection.

**Suppressed exceptions.** If the body throws and then `close()` throws too, Java keeps the body's exception as the main one and calls `addSuppressed` with the `close()` exception, so logs show both. If only `close()` throws, that exception propagates normally.

**Why the old pattern was broken:**

```java
InputStream in = open();
try { read(in); }            // throws "body"
finally { in.close(); }      // throws "close", which REPLACES "body"
```

The caller saw only the less useful `close` error. try-with-resources was added in Java 7 largely to fix this.

## The final list that changed

```java
final List<String> names = new ArrayList<>();
names.add("Ana");
System.out.println(names);
```

**Result: Yes, and it prints `[Ana]`.**

**Why:** `final` locks the **variable** (it can't point at another list), not the **object**. For a list nobody can change, use `List.of(...)` or `List.copyOf(...)`.

### In depth: final, finally, finalize and friends

| Keyword | Meaning |
|---|---|
| `final` | On a **variable**: assigned only once. On a **method**: can't be overridden. On a **class**: can't be extended (`String` is final, so nobody can create a mutable subclass of it). |
| `finally` | A block after `try`/`catch` that runs however the `try` ends. Used for cleanup. |
| `finalize()` | A method the GC used to call before reclaiming an object. Deprecated for removal: it runs at an unpredictable time or never, slows GC, and can resurrect objects. Use try-with-resources, or `java.lang.ref.Cleaner` as a safety net. |
| `static` | Belongs to the class, one copy shared by all instances. A **static nested class** holds no link to an outer object; a non-static **inner class** silently keeps the outer instance alive, a common memory leak. |
| `transient` | Skipped by Java serialization (`ObjectOutputStream`); gets its default value after deserialization. Jackson ignores it unless configured to honour it. |
| `volatile` | Writes are immediately visible to other threads, and accesses aren't reordered around it. It does **not** make `count++` atomic. See [Concurrency](03-concurrency.md). |

**Making a truly immutable class**, and why each step is needed:

- **`final` class:** otherwise a subclass could add mutable state.
- **`private final` fields:** no outside writes, no reassignment after construction, and safe publication to other threads.
- **No setters.**
- **Defensive copies:** if the constructor stores a `List` the caller passed in, the caller can still change it later. Copy it on the way in (`this.items = List.copyOf(items);`), and never return an internal mutable object from a getter.

## Practice MCQs

**Q1.** What does this print?

```java
Integer a = 128, b = 128;
Integer c = 100, d = 100;
System.out.println((a == b) + " " + (c == d));
```

- A) `true true`
- B) `false true`
- C) `false false`
- D) `true false`

<details markdown="1"><summary>Answer</summary>

**B.** Autoboxing calls `Integer.valueOf`, which returns a shared cached object for -128..127. `c` and `d` are the same cached `100`, so `==` is `true`. `128` is outside the cache, so `a` and `b` are two separate objects and `==` is `false`. `a.equals(b)` would be `true`.
</details>

**Q2.** What does `f()` return?

```java
static int f() { int x = 1; try { return x; } finally { x = 5; } }
```

- A) 1
- B) 5
- C) Compile error
- D) Undefined

<details markdown="1"><summary>Answer</summary>

**A.** At `return x` the value 1 is saved, then `finally` runs. Changing the local variable doesn't touch the saved value. Only a `return` inside `finally` would replace it.
</details>

**Q3.** Which declaration lets you **add** an `Integer` to the list?

- A) `List<? extends Number>`
- B) `List<? super Integer>`
- C) `List<? extends Integer>`
- D) `List<?>`

<details markdown="1"><summary>Answer</summary>

**B.** `? super Integer` means the real list is `List<Integer>`, `List<Number>` or `List<Object>`, all of which can hold an `Integer` ("Consumer Super"). With A, C and D the compiler can't prove the add is safe, so only `null` is allowed.
</details>

**Q4.** `new BigDecimal("2.0").equals(new BigDecimal("2.00"))` returns:

- A) `true`
- B) `false`
- C) Throws `ArithmeticException`
- D) Depends on the rounding mode

<details markdown="1"><summary>Answer</summary>

**B.** `equals` compares value **and scale** (1 vs 2 decimal places). `compareTo` ignores scale and returns 0, so use `a.compareTo(b) == 0` for "same amount".
</details>

**Q5.** Overloads `void m(Object o)` and `void m(String s)` exist. What does `m(null)` call?

- A) `m(Object)`
- B) `m(String)`
- C) Compile error: ambiguous
- D) `NullPointerException`

<details markdown="1"><summary>Answer</summary>

**B.** `null` fits both, so the compiler picks the most specific: `String` is a subtype of `Object`. With `m(String)` and `m(Integer)` the call would be ambiguous (C).
</details>

**Q6.** Why does this fail to compile?

```java
void process(List<String> xs) {}
void process(List<Integer> xs) {}
```

- A) Methods cannot take generic parameters
- B) Both methods have the same erasure
- C) `List` is an interface
- D) It compiles fine

<details markdown="1"><summary>Answer</summary>

**B.** Type erasure turns both into `process(List)` in the bytecode, a duplicate signature.
</details>

**Q7.** A try-with-resources body throws `IOException("body")`, and `close()` throws `IOException("close")`. What is thrown?

- A) `close`, with `body` suppressed
- B) `body`, with `close` suppressed
- C) Both are lost
- D) A new `MultipleException`

<details markdown="1"><summary>Answer</summary>

**B.** The body's exception is the real failure and propagates; the `close()` exception is attached with `addSuppressed`. A describes the old manual `try/finally` pattern.
</details>

**Q8.** A `static` method in a subclass has the same signature as one in the parent. Which is true?

- A) It overrides the parent method
- B) It hides the parent method; the call depends on the declared type
- C) It is a compile error
- D) It is called via dynamic dispatch

<details markdown="1"><summary>Answer</summary>

**B.** Static methods belong to the class, so there's no object to dispatch on: `Parent p = new Child(); p.s()` calls `Parent.s()`.
</details>


## Related

- [Collections internals](02-collections-internals.md): how `HashMap` uses `hashCode` and `equals` inside.
- [Modern Java](05-modern-java.md): records generate correct `equals`/`hashCode`/`toString` for you.
