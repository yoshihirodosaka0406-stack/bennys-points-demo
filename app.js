'use strict';

const demo = window.bennyDemo;
const $ = selector => document.querySelector(selector);
const main = $('main');
const dialog = $('dialog');
const tablet = $('#tablet');
const toast = $('#toast');
const money = n => Number(n).toLocaleString('ja-JP');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
}[c]));
const rows = v => Array.isArray(v) ? v : [];
const number = n => Number(n);
const icons = {
  cars: 'M3 13l2-6h14l2 6v5H3zM3 13h18M6 15.5h2m8 0h2m-14 3V20m16-2v2',
  requests: 'M9 5H5v16h14V5h-4m-6-2h6v4H9zM8 12h8m-8 4h5',
  history: 'M3 5v5h5m-5 0a9 9 0 1 1 1.6 7M12 7v6l3 1',
  events: 'M4 5h16v16H4zM8 3v4m8-4v4M4 10h16m-12 5h2m4 0h2',
  adjust: 'M4 5h16v14H4zM8 10h5m-2.5-2.5v5M14 15h3'
};
const menus = {
  citizen: { cars:'車両交換', requests:'申請状況', history:'ポイント履歴', events:'開催予定' },
  staff: { queue:'交換申請', adjust:'ポイント管理', catalog:'交換車両', schedule:'イベント', logs:'操作履歴' }
};
const tabIcon = { queue:'requests', catalog:'cars', schedule:'events', logs:'history' };
let home, section, tab, page, cursors, session = 0, busy = false, toastTimer;
let confirmAction;
// 端末内の配置を固定したまま、ゲーム画面に収まる倍率を求める。
function fitTablet() {
  if (document.body.hidden || tablet.hidden) return;
  const height = demo ? demo.availableHeight : window.innerHeight * 0.93;
  tablet.style.zoom = Math.min(window.innerWidth * 0.95 / tablet.offsetWidth, height / tablet.offsetHeight);
}
window.addEventListener('resize', fitTablet);

function setBusy(value) {
  busy = value;
  tablet.setAttribute('aria-busy', String(value));
  if (dialog.open && dialog.querySelector('[type=submit]')) dialog.querySelector('[type=submit]').disabled = value;
}
function showToast(message, error = false) {
  clearTimeout(toastTimer);
  toast.hidden = false;
  toast.classList.toggle('error', error);
  toast.textContent = message;
  toastTimer = setTimeout(() => { toast.hidden = true; }, error ? 7000 : 3800);
}
function errorMessage(message) {
  if (dialog.open) $('#modal-error').textContent = message;
  else showToast(message, true);
}
function post(route, body) {
  return fetch(`https://${GetParentResourceName()}/${route}`, {
    method:'POST', headers:{ 'Content-Type':'application/json; charset=UTF-8' },
    body: JSON.stringify(body)
  });
}
function hide() {
  session++;
  document.body.hidden = true;
  dialog.close();
  toast.hidden = true;
  home = page = confirmAction = null;
  main.replaceChildren();
}
function closeTablet() {
  hide();
  if (demo) return demo.close();
  post('close', {}).catch(() => {});
}

// A stale response from a closed tablet must never populate a later session.
async function run(action, payload, onSuccess) {
  if (busy) return;
  const sid = session;
  setBusy(true);
  if (dialog.open) $('#modal-error').textContent = '';
  try {
    const input = { action, ...payload };
    const result = demo ? await demo.rpc(input) : await (await post('rpc',input)).json();
    if (sid !== session) return;
    if (!result.ok) return errorMessage(result.error || '処理を完了できませんでした。');
    dialog.close();
    onSuccess(result.data);
  } catch {
    if (sid === session) errorMessage('結果を取得できません。再操作の前に更新して履歴をご確認ください。');
  } finally {
    if (sid === session) setBusy(false);
  }
}
function setHome(data) {
  home = { ...data, cars:rows(data.cars), events:rows(data.events), requests:rows(data.requests) };
  if (!home.staff && section === 'staff') {
    section = 'citizen';
    tab = 'cars';
  }
  render();
}
function save(action, payload, message) {
  run(action, payload, data => {
    if (action === 'stock') {
      page = data;
      cursors = [];
      render();
    } else {
      setHome(data);
    }
    showToast(message);
  });
}

