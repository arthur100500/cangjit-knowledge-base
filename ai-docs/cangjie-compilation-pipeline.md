# Cangjie compilation pipeline and JIT deferral points

Where does Cangjie spend work before execution, and which work can move to first use without changing language or runtime behavior?

## Pipeline at a glance

This follows the **CJNative source-to-executable path** in `cangjie_compiler` and the **standalone x86-64 JIT** in `cangjie-jit-standalone`. The JIT branch starts with the same frontend; it does not consume the AOT branch's LLVM bitcode. Boxes show observed behavior, not proposals. Dashed arrows show artifact flow or the LTO alternative.

```mermaid
flowchart TD
    Source[".cj files + compiler options"] --> Parse["Driver and plugin setup<br/>Lex, parse, conditional compilation"]
    Parse --> Imports["Package imports, macro expansion<br/>and optional incremental AST diff"]
    Dep["Dependency .cjo files<br/>and macro libraries"] -.-> Imports
    Imports --> Sema["Sema: name resolution, inference,<br/>type checking and diagnostics"]
    Sema --> Post["Desugar, instantiate generics,<br/>overflow policy, symbol mangling"]
    Post -. serialize AST .-> Cjo[".cjo for downstream imports<br/>Normal AOT / standalone frontend"]
    Post --> Raw["AST → CHIR: declarations,<br/>initializer order and bodies"]
    Raw --> Ready["CHIR: canonicalize, check rules, optimize,<br/>convert closures, evaluate constants"]
    Ready -. explicit emit .-> ChirFile["Serialized CHIR<br/>Raw output can stop earlier"]
    Ready --> Aot["AOT: CHIR → LLVM IR + metadata<br/>Serialize to .bc"]
    Aot --> Opt["Patched LLVM opt"]
    Opt --> Llc["Patched LLVM llc → .o"]
    Llc --> Link["Platform linker / archiver<br/>Executable, shared or static library"]
    Opt -. link-time codegen .-> Link
    Link --> Native["Executable: runtime start →<br/>package init → user main"]
    Ready --> Setup["Standalone JIT: publish supported classes<br/>and compile user main"]
    Setup --> Execute["Run main as a Cangjie task"]
    Execute -->|first call via local stub| Materialize["Lower one CHIR body, emit x86-64<br/>and publish code + metadata"]
    Materialize -->|resume call; reuse target| Execute
```

**Current boundary:** first-call JIT defers machine code for cold local functions, not their parsing, semantic checks, or CHIR body generation. Class publication is also on the standalone startup path.

## What runs at each boundary

1. **Driver and parse.** `cjc` normally runs the frontend in-process, then invokes a backend job. `cjc-frontend` selects a frontend-only entry point. The frontend walks `CompileStage` in enum order until the requested stage or a failure; the normal request is `CHIR`, followed separately by codegen and result saving. Source files are lexed and parsed before conditional compilation, import resolution and macro expansion. Macro expansion can change declarations seen by Sema. Incremental mode adds AST diff and cache reuse; parallel work is still eager work. [1–2]
2. **Sema and package interface.** The full strategy desugars before type checking. After Sema it desugars again, runs generic instantiation and post-instantiation desugaring, applies the overflow policy if configured, and mangles declarations. Normal `.cjo` output serializes the AST through `ImportManager::ExportAST` **before** the main CHIR pass. A `.cjo` is compiler input for another package, not the native library that satisfies its calls. The common-platform CHIR output mode instead saves its `.cjo` at result saving, after CHIR has updated dependency information. [2–3]
3. **CHIR construction.** `ToCHIRPackage` collects top-level declarations, sorts and cycle-checks global initializers, and creates nominal/function signatures before translating initializers and selected bodies. The split exists in code, but the normal path finishes the selected bodies as a batch, serial or parallel. It is not a request-driven body store. Normal translation also tears down frontend AST resources; moving this boundary earlier would require retaining an owned representation of work still to be done. [4]
4. **CHIR postprocessing.** The main path runs CHIR plugins when configured, canonicalizes (including vtables, virtual/mutating wrappers, member offsets and memory regions), and runs rule checks. These include definite initialization and rules enforced by constant propagation. It then runs its optimization stage, closure conversion, configured constant evaluation, replacement of source-backed imports with external symbols, annotation checking, and final instrumentation/FFI wrapping and verification as configured. Annotation computation can also run a separate preparatory CHIR path. Explicit raw/optimized CHIR emission cuts the pipeline at different points; a raw dump is not equivalent to checked, lowered CHIR. [4–5]
5. **AOT and runtime.** Codegen partitions CHIR into one or more subpackages, emits LLVM modules and writes frontend `.bc`. The normal driver runs `opt` and `llc` per bitcode input, then invokes the target linker or archiver. LTO skips `llc`: the linker runs native codegen and late Cangjie passes such as safepoint placement and statepoint rewriting. The default LTO static-library path stops at bitcode. On Linux x86-64, the startup constructor registers or queues the image; that is separate from executing initializers. Runtime startup makes image metadata such as static GC roots and types available. Then `cj_entry` runs the package initializer (imports, runtime preinit, annotation factories, local initializers) before user `main`. [6–7, 12]
6. **Existing JIT forks.** The standalone frontend retains the live CHIR context. Its runner publishes supported class records/dispatch tables, materializes user `main`, and runs it directly as a task. It does **not** run the native `cj_entry` sequence for its own package; imported native packages use the runtime's load-and-init path. Native symbols can resolve while emitting their caller or publishing class slots. For local targets, `FunctionRegistry::Request` can supply a stub without compiling its body; first resolution compiles and caches the target. The separate integrated `cangjit --jit` fork also branches **after** `Compile(CHIR)`, bypasses LLVM codegen, and skips `.cjo` saving in that mode. See the [standalone JIT diagram](../arch/standalone-compilation-pipeline.md) for per-function lowering. [8–9]

