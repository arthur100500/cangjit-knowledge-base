# JIT runtime layout

Runtime lifecycle, bindings and configuration, runtime errors, runtime symbol definitions, and literal pooling live in `src/JIT/Runtime/`. Machine code emission and safepoint liveness analysis live under `src/JIT/X86_64/`.

`FunctionMetadata` lives in `src/JIT/X86_64/RuntimeMetadata/` because it encodes x86-64 frame and stack-map conventions. See the [function metadata decision](https://github.com/arthur100500/cangjit-knowledge-base/blob/main/arch/jit-function-metadata.md) for the boundary between encoding and publishing.
