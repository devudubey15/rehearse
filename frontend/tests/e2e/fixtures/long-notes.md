# Java backend notes

## How a program runs

Java source is compiled by javac into bytecode, which is stored in class files. The bytecode is not tied to one processor. A Java Virtual Machine loads the classes and runs them, so the same class file works on Linux, Windows or a phone that has a suitable JVM. The JDK is the full kit with the compiler and tools, while the runtime only needs the machine and the standard libraries.

When the JVM starts a program it first loads the class that has the main method. Class loading happens lazily: a class is loaded when it is first needed, not all at once. The loaders form a chain. A loader asks its parent before it tries to find the class itself, which stops an application from replacing core classes such as String with its own version.

At first the JVM interprets bytecode one instruction at a time. It counts how often each method and loop runs. A method that runs very often is called hot, and the just in time compiler turns it into native machine code. This is why a long running server is slower in its first minute than later. Benchmarks must warm up the code before they measure it, otherwise they measure the interpreter and not the compiled program.

## Memory areas

Each thread has its own stack. A stack holds one frame for every method call that has not yet returned, and a frame holds local variables and intermediate values. Primitive locals live inside the frame. For an object, the frame holds only a reference, and the object itself lives on the heap. When a method returns, its frame disappears at once, with no work for the garbage collector.

The heap is shared by all threads. Every object created with new goes there unless the compiler can prove it never leaves the method. Class information lives in an area called metaspace, which grows in native memory. A stack overflow error usually means recursion with no base case. An out of memory error means the heap or another area cannot give more space, often because something keeps references alive longer than needed.

## Garbage collection

The collector frees objects that can no longer be reached from a root. Roots include local variables on thread stacks, static fields and references held by native code. Reference counting is not used, so two objects that point to each other are still collected when nothing else reaches them.

Most collectors split the heap into a young and an old generation, because most objects die young. New objects are placed in the young area. A young collection copies the survivors and throws away the rest, which is cheap when few survive. Objects that survive several rounds move to the old area. Collecting the old area costs more.

The G1 collector divides the heap into many small regions and first cleans the regions with the most garbage, trying to meet a pause target. Collectors such as ZGC aim for very short pauses even on large heaps, at the price of some throughput. Calling System.gc only suggests a collection. A memory leak in Java is an object that is still reachable but never used again, for example an entry left forever in a static map or a listener that was never removed.

## Strings

A String is immutable. Every method that seems to change it returns a new object. Immutability makes strings safe to share between threads, safe as map keys, and allows the hash code to be cached after the first calculation.

String literals are kept in a pool, so two equal literals refer to the same object. A string built at run time with new or by joining variables is a different object, even when the characters match. That is why strings must be compared with equals and not with the double equals sign, which compares references.

Joining strings inside a loop with the plus operator creates a new builder and a new string on every turn, so the total work grows with the square of the length. A StringBuilder keeps one resizable buffer and appends to it. StringBuffer does the same but every method is synchronized, which is rarely useful because a buffer is normally used by one thread.

## equals and hashCode

The equals method decides whether two objects mean the same thing. It must be reflexive, symmetric, transitive and consistent, and it returns false for null. The hashCode method returns a number used by hash based collections. The rule that matters most is that equal objects must have equal hash codes. Unequal objects may share a hash code, which is called a collision.

If a class overrides equals but not hashCode, two equal keys can land in different buckets, and a lookup fails even though the key is in the map. Fields used in these methods should not change while the object is a key. If they change, the entry sits in the bucket of the old hash and cannot be found again, although it still takes memory. Records generate both methods from their components, which removes a common source of mistakes.

## Collections and maps

A list keeps order and allows repeated elements. ArrayList stores elements in an array, so reading by index takes constant time, and adding at the end is constant on average because the array grows by half when full. Inserting in the middle shifts the later elements. LinkedList stores nodes that point to each other. It can insert at a known node quickly, but reaching a position means walking the chain, and each node costs extra memory, so it is seldom the better choice.

A set rejects duplicates. HashSet is backed by a HashMap. TreeSet keeps elements sorted using a balanced tree, so operations take logarithmic time, and it needs elements that can be compared.

HashMap keeps an array of buckets. It takes the hash code of the key, mixes the high bits into the low bits, and uses the result to pick an index. The array size is always a power of two, so picking the index is a cheap bit operation. Keys that share a bucket form a linked chain. When one chain reaches eight entries and the table is large enough, the chain becomes a balanced tree, which keeps the worst case logarithmic. When the number of entries passes the capacity multiplied by the load factor, which is 0.75 by default, the table doubles and the entries are redistributed. Resizing is expensive, so giving a sensible initial capacity helps when the size is known. HashMap allows one null key and is not safe for use by several threads.

LinkedHashMap remembers insertion order, and it can also be set to access order, which makes a simple least recently used cache when the method that removes the eldest entry is overridden.

## Iterators and fail fast behaviour

Most collections in the util package give fail fast iterators. Each collection counts its structural changes. The iterator remembers the count when it starts, and if the count differs later it throws a concurrent modification exception. This can happen with one thread only, for instance when an element is removed from a list inside a for each loop. The fix is to remove through the iterator itself, or to use removeIf with a condition.