**Already demand-driven, but not at runtime:** CJO declaration loading follows the import-package closure; it does not fetch individual body records on a call. A `.cjo` may contain selected bodies (for example `const` or inline functions), not all source bodies. Sema can synthesize an unresolved declaration when another check needs its inferred type, but still walks the package. Generic specialization is keyed by declaration and type arguments and driven by **static** typed uses/layouts, not executed calls. [11]

## Where to make it lazier

The proposals below preserve eager compile-time diagnostics unless explicitly described otherwise. Their value is unmeasured; choose the next cut from startup profiles rather than stage names.

| Candidate seam | Work that could move later | What must be ready first |
| --- | --- | --- |
| **1. Runtime class setup** — first experiment if class publication dominates | Publish type records and method stubs for classes actually needed, rather than all supported local classes. Separately measure native library/symbol resolution during publication and caller emission before moving any of it to first execution. | Before allocation, dispatch, type tests, reflection or an ABI operation that needs the layout: publish stable type identity, field/GC layout and inherited slots. A vtable can hold a stub; it need not hold a compiled body. If deferring imported symbols, preserve library initialization and symbol identity. |
| **2. Checked CHIR → JIT** — keep the current function boundary | Delay first-tier lowering and native emission until the stub fires, as today. Compile hot bodies at a higher tier only if runtime profiles justify it. Move only truly optional optimizer work, not correctness or ABI transforms. | Keep callable ABI and target addresses stable for direct, indirect and virtual calls. Code, relocations and runtime-visible frame/GC/exception metadata must be complete before an entry becomes callable. Coordinating concurrent first calls is new work: the standalone registry assumes single-threaded compilation and resolution. |
| **3. Package CHIR → body store** — if frontend work dominates | Initially cache checked CHIR by package for repeat launches. To save cold-body materialization, design an indexed form with eager declarations and on-demand body decoding; package caching alone is not body laziness. | Invalidate on compiler/format, source and semantic dependencies, target, flags and macro/plugin inputs. Keep init order, layouts and exported symbols discoverable without visiting every body. Retain the body and its dependencies until every generated caller is safe. |
| **4. Typed AST → CHIR body** — larger compiler change | Reuse the signature/body split. Lower and transform a selected body, or a mutually dependent group, when its JIT stub needs it. | First separate package-level checks and facts from body-local lowering. Close over initializers, const evaluation and annotations, generated wrappers, captures, imported templates and any package-wide plugins or optimization assumptions. Retain typed AST or an owned equivalent; the current frontend destroys it. Skipping CHIR-based diagnostics for uncalled code is a semantic change. |
| **5. Parse/Sema → body on demand** — last resort | Index declarations or defer parsing/checking bodies in a distinct execution mode. | Name lookup, inferred signatures, overloads, inheritance, macros, and generic/layout dependencies may need those bodies. An error in an uncalled function must still be diagnosed in a `cjc`-compatible mode. Do not equate delayed compilation with delayed validation. |

**Two orderings to preserve.** Register package state (including static root slots and required types) before dependent code uses it; preserve the order of initializer side effects. Then, for each function, install a runtime-discoverable descriptor before exposing its body. The standalone JIT installs the descriptor and entry-relative link with the code. The LLVM patch has an MCJIT lowering hook, but that hook alone does not provide in-memory package registration or initialization. [7–8, 10, 12]

## How to choose the first cut

