(() => {
  const state = {
    friends: [],
    items: [],
    taxCents: 0,
    tipCents: 0,
  };

  const el = {
    addFriendForm: document.getElementById('add-friend-form'),
    friendName: document.getElementById('friend-name'),
    friendsList: document.getElementById('friends-list'),
    friendsEmpty: document.getElementById('friends-empty'),

    addItemForm: document.getElementById('add-item-form'),
    itemName: document.getElementById('item-name'),
    itemPrice: document.getElementById('item-price'),
    itemShares: document.getElementById('item-shares'),
    sharesHint: document.getElementById('shares-hint'),
    addItemBtn: document.getElementById('add-item-btn'),
    itemsList: document.getElementById('items-list'),
    itemsEmpty: document.getElementById('items-empty'),
    resetItemsBtn: document.getElementById('reset-items-btn'),

    taxAmount: document.getElementById('tax-amount'),
    tipAmount: document.getElementById('tip-amount'),

    subtotal: document.getElementById('subtotal'),
    tax: document.getElementById('tax'),
    tip: document.getElementById('tip'),
    total: document.getElementById('total'),

    splitEmpty: document.getElementById('split-empty'),
    splitBody: document.getElementById('split-body'),

    copySummaryBtn: document.getElementById('copy-summary-btn'),
    copyStatus: document.getElementById('copy-status'),
  };

  function uid(prefix) {
    return `${prefix}_${Math.random().toString(16).slice(2)}_${Date.now().toString(16)}`;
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

  function renderFriends() {
    el.friendsList.innerHTML = '';

    if (state.friends.length === 0) {
      el.friendsEmpty.style.display = 'block';
    } else {
      el.friendsEmpty.style.display = 'none';
    }

    state.friends.forEach((f) => {
      const li = document.createElement('li');
      li.className = 'list__item';

      const left = document.createElement('div');
      left.textContent = f.name;

      const right = document.createElement('div');
      right.className = 'row';

      const pill = document.createElement('span');
      pill.className = 'pill';
      const assignedCount = state.items.filter((it) => it.shares[f.id]).length;
      pill.textContent = `${assignedCount} item${assignedCount === 1 ? '' : 's'}`;

      const del = document.createElement('button');
      del.className = 'btn btn--ghost';
      del.type = 'button';
      del.textContent = 'Remove';
      del.addEventListener('click', () => {
        state.friends = state.friends.filter((x) => x.id !== f.id);
        state.items.forEach((it) => {
          delete it.shares[f.id];
        });
        render();
      });

      right.appendChild(pill);
      right.appendChild(del);

      li.appendChild(left);
      li.appendChild(right);
      el.friendsList.appendChild(li);
    });

    renderSharesChooser();
  }

  function renderSharesChooser() {
    el.itemShares.innerHTML = '';

    if (state.friends.length === 0) {
      el.sharesHint.style.display = 'block';
      el.addItemBtn.disabled = true;
      return;
    }

    el.sharesHint.style.display = 'none';
    el.addItemBtn.disabled = false;

    state.friends.forEach((f) => {
      const label = document.createElement('label');
      label.className = 'share';

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.value = f.id;

      const span = document.createElement('span');
      span.textContent = f.name;

      label.appendChild(cb);
      label.appendChild(span);
      el.itemShares.appendChild(label);
    });
  }

  function renderItems() {
    el.itemsList.innerHTML = '';

    if (state.items.length === 0) {
      el.itemsEmpty.style.display = 'block';
    } else {
      el.itemsEmpty.style.display = 'none';
    }

    state.items.forEach((it) => {
      const li = document.createElement('li');
      li.className = 'list__item';

      const left = document.createElement('div');
      left.innerHTML = `<div><strong>${escapeHtml(it.name)}</strong></div><div class="hint">Shared by: ${escapeHtml(sharedByText(it))}</div>`;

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
        state.items = state.items.filter((x) => x.id !== it.id);
        render();
      });

      right.appendChild(price);
      right.appendChild(del);

      li.appendChild(left);
      li.appendChild(right);
      el.itemsList.appendChild(li);
    });
  }

  function sharedByText(item) {
    const ids = Object.keys(item.shares).filter((id) => item.shares[id]);
    if (ids.length === 0) return 'Nobody (not counted)';
    const names = ids
      .map((id) => state.friends.find((f) => f.id === id)?.name)
      .filter(Boolean);
    return names.length ? names.join(', ') : 'Unknown';
  }

  function renderTotals() {
    const { subtotal, results } = computeSplit();

    el.subtotal.textContent = formatCents(subtotal);
    el.tax.textContent = formatCents(state.taxCents);
    el.tip.textContent = formatCents(state.tipCents);
    el.total.textContent = formatCents(subtotal + state.taxCents + state.tipCents);

    el.splitBody.innerHTML = '';

    const hasData = state.friends.length > 0 && (state.items.length > 0 || state.taxCents > 0 || state.tipCents > 0);
    el.splitEmpty.style.display = hasData ? 'none' : 'block';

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
    const lines = [];
    lines.push(`Subtotal: ${formatCents(subtotal)}`);
    lines.push(`Tax: ${formatCents(state.taxCents)}`);
    lines.push(`Tip: ${formatCents(state.tipCents)}`);
    lines.push(`Total: ${formatCents(subtotal + state.taxCents + state.tipCents)}`);
    lines.push('');

    results.forEach((r) => {
      lines.push(`${r.name}: ${formatCents(r.totalCents)} (items ${formatCents(r.itemsCents)} + tax ${formatCents(r.taxCents)} + tip ${formatCents(r.tipCents)})`);
    });

    return lines.join('\n');
  }

  function render() {
    renderFriends();
    renderItems();
    renderTotals();
  }

  el.addFriendForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = el.friendName.value.trim();
    if (!name) return;

    const exists = state.friends.some((f) => f.name.toLowerCase() === name.toLowerCase());
    if (exists) {
      el.friendName.focus();
      return;
    }

    state.friends.push({ id: uid('friend'), name });
    el.friendName.value = '';
    el.friendName.focus();
    render();
  });

  el.addItemForm.addEventListener('submit', (e) => {
    e.preventDefault();

    const name = el.itemName.value.trim();
    const cents = parseMoneyToCents(el.itemPrice.value);

    if (!name) return;
    if (cents == null) return;

    const selected = Array.from(el.itemShares.querySelectorAll('input[type="checkbox"]'))
      .filter((cb) => cb.checked)
      .map((cb) => cb.value);

    const shares = {};
    selected.forEach((id) => {
      shares[id] = true;
    });

    state.items.push({ id: uid('item'), name, priceCents: cents, shares });

    el.itemName.value = '';
    el.itemPrice.value = '';
    Array.from(el.itemShares.querySelectorAll('input[type="checkbox"]')).forEach((cb) => {
      cb.checked = false;
    });

    el.itemName.focus();
    render();
  });

  el.resetItemsBtn.addEventListener('click', () => {
    state.items = [];
    render();
  });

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
