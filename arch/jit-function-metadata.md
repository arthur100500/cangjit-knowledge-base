# JIT function metadata representation

**Decision:** `FunctionMetadata` owns the data for one x86-64 function and serializes it in the runtime's existing format. It lives in `src/JIT/X86_64/RuntimeMetadata/`. Start with the [quick guide](https://github.com/arthur100500/cangjit-knowledge-base/blob/main/ai-docs/jit-metadata-builder-methods.md) if you are new to function metadata.

## Who owns what

- **`FunctionMetadata`** records frame, safepoint, and exception data. `Serialize` checks the format invariants and returns the descriptor and four-byte code prefix; it does not write executable memory.
- **`BinaryUtils`** writes primitive values and bit fields. The descriptor layout and stack-map-specific integer encoding belong to `FunctionMetadata`.
- **The publishers** (`CompileFunction::Publish`, `EmitResolverStubMetadata`) allocate code and write the final bytes. The provisional and final descriptors must be the same size.

## Why this split

The object replaced `JitMetadataBuilder`: it represents one function's metadata, not a publishing operation. A shared `MetadataPublisher` was considered but not adopted; ordinary functions and resolver stubs keep publication at their call sites. The runtime has a reader, not a writer, and the AOT writer is tied to LLVM's object emission.

The [byte layout](https://github.com/arthur100500/cangjit-knowledge-base/blob/main/ai-docs/jit-metadata-layout.md) is a runtime ABI contract, not a private JIT format. See the [publication decision record](https://github.com/arthur100500/cangjit-knowledge-base/blob/main/ai-issues/065-jit-metadata-publish-duplication.md) for the original alternatives and verification.