- **Instrument the existing seam.** Use `--profile-compile-time` for the frontend; measure CHIR-ready → class publication → main body installed → first user code separately. Also count types published, stubs created, bodies materialized, and time in first-call resolution; report cold-start and warm-call time separately.
- **Isolate the candidates.** Compare packages with the same hot path but many unused functions, then many unused classes. Add a profile that calls cold virtual/indirect targets. Compare the same program in cold and warm cache runs if testing a CHIR store. Check peak memory and first-call latency as well as startup time: moving work can create a pause without reducing total work.
- **Gate on behavior, not just speed.** Compare against AOT on supported programs: diagnostics for invalid unreachable code, cross-package initializer side effects and order, inherited dispatch slots, generic/hidden arguments, exception unwinding and GC with live references across the first lazy call. Exercise recursion and, before claiming thread safety, two runtime threads hitting the same cold stub. Keep an eager comparison path for each experiment.

## Source landmarks

Paths are relative to the named sibling checkout. Line numbers identify the inspected stage boundaries; this is a source trace, not a benchmark or a claim of full JIT parity.

1. **`cangjie_compiler`** — `src/main.cpp:75–96`; `src/Driver/Driver.cpp:209–265`; `src/FrontendTool/FrontendTool.cpp:49–68,139–155` (including early stop modes).
2. **`cangjie_compiler`** — `include/cangjie/Frontend/CompilerInstance.h:43–60`; `src/Frontend/CompilerInstance.cpp:190–206,267–288,693–764`; `src/Frontend/CompileStrategy.cpp:615–645`.
3. **`cangjie_compiler`** — `src/FrontendTool/DefaultCompilerInstance.cpp:177–208,308–334`; `.cjo` schema: `schema/CjoFormat.fbs`.
4. **`cangjie_compiler`** — `src/Frontend/CompilerInstance.cpp:982–1040`; `src/CHIR/AST2CHIR/AST2CHIR.cpp:397–480,550–587`; `src/CHIR/CHIR.cpp:1322–1395`.
5. **`cangjie_compiler`** — `src/CHIR/CHIR.cpp:630–665,1062–1204,1284–1319`. Notably, the frontend's type-check action runs through CHIR, not just Sema.
6. **`cangjie_compiler`** — `src/CodeGen/EmitPackageIR.cpp:565–617`; `src/FrontendTool/DefaultCompilerInstance.cpp:252–292`; `src/Driver/Backend/CJNATIVEBackend.cpp:143–208,275–356`.
7. **`cangjie_compiler`** — `src/CodeGen/CJNative/EmitPackageIR.cpp:204–296` (`GenerateEntryFunction`, `EmitMain`); `src/CodeGen/CJNative/CJNativeGenMetadata.cpp:791` (`GenerateReflectionMetadata`).
8. **`cangjie-jit-standalone`** — `src/FrontendBindings/CompilerFrontend.cpp:95–120`; `src/Codegen/Runner.cpp:19–45`; `src/Runtime/CangjieRuntime.cpp` (`PublishClasses`); `src/Runtime/NativePackageLoader.cpp`; `src/Context/FunctionRegistry/FunctionRegistry.cpp:7–38`; `src/Codegen/Function/PublishFunction.cpp:7–25`.
9. **`cangjit`** — `src/FrontendTool/FrontendTool.cpp:118–125,156–184`; `src/FrontendTool/DefaultCompilerInstance.cpp:316–324`.
10. **`cangjie_runtime`** — `runtime/src/ObjectModel/MFuncdesc.inline.h:47–52` (descriptor lookup from function start PC). **`cangjie_compiler`** — `third_party/llvmPatch.diff` (`CangjieGC`, `cj-stack-grow`, `CJMetadataInfo`, `emitCangjieStackMaps`); profiling flag in `include/cangjie/Option/Options.inc:343`.
11. **`cangjie_compiler`** — `src/Parse/ParseDecl.cpp:2110–2178,2447–2494` (eager blocks); `src/Modules/CjoManager.cpp:334–406` (import closure); `src/Sema/TypeCheckUtil.h:111–118` and `src/Sema/TypeChecker.cpp:2196–2243` (on-use synthesis and sweep); `src/Sema/GenericInstantiation/GenericInstantiationManagerImpl.cpp:494–558,608–639,1007–1101`; `src/Modules/ASTSerialization/ASTWriter.cpp:185–239,564–632` (selected body export).
12. **Linux x86-64 startup** — `cangjie_runtime/runtime/src/arch/x86_64_linux/Cjstart.S:8–85`, `runtime/src/LoaderManager.cpp:109–142,175–187`, and `runtime/src/Loader/BinaryFile/CjFile/CjFile.cpp:110–188`; `cangjie_compiler/src/CHIR/AST2CHIR/GlobalVarInitializer.cpp:837–858`; LTO and MCJIT in `cangjie_compiler/third_party/llvmPatch.diff:54852–54881,52806–52844`.
