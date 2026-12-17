# JIT failure policy

Decision (2026-11-27, approved by the user): failures inside the JIT are bugs or unsupported constructs and abort with a message; only environment failures return errors to the caller.

## Rules

1. Bug checks are always on. `JIT_ASSERT(condition, message)` and `JIT_FAIL(message)` abort in every build configuration; `CJC_ASSERT` is a no-op under `NDEBUG` without `CMAKE_ENABLE_ASSERT` and is no longer used for bug checks in `src/JIT`.
2. The `JitFailureKind`/`context.Fail`/`CompilationResult` plumbing is deleted; each former site carries a literal message, and unreachable defensive branches are deleted instead of kept as fallbacks.
3. Runtime bootstrap keeps `Result<_, RuntimeError>`: `X86_64Compiler::Create`/`Close`/`Run` reporting, `JitRuntime::Create`/`Close`, `JitRuntimeBindings::Initialize` and its rollback. The runtime symbol table is resolved eagerly at initialization and every entry is required; the generated `Get*` accessors return raw pointers.
4. Imported symbol, package and type-template lookups during compilation remain real errors and reach the compiler boundary; the propagation mechanism is part of the Gate 2 shape.
5. Host memory exhaustion is not a JIT bug and is reported like an environment failure (mechanism per Gate 2).

## Alternatives considered

- Keep the `Result` plumbing for recoverability — rejected: nothing outside the JIT recovers; the sole consumer is cjc, which reports through `std::cout` badbit and exits, and the lazy path aborts.
- Plain `CJC_ASSERT` for bug checks — rejected: compiled out in release, a violated invariant would publish broken machine code.
- Abort on imported-lookup failures too — rejected for now: a missing imported library is the user's environment and deserves the clean exit path; adopting that later means deleting the propagation mechanism.

## Relation to other decisions

Partially supersedes `arch/jit-state-assertions.md`: its "retain safe failure paths where continuing would be unsafe" clause and the coherent-failed-state requirement for invalid materialization targets are removed by this policy; its assertion scope and the producer-contract rule stay in force.

## Status

Rules 1-3 accepted 2026-11-27. Gate 2 code shape presented, awaiting acceptance; this file is extended with the accepted shape before implementation starts.

## Accepted shape (Gate 2, 2026-11-27)

- `src/JIT/X86_64/JitAssert.h` defines `JIT_ASSERT(condition, message)` and `JIT_FAIL(message)`; both print file:line plus the message and abort in every build configuration.
- `Compilers/Context/JitFailure.h` and `JitFailures.inc` are deleted together with `CompilationResult`/`CompilationError` in `X86_64/Types.h`; `FunctionContext::Fail`/`GetFailure` are removed; former failure sites carry literal messages with the old `JitFailures.inc` texts.
- The remaining propagation channel is the existing `RuntimeError`, thrown at imported package, symbol and type-template lookups (via a `Require` helper in `Runtime/RuntimeError.h`) and on host out-of-memory (new `RuntimeErrorKind::OutOfMemory`; asmjit `kErrorOutOfMemory` and `bad_alloc` map to it). `X86_64Compiler::Run` catches it, reports through `ReportError` and keeps cjc's exit-code-1 path; `ResolveAndPatch` catches it, prints and aborts.
- AsmJit errors other than out of memory abort through `JIT_ASSERT`; per-call `bool` returns around emitters (`MemoryUtils::Move`/`StoreConstant`, `TypeInfoEmitter`, `SafepointRecorder`, `ExceptionLandingEmitter`, `CompileFunction` save/publish helpers) become `void`, with the sticky asmjit error checked once after emission.
- `StackFrameUtils`, `RegisterUtils` and `FunctionContext::GetHiddenTypeInfoOffset` return values guarded by `JIT_ASSERT` producer contracts; `FunctionMetadata::Serialize` and its helpers assert their format invariants, including the 255-exception-type table limit.
- `RuntimeFunctions.inc` marks every entry required; the generated `Get*` accessors return raw pointers and assert on use after close; `SymbolResult Resolve` stays for imported functions, global variables and type templates.
- `FunctionRecord` drops the `UNINITIALIZED` and `FAILED` states and its error string; `Initialize`/`BeginCompilation` become `void` with transition asserts; `CompleteCompilation` asserts a valid target. `LazyCallSiteRegistry::Register` validates sites with asserts and maps `bad_alloc` to `RuntimeErrorKind::OutOfMemory` instead of rolling back.
- Existing `CJC_ASSERT`/`assert` sites in `src/JIT` convert to `JIT_ASSERT`.

Verified producer contract for the return-value assert: `GetReturnValue` is always a `LocalVar` created by the translator (`include/cangjie/CHIR/IR/Value/Value.h:609`, `src/CHIR/AST2CHIR/ASTPackage2CHIR.cpp:955`), `ValueNumerator` numbers every local var, and `TrivialStackRegalloc` assigns every numbered value a frame slot.
