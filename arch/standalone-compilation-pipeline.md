# Standalone JIT: CHIR packages to execution

This diagram follows the standalone x86-64 JIT, not the AOT backend. Solid arrows show phase order or runtime control flow. Dashed arrows show data dependencies, address publication, or the handoff from running code back to the compiler.

```mermaid
flowchart TD
    subgraph Startup["1 · Prepare the program"]
        Packages["CHIR packages: functions, classes and block groups"] --> Entry["Runner: locate the user main function"]
        Entry --> Candidates["PublishClasses: collect supported local class definitions"]
        Candidates --> ResolveTypes["Resolve field types and immediate superclasses; reject unsupported dependencies"]
        ResolveTypes --> ClassTables["Build class records and root-to-leaf dispatch tables from CHIR slots"]
        ClassTables --> SerializeClasses["Serialize TypeInfo, field offsets, GC layouts and ExtensionData; assign runtime UUIDs"]
        SerializeClasses --> Materialize["FunctionRegistry: materialize main eagerly"]
    end

    subgraph Analysis["2 · Lower and analyze one CHIR function"]
        Signature["LowerSignature: lower parameters and result; add hidden ABI parameters"]
        Signature --> Body["LowerBody: build CFG, exceptional edges, defs, uses and clobbers"]
        Body --> Number["ValueNumerator: assign IDs to parameters, locals and frame storage"]
        Number --> Live["LivenessAnalysis: solve live sets across the CFG and at instructions"]
        Live --> Interference["InterferenceGraphBuilder: derive interference from liveness"]
        Interference --> Placement["StackRegAlloc: assign aligned frame slots; no general register allocation"]
        Signature --> ABI["System V calling convention: incoming registers, stack arguments and return location"]
        ABI --> Context["FunctionContext: signature, placement, liveness, labels and AsmJit state"]
        Placement --> Context
    end

    subgraph Emission["3 · Emit x86-64 and runtime metadata"]
        Prologue["Prologue: establish frame, check stack growth, initialize root fields and store incoming arguments"]
        Prologue --> Blocks["EmitBody and CompileBlock: bind block labels and dispatch lowered instructions"]
        Blocks --> Ordinary["Memory, math, control and class operations"]
        Blocks --> Direct["CompileApply: resolve direct target and hidden type arguments"]
        Blocks --> Virtual["CompileInvoke: emit receiver TypeInfo lookup and introducing-class slot loads"]
        Blocks --> Exception["Exception and intrinsic emission: runtime calls and landing pads"]
        Direct --> Common["CallEmission: place arguments and returns, emit call, restore outgoing stack space"]
        Virtual --> Common
        Ordinary --> Epilogue["Epilogue: place return value, restore frame and return"]
        Common --> Epilogue
        Exception --> Epilogue
        Prologue -. entry stack-growth check .-> Record["SafepointRecorder and ExceptionEmission: build stack maps and call-site records"]
        Common -. call sites .-> Record
        Exception -. runtime call sites .-> Record
        Ordinary -. allocation and other tracked runtime calls .-> Record
        Epilogue --> Finalize["Finalize exception ranges and landing pad offsets"]
        Record -. metadata .-> Finalize
        Finalize --> Image["PublishFunction: append native descriptor and patch its 4-byte relative link before entry"]
        Image --> Install["AsmJit installs executable code; FunctionRegistry caches the entry address"]
    end

    subgraph Execution["4 · Run the program and compile on demand"]
        Task["Runner: start main as a Cangjie runtime task"] --> Run["Execute generated instructions"]
        Run --> CallKind{"Which target does the call use?"}
        CallKind -->|Imported symbol| Native["Call the existing native function"]
        CallKind -->|Compiled local entry| Cached["Call the installed JIT body"]
        CallKind -->|Lazy local entry| Stub{"Lazy stub: is the body installed?"}
        Stub -->|Yes| Tail["Jump to the body with original arguments"]
        Stub -->|No| Resolve["Preserve incoming register arguments; call the JIT resolver through the Cangjie-to-native bridge"]
        Resolve --> Restore["After compilation: restore registers and keep stack arguments in place"]
        Restore --> Tail
        Native --> Run
        Cached --> Run
        Tail --> Run
        Run --> Result["Runner: retrieve task result, release task and return the exit code"]
    end

    TypeRegistry["TypeRegistry: cached sizes, alignments, inherited field offsets and reference offsets"]
    Loader["NativePackageLoader: load runtime packages and resolve mangled function/type names"]
    LazyEntries["FunctionRegistry::Request: return compiled entry or create/reuse a lazy stub"]
    RuntimeMetadata["Cangjie runtime: allocation and subtype checks use TypeInfo; GC, stack growth and unwinding use function metadata"]

    Materialize --> Signature
    Context --> Prologue
    Install -->|Initial main entry| Task
    Resolve -. compile the requested function .-> Signature
    Install -. resolved lazy target .-> Restore
    TypeRegistry -. layout .-> Candidates
    TypeRegistry -. ABI shape .-> Signature
    TypeRegistry -. frame size and root offsets .-> Placement
    Live -. live values .-> Record
    Context -. frame locations .-> Record
    ResolveTypes -. native types .-> Loader
    Direct -. imported target .-> Loader
    Direct -. local target .-> LazyEntries
    ClassTables -. local method entries .-> LazyEntries
    LazyEntries -. stub or installed address .-> Stub
    SerializeClasses -. dynamic class tables .-> Virtual
    SerializeClasses -. class records .-> RuntimeMetadata
    Install -. function descriptors .-> RuntimeMetadata
```

Only `main` is compiled eagerly. Publishing class metadata can create method stubs, but it does not compile their bodies. An override replaces the entry in the introducing class’s slot; an indirect call uses the receiver’s dynamic type to choose the table. `super` calls remain direct.

Source landmarks in `cangjie-jit-standalone`: `src/Codegen/Runner.cpp`, `src/Runtime/CangjieRuntime.cpp`, `src/Context/FunctionRegistry/FunctionRegistry.cpp`, `src/Codegen/Function/CompileFunction.cpp`, `src/Codegen/Function/PublishFunction.cpp`, and `src/Codegen/Function/CompileFunctionStub.cpp`.
