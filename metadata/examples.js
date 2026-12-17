(() => {
  'use strict';

  class Specimen {
    bytes = [];
    fields = [];
    bit = 0;

    write(name, value, width, note = '') {
      if (width === 0) return;
      const bits = BigInt.asUintN(width, BigInt(value));
      this.fields.push({ name, start: this.bit, width, value: String(value), note });
      for (let i = 0; i < width; ++i, ++this.bit) {
        const byte = this.bit >> 3;
        this.bytes[byte] = (this.bytes[byte] ?? 0) | Number((bits >> BigInt(i)) & 1n) << (this.bit & 7);
      }
    }

    compact(name, value, note = '') {
      if (value <= 11) {
        this.write(name, value, 4, note);
        return;
      }
      const count = Math.ceil(Math.log2(value + 1) / 8);
      this.write(`${name}: size tag`, 11 + count, 4, `Read the next ${count * 8} bits as the field value.`);
      this.write(name, value, count * 8, note);
    }

    uleb(name, value, note = '') {
      let rest = value;
      do {
        const group = rest % 128;
        rest = Math.floor(rest / 128);
        this.write(name, group | (rest ? 128 : 0), 8, note);
      } while (rest);
    }

    align(bytes, name = 'Alignment padding') {
      const unit = bytes * 8;
      this.write(name, 0, (unit - this.bit % unit) % unit);
    }

    append(other) {
      for (const byte of other.bytes) this.bytes.push(byte);
      for (const field of other.fields) this.fields.push({ ...field, start: field.start + this.bit });
      this.bit += other.bit;
    }
  }

  function writeStackHeader(out, growth) {
    // One register mask, two or three slot bitmaps, one source line, three derived pairs.
    const pad = growth ? 7 : 2;
    out.compact('frameSize', 48, 'Bytes below RBP in the managed frame.');
    out.compact('Slot format', 0, 'Plain bitmap.');
    out.compact('Callee-save mask', 1, 'Bit 0 selects RBX. This example exercises a serializer feature; current body emitters save no such registers.');
    out.compact('RBX spill distance', 5, 'Five qwords below RBP: [rbp-40].');
    out.compact('Row count', 1);
    out.compact('Heap register index width', 1);
    out.compact('Heap slot index width', 2);
    out.compact('Line index width', 1);
    out.compact('Derived run index width', 2 + (growth ? 0 : pad));
    if (growth) {
      out.compact('Stack register index width', 1);
      out.compact('Stack slot index width', 2 + pad);
    }
    const headerPad = out.bit % 8 === 0 ? 4 : 0;
    out.compact('Header padding count', headerPad);
    out.write('Header padding', 0, headerPad);
    return pad;
  }

  function writeStackDictionaries(out, growth) {
    out.compact('Register dictionary count', 1);
    out.compact('Register mask width', 6);
    out.write('Register mask #1', 32, 6, 'Runtime register bit 5 represents RDI.');
    const slots = [[-16, 5], ...(growth ? [[-48, 1]] : []), [-24, 1]];
    out.compact('Slot dictionary count', slots.length);
    out.compact('Slot base width', 8, 'Bits, not bytes. Bases are signed.');
    out.compact('Slot bitmap width', 3);
    slots.forEach(([base, bitmap], i) => {
      out.write(`Slot #${i + 1}: base`, base, 8, `Signed displacement: RBP ${base}.`);
      out.write(`Slot #${i + 1}: bitmap`, bitmap, 3, bitmap === 5
        ? 'Bits 0 and 2 mark -16 and -32. Bit i marks base−8*i.' : `Only bit 0 is set; it marks ${base}.`);
    });
    out.compact('Line dictionary count', 1);
    out.compact('Line value width', 5);
    out.write('Source line #1', 17, 5);
    out.compact('Derived pair count', 3);
    for (const [i, base] of ['RDI', '[rbp-16]', '[rbp-32]'].entries()) {
      out.write(`Derived #${i + 1}: register index`, 0, 1, `No derived register for base ${base}.`);
      out.write(`Derived #${i + 1}: slot index`, i === 0 ? slots.length : 0, 2, i === 0
        ? 'The first base, RDI, owns the derived location [rbp-24].' : `No derived slot for base ${base}.`);
    }
    out.align(1, 'Final byte padding');
    out.write('Reader lookahead', 0, 32, 'Four zero bytes let the runtime read ahead at the end of the bitstream.');
  }

  function stackMap(growth) {
    const out = new Specimen();
    const pad = writeStackHeader(out, growth);
    out.write('Resume PC', 0x23, 32, 'Entry + 0x23: immediately after the example call.');
    out.write('Heap register index', 1, 1, 'Register dictionary #1.');
    out.write('Heap slot index', 1, 2, 'Slot dictionary #1.');
    out.write('Line index', 1, 1, 'Line dictionary #1.');
    out.write('Derived run index', 1, 2, 'Start at derived pair #1; consume a pair for every heap root.');
    if (growth) {
      out.write('Stack register index', 0, 1, 'No stack pointer in a register.');
      out.write('Stack slot index', 2, 2, 'Slot dictionary #2 locates a pointer into the stack, not a heap root.');
    }
    out.write('Row padding', 0, pad, `Encoded in the high bits of the ${growth ? 'stack slot' : 'derived run'} index.`);
    writeStackDictionaries(out, growth);
    return out;
  }

  function exceptionTable() {
    const out = new Specimen();
    out.write('Landing-pad base encoding', 0xff, 8, 'Use function entry.');
    out.write('Type encoding', 0, 8, 'Absolute 64-bit pointers.');
    out.uleb('Type-table end displacement', 29, 'The displacement starts at byte 3 and lands at byte 32. Selector i reads the pointer at end−8*i.');
    out.write('Call-site encoding', 1, 8, 'ULEB128 fields.');
    out.uleb('Call-site byte count', 4);
    out.uleb('Call start', 0x20, 'Entry-relative offset of the call instruction.');
    out.uleb('Call length', 3, 'The resume PC is 0x23.');
    out.uleb('Landing-pad offset', 0x40, 'Entry-relative target.');
    out.uleb('Action offset', 1, 'One-based byte offset: first action record.');
    out.write('Action 1 selector', 1, 8, 'The last type pointer, at byte 24.');
    out.write('Action 1 next delta', 1, 8, 'From this byte to the next selector.');
    out.write('Action 2 selector', 2, 8, 'The pointer at byte 16, here null for catch-all.');
    out.write('Action 2 next delta', 0, 8, 'End of chain.');
    out.align(8);
    out.write('Selector 2 type', 0, 64, 'Catch-all.');
    out.write('Selector 1 type', 0x1122334455667788n, 64, 'Illustrative address, chosen to make byte order visible.');
    return out;
  }

  function descriptor() {
    const out = new Specimen();
    out.write('Stack-map rel32', 52, 32, 'Field at byte 0 → stack map at byte 52.');
    out.write('Code size', 0x50, 32, 'Do not count the prefix or descriptor.');
    out.write('Method token offset', 28, 32);
    out.write('Directory token offset', 30, 32);
    out.write('File token offset', 31, 32);
    out.write('Dictionary offset', 36, 32, 'From descriptor start, not from this field.');
    out.write('Exception-table rel32', 0, 32, 'This specimen has no LSDA; see the protected-call specimen for that payload.');
    out.uleb('Method token index', 1);
    out.write('Method token terminator', 0, 8);
    out.write('Empty directory token', 0, 8);
    out.uleb('File token index', 2);
    out.write('File token terminator', 0, 8);
    out.write('Trace padding', 0, 16);
    out.write('Dictionary format', 1, 8, 'Immediately before the aligned dictionary.');
    out.write('Dictionary count', 2, 32);
    out.write('Subdictionary offset', 8, 32, 'From dictionary start.');
    out.write('Dictionary string', 0x2c622c61, 32, 'Bytes spell a,b, — one fragment per nonempty token.');
    out.write('Dictionary string terminator', 0, 8);
    out.align(4);
    out.append(stackMap(false));
    return out;
  }

  function gcBitmap(wide) {
    const out = new Specimen();
    if (!wide) {
      out.write('Payload reference bits', 5, 63, 'Bits 0 and 2 mark payload offsets 0 and 16. The object header is not part of this bitmap.');
      out.write('Inline tag', 1, 1, 'Bit 63 distinguishes the inline bitmap.');
      return out;
    }
    out.write('Pointer in TypeInfo+16', 0x12345000, 64, 'Illustrative address. The pointed-to record is shown immediately below it for teaching; it is not inline.');
    out.write('External bitmap byte count', 8, 32, 'Bit 63 needs the eighth byte.');
    out.write('External bitmap', 0x8000000000000005n, 64, 'Bits 0, 2, and 63 mark payload offsets 0, 16, and 504. Here bit 63 is a reference bit, not a tag.');
    return out;
  }

  globalThis.metadataExamples = [
    { id: 'stack', record: 'stack-map-prologue', title: 'Stack map · one resume PC', summary: 'One row with heap roots in RDI and two frame slots, a derived slot, and a source line. Toggle stack growth to add a stack pointer and see which dictionary indexes and bit widths change.', build: ({ growth }) => stackMap(growth) },
    { id: 'lsda', record: 'exception-lsda', title: 'Exception table · two catch actions', summary: 'Call at entry+0x20, return PC at +0x23, and landing pad at +0x40. Follow the first action to a typed catch, then to a catch-all.', build: exceptionTable },
    { id: 'descriptor', record: 'function-descriptor', title: 'Function descriptor · header and trace', summary: 'A complete descriptor with two short trace strings and an embedded stack map. Compare the descriptor-relative trace offsets with the field-relative stack-map link.', build: descriptor },
    { id: 'gc', record: 'gc-layout-word', title: 'TypeInfo GC word · inline or external', summary: 'Compare an inline GC word with the pointed-to record required when payload reference bit 63 is needed.', build: ({ wide }) => gcBitmap(wide) },
  ];
})();