The behaviour is a help for finding bugs and not a guarantee, so no program should depend on it. Collections from the concurrent package behave differently. A CopyOnWriteArrayList iterates over a snapshot and never throws, but every write copies the whole array, so it fits data that is read far more often than it is written.

## Exceptions

Throwable has two main branches. Errors describe serious problems of the machine, which programs normally do not catch. Exceptions describe problems a program may handle. A checked exception must be caught or declared, and the compiler enforces this. An unchecked exception extends RuntimeException and usually signals a programming mistake, such as a null reference or a bad index.

Use a checked exception when the caller can reasonably recover, and an unchecked one when the code is simply wrong. Catching Exception broadly and doing nothing hides failures and makes them very hard to trace. When wrapping an exception in another, pass the original as the cause so the stack trace keeps the true source.

The finally block runs whether or not an exception was thrown, although not if the process is killed. Try with resources closes anything that implements AutoCloseable, in the reverse order of opening. If both the body and close throw, the exception from the body is kept and the other is attached to it as suppressed. Returning from a finally block silently discards an exception, which is a well known trap.

## Object oriented design

Encapsulation means an object keeps its state private and offers methods that keep that state valid. Inheritance lets a class reuse and extend another class. Polymorphism means a call through a general type runs the method of the actual object. Abstraction means showing what a thing does while hiding how.

Overloading picks a method at compile time from the declared types of the arguments. Overriding picks the method at run time from the real type of the object. Static methods and fields are not overridden, only hidden.

An interface describes abilities, and a class can implement many of them. An abstract class can hold state and partly written behaviour, but a class extends only one. Favour composition over inheritance: holding a reference to a helper object lets behaviour change at run time and avoids breaking subclasses when the parent changes. The fragile base class problem appears when a parent calls its own overridable methods and a child changes one of them.

## Threads

A thread is an independent path of execution inside a process. Threads share the heap but each has its own stack. A task is usually written as a Runnable or a Callable, the second of which can return a value and throw a checked exception. Calling start creates a new thread, while calling run directly just runs the code in the current thread.

Creating a thread for every request is wasteful and can exhaust memory. An executor keeps a pool of worker threads and a queue of waiting tasks. A fixed pool limits how much runs at once. The queue also needs a limit, because an unbounded queue lets work pile up until memory runs out. For work that mostly waits on the network or disk, virtual threads in recent versions are very cheap, so one per task becomes reasonable again. They do not make processor heavy work faster.

Interrupting a thread does not stop it. It sets a flag, and blocking calls such as sleep throw an InterruptedException and clear that flag. Code that catches it and cannot finish the job should set the flag again, so that the caller still knows about the request to stop.

## Locks and visibility

Two threads that update the same data without coordination can produce wrong results. The increment of a counter is three steps, read, add and write, and another thread can slip in between them. A synchronized block allows only one thread at a time to hold a given monitor. It also makes changes made before releasing the lock visible to the next thread that takes it.

The volatile keyword makes every read see the latest write, and prevents certain reorderings, but it does not make compound actions atomic. It suits a simple flag that one thread sets and others read. For counters, AtomicInteger uses a compare and set instruction that retries when another thread changed the value first. Under very heavy contention LongAdder spreads the count over several cells.

ReentrantLock offers what synchronized cannot: trying for a lock with a time limit, giving up when interrupted, and several condition queues. It must be released in a finally block. A deadlock happens when two threads each hold a lock the other wants. Taking locks in one fixed order everywhere is the simplest way to prevent it, and a thread dump shows which thread waits for which monitor.

ConcurrentHashMap allows many readers and writers together. It locks only the bin being changed. Methods such as computeIfAbsent and merge perform a check and an update as one atomic step, while calling containsKey and then put leaves a gap that another thread can use. Neither keys nor values may be null.

## Streams

A stream describes a pipeline over a source of elements. Intermediate operations such as filter and map are lazy: nothing happens until a terminal operation such as collect or count asks for results. Elements travel through the whole pipeline one at a time, so a short circuit operation such as findFirst can stop early.

A stream can be used only once. Functions passed to it should not change the source or shared variables. Parallel streams split the work over a shared pool, which helps only for large amounts of processor heavy work with no shared state, and can hurt when tasks block, because every parallel stream in the program competes for the same threads. Collectors can group elements into a map, count them per group or join them into one string.

## Database access from Java

JDBC is the standard way to talk to a relational database. A prepared statement sends the query text and the values separately, so a value can never be read as part of the query, which prevents SQL injection. It also lets the database reuse the plan.

Opening a connection is slow, so applications use a pool that lends connections and takes them back. Forgetting to close a connection means it never returns, and after a while every request waits for one. A transaction groups several statements so that they all succeed or all fail. By default many drivers commit after each statement, so this has to be turned off for a multi step change. The N plus one problem appears when code loads a list and then runs one more query for every row, and it is fixed with a join or by fetching the related rows in one batch.
