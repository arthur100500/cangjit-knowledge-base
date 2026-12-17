# JIT function metadata: a quick guide

## 1. Why it is needed

When the runtime triggers garbage collection, the collector walks the suspended thread's stack to find references that are still live. It reads frames without removing them. The contents of a register or stack slot alone cannot tell the collector whether it holds a live reference. The JIT records that information so the runtime can read the frame precisely.

## 2. What it contains

A **function descriptor** is a record next to the generated code. It gives the runtime access to:

- **Frame information:** the frame size and where saved registers are stored.
- [**Safepoints**](https://arthur100500.github.io/cangjit-knowledge-base/metadata/index.html#stack-map-rows): code positions where the runtime can inspect the frame. The stack map lists the live reference locations at each safepoint.
- [**Exception information**](https://arthur100500.github.io/cangjit-knowledge-base/metadata/index.html#exception-lsda), if present: protected code ranges, catch types, and handler locations.
- **Trace information:** function name, source file, and available line numbers.

## 3. How the runtime uses it

For each managed frame it examines, the runtime identifies the function entry and follows the link just before it to the descriptor. The task determines which table it reads.

- **GC:** Find the exact safepoint row for the saved return address. For example, the row can say that the slot at `rbp - 16` holds a live reference. Read the value from that slot and use it as a root to mark reachable objects. Continue to the caller's frame.
- **Exception handling:** Look up the protected range containing the call, using the return address minus one. Check whether a catch in that range matches the thrown type. If it does, unwind to that frame and transfer control to the handler. Otherwise continue the search in the caller.

## 4. Binary representation

The allocation contains a **four-byte prefix → machine code → alignment padding → descriptor**. The prefix is a signed little-endian offset measured from the prefix itself at `entry - 4`. The descriptor header locates the trace data, stack map, and optional exception table.

**Separate concern:** After GC finds an object, it uses the object's `TypeInfo`, not the function descriptor, to find references in its fields.

**More detail:** [Byte layout and ABI rules](https://github.com/arthur100500/cangjit-knowledge-base/blob/main/ai-docs/jit-metadata-layout.md) · [JIT stack frame](https://github.com/arthur100500/cangjit-knowledge-base/blob/main/ai-insights/abi-stack-frames.md) · [Standalone JIT visual examples in Russian](https://arthur100500.github.io/cangjit-knowledge-base/metadata/index.html).

**Source:** `src/JIT/X86_64/RuntimeMetadata/FunctionMetadata.h`, `CompileFunction::Publish`, and `EmitResolverStubMetadata` in cangjit.
