globalThis.typeMetadataRecords = [
  {
    id: 'module-image',
    title: 'Module publication and pointer fixups',
    status: 'Active for local classes and interfaces; other record families are serializer-only',
    what: 'A writable process-local buffer holding native records and their payloads. ModuleMetadata is a logical input, not a byte header, loader registration record, or relocatable file format.',
    why: 'Local TypeInfo and dispatch records can refer to each other before their final addresses are known. Using the native layout lets JIT code and runtime helpers use those records alongside types already provided by the SDK.',
    runtime: [
      'Runner calls PublishClasses before materializing main.',
      'Resolve candidate payloads, field types, superclasses, and interfaces. Propagate rejection through local dependencies, then compact the surviving local indices.',
      'Build local TypeInfo and inner ExtensionData, reserve the native records, then write their payloads.',
      'Fix each local absolute pointer to final buffer base + target offset; keep the image writable and at that address.',
      'Patch Option<Class> field-type slots to runtime-created instance types, then call TypeInfo::GetUUID() for every emitted TypeInfo.'
    ],
    model: 'Logical: ModuleMetadata { TypeInfo types[]; TypeTemplate templates[]; ExtensionData extensions[]; /* other records and lists */ };\nLogical: TypeRef = LocalTypeIndex | RuntimeTypeAddress;\nLogical: TemplateRef = LocalTemplateIndex | RuntimeTemplateAddress;\nNative image: aligned native records and payloads, no top-level header.\nNative fixup: (field_offset, target_offset) -> u64(base + target_offset).',
    encoding: [
      { at: '1: records first', width: '96 × T, 64 × G, 40 × E bytes', field: 'TypeInfo → TypeTemplate → ExtensionData', meaning: 'Zero-filled arrays reserved in that order, aligned to 16, 16, and 8 bytes respectively.' },
      { at: '2: record payloads', width: 'variable', field: 'Extension → template → type payloads', meaning: 'Write extension tables, then template reflection and payloads, then concrete type reflection and payloads, each in input vector order.' },
      { at: '3: trailing record families', width: 'variable', field: 'TypeExt → PackageInfo', meaning: 'Write TypeExt records, then packages and their reflection payloads.' }
    ],
    notes: [
      'All offsets below are bytes unless explicitly labeled as bits. Fixed-width encoded integers and references are little-endian. abs64 means an absolute 8-byte address; rel64 is signed target − address of that reference field, not target − record start. Absent optional references are zero.',
      'Local indices become offsets in the appropriate array and are queued for absolute fixup. Nonzero external runtime addresses are written unchanged. Relative references are written directly and may point backward.',
      'Metadata strings are NUL-terminated (embedded NUL is rejected). Pointer arrays use packed 8-byte words; only explicitly terminated arrays end in a null word. Reservations and alignment padding start zero.',
      'Publication selects nongeneric classes/interfaces with supported layouts and dependencies. Local-region types, auto-env types, finalizers, and unsupported parents are excluded. Outside the local set, only core Object is an eligible superclass; supported imported field and interface types can still be resolved natively.',
      'ResolveClass returns the retained emitted pointer for a published local class, rejects a known unsupported local class, and defers imported classes to native package loading and mangled-name TypeInfo lookup. Imported native package initialization is handled by LoadCJLibraryWithInit, not by this image.',
      'The buffer belongs to CangjieRuntime and must not grow or relocate after fixup. Runtime shutdown precedes release of the local image and imported package metadata. GetUUID is the publication handoff in this path; the JIT does not issue a bulk module-registration call.'
    ],
    sources: ['src/Codegen/Metadata/ModuleEncoding.cpp:17', 'src/Codegen/Metadata/NativeEncoding.h:29', 'src/Codegen/Metadata/References.h:8', 'src/Runtime/CangjieRuntime.cpp:50', 'src/Runtime/CangjieRuntime.cpp:379', 'src/Runtime/CangjieRuntime.cpp:385', 'src/Runtime/NativePackageLoader.cpp:70', 'src/Runtime/NativePackageLoader.cpp:116', 'src/Codegen/Runner.cpp:19', 'src/Utils/BinaryUtils.h:62']
  },
  {
    id: 'module-output-lists',
    title: 'Out-of-band module lists',
    status: 'Type address list active; other lists serializer-only in standalone',
    what: 'The serializer returns host-side vectors separate from the byte buffer: record addresses, selected extensions, generic-instance address lists, static root slots, initializer entries, and detached function metadata.',
    why: 'A caller can find records and collect potential registration inputs without scanning the native image. Returning a list does not itself register it with the runtime.',
    runtime: [
      'Finish absolute image fixups, then turn record offsets and local indices into addresses for the return vectors.',
      'Standalone PublishClasses submits only its local concrete TypeInfo and inner ExtensionData inputs, then uses the returned type addresses for Option patching, UUID calls, and local lookups.',
      'There is no standalone handoff of the other lists to a module registrar; executable function descriptors use separate function publication.'
    ],
    model: 'Out of band (host-side, not encoded): NativeModuleMetadata { vector<address> types, templates, outerExtensions, typeExtensions, staticGenericInstances, reflectionGenericInstances, packages, rootSlots; vector<CodeAddress> initializers; vector<NativeFunctionMetadata> functions; /* private byte buffer */ };\nNativeFunctionMetadata { CodeAddress entry; vector<u8> descriptor; };',
    encoding: [
      { at: 'types / templates', width: 'one address per record', field: 'Concrete / template records', meaning: 'Final base plus the reserved offset, in input order within each family.' },
      { at: 'outerExtensions', width: 'one address per selected index', field: 'Selected ExtensionData', meaning: 'Resolves indices into the extension array; does not list every inner extension.' },
      { at: 'typeExtensions / packages', width: 'one address per record', field: 'TypeExt / PackageInfo', meaning: 'Final base plus record offset, in input order.' },
      { at: 'staticGenericInstances / reflectionGenericInstances', width: 'one address per index', field: 'Two independent concrete-instance lists', meaning: 'Each local index looks up an entry in the published type address vector.' },
      { at: 'rootSlots', width: 'one address per slot', field: 'Static reference storage', meaning: 'Each address must be nonzero and 8-byte aligned. It is the writable slot address, not the reference value stored in it.' },
      { at: 'initializers', width: 'one code address per entry', field: 'Initializer sequence', meaning: 'Copied in invocation order; the serializer does not call the addresses.' },
      { at: 'functions', width: 'entry + variable bytes per function', field: 'Detached descriptor', meaning: 'Serialized with the selected stack-growth mode and resolved local type address vector, but not installed at the entry by this path.' }
    ],
    notes: [
      'A detached descriptor would need to be copied to writable storage within rel32 reach of entry − 4, with a link installed separately. Actual standalone functions put that link and their descriptor in the AsmJit image.',
      'Native package initialization is distinct from the serializer’s initializer vector. Inner extension lists are reached through TypeInfo or TypeTemplate, not registered through the outer-extension vector.'
    ],
    sources: ['src/Codegen/Metadata/ModuleMetadata.h:10', 'src/Codegen/Metadata/ModuleEncoding.cpp:75', 'src/Runtime/CangjieRuntime.cpp:425', 'src/Codegen/Function/PublishFunction.cpp:7']
  },
  {
    id: 'type-info',
    title: 'TypeInfo — concrete type',
    status: 'Active for supported local classes and interfaces; additional fields are serializer capabilities',
    what: 'A 96-byte concrete type descriptor, aligned to 16 bytes, that describes an instance payload (or an element for an array kind), its references, fields, and type relationships.',
    why: 'The runtime needs a native type identity and payload size for allocation, the collector needs reference locations, and generated class dispatch uses the inner-extension list.',
    runtime: [
      'Build the size, alignment, field offsets, reference offsets, and superclass from the supported CHIR layout.',
      'Serialize the TypeInfo and its payload arrays, resolve local addresses, and patch Option<Class> field entries.',
      'Hand each address to TypeInfo::GetUUID(). Class allocation resolves a TypeInfo and calls CJ_MCC_NewObject with align8(runtime instance payload size) + 8 for the object header.',
      'Class virtual calls read the receiver’s TypeInfo and follow its inner extension list; native imported types enter through runtime lookup instead of serialization.'
    ],
    model: 'Logical: TypeInfo { name; kind; flags; size; alignment; GcLayout refs; FieldLayout fields[]; TypeRef args[]; optional sourceGeneric, finalizer, superclass, componentType; ExtensionIndex inner[]; optional reflection; };\nNative: TypeInfo { abs64 name; u8 kind, flags; u16 fields; u32 size; u64 gc; u32 uuid; u8 alignment; i8 args; u16 inherited; abs64 offsets, genericOrFinalizer, arguments, fieldTypes, superOrComponent, innerExtensions, mtable, reflection; };',
    encoding: [
      { at: '0', width: '8', field: 'Name', meaning: 'abs64 to NUL-terminated type name.' },
      { at: '8', width: '1', field: 'Kind', meaning: 'u8 runtime kind; local class 0x80, interface 0x81.' },
      { at: '9', width: '1', field: 'Flags', meaning: 'u8; the local producer sets 0x01 for a payload with reference fields, otherwise zero.' },
      { at: '10', width: '2', field: 'Field count', meaning: 'u16 count of physical fields; sizes both field arrays.' },
      { at: '12', width: '4', field: 'Size', meaning: 'u32 instance payload bytes, or element bytes for an array kind. No object header in this size.' },
      { at: '16', width: '8', field: 'GC layout word', meaning: 'Zero, tagged inline bitmap, or absolute pointer to the external bitmap.' },
      { at: '24', width: '4', field: 'UUID', meaning: 'Runtime-owned; the writer leaves it zero.' },
      { at: '28', width: '1', field: 'Alignment', meaning: 'u8 nonzero power of two.' },
      { at: '29', width: '1', field: 'Type-argument count', meaning: 'i8, so the writer accepts counts 0–127.' },
      { at: '30', width: '2', field: 'Inherited extension count', meaning: 'u16 length of the inherited prefix in the inner list; at most list length and less than 0x4000.' },
      { at: '32', width: '8', field: 'Field offsets', meaning: 'abs64 to a 4-byte-aligned array of u32 payload-relative offsets, or zero when absent.' },
      { at: '40', width: '8', field: 'Source generic or finalizer', meaning: 'abs64 to the originating TypeTemplate or finalizer entry; they are mutually exclusive.' },
      { at: '48', width: '8', field: 'Type arguments', meaning: 'abs64 to an array of absolute TypeInfo pointers, or zero when empty.' },
      { at: '56', width: '8', field: 'Field types', meaning: 'abs64 to an array of absolute TypeInfo pointers, one per field; Option patching changes individual array slots.' },
      { at: '64', width: '8', field: 'Superclass or component type', meaning: 'abs64 to TypeInfo; the same word cannot hold both.' },
      { at: '72', width: '8', field: 'Inner extensions', meaning: 'abs64 to an array of absolute ExtensionData pointers with a trailing null, or zero when empty.' },
      { at: '80', width: '8', field: 'Runtime method table', meaning: 'Runtime-owned; the writer leaves it zero.' },
      { at: '88', width: '8', field: 'Reflection', meaning: 'abs64 to ordinary reflection or EnumInfo, or zero.' }
    ],
    notes: [
      'For field i, read the u32 offset at offsets + 4*i and the type pointer at fieldTypes + 8*i. Class field access adds the 8-byte object header after the payload-relative offset has been determined.',
      'The standalone producer does not emit array or generic-instance TypeInfo, finalizers, or reflection. Native runtime TypeInfo can still appear in its pointers, notably core Object and Option<Class>.'
    ],
    sources: ['src/Codegen/Metadata/TypeEncoding.cpp:54', 'src/Codegen/Metadata/NativeEncoding.h:8', 'src/Runtime/CangjieRuntime.cpp:26', 'src/Runtime/CangjieRuntime.cpp:215', 'src/Runtime/CangjieRuntime.cpp:425', 'src/Codegen/Expression/Memory/CompileAllocate.cpp:17', 'src/Machine/MemoryUtils.cpp:269', 'src/Codegen/Expression/Call/CompileInvoke.cpp:60']
  },
  {
    id: 'option-field-fixup',
    title: 'Option<Class> field-type fixup',
    status: 'Conditional — applied to supported local classes with Option<Class> fields',
    what: 'A post-serialization replacement of a concrete TypeInfo field-type pointer. The field’s native metadata ends up naming the runtime’s Option<Class> instance even though its heap storage is a nullable class pointer.',
    why: 'The runtime needs the declared field type, but the object layout and collector must still use the compact one-word representation.',
    runtime: [
      'Lay out the class field using the payload class’s reference size, alignment, and GC bit; resolve its local or imported payload TypeInfo.',
      'Serialize with that payload TypeInfo in the field-type slot, then finish the absolute fixups.',
      'Look up std.core.Option once in the patch pass and call CJ_MCC_GetOrCreateTypeInfo(template, 1, &payloadTypeInfo) for the field.',
      'Overwrite just the field-type array word with the returned runtime address. After all patches, call GetUUID on the emitted TypeInfos.'
    ],
    model: 'Logical field: FieldLayout { TypeRef payloadClass; u32 offset; };\nNative update: abs64 *fieldTypes = read_abs64(typeInfo + 56);\nfieldTypes[i] = runtime_GetOrCreateTypeInfo(optionTemplate, 1, &payloadTypeInfo);',
    encoding: [
      { at: '56', width: '8', field: 'TypeInfo field-types pointer', meaning: 'Read this pointer from the emitted TypeInfo; the pointer itself is not replaced.' }
    ],
    notes: [
      'Write exactly 8 bytes at fieldTypes + 8*i, where i is the physical field index. The field byte offset, GC word, payload size, and heap representation do not change.',
      'The Option instance comes from the native runtime; it is not an emitted local TypeInfo or an instance published through either generic-instance list. Failure to find the runtime template or create the instance is an error.',
      'Heap loads derive the Option tag from nullness and heap stores write only the pointer payload. Stack values retain the tag and payload representation.'
    ],
    sources: ['src/Runtime/CangjieRuntime.cpp:102', 'src/Runtime/CangjieRuntime.cpp:132', 'src/Runtime/CangjieRuntime.cpp:436', 'src/Codegen/Metadata/ModuleEncoding.cpp:8', 'src/Context/TypeRegistry/TypeRegistry.cpp:35', 'src/Utils/TypeUtils.cpp:27', 'src/Runtime/CangjieRuntimeFunctions.inc:47', 'src/Codegen/Expression/Memory/CompileLoad.cpp:36', 'src/Codegen/Expression/Memory/CompileStore.cpp:23']
  },
  {
    id: 'gc-layout-word',
    title: 'TypeInfo GC layout word',
    status: 'Active; inline or external form selected by the highest marked slot',
    what: 'The 8-byte word at TypeInfo + 16 encodes where managed reference words are stored in the payload. This is object/element metadata, not the function stack-map format.',
    why: 'The collector can scan a compact inline map for small reference layouts and follow a pointer for larger ones without enlarging TypeInfo.',
    runtime: [
      'The serializer flattens aligned reference leaves to payload-relative bits, then chooses no bitmap, an inline word, or an external bitmap.',
      'The runtime reads TypeInfo from the object header and fetches its GC word.',
      'The non-array heap visitor skips the object header and visits a reference slot at payload + 8*i for each marked bit i.'
    ],
    model: 'Logical: GcLayout { u32 referenceOffsets[]; };\nNative: u64 gcWord; // 0, tagged inline bits, or absolute bitmap address',
    encoding: [
      { at: '16', width: '8', field: 'GC word', meaning: '0 = no references. Inline: set bit 63 and set bit i for reference offset 8*i, i = 0…62. If any reference needs bit 63 or higher, store the absolute external bitmap address instead.' }
    ],
    notes: [
      'The cutoff tests the highest referenced slot, not the overall payload size. A reference at offset 496 uses inline bit 62; a reference at offset 504 requires the external form.',
      'For an array kind the logical layout is for one element. Standalone emits these maps for local class payloads, not for native arrays.'
    ],
    sources: ['src/Codegen/Metadata/TypeEncoding.cpp:7', 'src/Codegen/Metadata/TypeEncoding.cpp:73', 'src/Codegen/Metadata/TypeMetadata.h:16', 'src/Context/TypeRegistry/TypeRegistry.cpp:35', 'runtime/src/Common/BaseObject.cpp:50', 'runtime/src/ObjectModel/MClass.h:229']
  },
  {
    id: 'gc-external-bitmap',
    title: 'External GC bitmap',
    status: 'Conditional — emitted if a local payload needs slot 63 or above',
    what: 'An out-of-line, 4-byte-aligned bitmap addressed by the TypeInfo GC word.',
    why: 'The inline word reserves bit 63 for its tag; this payload can represent a reference at any supported byte offset without losing that slot.',
    runtime: [
      'Find the largest reference offset and compute the number of bytes needed through its bit.',
      'Write the byte count and bitmap, then fix up the absolute pointer at TypeInfo + 16.',
      'The runtime can read byte j, bit b as a reference at payload offset 8*(8*j + b).'
    ],
    model: 'Logical: GcLayout.referenceOffsets[];\nNative: ExternalBitmap { u32 byteCount; u8 bits[byteCount]; };',
    encoding: [
      { at: '0', width: '4', field: 'Byte count', meaning: 'u32 floor(highest reference offset / 64) + 1; counts bitmap bytes only, not bits, slots, or header bytes.' },
      { at: '4', width: 'byteCount', field: 'Bitmap', meaning: 'For offset o, set byte floor(o/64), bit floor(o/8) mod 8, counting bits from the least significant bit of the byte.' }
    ],
    notes: [
      'There is no inline tag in these bitmap bytes. Slot 63 is bit 7 of bitmap byte 7 (byte 11 from the bitmap record start). The writer ends the bitmap at the last required byte, not at the end of the payload.'
    ],
    sources: ['src/Codegen/Metadata/TypeEncoding.cpp:11']
  },
  {
    id: 'type-template',
    title: 'TypeTemplate — generic recipe',
    status: 'Serializer-only for local records; runtime-owned templates are used by standalone',
    what: 'A 64-byte generic type recipe aligned to 16 bytes. It stores counts, resolver entries, and optional metadata rather than a concrete layout or field TypeInfo array.',
    why: 'The native runtime can resolve field and parent types for a particular set of generic arguments; a reflected template can also preserve generic parameter identities.',
    runtime: [
      'If a logical template with reflection and parameters is supplied, serialize generic parameter and owner records, then reflection.',
      'Write the template header, resolver array, and inner-extension list; fix up local pointers.',
      'Standalone does not publish locally serialized templates. It obtains native templates for Option and RawArray and requests runtime-created concrete instances.'
    ],
    model: 'Logical: TypeTemplate { name; kind; flags; GenericParameter params[]; CodeAddress fieldResolvers[]; optional superclassResolver, finalizer, reflection; ExtensionIndex inner[]; };\nNative: TypeTemplate { abs64 name; u8 kind, flags; u16 fields, parameters; u8 pad0[2]; abs64 fieldResolvers, superclassResolver, finalizer, reflection, innerExtensions; u16 inherited; u8 pad1[6]; };',
    encoding: [
      { at: '0', width: '8', field: 'Name', meaning: 'abs64 to NUL-terminated type name.' },
      { at: '8', width: '1', field: 'Kind', meaning: 'u8 runtime kind.' },
      { at: '9', width: '1', field: 'Flags', meaning: 'u8 flags supplied by the logical template.' },
      { at: '10', width: '2', field: 'Field count', meaning: 'u16 number of field resolver words.' },
      { at: '12', width: '2', field: 'Parameter count', meaning: 'u16 number of generic parameters.' },
      { at: '14', width: '2', field: 'Padding', meaning: 'Left zero.' },
      { at: '16', width: '8', field: 'Field resolvers', meaning: 'abs64 to packed 8-byte code addresses, or zero. Each present entry must be nonzero; these are not concrete TypeInfo pointers.' },
      { at: '24', width: '8', field: 'Superclass resolver', meaning: 'Absolute code address, or zero.' },
      { at: '32', width: '8', field: 'Finalizer', meaning: 'Absolute code address, or zero.' },
      { at: '40', width: '8', field: 'Reflection', meaning: 'abs64 to ordinary reflection or EnumInfo, or zero.' },
      { at: '48', width: '8', field: 'Inner extensions', meaning: 'abs64 to a null-terminated ExtensionData pointer array, or zero for an empty list.' },
      { at: '56', width: '2', field: 'Inherited extension count', meaning: 'u16 length of inherited prefix; cannot exceed list length and must be less than 0x4000.' },
      { at: '58', width: '6', field: 'Trailing padding', meaning: 'Left zero.' }
    ],
    notes: [
      'Generic parameter objects for the declaring type are emitted only when template reflection is present and the parameter list is nonempty. The resolver array is counted, not null-terminated.',
      'For the native Option and RawArray templates used by standalone, the SDK owns the template and resulting instance TypeInfo; neither comes from the local module serializer.'
    ],
    sources: ['src/Codegen/Metadata/TypeEncoding.cpp:103', 'src/Codegen/Metadata/ModuleEncoding.cpp:43', 'src/Codegen/Metadata/NativeEncoding.h:8', 'src/Runtime/CangjieRuntime.cpp:132', 'src/Runtime/NativePackageLoader.cpp:130']
  },
  {
    id: 'extension-data',
    title: 'ExtensionData — dispatch',
    status: 'Active as concrete inner dispatch records; generic targets and outer lists are serializer-only',
    what: 'A 40-byte record aligned to 8 bytes, describing the target and introduced class or interface, plus a method table with optional declaring-type pointers.',
    why: 'Dispatch needs both the entry for a virtual method and the method’s outer TypeInfo, which is passed as a hidden argument.',
    runtime: [
      'For each supported local type, add ancestor tables in root-to-receiver order, excluding Any, followed by collected interface tables.',
      'Resolve imported method entries natively, ask the JIT for local entries or lazy stubs, and place zero in abstract method slots.',
      'Class dispatch reads the low 48 bits of the receiver header, follows TypeInfo + 72 to the indexed extension, then follows ExtensionData + 32 to the table.',
      'Interface dispatch obtains the table and outer type through CJ_MCC_GetMTable and CJ_MCC_GetMethodOuterTI. The selected outer type is passed as the last ABI argument.'
    ],
    model: 'Logical: ExtensionData { TypeTarget target; TypeRef | CodeAddress interfaceType; u32 typeArgumentCount; bool direct, dispatchUpToDate; optional CodeAddress applicability; CodeAddress methods[]; TypeRef outerTypes[]; };\nNative: ExtensionData { u32 typeArguments; u8 concreteInterface, flags; u16 methodCount; abs64 target, interfaceOrResolver, applicability, table; };',
    encoding: [
      { at: '0', width: '4', field: 'Target argument count', meaning: 'u32; zero requires a concrete TypeInfo target, nonzero requires a TypeTemplate target.' },
      { at: '4', width: '1', field: 'Concrete-interface indicator', meaning: '1 when the +16 word is a TypeInfo, 0 when it is a code resolver.' },
      { at: '5', width: '1', field: 'Flags', meaning: 'OR of 0x80 for direct, 0x06 for dispatch up to date (bits 1 and 2), and 0x01 for method outer types present. Other bits are zero.' },
      { at: '6', width: '2', field: 'Method count', meaning: 'u16 count of method slots, excluding any outer-type slots.' },
      { at: '8', width: '8', field: 'Target', meaning: 'abs64 to the target TypeInfo or TypeTemplate.' },
      { at: '16', width: '8', field: 'Interface or resolver', meaning: 'abs64 to the introduced TypeInfo or a nonzero interface resolver entry. Concrete class dispatch also uses this field for the introduced class.' },
      { at: '24', width: '8', field: 'Applicability check', meaning: 'Optional absolute code address; zero when absent.' },
      { at: '32', width: '8', field: 'Table', meaning: 'abs64 to words at 8*i for method i, followed by an optional equally sized outer-TypeInfo block at 8*(methodCount + i); zero if there are no method slots.' }
    ],
    notes: [
      'A nonempty outer-type block must match the method count exactly. Standalone supplies one outer type per slot: the declaring class/interface for a method, or the target for an abstract slot.',
      'Standalone marks dispatch up to date and marks the immediate superclass and directly implemented interfaces as direct. It sets the owning TypeInfo’s inherited count to the full inner list length; the list has a null terminator, but the table does not.'
    ],
    sources: ['src/Codegen/Metadata/TypeEncoding.cpp:41', 'src/Codegen/Metadata/TypeEncoding.cpp:122', 'src/Runtime/CangjieRuntime.cpp:264', 'src/Runtime/CangjieRuntime.cpp:303', 'src/Codegen/Expression/Call/CompileInvoke.cpp:15', 'src/Codegen/RuntimeCalls.cpp:23']
  },
  {
    id: 'type-ext',
    title: 'TypeExt — owner and dispatch refresh',
    status: 'Serializer-only in standalone',
    what: 'A distinct, versioned extension record for a type or template owner. It is not the ExtensionData record that carries a dispatch table.',
    why: 'The encoded contract lets a runtime consumer associate a version and a dispatch-refresh hint with an owner separately from any method slots.',
    runtime: [
      'Resolve the owner as either concrete TypeInfo or TypeTemplate, local or external.',
      'Reserve and write the record; resolve any local absolute pointer and return its address in the typeExtensions vector.',
      'Standalone does not populate or submit this vector.'
    ],
    model: 'Logical: TypeExt { TypeTarget owner; u16 version; bool canSkipDispatchRefresh; };\nNative: TypeExt { abs64 owner; u16 version; u8 pad0[2]; u32 size; u8 canSkipDispatchRefresh; u8 pad1[15]; };',
    encoding: [
      { at: '0', width: '8', field: 'Owner', meaning: 'abs64 to TypeInfo or TypeTemplate.' },
      { at: '8', width: '2', field: 'Version', meaning: 'u16 value supplied by the logical record.' },
      { at: '10', width: '2', field: 'Padding', meaning: 'Left zero.' },
      { at: '12', width: '4', field: 'Logical size', meaning: 'u32 literal 17, excluding alignment padding.' },
      { at: '16', width: '1', field: 'Can skip dispatch refresh', meaning: 'u8 boolean: 0 or 1.' },
      { at: '17', width: '15', field: 'Trailing padding', meaning: 'Left zero; total reservation is 32 bytes, aligned to 16.' }
    ],
    notes: [
      'The size word is 17, not the 32-byte reservation or an ExtensionData size. TypeExt addresses do not appear in the null-terminated inner dispatch lists.'
    ],
    sources: ['src/Codegen/Metadata/TypeEncoding.cpp:161', 'src/Codegen/Metadata/ModuleEncoding.cpp:64', 'src/Codegen/Metadata/ModuleEncoding.cpp:75', 'src/Runtime/CangjieRuntime.cpp:425']
  },
  {
    id: 'ordinary-reflection',
    title: 'Ordinary type reflection',
    status: 'Serializer-only in standalone',
    what: 'A reflection payload for a non-enum TypeInfo or TypeTemplate. Its 40-byte, 8-byte-aligned header is followed by a counted member-reference tail.',
    why: 'It separates member reflection from the compact type layout. A consumer can enumerate fields and methods by category and look up instance names by physical field index.',
    runtime: [
      'Select ordinary reflection for non-enum kinds with a reflection input; otherwise leave the pointer zero.',
      'Build a physical-field-indexed name array and separate instance/static member groups.',
      'Emit the header, member references, and subrecords. TypeInfo or TypeTemplate points to this header, but standalone does not request it.'
    ],
    model: 'Logical: TypeReflection { u32 flags; optional CodeAddress annotation; ReflectedField fields[]; ReflectedFunction methods[], constructors[]; };\nNative: OrdinaryReflection { rel64 names; u32 flags; u16 instanceFields, staticFields; u32 instanceMethods, staticMethods; abs64 annotation, genericOwner; rel64 members[]; };',
    encoding: [
      { at: '0', width: '8', field: 'Field names', meaning: 'rel64 to one rel64 name per physical field, or zero if there are no physical fields.' },
      { at: '8', width: '4', field: 'Flags', meaning: 'u32 type reflection flags supplied by the caller.' },
      { at: '12', width: '2', field: 'Instance fields', meaning: 'u16 count of reflected instance fields, which may be less than the physical field count.' },
      { at: '14', width: '2', field: 'Static fields', meaning: 'u16 count of reflected static fields.' },
      { at: '16', width: '4', field: 'Instance methods', meaning: 'u32 count, including instance constructors.' },
      { at: '20', width: '4', field: 'Static methods', meaning: 'u32 count, including static constructors.' },
      { at: '24', width: '8', field: 'Annotation', meaning: 'Optional absolute annotation code address.' },
      { at: '32', width: '8', field: 'Generic owner', meaning: 'abs64 to a generic-owner record for a reflected template with parameters, or zero.' }
    ],
    notes: [
      'Starting at byte 40, write one 8-byte rel64 per member in this order: instance fields, static fields, instance methods, static methods. Total header/tail reservation is 40 + 8*sum(counts). Each displacement is based on its own table word.',
      'Fields are partitioned by presence of a physical field index. Methods and constructors are partitioned by flags & (1 << 12), preserving input order within each subgroup and putting constructors before methods in each category.',
      'The name array is sized by TypeInfo field count (or TypeTemplate resolver count), not by the number of reflected fields. Unspecified names point to an empty NUL string. Enum cases or debug flags on a non-enum kind are rejected.'
    ],
    sources: ['src/Codegen/Metadata/ReflectionEncoding.cpp:99', 'src/Codegen/Metadata/ReflectionEncoding.cpp:124', 'src/Codegen/Metadata/ReflectionEncoding.cpp:193', 'src/Codegen/Metadata/NativeEncoding.h:11', 'src/Codegen/Metadata/ModuleEncoding.cpp:43']
  },
  {
    id: 'enum-reflection',
    title: 'EnumInfo — cases and optional reflection',
    status: 'Serializer-only in standalone',
    what: 'An enum-specific payload for kind 23 or 132 (temporary enum), with a 16-byte debug-only header or a 40-byte reflected header, both aligned to 8 bytes.',
    why: 'An enum consumer can inspect cases without full reflection. Full reflection adds callable members and case annotations, not an ordinary field table.',
    runtime: [
      'Select EnumInfo for enum kinds if there are cases, enum debug flags, or reflection; leave the pointer null if none is present.',
      'Write the prefix and case array. When reflection is present, also write method counts, member references, and case annotation words.',
      'The producer’s contract allows the runtime to parse the case array and replace constructor resolver entries with TypeInfo pointers.'
    ],
    model: 'Logical: enum kind + EnumCase cases[] + optional u32 debugFlags + optional TypeReflection;\nNative: EnumInfoPrefix { rel64 cases; u32 flags, caseCount; };\nNative reflected suffix: { u32 instanceMethods, staticMethods; abs64 annotation, genericOwner; /* rel64 methods[], abs64 caseAnnotations[] */ };',
    encoding: [
      { at: '0', width: '8', field: 'Case array', meaning: 'rel64 to a packed array of 16-byte enum case records, or zero if the case list is empty.' },
      { at: '8', width: '4', field: 'Flags', meaning: 'u32 reflection flags if reflected; otherwise debug flags or zero.' },
      { at: '12', width: '4', field: 'Case count', meaning: 'u32 number of case records. The debug-only header ends after this field.' },
      { at: '16', width: '4', field: 'Instance method count', meaning: 'Reflected form only: u32 count including instance constructors.' },
      { at: '20', width: '4', field: 'Static method count', meaning: 'Reflected form only: u32 count including static constructors.' },
      { at: '24', width: '8', field: 'Annotation', meaning: 'Reflected form only: optional absolute enum annotation code address.' },
      { at: '32', width: '8', field: 'Generic owner', meaning: 'Reflected form only: abs64 generic-owner pointer or zero.' }
    ],
    notes: [
      'In the reflected form, the byte-40 tail contains instance method rel64s, then static method rel64s, then caseCount absolute annotation words (zero when absent), in case array order. The reservation is 40 + 8*(instanceMethods + staticMethods + caseCount).',
      'Constructors precede methods within each method group. The encoder rejects enum reflection with fields. A case-only or debug-only record has neither method references nor a case annotation tail.'
    ],
    sources: ['src/Codegen/Metadata/ReflectionEncoding.cpp:99', 'src/Codegen/Metadata/ReflectionEncoding.cpp:185', 'src/Codegen/Metadata/ModuleEncoding.cpp:43']
  },
  {
    id: 'enum-case',
    title: 'Enum case',
    status: 'Serializer-only in standalone, in either EnumInfo form',
    what: 'A 16-byte element of EnumInfo’s 8-byte-aligned case array.',
    why: 'A consumer can pair the case name with its constructor type without requiring the full reflection suffix.',
    runtime: [
      'Reserve all case slots in input order and set the EnumInfo case-array rel64.',
      'Write the case name reference and optional resolver entry.',
      'The encoded resolver slot may be replaced with TypeInfo by the runtime when it parses the enum.'
    ],
    model: 'Logical: EnumCase { string name; optional CodeAddress constructorTypeResolver, annotation; };\nNative case: { rel64 name; abs64 constructorTypeResolver; };',
    encoding: [
      { at: '0', width: '8', field: 'Case name', meaning: 'rel64 from this case name word to the NUL-terminated name.' },
      { at: '8', width: '8', field: 'Constructor type resolver', meaning: 'Absolute resolver entry or zero on emission; not a pre-resolved TypeInfo.' }
    ],
    notes: [
      'For case i, the record begins at caseArray + 16*i. Case annotations are not kept inside these slots; they appear only in the full EnumInfo tail.'
    ],
    sources: ['src/Codegen/Metadata/ReflectionEncoding.cpp:220', 'src/Codegen/Metadata/TypeMetadata.h:68']
  },
  {
    id: 'generic-parameter',
    title: 'Reflected generic parameter',
    status: 'Serializer-only in standalone',
    what: 'A 32-byte, 8-byte-aligned identity record for a declaring-template or callable generic parameter, with optional upper-bound TypeInfos.',
    why: 'Reflected signatures need to distinguish a symbolic parameter such as T from a concrete TypeInfo, and a class-level parameter from a method-level one.',
    runtime: [
      'Write parameter identity records in logical list order and emit each upper-bound pointer array.',
      'Resolve a reflected type to a concrete TypeInfo or select a generic parameter record by zero-based index in the declaring-type or method list.',
      'Write the selected address into the reflected result/parameter type slot.'
    ],
    model: 'Logical: GenericParameter { string name; TypeRef upperBounds[]; };\nLogical reflected type: TypeRef | { u16 index; bool declaringType; };\nNative: GenericParameter { abs64 name; u8 kind; u8 pad0[3]; u32 boundCount; abs64 bounds; u8 pad1[8]; };',
    encoding: [
      { at: '0', width: '8', field: 'Name', meaning: 'abs64 to a NUL-terminated name.' },
      { at: '8', width: '1', field: 'Kind', meaning: 'u8 255 (0xff, the generic parameter tag).' },
      { at: '9', width: '3', field: 'Padding', meaning: 'Left zero.' },
      { at: '12', width: '4', field: 'Upper-bound count', meaning: 'u32 number of bound TypeInfo pointers.' },
      { at: '16', width: '8', field: 'Bounds', meaning: 'abs64 to a packed array of absolute TypeInfo pointers, or zero if empty.' },
      { at: '24', width: '8', field: 'Reserved', meaning: 'Left zero.' }
    ],
    notes: [
      'The logical index and declaring-type selector are not emitted as the type reference. The serializer uses them to choose the record’s address. The bound array is counted, not null-terminated.'
    ],
    sources: ['src/Codegen/Metadata/ReflectionEncoding.cpp:5', 'src/Codegen/Metadata/ReflectionEncoding.cpp:28', 'src/Codegen/Metadata/ReflectionEncoding.cpp:55', 'src/Codegen/Metadata/ModuleEncoding.cpp:43']
  },
  {
    id: 'generic-owner',
    title: 'Reflected generic owner',
    status: 'Serializer-only in standalone',
    what: 'A 32-byte, 8-byte-aligned record linking a reflected template to its type-level generic parameter identities.',
    why: 'Generic reflection must preserve the identity and owner of declared parameters without treating a TypeTemplate as a concrete declaring TypeInfo.',
    runtime: [
      'For a template that has reflection and a nonempty parameter list, emit its generic parameter records, then this owner record.',
      'Point the template’s reflection header at the generic owner; the generic owner points back to the template and to the parameter pointer array.',
      'For concrete reflection, no generic owner is emitted; the MethodInfo declaring-type pointer is set to the concrete TypeInfo instead.'
    ],
    model: 'Logical input: reflected TypeTemplate + its GenericParameter list;\nNative: GenericOwner { abs64 name; u8 kind, parameterCount; u8 pad[6]; abs64 parameters, owner; };',
    encoding: [
      { at: '0', width: '8', field: 'Name', meaning: 'abs64 to the template name string.' },
      { at: '8', width: '1', field: 'Kind', meaning: 'u8 254 (0xfe, the generic owner tag).' },
      { at: '9', width: '1', field: 'Parameter count', meaning: 'u8 length of the parameter list; this limits a reflected generic owner to 255 parameters even though the template count is u16.' },
      { at: '10', width: '6', field: 'Padding', meaning: 'Left zero.' },
      { at: '16', width: '8', field: 'Parameters', meaning: 'abs64 to a counted array of absolute reflected generic parameter pointers.' },
      { at: '24', width: '8', field: 'Owner', meaning: 'abs64 back to the serialized TypeTemplate.' }
    ],
    notes: [
      'MethodInfo + 40 is zero for this template-reflection path. The generic-owner pointer lives in the type reflection header, not in that MethodInfo slot.'
    ],
    sources: ['src/Codegen/Metadata/ReflectionEncoding.cpp:244', 'src/Codegen/Metadata/ReflectionEncoding.cpp:43', 'src/Codegen/Metadata/ModuleEncoding.cpp:42']
  },
  {
    id: 'reflected-method',
    title: 'MethodInfo — reflected callable',
    status: 'Serializer-only in standalone',
    what: 'A 64-byte, 8-byte-aligned callable record used for reflected methods, constructors, and package functions.',
    why: 'A reflection consumer needs the callable’s entry, signature, declaring type, and annotations; this is separate from the executable metadata used for stack walking.',
    runtime: [
      'Ordinary/enum reflection groups constructors and methods; a package instead supplies functions in input order.',
      'Write method generic records, resolve result and parameter type references, and write contiguous parameter records and the generic pointer array.',
      'Reference the MethodInfo with a rel64 from the owning reflection or package table.'
    ],
    model: 'Logical: ReflectedFunction { name; u32 flags; CallableInfo { entry; ReflectedType result; ParameterInfo params[]; GenericParameter generics[]; optional annotation; }; };\nNative: MethodInfo { rel64 name; u32 flags; u16 parameterCount, genericCount; abs64 entry, result, annotation, declaringType; rel64 parameters, generics; };',
    encoding: [
      { at: '0', width: '8', field: 'Name', meaning: 'rel64 to a NUL-terminated name.' },
      { at: '8', width: '4', field: 'Flags', meaning: 'u32 callable flags; bit 12 selects the static group in type reflection.' },
      { at: '12', width: '2', field: 'Parameter count', meaning: 'u16 count of 32-byte parameter records.' },
      { at: '14', width: '2', field: 'Generic count', meaning: 'u16 count of generic parameter pointers.' },
      { at: '16', width: '8', field: 'Entry', meaning: 'Absolute callable code address.' },
      { at: '24', width: '8', field: 'Result', meaning: 'abs64 to a TypeInfo or resolved generic parameter identity record.' },
      { at: '32', width: '8', field: 'Annotation', meaning: 'Optional absolute annotation code address.' },
      { at: '40', width: '8', field: 'Declaring type', meaning: 'abs64 to concrete declaring TypeInfo, or zero for template reflection and package functions.' },
      { at: '48', width: '8', field: 'Parameters', meaning: 'rel64 to the parameter array, or zero when empty.' },
      { at: '56', width: '8', field: 'Generics', meaning: 'rel64 to an array of absolute generic parameter pointers, or zero when empty.' }
    ],
    notes: [
      'Parameter and generic arrays are counted, not terminated. A package function has no declaring-type generic list, but may have its own method generic parameters.'
    ],
    sources: ['src/Codegen/Metadata/ReflectionEncoding.cpp:39', 'src/Codegen/Metadata/ReflectionEncoding.cpp:99', 'src/Codegen/Metadata/ReflectionEncoding.cpp:294', 'src/Codegen/Metadata/ModuleEncoding.cpp:43']
  },
  {
    id: 'reflected-parameter',
    title: 'Method parameter reflection',
    status: 'Serializer-only in standalone',
    what: 'A 32-byte, 8-byte-aligned element of a MethodInfo parameter array.',
    why: 'Reflection needs the parameter order, type identity, and optional annotation independently of the calling convention.',
    runtime: [
      'Reserve one slot per parameter in declaration order.',
      'Set the ordinal and resolve the concrete or indexed generic type reference.',
      'Use MethodInfo’s parameter rel64 and count to locate the array.'
    ],
    model: 'Logical: ParameterInfo { string name; ReflectedType type; optional CodeAddress annotation; };\nNative: Parameter { rel64 name; u32 ordinal, isGeneric; abs64 type, annotation; };',
    encoding: [
      { at: '0', width: '8', field: 'Name', meaning: 'rel64 from this parameter’s name word to the NUL-terminated name.' },
      { at: '8', width: '4', field: 'Ordinal', meaning: 'u32 zero-based parameter index generated by the writer.' },
      { at: '12', width: '4', field: 'Is generic', meaning: 'u32 1 if the logical type is a GenericParameterIndex, otherwise 0.' },
      { at: '16', width: '8', field: 'Type', meaning: 'abs64 to a concrete TypeInfo or selected generic parameter record.' },
      { at: '24', width: '8', field: 'Annotation', meaning: 'Optional absolute annotation code address.' }
    ],
    notes: [
      'Parameter i begins at array + 32*i. The generic flag says how to interpret the pointer; it does not encode the generic parameter’s index.'
    ],
    sources: ['src/Codegen/Metadata/ReflectionEncoding.cpp:28', 'src/Codegen/Metadata/ReflectionEncoding.cpp:57']
  },
  {
    id: 'instance-field-reflection',
    title: 'InstanceFieldInfo — reflected instance field',
    status: 'Serializer-only in standalone; physical TypeInfo field arrays are active',
    what: 'A 16-byte, 8-byte-aligned reflection record identifying a physical field by index, rather than repeating its name, type, or offset.',
    why: 'The same physical index associates reflection flags and annotations with the field’s layout and its separately stored reflection name.',
    runtime: [
      'Select a logical field with an instanceFieldIndex and validate it against the physical field count; static storage is not allowed on this record.',
      'Write the name into the separate physical-indexed name table and the metadata into a 16-byte slot.',
      'Place a rel64 to this record in the instance-field group of ordinary reflection.'
    ],
    model: 'Logical: ReflectedField with instanceFieldIndex and no staticAddress;\nNative: InstanceFieldInfo { u32 flags, physicalFieldIndex; abs64 annotation; };',
    encoding: [
      { at: '0', width: '4', field: 'Flags', meaning: 'u32 field reflection flags.' },
      { at: '4', width: '4', field: 'Physical field index', meaning: 'u32 index into physical field layout and the name array; not a byte offset or reflection ordinal.' },
      { at: '8', width: '8', field: 'Annotation', meaning: 'Optional absolute annotation code address.' }
    ],
    notes: [
      'For physical field i, the name reference is at names + 8*i; all unnamed physical slots refer to an empty string. Concrete field types and offsets live in the enclosing TypeInfo’s two physical arrays.'
    ],
    sources: ['src/Codegen/Metadata/ReflectionEncoding.cpp:124', 'src/Codegen/Metadata/ReflectionEncoding.cpp:146', 'src/Codegen/Metadata/TypeEncoding.cpp:79']
  },
  {
    id: 'static-field-reflection',
    title: 'StaticFieldInfo — reflected static field or global',
    status: 'Serializer-only in standalone',
    what: 'A 40-byte, 8-byte-aligned record containing a static field’s concrete type, storage address, and annotation. Package globals use the same record.',
    why: 'A static value has no instance payload index; reflection needs the location of its separate storage.',
    runtime: [
      'Validate that the logical field has a nonzero static storage address and no instance index.',
      'Write the type pointer and supplied storage address, then link the record from ordinary reflection or the package global table.',
      'Standalone does not publish these reflection records or turn them into static-root registrations.'
    ],
    model: 'Logical: ReflectedField with TypeRef type, staticAddress, and no instanceFieldIndex;\nNative: StaticFieldInfo { rel64 name; u32 flags; u8 pad[4]; abs64 type, storage, annotation; };',
    encoding: [
      { at: '0', width: '8', field: 'Name', meaning: 'rel64 to a NUL-terminated name.' },
      { at: '8', width: '4', field: 'Flags', meaning: 'u32 field reflection flags.' },
      { at: '12', width: '4', field: 'Padding', meaning: 'Left zero.' },
      { at: '16', width: '8', field: 'Type', meaning: 'abs64 to TypeInfo.' },
      { at: '24', width: '8', field: 'Storage', meaning: 'Nonzero absolute address of the static storage, not its contents.' },
      { at: '32', width: '8', field: 'Annotation', meaning: 'Optional absolute annotation code address.' }
    ],
    notes: [
      'This record is for reflection; static GC root slots are an independent out-of-band list.'
    ],
    sources: ['src/Codegen/Metadata/ReflectionEncoding.cpp:81', 'src/Codegen/Metadata/ReflectionEncoding.cpp:154', 'src/Codegen/Metadata/ReflectionEncoding.cpp:298', 'src/Codegen/Metadata/ModuleEncoding.cpp:99']
  },
  {
    id: 'package-reflection',
    title: 'PackageInfo — reflected package members',
    status: 'Serializer-only in standalone; native package loading is separate',
    what: 'A package reflection record with a 72-byte header aligned to 16 bytes and a counted tail for declared types, templates, functions, and globals.',
    why: 'It gives native reflection a package-level index of metadata objects; it is not a loader descriptor or an initializer list.',
    runtime: [
      'Reserve the header and member tail; group declared types into concrete types then templates, preserving input order within each group.',
      'Emit function MethodInfo and global StaticFieldInfo and link them with rel64 tail words.',
      'Fix up local pointers and return the PackageInfo address in the package vector. Standalone instead relies on the native SDK loader for imported packages.'
    ],
    model: 'Logical: PackageInfo { string name, module, version; TypeTarget declaredTypes[]; ReflectedField globals[]; ReflectedFunction functions[]; };\nNative: PackageInfo { u8 reserved0[8]; u32 types, templates, functions, globals; u8 isValid; u8 pad[7]; rel64 module, name, version; u8 reserved1[16]; /* mixed 8-byte member tail */ };',
    encoding: [
      { at: '0', width: '8', field: 'Reserved', meaning: 'Left zero.' },
      { at: '8', width: '4', field: 'Type count', meaning: 'u32 number of declared concrete TypeInfo entries.' },
      { at: '12', width: '4', field: 'Template count', meaning: 'u32 number of declared TypeTemplate entries.' },
      { at: '16', width: '4', field: 'Function count', meaning: 'u32 number of reflected package functions.' },
      { at: '20', width: '4', field: 'Global count', meaning: 'u32 number of reflected global fields.' },
      { at: '24', width: '1', field: 'Valid', meaning: 'u8 literal 1.' },
      { at: '25', width: '7', field: 'Padding', meaning: 'Left zero.' },
      { at: '32', width: '8', field: 'Module', meaning: 'rel64 to the module string.' },
      { at: '40', width: '8', field: 'Package name', meaning: 'rel64 to the package name string.' },
      { at: '48', width: '8', field: 'Version', meaning: 'rel64 to the package version string.' },
      { at: '56', width: '16', field: 'Reserved', meaning: 'Left zero before the tail at byte 72.' }
    ],
    notes: [
      'At byte 72 the tail contains, in order: abs64 TypeInfo pointers, abs64 TypeTemplate pointers, rel64 MethodInfo references for functions, and rel64 StaticFieldInfo references for globals. Each word is 8 bytes, and the total reservation is 72 + 8*sum(counts).',
      'These globals do not register static roots, and these functions are reflection records rather than executable descriptor blobs. Native SDK loading follows a different path.'
    ],
    sources: ['src/Codegen/Metadata/ReflectionEncoding.cpp:259', 'src/Codegen/Metadata/ModuleEncoding.cpp:69', 'src/Runtime/NativePackageLoader.cpp:70']
  },
  {
    id: 'string-literal-backing',
    title: 'String literal backing',
    status: 'Conditional runtime-adjacent data — active for literals, not emitted module metadata',
    what: 'A runtime-owned, cached backing block matching native RawArray<UInt8> layout: a TypeInfo pointer and byte length followed by raw literal bytes.',
    why: 'Generated code can put a stable backing pointer in the String value without allocating or copying the literal on every execution.',
    runtime: [
      'Reject local-region string literals and literal lengths above UINT32_MAX. Look for an existing backing with identical bytes.',
      'On a cache miss, resolve the native RawArray template and UInt8 TypeInfo, request RawArray<UInt8> from the runtime, then allocate and fill the backing.',
      'Generate stores to the String frame value: myData = backing address, start = 0, length = byte count.',
      'Retain the cached blocks in CangjieRuntime through FiniCJRuntime.'
    ],
    model: 'Runtime backing (not serialized): { RawArray<UInt8>_TypeInfo* typeInfo; u64 byteLength; u8 bytes[byteLength]; };\nGenerated String value: { abs64 myData; u32 start; u32 length; }; // actual field offsets come from the String layout',
    encoding: [
      { at: '0', width: '8', field: 'Array TypeInfo', meaning: 'Native pointer to the runtime’s RawArray<UInt8> TypeInfo.' },
      { at: '8', width: '8', field: 'Byte length', meaning: 'u64 length in the backing header; the JIT caps lengths at 2^32 − 1 because the String value stores u32 length.' }
    ],
    notes: [
      'Starting at byte 16, there are exactly byteLength raw bytes: no terminator or metadata string encoding. Embedded zero bytes are part of the content and cache key.',
      'The backing is allocated and cached outside ModuleMetadata, not placed in the native metadata buffer or added to the static root slot list. Its TypeInfo is also runtime-created, not a local emitted record.'
    ],
    sources: ['src/Runtime/CangjieRuntime.cpp:31', 'src/Runtime/CangjieRuntime.cpp:379', 'src/Runtime/CangjieRuntime.cpp:454', 'src/Runtime/NativePackageLoader.cpp:130', 'src/Codegen/Expression/Memory/CompileConstant.cpp:11']
  }
];
