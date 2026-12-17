# JIT error-handling audit

Summary: Only environment and bootstrap failures need real error returns in the JIT; the remaining failure plumbing (42 failure kinds, ~128 `Fail` sites, ~40 bool/optional/Result returns) guards JIT bugs and unsupported constructs and can become fatal checks.

Question (2026-11-27): which functions still require error handling as return values and frequent checks, given the position that JIT failures are bugs to be asserted, not user problems?

## Boundary facts

- Sole external consumer: `src/FrontendTool/FrontendTool.cpp:168-172` constructs `X86_64Compiler`, calls `Run(package, std::cout)` and returns `static_cast<bool>(std::cout)`; nothing outside `src/JIT` recovers from a failure.
- Lazy compilation already terminates on any failure: `src/JIT/X86_64/Compilers/Function/CompileFunctionStub.cpp:61-65` (`ResolveAndPatch`) prints and calls `std::abort()`.
- `CJC_ASSERT` compiles to `static_cast<void>(f)` under `NDEBUG` without `CMAKE_ENABLE_ASSERT` (`include/cangjie/Utils/CheckUtils.h:54`); `CMakeLists.txt:265` adds `-DNDEBUG` for non-Debug builds.
- 13 of 42 `JitFailureKind` values have no references and 14 more have exactly one; `CompileToAddressImpl` (`src/JIT/X86_64/Compilers/Function/CompileFunction.cpp:69-72`) flattens every failure to `GetJitFailureMessage`, and `JitFailure::expressionKind` is recorded but never printed.
- Runtime symbol table (`src/JIT/Runtime/RuntimeFunctions.inc`): 12 required entries loaded at initialization, 21 optional entries resolved on first use and able to fail with `SymbolNotFound`.

## Functions that keep real error returns

| Function | Reason |
|---|---|
| `X86_64Compiler::Create`, `Close`, `ConfigureRuntime`, `ConfigureStackGrowth`, `ValidateUserMain`, `ValidatePackageInitializers` | User environment: `CANGJIE_HOME`, `cjStackGrow`, main signature, package initializers. |
| `JitRuntime::Create`, `Close`, `CloseOrTerminate`; `JitRuntimeBindings::Initialize`, `Close`, `FailInitialization` | `dlopen`/`dlsym`/`InitCJRuntime`/`LoadCJLibraryWithInit` failures; initialization rollback. |
| `JitRuntimeBindings::Resolve`, `EnsurePackage` | `PackageLibraryNotFound`/`SymbolNotFound` are library-installation problems. |
| `LazyCallSiteRegistry::Register` (at audit time) | `bad_alloc` rollback; became `void` under the approved out-of-memory rule (see decisions). |
| `ValueNumeration::GetId`, `RegisterAllocation::GetAllocationSlot`, `Liveness::Contains`, `InterferenceGraph::Contains`/`Interferes` | Legitimate negative answers of lookups and predicates, not failures. |

## Functions whose returns and checks are JIT bugs — approved for fatal checks

`FunctionContext::Fail`/`GetFailure` plus `JitFailure.h`/`JitFailures.inc`; `MemoryUtils::Move`/`StoreConstant`; `TypeInfoEmitter::LoadTypeInfo`/`StoreTypeInfos`; `SafepointRecorder::Record`; `ExceptionLandingEmitter::Emit`/`GetExceptionTypes`; `FunctionContext::Prepare`/`InitializeAssembler`/`GetHiddenTypeInfoOffset`/`GetBlockLabel`; `StackFrameUtils::GetFrameSize`/`GetSlotOffset`/`GetIncomingArgumentOffset`; `RegisterUtils::Get64BitRegister`/`GetArgumentSimdRegister`; `BinaryUtils::PatchU32LE`; `FunctionMetadata::Serialize` and its encode/validate helpers; `FunctionRecord::Initialize`/`BeginCompilation`/`CompleteCompilation` state checks; `FunctionResolver::Resolve` failure branches; `CompileFunction::CompileToAddress`/`Publish`/`AllocateCode`/`GetCodeSize`/`GetFrameSize`/`PrepareMetadata`/`WriteMetadata`/`RegisterLazyCallSites`/`SaveReturnValue`/`SaveParameters`/`SaveParameter`/`SaveHiddenTypeInfo`/`SaveHiddenTypeInfoLocation`; `CompileFunctionStub::SupportedSignature` false branches and `MakeResolverStub` null; `X86_64Compiler::CompileUserMain` optional. About 100 of the 128 `Fail` sites; the rest are imported-symbol lookups (stay errors) and unreachable branches deleted outright.

## Decisions (approved by the user, 2026-11-27)

1. Bug checks become an always-on JIT-local fatal check instead of release-no-op `CJC_ASSERT`; existing `CJC_ASSERT`/`assert` sites in `src/JIT` convert to it.
2. The runtime symbol table resolves eagerly at initialization (every entry required); the generated `Get*` accessors return raw pointers and their `Result` wrappers are deleted.

Correction recorded afterwards: `SymbolResult` stays for `JitRuntimeBindings::Resolve` — imported functions, global variables and type templates are only known during compilation and cannot be eagerly resolved.

Follow-up: Gate 2 code shape presented 2026-11-27; decision recorded in `arch/jit-failure-policy.md`.
