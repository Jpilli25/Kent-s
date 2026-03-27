(() => {
  const state = {
    friends: [],
    items: [],
    taxCents: 0,
    tipCents: 0,
  };

  const el = {
    themeToggle: document.getElementById('theme-toggle'),

    receiptDropzone: document.getElementById('receipt-dropzone'),
    receiptFile: document.getElementById('receipt-file'),
    receiptPreviewWrap: document.getElementById('receipt-preview-wrap'),
    receiptPreview: document.getElementById('receipt-preview'),
    receiptExtract: document.getElementById('receipt-extract'),
    receiptClear: document.getElementById('receipt-clear'),
    receiptStatus: document.getElementById('receipt-status'),

    addOrderForm: document.getElementById('add-order-form'),
    orderItem: document.getElementById('order-item'),
    orderPrice: document.getElementById('order-price'),
    orderItemDatalist: document.getElementById('order-item-datalist'),
    newFriendName: document.getElementById('new-friend-name'),
    addFriendBtn: document.getElementById('add-friend-btn'),
    orderFriends: document.getElementById('order-friends'),
    ordersList: document.getElementById('orders-list'),
    ordersEmpty: document.getElementById('orders-empty'),
    resetOrdersBtn: document.getElementById('reset-orders-btn'),

    taxAmount: document.getElementById('tax-amount'),
    tipAmount: document.getElementById('tip-amount'),

    subtotal: document.getElementById('subtotal'),
    tax: document.getElementById('tax'),
    tip: document.getElementById('tip'),
    total: document.getElementById('total'),

    splitEmpty: document.getElementById('split-empty'),
    splitBody: document.getElementById('split-body'),

    copySummaryBtn: document.getElementById('copy-summary-btn'),
    friendsTotal: document.getElementById('friends-total'),
    copyStatus: document.getElementById('copy-status'),
  };

  function uid(prefix) {
    return `${prefix}_${Math.random().toString(16).slice(2)}_${Date.now().toString(16)}`;
  }

  function normalizeName(name) {
    return String(name ?? '').trim();
  }

  function findFriendByName(name) {
    const normalized = normalizeName(name).toLowerCase();
    if (!normalized) return null;
    return state.friends.find((f) => f.name.toLowerCase() === normalized) ?? null;
  }

  function getOrCreateFriend(name) {
    const normalized = normalizeName(name);
    if (!normalized) return null;

    const existing = findFriendByName(normalized);
    if (existing) return existing;

    const friend = { id: uid('friend'), name: normalized };
    state.friends.push(friend);
    return friend;
  }

  const THEME_STORAGE_KEY = 'bill_splitter_theme';

  function isValidTheme(theme) {
    return theme === 'midnight' || theme === 'light-ice';
  }

  function applyTheme(theme) {
    const safeTheme = isValidTheme(theme) ? theme : 'midnight';

    if (safeTheme === 'midnight') {
      document.documentElement.removeAttribute('data-theme');
    } else {
      document.documentElement.setAttribute('data-theme', safeTheme);
    }

    if (el.themeToggle) {
      el.themeToggle.setAttribute('data-theme', safeTheme);
      el.themeToggle.setAttribute(
        'aria-label',
        safeTheme === 'midnight' ? 'Switch to Light Ice theme' : 'Switch to Midnight theme'
      );
    }
  }

  function loadTheme() {
    try {
      const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (stored && isValidTheme(stored)) return stored;
      if (stored) return 'light-ice';
    } catch {
      // Ignore storage failures
    }
    return 'midnight';
  }

  function saveTheme(theme) {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage failures
    }
  }

  let receiptObjectUrl = null;
  let receiptFileObj = null;

  function setReceiptStatus(text) {
    if (!el.receiptStatus) return;
    el.receiptStatus.textContent = text;
  }

  function setReceiptControlsEnabled(enabled) {
    if (el.receiptExtract) el.receiptExtract.disabled = !enabled;
    if (el.receiptClear) el.receiptClear.disabled = !enabled;
  }

  function clearReceipt() {
    receiptFileObj = null;
    if (receiptObjectUrl) {
      URL.revokeObjectURL(receiptObjectUrl);
      receiptObjectUrl = null;
    }

    if (el.receiptFile) el.receiptFile.value = '';
    if (el.receiptPreviewWrap) el.receiptPreviewWrap.style.display = 'none';
    if (el.receiptPreview) el.receiptPreview.src = '';

    setReceiptControlsEnabled(false);
    setReceiptStatus('');
  }

  function setReceiptFile(file) {
    if (!file) {
      clearReceipt();
      return;
    }

    receiptFileObj = file;
    if (receiptObjectUrl) URL.revokeObjectURL(receiptObjectUrl);
    receiptObjectUrl = URL.createObjectURL(file);

    if (el.receiptPreview) el.receiptPreview.src = receiptObjectUrl;
    if (el.receiptPreviewWrap) el.receiptPreviewWrap.style.display = 'block';

    setReceiptControlsEnabled(true);
    setReceiptStatus('Ready to extract.');
  }

  function normalizeItemLabel(raw) {
    let s = String(raw ?? '');

    s = s
      .replace(/\s+/g, ' ')
      .replace(/^\s*\d+\s*[x×]\s*/i, '')
      .replace(/^\s*[x×]\s*\d+\s*/i, '')
      .replace(/\s*\$\s*:?\s*$/g, '')
      .replace(/\s*:\s*$/g, '')
      .replace(/[\$]+/g, '')
      .trim();

    return s;
  }

  function parseReceiptTextToItems(text) {
    const lines = String(text ?? '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const items = [];

    for (const line of lines) {
      // Common pattern: ITEM NAME ... 12.34
      const match = line.match(/^(.*?)(\d{1,4}(?:[.,]\d{2}))\s*$/);
      if (!match) continue;

      const rawName = match[1]
        .replace(/\s{2,}/g, ' ')
        .replace(/[\*#@]+/g, '')
        .trim();
      const rawPrice = match[2].replace(',', '.');

      const cleanedName = normalizeItemLabel(rawName);
      if (!cleanedName) continue;

      // Skip likely totals and meta lines
      if (/^(subtotal|sub\s*total|total|tax|tip|gratuity|balance|amount|change)\b/i.test(cleanedName)) {
        continue;
      }

      const cents = parseMoneyToCents(rawPrice);
      if (cents == null || cents === 0) continue;

      items.push({ name: cleanedName, priceCents: cents });
    }

    return items;
  }

  async function extractReceiptItems() {
    if (!receiptFileObj) return;

    if (!window.Tesseract || !window.Tesseract.recognize) {
      setReceiptStatus('OCR engine not available.');
      return;
    }

    setReceiptControlsEnabled(false);
    setReceiptStatus('Reading receipt…');

    try {
      const result = await window.Tesseract.recognize(receiptFileObj, 'eng', {
        logger: (m) => {
          if (m?.status === 'recognizing text' && typeof m.progress === 'number') {
            setReceiptStatus(`Extracting… ${Math.round(m.progress * 100)}%`);
          }
        },
      });

      const text = result?.data?.text ?? '';
      const parsed = parseReceiptTextToItems(text);

      if (parsed.length === 0) {
        setReceiptStatus('No items found. Try a clearer photo.');
        setReceiptControlsEnabled(true);
        return;
      }

      parsed.forEach((p) => {
        state.items.push({
          id: uid('item'),
          name: p.name,
          priceCents: p.priceCents,
          shares: {},
        });
      });

      setReceiptStatus(`Added ${parsed.length} item${parsed.length === 1 ? '' : 's'}.`);
      setReceiptControlsEnabled(true);
      render();
    } catch {
      setReceiptStatus('Could not extract. Try a different photo.');
      setReceiptControlsEnabled(true);
    }
  }

  function clampNonNegativeInt(n) {
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.trunc(n));
  }

  function parseMoneyToCents(raw) {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed) return null;

    const normalized = trimmed
      .replace(/[^0-9.\-]/g, '')
      .replace(/(\..*)\./g, '$1');

    if (!normalized) return null;

    const value = Number(normalized);
    if (!Number.isFinite(value)) return null;

    const cents = Math.round(value * 100);
    if (cents < 0) return null;

    return cents;
  }

  function formatCents(cents) {
    const safe = clampNonNegativeInt(cents);
    return `$${(safe / 100).toFixed(2)}`;
  }

  function computeSubtotalCents() {
    return state.items.reduce((sum, it) => sum + it.priceCents, 0);
  }

  function allocateProportional(totalCents, weightsById) {
    const ids = Object.keys(weightsById);
    const weights = ids.map((id) => clampNonNegativeInt(weightsById[id]));
    const weightSum = weights.reduce((a, b) => a + b, 0);

    const allocation = {};
    if (totalCents === 0 || weightSum === 0) {
      ids.forEach((id) => {
        allocation[id] = 0;
      });
      return allocation;
    }

    const rawShares = ids.map((id, idx) => {
      const w = weights[idx];
      const exact = (totalCents * w) / weightSum;
      const floor = Math.floor(exact);
      return { id, floor, frac: exact - floor };
    });

    let allocated = rawShares.reduce((s, r) => s + r.floor, 0);
    let remainder = totalCents - allocated;

    rawShares.sort((a, b) => b.frac - a.frac);
    for (let i = 0; i < rawShares.length && remainder > 0; i += 1) {
      rawShares[i].floor += 1;
      remainder -= 1;
    }

    rawShares.forEach((r) => {
      allocation[r.id] = r.floor;
    });

    return allocation;
  }

  function computeSplit() {
    const subtotal = computeSubtotalCents();

    const friendItemCents = {};
    state.friends.forEach((f) => {
      friendItemCents[f.id] = 0;
    });

    state.items.forEach((item) => {
      const shareIds = Object.keys(item.shares).filter((id) => item.shares[id]);
      if (shareIds.length === 0) return;

      const split = allocateProportional(item.priceCents, Object.fromEntries(shareIds.map((id) => [id, 1])));
      shareIds.forEach((id) => {
        friendItemCents[id] += split[id] ?? 0;
      });
    });

    const taxAlloc = allocateProportional(state.taxCents, friendItemCents);
    const tipAlloc = allocateProportional(state.tipCents, friendItemCents);

    const results = state.friends.map((f) => {
      const itemsCents = friendItemCents[f.id] ?? 0;
      const taxCents = taxAlloc[f.id] ?? 0;
      const tipCents = tipAlloc[f.id] ?? 0;
      return {
        id: f.id,
        name: f.name,
        itemsCents,
        taxCents,
        tipCents,
        totalCents: itemsCents + taxCents + tipCents,
      };
    });

    return { subtotal, results };
  }

  function assignedNameText(item) {
    const ids = Object.keys(item.shares).filter((id) => item.shares[id]);
    if (ids.length === 0) return 'Unassigned';
    if (state.friends.length > 0 && ids.length === state.friends.length) return 'All';
    const names = ids
      .map((id) => state.friends.find((f) => f.id === id)?.name)
      .filter(Boolean);
    return names.length ? names.join(', ') : 'Unknown';
  }

  function renderOrders() {
    if (!el.ordersList || !el.ordersEmpty) return;

    el.ordersList.innerHTML = '';

    if (state.items.length === 0) {
      el.ordersEmpty.style.display = 'block';
    } else {
      el.ordersEmpty.style.display = 'none';
    }

    state.items.forEach((it) => {
      const li = document.createElement('li');
      li.className = 'list__item';

      const left = document.createElement('div');
      if (editingItemId === it.id) {
        const editWrap = document.createElement('div');
        editWrap.className = 'stack';

        const row = document.createElement('div');
        row.className = 'row row--wrap';

        const nameLabel = document.createElement('label');
        nameLabel.className = 'field';
        nameLabel.innerHTML = `<span class="field__label">Item</span>`;
        const nameInput = document.createElement('input');
        nameInput.type = 'text';
        nameInput.value = it.name;
        nameLabel.appendChild(nameInput);

        const priceLabel = document.createElement('label');
        priceLabel.className = 'field field--money';
        priceLabel.innerHTML = `<span class="field__label">Price</span>`;
        const priceInput = document.createElement('input');
        priceInput.type = 'text';
        priceInput.inputMode = 'decimal';
        priceInput.value = (it.priceCents / 100).toFixed(2);
        priceLabel.appendChild(priceInput);

        row.appendChild(nameLabel);
        row.appendChild(priceLabel);

        const sharesLabel = document.createElement('div');
        sharesLabel.className = 'field__label';
        sharesLabel.textContent = 'Split between';

        const sharesWrap = document.createElement('div');
        sharesWrap.className = 'shares';

        const nextShares = { ...it.shares };
        state.friends.forEach((f) => {
          const label = document.createElement('label');
          label.className = 'share';

          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.checked = Boolean(nextShares[f.id]);
          cb.addEventListener('change', () => {
            nextShares[f.id] = cb.checked;
          });

          const txt = document.createElement('span');
          txt.textContent = f.name;

          label.appendChild(cb);
          label.appendChild(txt);
          sharesWrap.appendChild(label);
        });

        const actions = document.createElement('div');
        actions.className = 'row';

        const saveBtn = document.createElement('button');
        saveBtn.className = 'btn';
        saveBtn.type = 'button';
        saveBtn.textContent = 'Save';
        saveBtn.addEventListener('click', () => {
          const nextName = normalizeItemLabel(nameInput.value);
          const nextPrice = parseMoneyToCents(priceInput.value);
          if (!nextName) return;
          if (nextPrice == null) return;

          it.name = nextName;
          it.priceCents = nextPrice;

          const cleanedShares = {};
          state.friends.forEach((f) => {
            if (nextShares[f.id]) cleanedShares[f.id] = true;
          });
          it.shares = cleanedShares;

          editingItemId = null;
          render();
        });

        const cancelBtn = document.createElement('button');
        cancelBtn.className = 'btn btn--ghost';
        cancelBtn.type = 'button';
        cancelBtn.textContent = 'Cancel';
        cancelBtn.addEventListener('click', () => {
          editingItemId = null;
          renderOrders();
        });

        actions.appendChild(saveBtn);
        actions.appendChild(cancelBtn);

        editWrap.appendChild(row);
        editWrap.appendChild(sharesLabel);
        editWrap.appendChild(sharesWrap);
        editWrap.appendChild(actions);

        left.appendChild(editWrap);
      } else {
        left.innerHTML = `<div><strong>${escapeHtml(assignedNameText(it))}</strong></div><div class="hint">${escapeHtml(it.name)}</div>`;
      }

      const right = document.createElement('div');
      right.className = 'row';

      const price = document.createElement('span');
      price.className = 'mono';
      price.textContent = formatCents(it.priceCents);

      const del = document.createElement('button');
      del.className = 'btn btn--ghost';
      del.type = 'button';
      del.textContent = 'Remove';
      del.addEventListener('click', () => {
        if (editingItemId === it.id) editingItemId = null;
        state.items = state.items.filter((x) => x.id !== it.id);

        render();
      });

      const edit = document.createElement('button');
      edit.className = 'btn btn--ghost';
      edit.type = 'button';
      edit.textContent = editingItemId === it.id ? 'Close' : 'Edit';
      edit.addEventListener('click', () => {
        editingItemId = editingItemId === it.id ? null : it.id;
        renderOrders();
      });

      right.appendChild(price);
      right.appendChild(edit);
      right.appendChild(del);

      li.appendChild(left);
      li.appendChild(right);
      el.ordersList.appendChild(li);
    });
  }

  function renderFriendChooser() {
    if (!el.orderFriends) return;

    el.orderFriends.innerHTML = '';

    if (state.friends.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'hint';
      empty.textContent = 'Add friends to split items.';
      el.orderFriends.appendChild(empty);
      return;
    }

    state.friends.forEach((f) => {
      const label = document.createElement('label');
      label.className = 'share';

      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = selectedFriendIds.has(f.id);
      input.addEventListener('change', () => {
        if (input.checked) selectedFriendIds.add(f.id);
        else selectedFriendIds.delete(f.id);
      });

      const text = document.createElement('span');
      text.textContent = f.name;

      label.appendChild(input);
      label.appendChild(text);
      el.orderFriends.appendChild(label);
    });
  }

  function unassignedReceiptItems() {
    return state.items.filter((it) => Object.keys(it.shares).every((id) => !it.shares[id]));
  }

  function findUnassignedReceiptItemByName(name) {
    const normalized = normalizeName(name).toLowerCase();
    if (!normalized) return null;
    return unassignedReceiptItems().find((it) => it.name.toLowerCase() === normalized) ?? null;
  }

  function renderOrderItemDatalist() {
    if (!el.orderItemDatalist) return;

    const items = unassignedReceiptItems();
    el.orderItemDatalist.innerHTML = '';

    items.forEach((it) => {
      const opt = document.createElement('option');
      opt.value = it.name;
      opt.label = `${it.name} — ${formatCents(it.priceCents)}`;
      el.orderItemDatalist.appendChild(opt);
    });
  }

  function renderTotals() {
    const { subtotal, results } = computeSplit();

    el.subtotal.textContent = formatCents(subtotal);
    el.tax.textContent = formatCents(state.taxCents);
    el.tip.textContent = formatCents(state.tipCents);
    el.total.textContent = formatCents(subtotal + state.taxCents + state.tipCents);

    el.splitBody.innerHTML = '';

    const hasAssignedItems = state.items.some((it) => Object.keys(it.shares).some((id) => it.shares[id]));
    const hasData = state.friends.length > 0 && (hasAssignedItems || state.taxCents > 0 || state.tipCents > 0);
    el.splitEmpty.style.display = hasData ? 'none' : 'block';

    if (el.friendsTotal) {
      if (!hasData) {
        el.friendsTotal.style.display = 'none';
      } else {
        const friendsSum = results.reduce((sum, r) => sum + r.totalCents, 0);
        el.friendsTotal.textContent = `Bill total: ${formatCents(friendsSum)}`;
        el.friendsTotal.style.display = 'inline';
      }
    }

    results.forEach((r) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${escapeHtml(r.name)}</td>
        <td class="right mono">${formatCents(r.itemsCents)}</td>
        <td class="right mono">${formatCents(r.taxCents)}</td>
        <td class="right mono">${formatCents(r.tipCents)}</td>
        <td class="right mono"><strong>${formatCents(r.totalCents)}</strong></td>
      `;
      el.splitBody.appendChild(tr);
    });

    el.copySummaryBtn.disabled = !hasData;
  }

  function escapeHtml(s) {
    return String(s)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;');
  }

  function clearCopyStatusSoon() {
    if (!el.copyStatus.textContent) return;
    window.setTimeout(() => {
      el.copyStatus.textContent = '';
    }, 1500);
  }

  function buildSummaryText() {
    const { subtotal, results } = computeSplit();

    const itemLinesByFriendId = {};
    state.friends.forEach((f) => {
      itemLinesByFriendId[f.id] = [];
    });

    state.items.forEach((item) => {
      const shareIds = Object.keys(item.shares).filter((id) => item.shares[id]);
      if (shareIds.length === 0) return;

      const split = allocateProportional(item.priceCents, Object.fromEntries(shareIds.map((id) => [id, 1])));
      shareIds.forEach((id) => {
        const cents = split[id] ?? 0;
        itemLinesByFriendId[id].push(`  ${normalizeItemLabel(item.name)}: ${formatCents(cents)}`);
      });
    });

    const lines = [];

    if (state.taxCents !== 0 || state.tipCents !== 0) {
      lines.push(`Subtotal: ${formatCents(subtotal)}`);
      lines.push(`Tax: ${formatCents(state.taxCents)}`);
      lines.push(`Tip: ${formatCents(state.tipCents)}`);
      lines.push(`Total: ${formatCents(subtotal + state.taxCents + state.tipCents)}`);
      lines.push('');
    }

    results.forEach((r) => {
      if (state.taxCents === 0 && state.tipCents === 0) {
        lines.push(`${r.name}: ${formatCents(r.itemsCents)}`);
      } else {
        lines.push(`${r.name}: ${formatCents(r.totalCents)} (items ${formatCents(r.itemsCents)} + tax ${formatCents(r.taxCents)} + tip ${formatCents(r.tipCents)})`);
      }

      const itemLines = itemLinesByFriendId[r.id] ?? [];
      itemLines.forEach((l) => lines.push(l));
      lines.push('');
    });

    if (lines[lines.length - 1] === '') lines.pop();
    return lines.join('\n');
  }

  function render() {
    renderOrders();
    renderOrderItemDatalist();
    renderFriendChooser();
    renderTotals();
  }

  let lastMatchedReceiptItemId = '';

  let editingItemId = null;

  const selectedFriendIds = new Set();

  applyTheme(loadTheme());

  if (el.themeToggle) {
    el.themeToggle.addEventListener('click', () => {
      const current = loadTheme();
      const next = current === 'midnight' ? 'light-ice' : 'midnight';
      applyTheme(next);
      saveTheme(next);
    });
  }

  if (el.receiptFile) {
    el.receiptFile.addEventListener('change', () => {
      const file = el.receiptFile.files?.[0] ?? null;
      setReceiptFile(file);
    });
  }

  if (el.receiptDropzone) {
    const activate = () => el.receiptDropzone.classList.add('dropzone--active');
    const deactivate = () => el.receiptDropzone.classList.remove('dropzone--active');

    el.receiptDropzone.addEventListener('dragenter', (e) => {
      e.preventDefault();
      activate();
    });

    el.receiptDropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      activate();
    });

    el.receiptDropzone.addEventListener('dragleave', () => {
      deactivate();
    });

    el.receiptDropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      deactivate();

      const file = e.dataTransfer?.files?.[0] ?? null;
      if (!file) return;
      if (!file.type || !file.type.startsWith('image/')) return;
      setReceiptFile(file);
    });
  }

  if (el.receiptClear) {
    el.receiptClear.addEventListener('click', () => {
      clearReceipt();
    });
  }

  if (el.receiptExtract) {
    el.receiptExtract.addEventListener('click', () => {
      extractReceiptItems();
    });
  }

  if (el.addOrderForm) {
    el.addOrderForm.addEventListener('submit', (e) => {
      e.preventDefault();

      const itemName = normalizeName(el.orderItem?.value);
      const matchedItem = lastMatchedReceiptItemId ? state.items.find((it) => it.id === lastMatchedReceiptItemId) : null;
      const selectedItem = matchedItem && Object.keys(matchedItem.shares).every((id) => !matchedItem.shares[id]) ? matchedItem : null;
      const cents = selectedItem?.priceCents ?? parseMoneyToCents(el.orderPrice?.value);

      if (!itemName) return;
      if (cents == null) return;

      if (selectedFriendIds.size === 0) return;

      const shares = {};
      selectedFriendIds.forEach((id) => {
        shares[id] = true;
      });

      if (selectedItem) {
        selectedItem.shares = shares;
      } else {
        state.items.push({
          id: uid('item'),
          name: itemName,
          priceCents: cents,
          shares,
        });
      }

      if (el.orderItem) el.orderItem.value = '';
      if (el.orderPrice) el.orderPrice.value = '';
      lastMatchedReceiptItemId = '';
      if (el.orderItem) el.orderItem.focus();
      render();
    });
  }

  if (el.orderItem) {
    el.orderItem.addEventListener('input', () => {
      const maybe = findUnassignedReceiptItemByName(el.orderItem.value);
      lastMatchedReceiptItemId = maybe?.id ?? '';
      if (maybe && el.orderPrice && !String(el.orderPrice.value ?? '').trim()) {
        el.orderPrice.value = (maybe.priceCents / 100).toFixed(2);
      }
    });
  }

  if (el.orderPrice) {
    el.orderPrice.addEventListener('input', () => {
      lastMatchedReceiptItemId = '';
    });
  }

  function addFriendFromInput() {
    const name = normalizeName(el.newFriendName?.value);
    if (!name) return;
    const friend = getOrCreateFriend(name);
    if (!friend) return;
    selectedFriendIds.add(friend.id);
    if (el.newFriendName) el.newFriendName.value = '';
    renderFriendChooser();
  }

  if (el.addFriendBtn) {
    el.addFriendBtn.addEventListener('click', () => {
      addFriendFromInput();
    });
  }

  if (el.newFriendName) {
    el.newFriendName.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addFriendFromInput();
      }
    });
  }

  if (el.resetOrdersBtn) {
    el.resetOrdersBtn.addEventListener('click', () => {
      state.items = [];
      state.friends = [];
      selectedFriendIds.clear();
      render();
    });
  }

  el.taxAmount.addEventListener('input', () => {
    const cents = parseMoneyToCents(el.taxAmount.value);
    state.taxCents = cents == null ? 0 : cents;
    renderTotals();
  });

  el.tipAmount.addEventListener('input', () => {
    const cents = parseMoneyToCents(el.tipAmount.value);
    state.tipCents = cents == null ? 0 : cents;
    renderTotals();
  });

  el.copySummaryBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(buildSummaryText());
      el.copyStatus.textContent = 'Copied.';
      clearCopyStatusSoon();
    } catch {
      el.copyStatus.textContent = 'Could not copy. Your browser may block clipboard access.';
      clearCopyStatusSoon();
    }
  });

  render();
})();
