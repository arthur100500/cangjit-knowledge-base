(() => {
  'use strict';

  const groups = [
    { records: globalThis.functionMetadataRecords, title: 'Записи функций', target: 'function-records' },
    { records: globalThis.typeMetadataRecords, title: 'Записи типов и модулей', target: 'type-records' },
  ];
  const $ = (id) => document.getElementById(id);
  const hex = (value, width = 2) => value.toString(16).padStart(width, '0');
  const number = /^\d+$/;

  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
  }

  function flow(steps) {
    const list = node('ol', undefined, 'flow');
    for (const step of steps) list.append(node('li', step));
    return list;
  }

  function makeLayout(fields) {
    const strip = node('div', undefined, 'byte-strip');
    const table = node('table');
    const head = table.createTHead().insertRow();
    for (const heading of ['Смещение / порядок', 'Размер', 'Поле', 'Назначение']) {
      const cell = node('th', heading);
      cell.scope = 'col';
      head.append(cell);
    }
    const body = table.createTBody();
    const switches = [];
    for (const field of fields) {
      const fixed = number.test(field.at) && number.test(field.width);
      const row = body.insertRow();
      row.insertCell().append(node('code', fixed ? `+${field.at}` : field.at));
      row.insertCell().textContent = fixed ? `${field.width} Б` : field.width;
      row.insertCell().append(node('code', field.field));
      row.insertCell().textContent = field.meaning;
      if (!fixed) continue;

      const start = Number(field.at);
      const end = start + Number(field.width) - 1;
      const button = node('button', field.field);
      button.type = 'button';
      button.setAttribute('aria-pressed', 'false');
      button.append(node('span', `+${start}${start === end ? '' : `…${end}`} · ${field.width} Б`));
      button.addEventListener('click', () => {
        for (const entry of switches) {
          entry.row.classList.toggle('selected', entry.row === row);
          entry.button.setAttribute('aria-pressed', String(entry.button === button));
        }
      });
      switches.push({ row, button });
      strip.append(button);
    }
    const wrap = node('div', undefined, 'table-wrap');
    wrap.append(table);
    return strip.childElementCount ? [strip, wrap] : [wrap];
  }

  function sourceLinks(sources) {
    const details = node('details', undefined, 'sources');
    details.append(node('summary', 'Где запись создаётся и читается'));
    const list = node('ul');
    for (const ref of sources) {
      const item = node('li');
      if (location.protocol === 'file:') {
        const link = node('a', ref);
        const [path] = ref.split(':');
        const checkout = path.startsWith('runtime/') ? 'cangjie_runtime' : 'cangjie-jit-standalone';
        link.href = `../../${checkout}/${path}`;
        item.append(link);
      } else {
        item.append(node('code', ref));
      }
      list.append(item);
    }
    details.append(list);
    return details;
  }

  function renderRecordDetails(record) {
    const details = node('details', undefined, 'record-details');
    const model = node('pre');
    model.append(node('code', record.model));
    details.append(node('summary', 'Как читается запись и где лежат байты'),
      node('p', record.why),
      node('h4', 'Как читается запись'), flow(record.runtime),
      node('h4', 'Расположение байтов'), ...makeLayout(record.encoding),
      node('h4', 'Модель в синтаксисе C'), model);
    if (record.notes.length) {
      const notes = node('ul');
      for (const note of record.notes) notes.append(node('li', note));
      details.append(notes);
    }
    details.append(sourceLinks(record.sources));
    return details;
  }

  function renderRecord(record) {
    const article = node('article', undefined, 'record');
    article.id = record.id;
    const title = node('h3', record.title);
    title.id = `${record.id}-title`;
    article.setAttribute('aria-labelledby', title.id);
    article.append(node('span', record.status, 'badge'), title, node('p', record.what), renderRecordDetails(record));
    return article;
  }

  function renderReference() {
    const index = [];
    for (const { records, title, target } of groups) {
      const heading = node('h2', title);
      $('toc').append(heading);
      const entries = [];
      for (const record of records) {
        const article = renderRecord(record);
        $(target).append(article);
        const link = node('a', record.title);
        link.href = `#${record.id}`;
        $('toc').append(link);
        entries.push({ article, link, terms: JSON.stringify(record).toLowerCase() });
      }
      index.push({ heading, entries });
    }
    const applySearch = () => {
      const query = $('search').value.toLowerCase().trim();
      const words = query.split(/\s+/);
      let shown = 0;
      for (const { heading, entries } of index) {
        let count = 0;
        for (const { article, link, terms } of entries) {
          const visible = words.every((word) => terms.includes(word));
          article.hidden = link.hidden = !visible;
          if (visible) ++count;
        }
        heading.hidden = count === 0;
        shown += count;
      }
      $('search-status').hidden = !query;
      $('search-status').textContent = `Найдено записей: ${shown}`;
    };
    $('search').addEventListener('input', applySearch);
    const revealTarget = () => {
      const target = $(location.hash.slice(1));
      if (target?.matches('.record') && target.hidden) {
        $('search').value = '';
        applySearch();
      }
      target?.scrollIntoView();
    };
    window.addEventListener('hashchange', revealTarget);
    document.addEventListener('click', (event) => {
      const link = event.target.closest('a[href^="#"]');
      if (link?.hash === location.hash) revealTarget();
    });
    applySearch();
    if (location.hash) revealTarget();
  }

  function renderBytes(bytes) {
    const fragments = document.createDocumentFragment();
    const cells = [];
    for (let i = 0; i < bytes.length; i += 8) {
      const line = node('div', undefined, 'hex-line');
      line.append(node('span', hex(i, 4), 'hex-offset'));
      for (const byte of bytes.slice(i, i + 8)) {
        const cell = node('span', hex(byte), 'hex-byte');
        line.append(cell);
        cells.push(cell);
      }
      fragments.append(line);
    }
    $('example-bytes').replaceChildren(fragments);
    $('accessible-bytes').textContent = bytes.map((byte) => hex(byte)).join(' ');
    return cells;
  }

  function selectingBits(bytes, cells, field) {
    const end = field.start + field.width;
    const firstByte = Math.floor(field.start / 8);
    const lastByte = Math.floor((end - 1) / 8);
    for (const [i, cell] of cells.entries()) cell.classList.toggle('on', i >= firstByte && i <= lastByte);
    const lines = node('div', undefined, 'bit-lines');
    const accessible = [];
    for (let i = firstByte; i <= lastByte; ++i) {
      const row = node('div', undefined, 'bit-byte');
      row.setAttribute('aria-hidden', 'true');
      row.title = `Байт 0x${hex(i)}, биты 0–7`;
      for (let bit = 0; bit < 8; ++bit) {
        const offset = i * 8 + bit;
        const selected = offset >= field.start && offset < end;
        const value = (bytes[i] >> bit) & 1;
        if (selected) accessible.push(value);
        row.append(node('span', value, selected ? 'on' : ''));
      }
      lines.append(row);
    }
    lines.append(node('span', `Выбранные биты, начиная с младшего: ${accessible.join(' ')}`, 'sr-only'));
    $('example-detail').replaceChildren(node('strong', field.name),
      node('p', `Начальный бит: ${field.start} · длина в битах: ${field.width} · значение: ${field.value}${field.note ? ` — ${field.note}` : ''}`), lines);
  }

  function renderLab(examples) {
    const select = $('example');
    for (const example of examples) {
      const option = node('option', example.title);
      option.value = example.id;
      select.append(option);
    }
    const show = () => {
      const example = examples.find(({ id }) => id === select.value);
      $('growth-control').hidden = example.id !== 'stack';
      $('bitmap-control').hidden = example.id !== 'gc';
      const { bytes, fields } = example.build({ growth: $('growth').checked, wide: $('wide-bitmap').checked });
      $('example-summary').textContent = `${example.summary} Показано байтов: ${bytes.length}.`;
      const reference = node('a', 'Описание записи →');
      reference.href = `#${example.record}`;
      $('example-reference').replaceChildren(reference);
      const cells = renderBytes(bytes);
      const buttons = fields.map((field) => {
        const button = node('button', field.name);
        button.type = 'button';
        button.addEventListener('click', () => selectField(field));
        return button;
      });
      function selectField(field) {
        buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(field === fields[i])));
        selectingBits(bytes, cells, field);
      }
      $('example-fields').replaceChildren(...buttons);
      selectField(fields[0]);
    };
    select.addEventListener('change', show);
    $('growth').addEventListener('change', show);
    $('wide-bitmap').addEventListener('change', show);
    show();
  }

  renderReference();
  renderLab(globalThis.metadataExamples);
})();
