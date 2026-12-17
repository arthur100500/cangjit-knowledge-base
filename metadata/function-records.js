globalThis.functionMetadataRecords = [
  {
    id: 'function-image',
    title: 'Executable image and entry prefix',
    status: 'Active · each compiled managed body',
    what: 'One AsmJit allocation contains the code and its metadata. A four-byte word immediately before the managed entry links to the in-image descriptor.',
    why: 'Given the managed entry, the runtime can find stack-walking, GC, trace and exception metadata directly, without a separate code-registration call in the standalone JIT.',
    runtime: [
      'JIT reserves the prefix, emits the managed body, and finalizes protected call ranges.',
      'Publisher aligns and embeds the descriptor, patches the prefix, and installs the whole image through AsmJit.',
      'Published entry is image base + 4; the runtime can find the descriptor as (entry − 4) + load_i32_le(entry − 4).'
    ],
    model: `// Wire order; B is the image base, E = B + 4.
int32_t descriptorLink;     // field at B; descriptor address minus B
uint8_t code[codeSize];     // starts at E
uint8_t alignmentPad[];
FunctionDescriptor descriptor;`,
    encoding: [
      { at: 'B = E − 4', width: '4 bytes', field: 'descriptorLink', meaning: 'Signed little-endian rel32. Add it to the address of the prefix word, not to the entry or the next instruction. Zero is reserved for null; the published link is nonzero.' },
      { at: 'E', width: 'codeSize bytes', field: 'machine code', meaning: 'Begins at the managed prologue. Code size excludes the prefix, alignment padding and descriptor.' },
      { at: 'E + codeSize', width: '0–3 or 0–7 bytes', field: 'alignment padding', meaning: 'Publisher aligns the descriptor to 4 bytes without an exception table, or 8 with one.' },
      { at: 'alignUp(E + codeSize, 4 or 8)', width: 'variable', field: 'descriptor', meaning: 'Header, trace payload, stack map and optional LSDA.' }
    ],
    notes: [
      'Example: if codeSize = 13 and there is no LSDA, the descriptor is at image offset alignUp(4 + 13, 4) = 20. The prefix bytes are 14 00 00 00 (hex); add 20 to entry − 4, not entry.',
      'The ordinary managed prologue leaves a frame marker at [RBP−8] using a call to the following label. The lazy managed-call stub also uses an RBP/marker frame on its slow path, but it is installed directly through AsmJit, not PublishFunction. It has no compiled-body prefix/descriptor: it tail-jumps to a cached body, or saves arguments and uses CJ_MCC_C2NStub to resolve one before tail-jumping.',
      'Serializer-only alternative: NativeFunctionMetadata is an entry plus detached descriptor bytes, not a second executable wire format. A publisher would need aligned descriptor storage within signed rel32 reach and must install the link at entry−4. Standalone attaches its descriptor in the code image instead.'
    ],
    sources: [
      'src/Codegen/Function/CompileFunction.cpp:57',
      'src/Codegen/Function/CompileFunction.cpp:135',
      'src/Codegen/Function/PublishFunction.cpp:7',
      'src/Codegen/Function/CompileFunctionStub.cpp:49',
      'src/Context/FunctionRegistry/FunctionRegistry.cpp:26',
      'src/Codegen/Metadata/FunctionEncoding.cpp:182',
      'src/Codegen/Metadata/ModuleEncoding.cpp:106',
      'src/Utils/BinaryUtils.h:14',
      'runtime/src/ObjectModel/MFuncdesc.inline.h:47'
    ]
  },
  {
    id: 'function-descriptor',
    title: 'Function descriptor header',
    status: 'Active · fixed header plus variable payload',
    what: 'The descriptor is the 28-byte directory at the far end of the executable image. Its function size and references lead to the trace data, stack map and optional exception data.',
    why: 'The runtime can locate variable-size records independently and interpret code-relative PCs against the managed entry. Internal references do not require absolute pointer fixups when the image is installed.',
    runtime: [
      'Recover descriptor address D from the entry prefix.',
      'Use codeSize for the code extent and follow the stack-map reference for a managed frame.',
      'For stack traces follow the descriptor-relative trace fields; for protected unwinding follow a nonzero LSDA reference.'
    ],
    model: `// Wire header, 28 bytes. No native pointers in this header.
struct FunctionDescriptor {
    int32_t stackMapRel32;
    uint32_t codeSize;
    uint32_t methodOffset, directoryOffset, fileOffset;
    uint32_t dictionaryOffset;
    int32_t lsdaRel32;
};
// Tail: TraceInfo, align(4), StackMap, [align(8), LSDA].`,
    encoding: [
      { at: '0', width: '4', field: 'stackMapRel32', meaning: 'Signed offset from the stack-map reference field at D+0; always present.' },
      { at: '4', width: '4', field: 'codeSize', meaning: 'Unsigned machine-code length in bytes starting at the managed entry.' },
      { at: '8', width: '4', field: 'methodOffset', meaning: 'Unsigned offset from D to the method token.' },
      { at: '12', width: '4', field: 'directoryOffset', meaning: 'Unsigned offset from D to the directory token.' },
      { at: '16', width: '4', field: 'fileOffset', meaning: 'Unsigned offset from D to the file token.' },
      { at: '20', width: '4', field: 'dictionaryOffset', meaning: 'Unsigned offset from D to the trace dictionary count word.' },
      { at: '24', width: '4', field: 'lsdaRel32', meaning: 'Signed offset from D+24; zero means no LSDA.' }
    ],
    notes: [
      'All header fields are little-endian. If an LSDA begins at D+80, its rel32 is 80−24 = 56, not 80. The trace offsets instead all use D as their base, even at nonzero field offsets.',
      'The tail starts at D+28. Stack map starts at the next 4-byte boundary after trace bytes; the optional LSDA starts at the next 8-byte boundary after the map. Descriptor-internal alignment bytes are zero.',
      'A safepoint resume PC and protected range end may equal codeSize. A present landing pad must be nonzero and strictly inside the code.'
    ],
    sources: [
      'src/Codegen/Metadata/FunctionMetadata.h:79',
      'src/Codegen/Metadata/FunctionEncoding.cpp:148',
      'src/Utils/BinaryUtils.h:14',
      'src/Utils/BinaryUtils.h:69'
    ]
  },
  {
    id: 'function-trace-info',
    title: 'TraceInfo tokens and string dictionary',
    status: 'Active empty form · nonempty strings are serializer-only in standalone',
    what: 'Three tokens identify a method, source directory and file. Nonempty tokens index strings in one comma-delimited subdictionary. Source line numbers, when supplied, live separately in the stack map.',
    why: 'A runtime stack trace can associate a saved PC with human-readable method and source information. Standalone emits the structural fields even when it supplies no names.',
    runtime: [
      'Use D+methodOffset, D+directoryOffset or D+fileOffset to find a token.',
      'A token containing only zero has no string; otherwise take its one-based index.',
      'At D+dictionaryOffset read the count, then use the subdictionary offset and comma-delimited strings to resolve the index.'
    ],
    model: `// Logical input.
struct TraceInfo { String method, directory, file; };
// Wire, immediately after the descriptor header.
Token method, directory, file;   // [uleb128 index] then u8 0
uint8_t padding[];
uint8_t format;                  // 1, just before aligned dictionary
uint32_t count;
if (count != 0) {
    uint32_t subdictionaryOffset; // 8, relative to count word
    char strings[];               // concatenated "string," fragments + NUL
}`,
    encoding: [
      { at: 'D+28, then sequentially', width: '1–2 bytes each', field: 'method / directory / file tokens', meaning: 'Empty: 00. Present: one-based ULEB128 index then 00; only present strings advance the index, so here it is a single byte (01–03).' },
      { at: 'after tokens through next boundary', width: '1–4 bytes total', field: 'padding + format', meaning: 'Reserve at least one byte, align to four bytes; all but the last byte are zero. The last byte (dictionary−1) is 01.' },
      { at: 'dictionary+0', width: '4 bytes', field: 'count', meaning: 'Little-endian u32 number of nonempty tokens (0–3).' },
      { at: 'dictionary+4, if count > 0', width: '4 bytes', field: 'subdictionaryOffset', meaning: 'Little-endian u32 value 8, from the start of the dictionary.' },
      { at: 'dictionary+8, if count > 0', width: 'variable', field: 'subdictionary', meaning: 'Raw string bytes, then 2c (comma), for each present string in token order; final 00. Comma and embedded NUL are rejected in the input strings.' }
    ],
    notes: [
      'Read the writer, not the nearby comment: indices are in the tokens themselves, not after each dictionary string. Tokens are not all zero when names are supplied.',
      'With no TraceInfo, tokens are at D+28/29/30, format byte at D+31 and the count (zero) at D+32. There is no subdictionary offset or string payload; the stack map starts at D+36.',
      'Worked example: method “m”, empty directory, file “f” give tokens 01 00 | 00 | 02 00 at D+28/30/31. Padding and format are 00 00 01; dictionary at D+36 is 02 00 00 00 | 08 00 00 00 | 6d 2c 66 2c 00, then stack-map alignment.'
    ],
    sources: [
      'src/Codegen/Metadata/FunctionMetadata.h:73',
      'src/Codegen/Metadata/FunctionEncoding.cpp:37',
      'src/Codegen/Function/CompileFunction.cpp:135',
      'src/Utils/BinaryUtils.h:105',
      'runtime/src/ObjectModel/MFunc.cpp:155'
    ]
  },
  {
    id: 'stack-map-prologue',
    title: 'StackMap prologue and packed integers',
    status: 'Active · plain slot bitmaps; nonzero callee-save maps are serializer-only here',
    what: 'The stack map is a packed description of the managed frame and of pointer locations at specific resume PCs. Its prologue describes the frame size, stack-slot encoding and any saved callee registers.',
    why: 'Frame walkers need to interpret register and frame locations without re-decoding machine instructions. Packed headers and dictionaries keep the per-function data compact.',
    runtime: [
      'Follow the descriptor’s stackMapRel32 and start at bit 0 of that byte.',
      'Read the frame size and slot format. For every set callee-save bit, recover its spill at RBP minus eight times the recorded distance.',
      'Continue at the next bit: decode the row header, rows, register/slot maps, line values, and derived pairs, followed by final padding.'
    ],
    model: `// Logical model, not native layout.
struct StackMap {
    uint32_t frameSize;           // bytes below RBP
    SavedRegister saved[];        // register + signed RBP displacement
    Safepoint points[];
};
// Wire prologue, a contiguous bitstream.
packed_uint32 frameSize, slotFormat, calleeSaveMask;
packed_uint32 spillDistance[popcount(calleeSaveMask)];`,
    encoding: [
      { at: 'prologue bit 0', width: 'packed uint32', field: 'frameSize', meaning: 'Bytes; standalone rounds its frame size to 16. The recorded frame includes the word at RBP−8.' },
      { at: 'after frameSize', width: 'packed uint32', field: 'slotFormat', meaning: 'Always 0: a plain bitmap.' },
      { at: 'after slotFormat', width: 'packed uint32', field: 'calleeSaveMask', meaning: 'Bits 0–4 are RBX, R12, R13, R14, R15 respectively. This is not the root register-mask order.' },
      { at: 'for each set mask bit, in increasing bit order', width: 'packed uint32 each', field: 'spillDistance', meaning: 'Positive count of 8-byte words below RBP. The slot byte displacement is −8 × spillDistance.' }
    ],
    notes: [
      'Stack-map packed uint32: values 0–11 consume one 4-bit nibble. A nibble 12/13/14/15 consumes another 8/16/24/32 bits of unsigned value, respectively. The writer uses the smallest applicable width. This is not ULEB128.',
      'Bits are low-first in both the field and the byte: bit 0 is the lowest-value bit, then bit 1, and so on. Crossing a byte boundary continues at bit 0 of the next byte. Extra bits after a nibble start wherever that nibble ends; no alignment is implied.',
      'Worked prologue: a 48-byte frame, slotFormat 0, RBX at RBP−16 and R13 at RBP−40 encode mask 9 and distances 2, 5. Low-first nibble order is C,0,3,0,9,2,5: bytes 0c 03 29, then 5 in the low nibble of the next byte. The row header can begin in that byte’s high nibble.',
      'Standalone currently supplies no saved-register entries; the mask is zero. RBP itself is preserved by the normal machine prologue, not listed in these spill fields.'
    ],
    sources: [
      'src/Codegen/Metadata/FunctionMetadata.h:15',
      'src/Codegen/Metadata/FunctionMetadata.h:46',
      'src/Codegen/Metadata/StackMapEncoding.cpp:22',
      'src/Codegen/Metadata/StackMapEncoding.cpp:200',
      'src/Codegen/Function/CompileFunction.cpp:57',
      'src/Codegen/Function/CompileFunction.cpp:102',
      'src/Utils/BinaryUtils.h:82'
    ]
  },
  {
    id: 'stack-map-rows',
    title: 'StackMap row header and safepoint rows',
    status: 'Active · stack-relocation columns conditional on cjStackGrow',
    what: 'Each row keys a set of dictionary indices by the exact managed return PC. Heap roots and derived locations describe GC references; the optional stack-pointer locations describe pointers the runtime must relocate if the thread stack moves.',
    why: 'Different calls in one function expose different live pointers. The entry guard can call the runtime before there is a normal body frame, so it requires a different map from the body’s tracked calls.',
    runtime: [
      'Decode row count and widths, then advance over row-header padding to the next byte.',
      'Take the saved return PC minus the managed entry and match the exact resumePC row.',
      'Use each nonzero column to locate a register map, slot map, source line or derived run; a zero index means absent.',
      'When stack growth is enabled, use the two stack-pointer columns for stack relocation, separately from GC heap roots.'
    ],
    model: `// Logical safepoint record.
struct Safepoint {
    uint32_t resumePC;              // entry-relative bytes
    PointerMap heap;                // roots and (base, derived) pairs
    FrameLocation stackPointers[]; // non-heap stack addresses
    optional<uint32_t> sourceLine;
};
// Wire row header: count, widths[], padBitCount, zero bits.
// Wire row (indices are bits, not native integer fields):
struct Row {
    le_u32 resumePC;
    bits heapReg, heapSlot, line, derived;
    // With stack growth only:
    bits stackReg, stackSlot;
};`,
    encoding: [
      { at: 'after prologue', width: 'packed uint32', field: 'rowCount', meaning: 'Number of safepoint rows; resume PCs must strictly increase.' },
      { at: 'after rowCount', width: '4 or 6 packed uint32s', field: 'index widths (bits)', meaning: 'Heap register, heap slot, line, derived; append stack register, stack slot in stack-growth mode. Natural width is bitWidth(table count) for each index (0 bits if empty); stack columns share the heap columns’ underlying tables.' },
      { at: 'after index widths', width: '4 or 8 bits', field: 'header pad count + zeros', meaning: 'If preceding fields ended on a byte boundary, write nibble 4 then four zero bits. Otherwise write nibble 0 in the remaining four bits. The first row starts on a byte boundary.' },
      { at: 'each row byte 0', width: '4 bytes', field: 'resumePC', meaning: 'Little-endian unsigned byte offset from the managed entry; the exact return PC, not the call instruction’s start.' },
      { at: 'each row bit 32 onwards', width: 'declared widths in bits', field: 'indices', meaning: 'Low-bit-first in header-width order. Meaningful indices are one-based; 0 means no entry. Unused high bits of the final field are zero. Every subsequent row PC is byte-aligned.' }
    ],
    notes: [
      'Let S be the sum of natural index widths, including stack columns only when enabled. Pad by (8 − S mod 8) mod 8 bits and add that amount to the advertised width of the final field: derived without stack growth, stackSlot with it. This padding does not increase dictionary widths or derived-pair widths. For example, with only 1-bit heapReg and heapSlot indices, no stack columns and no line/derived entries, widths are written as 1,1,0,6. If both root indices are 1, a row at PC 0x2a is 2a 00 00 00 03.',
      'Tracked body calls record the assembler position immediately after the call, before normal outgoing-stack cleanup. The body recorder uses live-before CHIR values in their allocated locations, adds all frame-backed allocation reference leaves, and adds a tracked indirect struct result buffer when supplied. Those extra reference leaves are zero-initialized before they can be scanned. Not every machine call is tracked; e.g. interface dispatch lookup helpers do not themselves create rows.',
      'The entry guard compares RBP−frameSize against [R15+40] using an unsigned comparison. On its slow path it reserves one more word beyond the marker and calls CJ_MCC_StackGrowStub with RAX=32. Its row is also the return PC, but describes incoming ABI register/stack locations before the full frame and argument moves. The first incoming stack argument is at RBP+16.',
      'The entry check and its row are emitted in both modes. The runtime setting controls stack-growth behavior and whether these two extra columns exist; the map does not carry its own mode flag. Supplying stack pointers when the columns are disabled is rejected.'
    ],
    sources: [
      'src/Codegen/Metadata/StackMapEncoding.cpp:239',
      'src/Codegen/Metadata/StackMapEncoding.cpp:265',
      'src/Codegen/Function/SafepointRecorder.cpp:16',
      'src/Codegen/Function/SafepointRecorder.cpp:92',
      'src/Codegen/Function/SafepointRecorder.cpp:129',
      'src/Codegen/Expression/Call/CallEmission.cpp:47',
      'src/Codegen/Expression/Call/CallEmission.cpp:95',
      'src/Codegen/RuntimeCalls.cpp:24',
      'src/Codegen/RuntimeCalls.cpp:58',
      'src/Codegen/Function/CompileFunction.cpp:20',
      'src/Codegen/Function/CompileFunction.cpp:57',
      'src/Codegen/RuntimeCalls.h:56',
      'src/Runtime/CangjieRuntime.cpp:337',
      'runtime/src/StackMap/CompressedStackMap.h:133',
      'runtime/src/StackManager.cpp:162'
    ]
  },
  {
    id: 'stack-map-register-maps',
    title: 'StackMap register dictionary',
    status: 'Active · shared by heap, derived and optional stack-pointer locations',
    what: 'A packed list of register masks. A selected mask indicates which machine registers hold pointers of the kind described by the referring column or derived pair.',
    why: 'A row can name a whole set of registers with a compact index. Runtime IDs specify the bit positions independently of the emitter’s C++ enum order.',
    runtime: [
      'After the rows, decode register-map count and mask width.',
      'With nonzero index i, select mask i−1 in the packed array.',
      'For every set bit, read the corresponding runtime register location for this frame.'
    ],
    model: `// Wire; bit fields are packed, with no inter-record alignment.
packed_uint32 registerMapCount, maskWidth;
bits(maskWidth) registerMasks[registerMapCount];`,
    encoding: [
      { at: 'right after last row', width: 'packed uint32', field: 'registerMapCount', meaning: 'Number of nonempty register masks. A referring index of zero needs no item.' },
      { at: 'after count', width: 'packed uint32', field: 'maskWidth', meaning: 'Index of the highest set runtime register bit across all masks plus one, or 0 for an empty table. This is a mask width, not the row’s register-index width.' },
      { at: 'after maskWidth', width: 'maskWidth bits per map', field: 'registerMasks', meaning: 'Bits 0–7: RAX, RDX, RCX, RBX, RSI, RDI, RBP, RSP. Bits 8–15: R8 through R15 in order.' }
    ],
    notes: [
      'Example: RDX and RDI set bits 1 and 5, so the mask value is 0x22. It uses six bits if no map references a higher register; the first bit written is the RAX bit (zero).',
      'Register and slot dictionaries are independent lists, shared by heap roots, stack-growth pointers and derived locations. The writer appends a row’s nonempty sets in heap → stack → derived order; identical maps can have separate indices. Within a mask, repeated registers collapse automatically.'
    ],
    sources: [
      'src/Codegen/Metadata/StackMapEncoding.cpp:33',
      'src/Codegen/Metadata/StackMapEncoding.cpp:86',
      'src/Codegen/Metadata/StackMapEncoding.cpp:125',
      'src/Codegen/Metadata/StackMapEncoding.cpp:252',
      'src/Machine/Location.h:7'
    ]
  },
  {
    id: 'stack-map-slot-maps',
    title: 'StackMap stack-slot dictionary',
    status: 'Active · plain frame-displacement bitmaps',
    what: 'Each slot map stores a signed byte displacement from RBP and a bitmap of pointer slots at or below it. A base may be positive for incoming stack arguments.',
    why: 'The bitmap represents nearby pointer slots without storing a full displacement for each one. The signed base lets the same format represent incoming and local locations.',
    runtime: [
      'After the register maps, decode slot-map count, signed base width and bitmap width.',
      'With nonzero index i, select slot map i−1 and sign-extend its base.',
      'For each set bit k, the pointer slot address is RBP + base − 8×k.'
    ],
    model: `// Wire; every slot-map entry uses the same widths.
packed_uint32 slotMapCount, baseWidth, bitmapWidth;
struct SlotMap {
    signed_bits(baseWidth) base;       // byte displacement from RBP
    bits(bitmapWidth) bitmap;          // bit k: RBP + base - 8*k
} slotMaps[slotMapCount];`,
    encoding: [
      { at: 'after last register mask', width: 'packed uint32', field: 'slotMapCount', meaning: 'Number of nonempty slot sets; index 0 means absent.' },
      { at: 'after slotMapCount', width: 'packed uint32', field: 'baseWidth', meaning: '8, 16 or 32 bits (not bytes), wide enough to sign-extend every entry’s base. At least 8, including for an empty slot table.' },
      { at: 'after baseWidth', width: 'packed uint32', field: 'bitmapWidth', meaning: 'Maximum bit index plus one across maps, or 0 if empty. For a nonempty entry the required width is (largest displacement − smallest displacement)/8 + 1.' },
      { at: 'each packed entry start', width: 'baseWidth bits', field: 'base', meaning: 'Largest signed displacement in this set, stored in two’s complement.' },
      { at: 'after each base', width: 'bitmapWidth bits', field: 'bitmap', meaning: 'Low-first; bit k selects displacement base − 8×k. Holes and unused high bits are zero, with no added byte alignment.' }
    ],
    notes: [
      'Locations must be 8-byte aligned. The writer sorts and deduplicates displacements within a map but does not intern identical maps.',
      'Worked bitmap: RBP−16 and RBP−32 give base −16 (0xf0 at 8 bits); bit positions are 0 and (−16 − (−32))/8 = 2. At width 3 the low-first bits are 1,0,1. If another map needs a wider bitmap, this one extends with zero high bits.',
      'For a local frame allocation with stack index s, byte size z and a reference leaf at offset l, the recorded displacement is −(s + z − l). Incoming argument slot i uses +8×(2+i). These byte offsets are independent of the callee-save prologue’s spill-distance units.'
    ],
    sources: [
      'src/Codegen/Metadata/StackMapEncoding.cpp:43',
      'src/Codegen/Metadata/StackMapEncoding.cpp:86',
      'src/Codegen/Metadata/StackMapEncoding.cpp:108',
      'src/Codegen/Metadata/StackMapEncoding.cpp:125',
      'src/Codegen/Function/SafepointRecorder.cpp:28',
      'src/Machine/MemoryUtils.cpp:282'
    ]
  },
  {
    id: 'stack-map-lines',
    title: 'StackMap source-line table',
    status: 'Active empty table · line values are serializer-only in standalone',
    what: 'An optional unsigned line number per safepoint, stored in a separate packed table and referenced by the row’s line index.',
    why: 'It allows a stack-trace consumer to associate a return PC with a source line without making every row carry a full-width line number.',
    runtime: [
      'Find the matching resume-PC row and take its line index.',
      'After the slot maps, decode the line count and line-value width.',
      'A nonzero index i selects value i−1; a zero index means no source line.'
    ],
    model: `// Logical row field: optional<uint32_t> sourceLine.
// Wire table:
packed_uint32 lineCount, lineValueWidth;
bits(lineValueWidth) lines[lineCount];`,
    encoding: [
      { at: 'after last slot map', width: 'packed uint32', field: 'lineCount', meaning: 'One appended entry per row with a supplied value, no deduplication.' },
      { at: 'after lineCount', width: 'packed uint32', field: 'lineValueWidth', meaning: 'bitWidth(maximum line value), where bitWidth(0) = 0. The width of the index in a row is instead bitWidth(lineCount).' },
      { at: 'after lineValueWidth', width: 'lineValueWidth bits per line', field: 'lines', meaning: 'Unsigned, low-bit-first line values, not deltas.' }
    ],
    notes: [
      'A supplied value of 0 is distinct from an absent line: a nonzero index still selects it (even if all values are zero and occupy 0 bits).',
      'Standalone currently leaves sourceLine unset for both entry and body safepoints: count and value width are both zero, but their packed fields remain in the stream.'
    ],
    sources: [
      'src/Codegen/Metadata/FunctionMetadata.h:37',
      'src/Codegen/Metadata/StackMapEncoding.cpp:255',
      'src/Codegen/Metadata/StackMapEncoding.cpp:269',
      'src/Codegen/Metadata/StackMapEncoding.cpp:304',
      'src/Codegen/Function/SafepointRecorder.cpp:16'
    ]
  },
  {
    id: 'stack-map-derived-runs',
    title: 'StackMap derived runs and final padding',
    status: 'Conditional · derived runs when recorded; end padding always emitted',
    what: 'A derived pointer is an interior address associated with a separately mapped heap base. A row’s derived index points to a run of map-index pairs, one per distinct heap base in the row.',
    why: 'If the runtime moves an object, it needs the base plus the associated derived addresses to update those addresses while preserving their offset from the base.',
    runtime: [
      'Find the heap root maps and derived-run index for the matching resume PC.',
      'If the run index is nonzero, visit heap-root registers in increasing runtime ID, then slots in decreasing signed displacement.',
      'Consume one pair per base in that order. Resolve each pair’s indices in the same root dictionaries to find its derived register/slot locations.'
    ],
    model: `// Logical input: DerivedPointer { FrameLocation base, derived; }.
// Wire after line values; no explicit run lengths or base IDs.
packed_uint32 pairCount;
struct Pair { bits(regIndexWidth) reg; bits(slotIndexWidth) slot; };
Pair pairs[pairCount];
zero_bits until_byte_boundary;
uint32_t readAheadZeros;`,
    encoding: [
      { at: 'after line values', width: 'packed uint32', field: 'pairCount', meaning: 'Total number of pairs across runs, not number of runs.' },
      { at: 'after pairCount', width: 'regIndexWidth + slotIndexWidth bits per pair', field: 'derivedPairs', meaning: 'Register index, then slot index, both one-based or zero. Use unpadded natural widths for the shared root dictionaries. Row-derived index i points to pairs[i−1].' },
      { at: 'after last pair', width: '0–7 bits', field: 'end of partial byte', meaning: 'Unwritten high bits are zero; no packed padding-count field here.' },
      { at: 'next byte boundary', width: '4 bytes', field: 'read-ahead padding', meaning: 'Four zero bytes for the runtime’s five-byte bit-reading window. Separate from any later alignment before the LSDA.' }
    ],
    notes: [
      'An empty logical derived list gives row index 0. When a list is present, every distinct heap root gets a pair, even if its derived set is empty. The writer rejects a base not in the heap map and omits the location when it equals the base itself.',
      'Example: a row roots RBX, RDX, RBP−8 and RBP−40; only RBX has a derived location in RDI. For a run starting at index 3, consume pairs 3–6 for RDX, RBX, RBP−8, RBP−40 respectively. Only pair 4 has a nonzero register-map index; leaving out the empty pair for RDX would associate RDI with the wrong base.',
      'One body producer records the hidden base parameter of a by-reference struct or tuple as a heap root and its argument address as derived. Independent stack addresses, when tracked, go in the stack-relocation columns instead.'
    ],
    sources: [
      'src/Codegen/Metadata/StackMapEncoding.cpp:152',
      'src/Codegen/Metadata/StackMapEncoding.cpp:169',
      'src/Codegen/Metadata/StackMapEncoding.cpp:311',
      'src/Codegen/Function/SafepointRecorder.cpp:48',
      'src/Utils/BinaryUtils.h:103'
    ]
  },
  {
    id: 'exception-lsda',
    title: 'Exception LSDA and protected call sites',
    status: 'Conditional · present when standalone records protected calls',
    what: 'Language-specific data (LSDA) that links protected machine-code ranges to landing pads and catch actions. The standalone producer adds a range only for a call emitted with an exception handler.',
    why: 'Normal outgoing-stack cleanup may be skipped on a throw. The runtime needs to identify the applicable handler and redirect execution to its landing pad, where the generated code restores RSP to the body frame position.',
    runtime: [
      'Follow a nonzero LSDA rel32 from the descriptor; a zero reference means there is no local LSDA.',
      'Subtract one from the saved PC, then subtract the function start. This places a call’s return PC back inside its [start, start+length) range.',
      'Follow the action chain and test the thrown type against each catch type. A match selects the landing pad at entry + landingPad.',
      'The generated landing pad resets RSP to RBP−frameSize before executing handler code.'
    ],
    model: `// Logical range (not wire).
struct ExceptionRange {
    uint32_t begin, end;            // entry-relative, [begin,end)
    optional<uint32_t> landingPad;
    CatchAction catches[];
};
// Wire interval, four consecutive ULEB128 values.
struct CallSite { uleb start, length, landingPad, action; };`,
    encoding: [
      { at: '0', width: '1', field: 'landingPadEncoding', meaning: '0xff: omit a separate landing-pad base; use the managed entry.' },
      { at: '1', width: '1', field: 'typeEncoding', meaning: '0x00: absolute eight-byte type pointers.' },
      { at: '2', width: 'ULEB128', field: 'typeEndDisplacement', meaning: 'To the end of the type array, measured from just after this ULEB field, not from LSDA start or from the start of the pointer array.' },
      { at: 'after typeEndDisplacement', width: '1 byte', field: 'callSiteEncoding', meaning: '0x01: each call-site field is ULEB128.' },
      { at: 'after callSiteEncoding', width: 'ULEB128', field: 'callSiteBytes', meaning: 'Byte length of the call-site table, not a count of rows.' },
      { at: 'after callSiteBytes, repeated to table end', width: '4 ULEB128s per site', field: 'start, length, landingPad, action', meaning: 'start = call offset from entry; length = end − start; landingPad = entry-relative offset or 0; action = one-based byte offset into the immediately following action table, or 0.' },
      { at: 'after call-site table', width: 'variable', field: 'actions, padding, catch types', meaning: 'Action chains follow immediately. After zero padding, the reversed absolute pointer table ends at the advertised type end.' }
    ],
    notes: [
      'ULEB128 writes low seven-bit groups first; bit 7 means another byte follows. Each field ends at the first byte with bit 7 clear. The type-end displacement encoding is included when determining the final eight-byte alignment.',
      'Production intervals cover the call instruction itself, not target loading or outgoing-stack cleanup. The range’s end is also the return PC recorded for a tracked call; EH range lookup and exact stack-map PC lookup have different keys. Protected intervals are nonempty, ordered and nonoverlapping.',
      'Standalone emits a landing pad and a catch list for each recorded protected range. The serializer can also encode a range with no actions or no landing pad, but rejects actions without a landing pad.',
      'RAISE_EXCEPTION calls CJ_MCC_ThrowException (exception in RDI) and emits ud2 if it returns. GET_EXCEPTION calls CJ_MCC_GetExceptionWrapper; the wrapper is not a managed root. BEGIN_CATCH calls CJ_MCC_PostThrowException with the supplied exception operand in RDI, then uses RAX; the latter call can itself have a handler.'
    ],
    sources: [
      'src/Codegen/Metadata/FunctionEncoding.cpp:85',
      'src/Codegen/Metadata/FunctionEncoding.cpp:120',
      'src/Codegen/Metadata/ExceptionEmission.cpp:12',
      'src/Codegen/Metadata/ExceptionEmission.cpp:61',
      'src/Codegen/Function/CompileBlock.cpp:31',
      'src/Codegen/Expression/Call/CallEmission.cpp:95',
      'src/Codegen/Expression/Exception/CompileException.cpp:11',
      'src/Codegen/Expression/Call/CompileIntrinsic.cpp:11',
      'src/Utils/BinaryUtils.h:105',
      'runtime/src/Exception/EhTable.cpp:122'
    ]
  },
  {
    id: 'exception-actions-types',
    title: 'Exception actions and catch-type table',
    status: 'Conditional · embedded in the LSDA',
    what: 'An action chain lists catch selectors in handler order. A selector names one runtime TypeInfo pointer or a null catch-all pointer in the LSDA’s reversed type array.',
    why: 'The runtime can test the exceptional object against the catch clauses in order, and multiple clauses or ranges can refer to the same catch type without repeating its absolute pointer.',
    runtime: [
      'Locate the action table immediately after the call-site bytes. For a nonzero call-site action A, start at actionTable + A−1.',
      'Read the selector and load the little-endian pointer at typeEnd−8×selector. A null pointer denotes catch-all.',
      'Interpret the next delta at the byte after the selector. Zero ends the chain; otherwise add the delta to the start address of that delta field.'
    ],
    model: `// Logical table: ordered ranges + catchTypes[], indexed from 1.
// Wire action:
struct Action { uint8_t selector; sleb128 nextDelta; };
// Wire tail, after actions and zero alignment padding:
le_u64 catchTypesReversed[];       // typeEnd is one past the last pointer`,
    encoding: [
      { at: 'action start +0 byte', width: '1 byte', field: 'selector', meaning: 'Raw unsigned byte, not a LEB field. Selectors range from 1 to catch-type count (at most 255).' },
      { at: 'action start +1 byte', width: '1 byte as emitted', field: 'nextDelta', meaning: 'SLEB128 00 at the end of a chain or 01 to reach the next selector one byte after this delta’s start.' },
      { at: 'after all actions', width: 'variable bytes', field: 'zero padding', meaning: 'Let e be the type-end displacement including padding. Add zero bytes until (2 + ULEB128 byte width of e + e) is a multiple of 8. Both typeEnd and the start of the eight-byte pointer table are then aligned.' },
      { at: 'typeEnd − 8×selector', width: '8 bytes per type', field: 'catch type pointer', meaning: 'Absolute little-endian TypeInfo pointer; zero denotes catch-all. Selector 1 is the last eight-byte word before typeEnd.' }
    ],
    notes: [
      'Exception emission interns catch selectors by resolved TypeInfo address and reuses a handler’s ordered catch list across sites. The serializer still emits action bytes per range; type pointers themselves appear once per selector in the reversed array. An empty handler type list becomes a single catch-all clause.',
      'The serializer can resolve local TypeRef indices from a supplied address list; standalone emission resolves each catch type through the runtime before serialization, so its LSDA carries absolute addresses directly.',
      'Worked LSDA: one range [0x10,0x15), landing pad 0x28, selector 1 typed then selector 2 catch-all. Hex bytes begin ff 00 1d 01 04 | 10 05 28 01 | 01 01 02 00 | 00 00 00. The single call site claims four bytes; action 1 starts at byte 9. Delta 1 at byte 10 advances to selector 2 at byte 11, whose delta is 0. The type array begins at byte 16 with a zero pointer (selector 2), then the typed pointer at byte 24 (selector 1). The advertised type end is byte 3 + 0x1d = 32.'
    ],
    sources: [
      'src/Codegen/Metadata/ExceptionEmission.cpp:21',
      'src/Codegen/Metadata/ExceptionEmission.cpp:35',
      'src/Codegen/Metadata/ExceptionEmission.cpp:76',
      'src/Codegen/Metadata/FunctionEncoding.cpp:10',
      'src/Codegen/Metadata/FunctionEncoding.cpp:97',
      'src/Codegen/Metadata/FunctionEncoding.cpp:120',
      'runtime/src/Exception/EhTable.cpp:68',
      'runtime/src/Exception/EhTable.cpp:163'
    ]
  }
];