function navigate(target, stack = []) {
  if (!Object.hasOwn(menus[section], target)) return;
  const show = data => {
    tab = target;
    page = data;
    cursors = stack;
    render();
    main.focus();
  };
  if (['history','logs','queue'].includes(target)) {
    const action = target === 'queue' ? 'queue' : 'history';
    const payload = { before: stack.at(-1) };
    if (action === 'history') payload.all = target === 'logs';
    run(action, payload, show);
  } else show(null);
}
function selectSection(next) {
  if (!home?.staff || !Object.hasOwn(menus, next) || next === section) return;
  const staff = next === 'staff';
  run(staff ? 'queue' : 'home', {}, data => {
    section = next;
    tab = staff ? 'queue' : 'cars';
    cursors = [];
    page = staff ? data : null;
    if (staff) render();
    else setHome(data);
    if (demo) demo.view = next;
  });
}

const btn = (act, name, id = '', style = '', disabled = false) =>
  `<button type="button" data-act="${act}" data-id="${esc(id)}" class="${style}" ${disabled ? 'disabled' : ''}>${esc(name)}</button>`;
const heading = (action = '') => `<div class="heading"><h1>${menus[section][tab]}</h1>${action}</div>`;
const empty = s => `<div class="empty">${esc(s)}</div>`;
const cost = n => `<span class="num">${money(n)} <span>pt</span></span>`;
const warning = () => home.delivery ? '' : '<div class="notice">車両交換は現在休止中です。</div>';
const pager = () => `<div class="pager">
  ${cursors.length ? btn('prev','前へ') : ''}${page.next ? btn('next','次へ') : ''}
</div>`;
function stockStatus(request) {
  if (!request) return '<span class="status">在庫なし</span>';
  return request.status === 'ready'
    ? '<span class="status ready">受取可能</span>'
    : '<span class="status pending">申請中</span>';
}
// サーバーから受け取った日本時間を表示用に整形する。日時の比較・送信には元の値を使う。
function displayDateTime(value) {
  const parts = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2})(?::\d{2})?$/.exec(value);
  if (!parts) return '—';
  const [, year, month, day, clock] = parts;
  return `<time datetime="${year}-${month}-${day}T${clock}+09:00"><span>${year} ${month}/${day}</span> ${clock}</time>`;
}
const table = (cls, headers, content, noRows) => content ?
  `<div class="list"><table class="${cls}"><thead><tr>${headers.map(h=>`<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${content}</tbody></table></div>` : empty(noRows);
function imageUrl(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch {}
  return '';
}
function photo(raw, label, zoom = true) {
  const url = imageUrl(raw);
  const img = url ? `<img src="${esc(url)}" referrerpolicy="no-referrer" alt="${esc(label)}" loading="lazy">` : '';
  const missing = '<span class="missing" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M4 16l5-5 4 4 2-2 5 5"/><circle cx="16.5" cy="8.5" r="1.4"/></svg></span>';
  return url && zoom ? `<button type="button" class="photo" data-act="zoom" aria-label="${esc(label)}を拡大">${missing}${img}</button>`
    : `<div class="photo">${missing}${img}</div>`;
}
document.addEventListener('error', e => {
  if (e.target.tagName !== 'IMG') return;
  if (e.target.parentElement?.tagName==='BUTTON') e.target.parentElement.disabled = true;
  e.target.remove();
}, true);
const carCell = car => `<td class="vehicle"><div>${photo(car.image,car.name)}<b class="name">${esc(car.name)}</b></div></td>`;
function carsScreen(edit) {
  const byCar = new Map(home.requests.map(r=>[r.carId,r]));
  const contents = home.cars.map(car => {
    const req = byCar.get(car.id);
    const ready = req?.status === 'ready';
    const current = req && !edit ? req : car;
    const low = home.balance < current.cost;
    const status = edit ? esc(car.model) : stockStatus(req);
    const button = edit ? btn('edit-car','編集',car.id)
      : ready ? btn('claim','受取',req.id,'primary',low || !home.delivery)
      : req ? btn('detail','詳細',req.id)
      : btn('apply','申請',car.id,'apply',low || !home.delivery);
    return `<tr>${carCell({...car,name:current.name})}
      <td class="right">${cost(current.cost)}${low && !edit && (!req || ready) ? '<small class="negative">残高不足</small>' : ''}</td>
      <td class="center">${status}</td><td class="center act">${button}</td></tr>`;
  }).join('');
  return heading(edit ? btn('edit-car','追加','','primary') : '') + (edit?'':warning()) +
    table('vehicles',['車両','必要ポイント',edit?'車種コード':'在庫','操作'],contents,'交換車両はありません');
}
function requestsScreen(staff) {
  const data = staff ? rows(page.items) : home.requests;
  const cars = new Map(home.cars.map(c=>[c.id,c]));
  const headers = ['車両','申請日時', ...(staff ? ['申請者'] : []), '必要ポイント','状況', ...(staff ? ['操作'] : [])];
  const contents = data.map(r => {
    const action = staff && r.status === 'requested' ? btn('stock','入庫',r.id,'primary',!home.delivery) : '—';
    return `<tr>${carCell({...r,image:cars.get(r.carId)?.image})}
      <td>${displayDateTime(r.created)}</td>
      ${staff ? '<td>'+esc(r.citizenName || '氏名未登録')+'</td>' : ''}
      <td class="right">${cost(r.cost)}</td>
      <td class="center">${stockStatus(r)}</td>
      ${staff ? '<td class="center act">'+action+'</td>' : ''}</tr>`;
  }).join('');
  return heading()+warning()+table(staff?'orders queue':'orders',headers,contents,'申請はありません')+(staff?pager():'');
}
function eventsScreen(edit) {
  const events=home.events.filter(e=>edit || !home.now || e.starts>=home.now);
  return heading(edit?btn('edit-event','追加','','primary'):'') +
    (events.map(e=>`<article class="event">
      ${e.image ? photo(e.image,e.title) : ''}
      <div class="flex">${displayDateTime(e.starts)}
      <h3>${esc(e.title)}</h3><p>${esc(e.body)}</p></div>
      ${edit ? btn('edit-event','編集',e.id) : ''}
    </article>`).join('') || empty(edit?'イベントはありません':'開催予定はありません'));
}
function historyScreen(all) {
  const contents=rows(page.items).map(r=>{
    const title = ({stock:'入庫',request:'交換申請',claim:'車両交換',
      saveCar:r.reason?.startsWith('車両追加')?'車両追加':'車両更新',deleteCar:'車両削除'})[r.kind] || r.reason;
    const delta = r.delta===0 ? '—' : `${r.delta>0?'+':''}${money(r.delta)} pt`;
    return `<tr><td>${displayDateTime(r.at)}</td>
      ${all ? '<td>'+esc(r.citizenName || '—')+'</td>' : ''}
      <td class="reason">${esc(title)}${r.carName?'<small>'+esc(r.carName)+'</small>':''}</td>
      <td class="right num ${r.delta>0?'positive':r.delta<0?'negative':'sub'}">${delta}</td></tr>`;
  }).join('');
  return heading()+table('history '+(all?'full':''),all?['日時','対象者','内容','増減']:['日時','内容','増減'],contents,'履歴はありません')+pager();
}
const field = (title, key, max, value = '', attributes = '') =>
  `<label>${title}<input name="${key}" required maxlength="${max}" value="${esc(value)}" ${attributes}></label>`;
const area = (title, key, max, value = '') =>
  `<label>${title}<textarea name="${key}" required maxlength="${max}">${esc(value)}</textarea></label>`;
const amountField = (label, value) => field(label,'amount',8,value,'type="number" min="1" max="99999999" step="1"');
function adjustScreen() {
  return heading() +
    `<form id="adjust" autocomplete="off" class="form">
      ${field('市民ID','citizenid',50,demo?.citizenId)}
      <div class="inline"><label>区分<select name="sign"><option value="1">付与</option><option value="-1">消費</option></select></label>
        ${amountField('ポイント数（pt）')}</div>
      ${area('理由','reason',200)}
      <div class="actions"><button type="submit" class="primary">確認</button></div>
    </form>`;
}
function render() {
  // 残高は本人のもの。スタッフ画面で操作対象の市民の残高と混同させない。
  $('.card').hidden = section !== 'citizen';
  $('#balance').textContent = section === 'citizen' ? money(home.balance) : '';
  $('#balance').classList.toggle('long',home.balance >= 1000000);
  $('#mode').hidden = !home.staff;
  for (const choice of document.querySelectorAll('#mode button')) {
    choice.setAttribute('aria-pressed', String(choice.dataset.id === section));
  }
  $('nav').innerHTML = Object.entries(menus[section]).map(([id,label]) => {
    const count = id === 'requests' && home.requests.length;
    return `<button data-act="tab" data-id="${id}" ${id === tab ? 'aria-current="page"' : ''}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[tabIcon[id] || id]}"/></svg>
      <span>${label}</span>${count ? `<span class="count">${count}</span>` : ''}
    </button>`;
  }).join('');
  main.innerHTML = ({
    cars: () => carsScreen(false), requests: () => requestsScreen(false),
    events: () => eventsScreen(false), history: () => historyScreen(false),
    queue: () => requestsScreen(true), adjust: adjustScreen, catalog: () => carsScreen(true),
    schedule: () => eventsScreen(true), logs: () => historyScreen(true)
  })[tab]();
  main.scrollTop = 0;
}

function modal(title, body, label, submit, options = {}) {
  dialog.classList.remove('zoom');
  confirmAction = submit;
  dialog.innerHTML = `<form id="modal" autocomplete="off">
    <h2 id="modal-title">${esc(title)}</h2>
    ${body}
    <div id="modal-error" role="alert"></div>
    <div class="actions">
      ${options.remove || ''}
      ${submit ? btn('cancel','キャンセル','','quiet') +
        `<button type="submit" class="${options.style || 'primary'}">${esc(label)}</button>`
        : btn('cancel','閉じる')}
    </div>
  </form>`;
  if (!dialog.open) dialog.showModal();
}
const details = entries => `<dl>${entries.map(([label,value]) => `<dt>${label}</dt><dd>${esc(value)}</dd>`).join('')}</dl>`;
function reviewPoints(values) {
  const delta = number(values.sign) * number(values.amount);
  const op = delta > 0 ? '付与' : '消費';
  modal(`ポイント${op}`,details([
    ['市民ID',values.citizenid],['増減',`${delta > 0 ? '+' : ''}${money(delta)} pt`],['理由',values.reason]
  ]),op,() => save('adjust',{citizenid:values.citizenid,delta,reason:values.reason},`ポイントを${op}しました。`));
}
function editor(type,id) {
  const car=type==='car';
  const obj=(car?home.cars:home.events).find(v=>v.id===id)||{};
  const fields=car
    ? '<div class="fields">'+field('車両名','name',60,obj.name)+field('車種コード','model',60,obj.model)+'</div>'
      +amountField('必要ポイント（pt）',obj.cost)
    : field('イベント名','title',100,obj.title)
      +field('開催日時（日本時間）','starts',16,obj.starts?.replace(' ','T'),'type="datetime-local" step="60" min="1000-01-01T00:00" max="9999-12-31T23:59"')
      +area('内容','body',1200,obj.body);
  const body=fields+`<div class="edit-image"><div id="preview">${photo(obj.image,obj.name || obj.title || '',false)}</div>
    <div><label>画像URL<input name="image" type="url" maxlength="2048" placeholder="https://" value="${esc(obj.image)}"></label>
    <button type="button" class="image-delete" data-act="clear-image" ${obj.image?'':'disabled'}>画像を削除</button></div></div>`;
  modal((car?'車両':'イベント')+(id?'編集':'追加'),body,'保存',values=>{
    const args={id:obj.id,...values};
    if (args.image && !imageUrl(args.image)) return errorMessage('HTTPSの画像URLを入力してください。');
    if(car){
      args.cost=number(args.amount);
      delete args.amount;
    } else args.starts=args.starts.replace('T',' ');
    save(car?'saveCar':'saveEvent',args,'保存しました');
  },{remove:id?btn('delete-'+type,'削除',id,'danger'):''});
}
dialog.addEventListener('input',event=>{
  if(event.target.name==='image') dialog.querySelector('[data-act="clear-image"]').disabled=!event.target.value;
});
dialog.addEventListener('change',event=>{
  if(event.target.name==='image') $('#preview').innerHTML=photo(event.target.value.trim(),'',false);
});
function confirmDelete(car,id) {
  const obj=(car?home.cars:home.events).find(v=>v.id===id);
  modal(car?'車両削除':'イベント削除',`<p>${esc(car?obj.name:obj.title)}</p>`,'削除',
    ()=>save(car?'deleteCar':'deleteEvent',{id},'削除しました'),{style:'danger'});
}
function vehicleSummary(item) {
  const car = item.carId ? home.cars.find(c=>c.id===item.carId) : item;
  return `<div class="car-summary">${photo(car?.image,item.name,false)}<h3>${esc(item.name)}</h3></div>`;
}
function reviewRequest(id) {
  const car=home.cars.find(r=>r.id===id);
  modal('交換申請',vehicleSummary(car)+details([['必要ポイント',money(car.cost)+' pt']]),'申請',
    ()=>save('request',{carId:id,cost:car.cost},'申請しました'),{style:'apply'});
}
function requestDetail(id) {
  const req=home.requests.find(r=>r.id===id);
  modal('申請詳細',vehicleSummary(req)+`<dl>
    <dt>申請日時</dt><dd>${displayDateTime(req.created)}</dd>
    <dt>必要ポイント</dt><dd>${money(req.cost)} pt</dd>
    <dt>状況</dt><dd>${stockStatus(req)}</dd></dl>`);
}
function reviewClaim(id) {
  const req=home.requests.find(r=>r.id===id);
  modal('車両受取',vehicleSummary(req)+details([['使用ポイント',money(req.cost)+' pt'],
    ['受取後残高',money(home.balance-req.cost)+' pt']]),'受取',
    ()=>save('claim',{id},'受け取りました'));
}
function reviewStock(id) {
  const req=rows(page.items).find(r=>r.id===id);
  modal('車両入庫',vehicleSummary(req)+details([['申請者',req.citizenName||'氏名未登録']])
    +field('車両ナンバー','plate',15,demo?'EVT'+String(id).padStart(4,'0'):''),
    '譲渡承認',({plate})=>save('stock',{id,plate},'入庫しました'));
}
document.addEventListener('submit', event => {
  event.preventDefault();
  if (busy || !home) return;
  const values = {};
  for (const [key, raw] of new FormData(event.target)) {
    const value = raw.trim();
    if (!value && key !== "image") return errorMessage('空欄または空白のみの項目があります。');
    values[key] = value;
  }
  if (event.target.id === 'adjust') reviewPoints(values);
  else if (event.target.id === 'modal' && confirmAction) confirmAction(values);
});
document.addEventListener('click', event => {
  const button = event.target.closest('[data-act]');
  if (!button || !home || button.disabled) return;
  const {act,id} = button.dataset;
  if (act === 'close') return closeTablet();
  if (busy) return;
  toast.hidden = true;
  switch (act) {
    case 'cancel': dialog.close(); break;
    case 'clear-image':
      dialog.querySelector('[name="image"]').value='';
      $('#preview').innerHTML=photo('','',false);
      button.disabled=true;
      break;
    case 'zoom': {
      const img=button.querySelector('img');
      if(!img) break;
      dialog.classList.add('zoom');
      dialog.innerHTML=`<div class="bar"><h2 id="modal-title">${esc(img.alt)}</h2>${btn('cancel','閉じる')}</div>${photo(img.src,img.alt,false)}`;
      dialog.showModal();
      break;
    }
    case 'mode': selectSection(id); break;
    case 'tab': navigate(id); break;
    case 'next': navigate(tab, [...cursors,page.next]); break;
    case 'prev': navigate(tab, cursors.slice(0,-1)); break;
    case 'reload':
      if (['queue','logs','history'].includes(tab)) navigate(tab);
      else run('home',{},setHome);
      break;
    case 'apply': reviewRequest(number(id)); break;
    case 'detail': requestDetail(number(id)); break;
    case 'claim': reviewClaim(number(id)); break;
    case 'stock': reviewStock(number(id)); break;
    case 'edit-car': editor('car',number(id)); break;
    case 'edit-event': editor('event',number(id)); break;
    case 'delete-car': confirmDelete(true,number(id)); break;
    case 'delete-event': confirmDelete(false,number(id)); break;
  }
});
document.addEventListener('keydown', event => {
  if (document.body.hidden || event.key !== 'Escape') return;
  event.preventDefault();
  if (!dialog.open) closeTablet();
  else if (!busy) dialog.close();
});
window.addEventListener('message', ({data}) => {
  if (data?.type === 'close') return hide();
  if (data?.type !== 'open' || !data.data) return;
  hide();
  section = 'citizen';
  tab = 'cars';
  cursors = [];
  setBusy(false);
  setHome(data.data);
  if (demo) selectSection(demo.view);
  document.body.hidden = false;
  fitTablet();
  main.focus();
});


if (demo) {
  window.addEventListener('hashchange', () => {
    if (!home || busy) return;
    dialog.close();
    selectSection(demo.view);
  });
  demo.open();
}
