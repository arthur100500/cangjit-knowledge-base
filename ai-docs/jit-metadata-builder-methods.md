# JIT function metadata: a quick guide

Machine code tells the CPU what to do. **Function metadata tells the Cangjie runtime how to inspect that code while it runs.** Each JIT-compiled function and resolver stub has a descriptor: a small record stored next to its machine code.

## What the runtime needs to know

| Question | What the descriptor contains |
| --- | --- |
| How do I walk this stack frame? | The frame size and where any saved registers are stored. |
| Where are the live object references? | A **stack map** for each *safepoint*, a code position where the runtime can inspect the frame. The map lists registers and stack slots, not the values in them. |
| Where should an exception go? | An optional table that maps code ranges to handlers or cleanup code. |
| What should I show in a stack trace? | The function name, source file, and available line information. |

For example, a map at the return address of an allocation call can say “the live object reference is in the slot 16 bytes below `rbp`.” The garbage collector reads the reference from that slot. It does not scan every slot or reuse the same map for another code position.

## How the runtime finds it

1. **Record.** While emitting code, the JIT fills in a `FunctionMetadata` object with frame, safepoint, and exception information.
2. **Encode and publish.** The compiler calls `Serialize` first to size the descriptor, then again with the final executable addresses. It writes the resulting descriptor and four-byte link into the same allocation as the machine code.
3. **Look up.** The runtime reads the four bytes immediately before the function entry. They give the distance from that four-byte word to the descriptor. For a stack map, the runtime then looks up the exact code offset.

`FunctionMetadata` produces bytes; the publishing code allocates and writes them. This is **function** metadata, not `TypeInfo`: `TypeInfo` describes types for operations such as object allocation and dispatch.

**More detail:** [Byte layout and ABI rules](https://github.com/arthur100500/cangjit-knowledge-base/blob/main/ai-docs/jit-metadata-layout.md) · [JIT stack frame](https://github.com/arthur100500/cangjit-knowledge-base/blob/main/ai-insights/abi-stack-frames.md) · [Standalone JIT visual examples in Russian](https://arthur100500.github.io/cangjit-knowledge-base/metadata/index.html).

**Source:** `src/JIT/X86_64/RuntimeMetadata/FunctionMetadata.h`, `CompileFunction::Publish`, and `EmitResolverStubMetadata` in cangjit.
