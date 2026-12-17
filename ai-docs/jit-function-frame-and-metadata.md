# How the JIT frame connects to function metadata

`CompileFunction` assigns stack slots before emitting code. Its prologue saves the caller's `rbp`, sets up the new frame pointer, and uses a call to the next instruction to put the **frame marker** at `[rbp-8]`. That marker is `entry + 9`. The runtime subtracts nine to recover the function entry. The marker is a code address, not the descriptor or an object reference.

The prologue checks that the frame fits before reserving all its slots. The frame size includes the marker. Incoming arguments, including hidden `TypeInfo` arguments, are copied to their assigned locations before the function body runs.

`CompileFunction::Publish` records the frame size and marks the five tracked callee-saved registers as unsaved. It installs the descriptor and prefix before registering lazy call sites and returning the executable entry. From that entry, the runtime follows the [metadata link described in the quick guide](https://github.com/arthur100500/cangjit-knowledge-base/blob/main/ai-docs/jit-metadata-builder-methods.md).

**Sources:** `src/JIT/X86_64/Codegen/Function/CompileFunction.cpp` (`MakePrologue`, `Compile`, `Publish`); [managed stack frame diagram](https://github.com/arthur100500/cangjit-knowledge-base/blob/main/ai-insights/abi-stack-frames.md).
