// Public browser preview. Only this tab's data, without server communication.
(() => {
  'use strict';
  const citizen = { citizenid: 'AN10482', citizenName: '青山 凪' };
  const clerk = { staffId: 'STAFF01', staffName: '高瀬 玲' };
  const day = 86400000;
  const dateJST = (ms = Date.now()) => new Date(ms + 9 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
  const onDay = (offset, time) => dateJST(Date.now() + day * offset).slice(0, 10) + ' ' + time;
  const pageSize = 30;
  let cars, requests, ledger, events, ids, balance;
  const check = (ok, msg) => { if (!ok) throw new Error(msg); };
  const text = (value, max) => {
    const s = typeof value === 'string' ? value.trim() : '';
    check(s && Array.from(s).length <= max && !s.includes('\0'), '未入力または文字数の上限を超えています。');
    return s;
  };
  const amount = n => {
    check(Number.isInteger(n) && n > 0 && n <= 99999999, 'ポイント数は1～99,999,999の整数で入力してください。');
    return n;
  };

  function log(kind, reason, fields, at = dateJST()) {
    ledger.unshift({
      id: ++ids.log, kind, reason, at, delta: 0,
      actorId: ['request', 'claim'].includes(kind) ? citizen.citizenid : clerk.staffId,
      ...fields
    });
  }

  function changeBalance(delta, reason, at) {
    check(balance + delta >= 0, 'イベントポイントが不足しています。');
    balance += delta;
    log('adjust', reason, { ...clerk, ...citizen, delta }, at);
  }

  function apply(car, at = dateJST()) {
    check(balance >= car.cost, 'イベントポイントが不足しています。');
    check(!requests.some(row => row.carId === car.id), 'この車種はすでに申請済みです。');
    const { id: carId, name, model, cost, image } = car;
    const order = { id: ++ids.request, ...citizen, carId, name, model, cost, image, status: 'requested', created: at };
    requests.unshift(order);
    log('request', '車両交換申請', { ...citizen, requestId: order.id, carName: name }, at);
    return order;
  }

  function stock(id, plate, at) {
    const row = requests.find(r => r.id === id);
    check(row?.status === 'requested', '対象の申請が見つかりません。');
    check(!requests.some(r => r.plate === plate), 'この車両は別の申請に取り置き済みです。');
    Object.assign(row, clerk, { plate, status: 'ready' });
    log('stock', '入庫・譲渡承認', { ...citizen, ...clerk, requestId: id, carName: row.name, plate }, at);
  }

  function claim(id, at) {
    const row = requests.find(r => r.id === id);
    check(row?.status === 'ready', '受け取り可能な申請がありません。');
    check(balance >= row.cost, 'イベントポイントが不足しています。');
    balance -= row.cost;
    requests = requests.filter(r => r.id !== id);
    log('claim', '車両交換', { ...citizen, ...clerk, requestId: id, carName: row.name, plate: row.plate, delta: -row.cost }, at);
  }

  function imageField(value, previous) {
    const image = String(value ?? previous ?? '').trim();
    if (!image) return '';
    check(/^https:\/\//i.test(image) && Array.from(image).length <= 2048 && !/\s/.test(image), '画像にはHTTPSのURLを入力してください。');
    let url;
    try { url = new URL(image); } catch { throw new Error('画像URLの形式を確認してください。'); }
    check(!url.username && !url.password, '画像URLの形式を確認してください。');
    return image;
  }

  function editCar(payload) {
    const { id, action } = payload;
    const previous = cars.find(c => c.id === id);
    const remove = action === 'deleteCar';
    check(previous || (!remove && id == null), 'この車両はすでに削除されています。');
    const model = remove ? previous.model : text(payload.model, 60).toLowerCase();
    check(/^[a-z0-9_-]+$/.test(model), '車種コードを確認してください。');
    if (previous && (remove || model !== previous.model)) {
      check(!requests.some(r => r.carId === id), '未完了の申請があるため削除・車種コード変更はできません。');
    }
    if (remove) {
      cars = cars.filter(c => c.id !== id);
      log(action, '車両削除 ' + model, { ...clerk, carName: previous.name });
      return;
    }
    check(!cars.some(c => c.model === model && c.id !== id), 'この車種はすでに登録されています。');
    const name = text(payload.name, 60);
    const cost = amount(payload.cost);
    const image = imageField(payload.image, previous?.image);
    const data = { name, model, cost, image };
    if (previous) Object.assign(previous, data);
    else cars.push({ id: ++ids.car, ...data });
    log(action, (previous ? '車両更新 ' : '車両追加 ') + model + ' ' + cost + 'pt', { ...clerk, carName: name });
  }

  function editEvent(payload) {
    const { id, action } = payload;
    const old = events.find(e => e.id === id);
    if (action === 'deleteEvent') {
      check(old, 'このイベントはすでに削除されています。');
      events = events.filter(e => e.id !== id);
      log(action, 'イベント削除 ' + old.title, clerk);
      return;
    }
    check(old || id == null, 'このイベントはすでに削除されています。');
    const title = text(payload.title, 100);
    const body = text(payload.body, 1200);
    const starts = text(payload.starts, 16);
    const dt = Date.parse(starts.replace(' ', 'T') + ':00+09:00');
    check(starts >= '1000-01-01 00:00' && Number.isFinite(dt) && dateJST(dt).slice(0, 16) === starts, '開催日時を確認してください。');
    const image = imageField(payload.image, old?.image);
    if (old) Object.assign(old, { title, starts, body, image });
    else events.push({ id: ++ids.event, title, starts, body, image });
    log(action, (old ? 'イベント更新 ' : 'イベント登録 ') + title, clerk);
  }

  function home() {
    return {
      ...citizen, staff: true, delivery: true, balance, now: dateJST().slice(0, 16),
      cars: cars.map(car => ({ ...car, stock: requests.some(r => r.carId === car.id && r.status === 'ready') ? 1 : 0 })),
      requests,
      events: [...events].sort((a, b) => a.starts.localeCompare(b.starts) || a.id - b.id)
    };
  }

  function page(rows, before) {
    const rest = before == null ? rows : rows.filter(r => r.id < before);
    const items = rest.slice(0, pageSize);
    return rest.length > pageSize ? { items, next: items[items.length - 1].id } : { items };
  }

  function process(payload) {
    const { action, id, before } = payload;
    switch (action) {
      case 'home': break;
      case 'queue': return page(requests, before);
      case 'history': return page(payload.all ? ledger : ledger.filter(row => row.delta !== 0), before);
      case 'request': {
        const car = cars.find(c => c.id === payload.carId);
        check(car && car.cost === payload.cost, '交換条件が更新されました。画面を開き直してください。');
        apply(car);
        break;
      }
      case 'stock':
        stock(id, text(payload.plate, 15).toUpperCase());
        return page(requests);
      case 'claim': claim(id); break;
      case 'adjust':
        check(text(payload.citizenid, 50).toUpperCase() === citizen.citizenid, '指定された市民が見つかりません。');
        check(typeof payload.delta === 'number', 'ポイント数を確認してください。');
        amount(Math.abs(payload.delta));
        changeBalance(payload.delta, text(payload.reason, 200));
        break;
      case 'saveCar': case 'deleteCar': editCar(payload); break;
      case 'saveEvent': case 'deleteEvent': editEvent(payload); break;
      default: throw new Error('この操作には対応していません。');
    }
    return home();
  }

  function seed() {
    cars = [
      { id: 1, model: 'kanjosj', name: 'Kanjo SJ', cost: 200, image: 'https://sigukoma.github.io/benny-catalog/images/Kanjo%20SJ.png' },
      { id: 2, model: 'issi7', name: 'Issi Sport', cost: 300, image: 'https://sigukoma.github.io/benny-catalog/images/Issi%20Sport.png' },
      { id: 3, model: 'brioso2', name: 'Brioso 300', cost: 150, image: 'https://sigukoma.github.io/benny-catalog/images/Brioso%20300.png' },
      { id: 4, model: 'granger2', name: 'Granger 3600LX', cost: 450, image: 'https://sigukoma.github.io/benny-catalog/images/Granger%203600LX.png' },
      { id: 5, model: 'blista', name: 'Blista Hatchback', cost: 100, image: 'https://sigukoma.github.io/benny-catalog/images/Blista%20Hatchback.png' },
      { id: 6, model: 'comet6', name: 'Comet S2', cost: 540, image: 'https://sigukoma.github.io/benny-catalog/images/Comet%20S2.png' }
    ];
    events = [
      { id: 1, title: 'ドレスアップコンテスト', starts: onDay(3, '21:00'), image: cars[5].image,
        body: 'ベニーズ前駐車場に20時45分集合。\n参加車両は1人1台。入賞者にはイベントポイントを進呈します。' },
      { id: 2, title: '街なかかくれんぼ', starts: onDay(6, '20:30'),
        body: '市役所前に集合。街に隠れたスタッフを制限時間内に探してください。徒歩で参加できます。' },
      { id: 3, title: 'ナイトドライブ交流会', starts: onDay(12, '22:00'), image: cars[3].image,
        body: 'べニーズを出発して海沿いを走ります。車種は自由です。終了後に展望台で集合写真を撮ります。' }
    ];
    ids = { event: events.length, car: cars.length, request: 0, log: 0 };
    requests = [];
    ledger = [];
    balance = 0;
    changeBalance(200, 'ドレスアップコンテスト 優勝', onDay(-26, '22:08:12'));
    changeBalance(50, '街なかかくれんぼ 参加賞', onDay(-21, '21:51:30'));
    const delivered = apply(cars[4], onDay(-19, '18:36:13'));
    stock(delivered.id, 'CAR001', onDay(-18, '19:03:30'));
    claim(delivered.id, onDay(-18, '19:26:20'));
    changeBalance(150, 'ナイトレース 準優勝', onDay(-13, '23:46:29'));
    changeBalance(200, '街なかかくれんぼ 優勝', onDay(-7, '21:40:10'));
    const reserved = apply(cars[1], onDay(-3, '20:35:10'));
    apply(cars[2], onDay(-2, '21:13:19'));
    stock(reserved.id, 'CAR002', onDay(-1, '17:48:05'));
  }

  const storeKey = 'bennysEventPoints';
  function persist() {
    try { sessionStorage.setItem(storeKey, JSON.stringify({cars,requests,ledger,events,ids,balance})); } catch {}
  }
  // ブラウザーでの試用に限り、画面切替と初期化を端末の外に配置する。
  const tablet = document.getElementById('tablet');
  const controls = document.createElement('div');
  controls.id = 'preview-controls';
  controls.setAttribute('role', 'group');
  controls.setAttribute('aria-label', '画面操作');
  controls.innerHTML = `
    <button id="reset" type="button">リセット</button>
    <div id="reset-confirm" hidden>
      <span>初期状態に戻しますか？</span>
      <button type="button" id="reset-cancel">キャンセル</button>
      <button type="button" id="reset-ok" class="danger">リセット</button>
    </div>`;
  controls.prepend(document.getElementById('mode'));
  const reopen = document.createElement('button');
  reopen.textContent = 'タブレットを開く';
  reopen.hidden = true;
  tablet.before(controls, reopen);
  const resetButton = document.getElementById('reset');
  const confirmation = document.getElementById('reset-confirm');
  const cancel = document.getElementById('reset-cancel');
  function toggleConfirm(show) {
    controls.classList.toggle('confirming', show);
    confirmation.hidden = !show;
    (show ? cancel : resetButton).focus();
  }
  resetButton.addEventListener('click', () => toggleConfirm(true));
  cancel.addEventListener('click', () => toggleConfirm(false));
  document.getElementById('reset-ok').addEventListener('click', () => {
    toggleConfirm(false);
    seed();
    persist();
    open();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !confirmation.hidden) {
      e.preventDefault();
      e.stopImmediatePropagation();
      toggleConfirm(false);
    }
  });
  document.addEventListener('pointerdown', e => {
    if (!confirmation.hidden && !controls.contains(e.target)) toggleConfirm(false);
  });
  reopen.addEventListener('click', open);
  function open() {
    reopen.hidden = true;
    tablet.hidden = controls.hidden = false;
    window.postMessage({ type: 'open', data: home() }, '*');
  }
  try {
    const state = JSON.parse(sessionStorage.getItem(storeKey));
    if (Array.isArray(state?.cars) && state.ids && state.requests && state.ledger)
      ({cars,requests,ledger,events,ids,balance} = state);
    else seed();
  } catch { seed(); }
  window.bennyDemo = {
    citizenId: citizen.citizenid,
    get view() { return location.hash === '#staff' ? 'staff' : 'citizen'; },
    set view(name) { history.replaceState(null, '', '#' + name); },
    get availableHeight() { return Math.max(1, window.innerHeight - controls.offsetHeight - 38); },
    async rpc(payload) {
      try { const result = process(payload); persist(); return { ok:true, data:JSON.parse(JSON.stringify(result)) }; }
      catch (err) { return { ok: false, error: err.message }; }
    },
    close() {
      tablet.hidden = controls.hidden = true;
      reopen.hidden = document.body.hidden = false;
      reopen.focus();
    },
    open
  };
})();
