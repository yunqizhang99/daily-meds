'use strict';
const $=s=>document.querySelector(s);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const app=$('#app'), dialog=$('#sheet');
const {roles,labels,today,shift,dateLabel,timeLabel,week,cn}=Med;
let db,state,tab='today',when=today(),past=shift(when,-1),busy=false,toastTimer,ready=false;
const standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone;
const iphone=/iPhone|iPod|iPad/.test(navigator.userAgent);
const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('med-updates'):null;
const svg={
  plus:'M12 5v14M5 12h14',check:'M4 12l5 5L20 6',close:'M6 6l12 12M6 18L18 6',
  today:'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0',
  plan:'M9 4h11v17H4V4h1m3-2h8v5H8zM8 12h8m-8 4h6',
  history:'M3 4v6h6M3 10a9 9 0 1 1 1 7M12 7v5l3 2',
  med:'M9.5 4.5a7.07 7.07 0 0 1 10 10l-5 5a7.07 7.07 0 0 1-10-10zM7 7l10 10',
  sup:'M4 20l12-12M5 18C-1 6 12 6 20 3c-1 9 0 19-15 15z',
  gear:'M4 7h16M4 17h16M9 4v6m6 4v6',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',
  edit:'M5 15L17 3l4 4L9 19l-6 2zM14 6l4 4',
  share:'M5 10H3v11h18V10h-2M12 15V2m-4 4 4-4 4 4'
};
const icon=k=>`<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${svg[k]}"/></svg>`;
function openDB(){
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('daily-meds-family',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('local');
    req.onerror=req.onblocked=()=>reject(Error('请检查浏览器是否允许本地存储。'));
    req.onsuccess=()=>resolve(req.result);
  });
}
// One atomic transaction checks that a stale tab cannot overwrite newer records.
function access(change){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('local',change?'readwrite':'readonly'),store=tx.objectStore('local'),req=store.get('home');
    let next,issue;
    req.onsuccess=()=>{
      try {
        next=Med.validate(req.result===undefined?Med.fresh():req.result);
        if(change){
          if(next.seq!==state.seq)throw Error('记录已在另一页面更改，请重新核对。');
          const seq=next.seq;
          change(next);
          next.seq=seq+1;
          store.put(next,'home');
        }
      } catch(e){issue=e;tx.abort()}
    };
    tx.oncomplete=()=>resolve(next);
    tx.onabort=()=>reject(issue||Error('存储失败，请检查手机可用空间。'));
  });
}
function say(text){
  clearTimeout(toastTimer);
  $('#toast').textContent=text;
  toastTimer=setTimeout(()=>$('#toast').textContent='',3200);
}
function failed(){
  dialog.close();
  app.innerHTML=`<main class="fatal"><h1>无法读取本机记录</h1><p>请检查存储空间及浏览器设置。请勿因看不到记录而重复服用。</p><button class="primary" data-act="reload">重试</button></main>`;
}
async function refresh(){
  if(!db||busy)return;
  const old=state?.seq;
  try {
    const next=await access();
    if(busy||state?.seq!==old)return;
    if(!state||old!==next.seq||today()!==when){
      if(dialog.open)dialog.close();
      if(state&&(next.owner!==state.owner||today()!==when))tab='today';
      if(when!==today())past=shift(today(),-1);
      state=next;when=today();render();
    }
  } catch{failed()}
}
async function commit(change,msg,go){
  if(busy)return;
  busy=true;
  try{
    state=await access(change);
    if(dialog.open)dialog.close();
    if(go)tab=go;
    when=today();
    render();
    if(go)scrollTo(0,0);
    channel?.postMessage('changed');
    say(msg);
  }catch(e){
    const issue=dialog.querySelector('.error');
    if(dialog.open&&issue){issue.textContent=e.message;issue.scrollIntoView({block:'nearest'})}
    else say(e.message);
  }finally{busy=false;refresh()}
}
function show(title,body){
  dialog.innerHTML=`<div class="sheetTop"><h2 id="sheetTitle">${title}</h2><button class="circle" aria-label="关闭" data-act="close">${icon('close')}</button></div><div class="inner">${body}<p class="error" role="alert"></p></div>`;
  if(!dialog.open)dialog.showModal();
  dialog.scrollTop=0;
}
const avatar=r=>`<img class="person" src="./${r}.svg" alt="">`;
const foot=()=>`<div class="foot"><span class="offline">${ready?'离线可用':'正在检查离线功能'}</span> · 记录仅保存在本机</div>`;
const addBtn=()=>`<button class="primary" data-act="add">${icon('plus')} 添加药品或补充剂</button>`;
function welcome(){
  return `<main class="start"><div class="land"><img src="./lake.svg" alt=""></div>
    <section class="intro"><div class="brand"><img src="./icon-180.png" width="40" height="40" alt="">用药记录</div>
    <h1>谁用这部手机？</h1>
    <p>选一次就好。两个人的计划和记录分开保存。</p>
    <div class="people">${Object.keys(roles).map(r=>`<button class="who ${r}" data-act="pick" data-id="${r}">${avatar(r)}<strong>${roles[r]}</strong></button>`).join('')}</div>
    ${iphone&&!standalone?`<div class="hint"><b>建议先添加到主屏幕</b><p>在 Safari 中轻点分享 ${icon('share')}，选择「添加到主屏幕」。从新图标打开后再填写计划。</p></div>`:''}
    <div class="links"><button data-act="help">安装与使用</button><button data-act="import">恢复备份</button></div>${foot()}</section></main>`;
}
function render(){
  if(!state.owner){app.innerHTML=welcome();syncOffline();return}
  const r=state.owner,b=state[r],title={today:'今天',plan:'计划',history:'历史'};
  app.innerHTML=`<main class="home">
    <header><div class="name">${avatar(r)}<h1>${roles[r]}的${tab==='today'?'用药记录':tab==='plan'?'用药计划':'历史记录'}</h1></div><button aria-label="设置与备份" class="circle" data-act="settings">${icon('gear')}</button></header>
    ${tab==='plan'?plans(b):tab==='history'?archive(b):dashboard(b)}
    ${foot()}</main>
    <nav aria-label="主菜单">${Object.entries(title).map(([k,t])=>`<button data-act="tab" data-id="${k}" ${tab===k?'aria-current="page"':''}>${icon(k)}${t}</button>`).join('')}</nav>`;
  syncOffline();
}
function dashboard(b){
  const rows=Med.rows(b,when),count=rows.filter(r=>r.status==='taken').length,n=rows.length;
  const open=rows.filter(r=>!r.status).length,uncertain=rows.filter(r=>r.status==='unsure').length;
  return `<section class="summary"><div class="sub">${dateLabel(when)}</div>
    <h2>${n?`已服用 ${count} / ${n} 次`:'今天暂无安排'}</h2>
    ${n?`<div class="track"><i style="width:${100*count/n}%"></i></div><div class="stats">未记录 ${open}　待核实 ${uncertain}　已跳过 ${n-open-uncertain-count}</div>`:''}
    <div class="reset">${new Date().getHours()<2?'现在是次日凌晨，02:00 开始新清单':'每天凌晨 2 点换新，保留历史记录'}</div></section>
    ${n?`<div class="line"><h2>今天的安排</h2><button data-act="add">${icon('plus')}添加</button></div><p class="tip">吃完再点「吃过了」。未记录不代表没吃过。</p>${cards(rows)}`:`<section class="empty">${icon('med')}<h2>${b.plans.length?'今天没有用药安排':'添加第一项计划'}</h2><p>${b.plans.length?'可在「计划」查看其他日期的安排。':'填好名称和时间，吃完后在这里点一下。'}</p>${addBtn()}</section>`}`;
}
function cards(rows){
  let group='';
  return rows.map(r=>{
    const time=r.time===group?'':`<h3 class="time">${icon('clock')}${timeLabel(r.time)}</h3>`;
    group=r.time;
    const name=esc(r.name);
    return `${time}<article class="card ${r.status||''}">
      <div class="row"><div class="info"><strong>${name}</strong><p>${r.kind==='med'?'药品':'补充剂'}${r.note?' · '+esc(r.note):''}</p></div>
      ${!r.status&&tab==='today'?`<button data-act="taken" data-id="${r.key}" aria-label="${name} ${timeLabel(r.time)} 吃过了" class="take">吃过了</button>`:`<b class="status">${r.status==='taken'?icon('check'):''}${labels[r.status]||'未记录'}</b>`}</div>
      ${r.retired?'<p>原计划已变更，保留之前的记录。</p>':''}
      ${r.status==='unsure'?'<p class="warn">先核对药盒或包装。仍不确定时请尽快问药师或医生，不要自行补吃。</p>':''}
      <div class="row detail"><span>${r.at?'记录于 '+(r.at.startsWith(when)&&tab==='today'?r.at.slice(-5):r.at):tab==='today'?'未记录':''}</span>
      <button data-act="options" data-id="${r.key}">${r.status?'更正记录':tab==='today'?'记不清 / 跳过':'补记'}</button></div></article>`;
  }).join('');
}
function archive(b){
  const rows=Med.rows(b,past);
  return `<div class="box"><label>用药日期<input id="day" type="date" value="${past}" max="${when}" min="2000-01-01"></label><div class="line"><button data-act="prev" ${past<='2000-01-01'?'disabled':''}>前一天</button><b>${dateLabel(past)}</b><button data-act="next" ${past>=when?'disabled':''}>后一天</button></div></div><p class="tip">补记显示的是记录时间，未记录不代表没吃过。</p>${rows.length?cards(rows):'<p class="empty">这一天没有安排或记录。</p>'}`;
}
function plans(b){
  const list=Med.active(b,when);
  return `${addBtn()}<p class="tip">点开计划可修改时间或停用。所有时间以手机当地时间为准。</p>
  ${list.map(p=>`<button class="card plan" data-act="edit" data-id="${p.id}">${icon(p.kind)}<span class="info"><strong>${esc(p.name)}</strong><span>${p.kind==='med'?'药品':'补充剂'}${p.note?' · '+esc(p.note):''}</span><span>${p.days.length===7?'每天':'每周'+week.filter(d=>p.days.includes(d)).map(d=>cn[d]).join('、')}　${p.times.slice().sort((a,b)=>Med.order(a).localeCompare(Med.order(b))).map(timeLabel).join(' / ')}</span></span>${icon('edit')}</button>`).join('')}
  <div class="hint"><b>需要到点提醒？</b><p>请在 iPhone「提醒事项」里另设重复提醒。这个网页应用关闭后不会自动响铃。</p></div>
  <button class="secondary" data-act="settings">${icon('gear')} 设置与备份</button>`;
}
let editing,editingDay,choice,restore,editRole;
function timeInput(t=''){
  return `<div class="timeInput"><input type="time" aria-label="服用时间" required value="${t}"><button class="circle" type="button" aria-label="移除这个时间" data-act="remove">${icon('close')}</button></div>`;
}
function editor(id){
  editing=Med.active(state[state.owner],when).find(p=>p.id===id);
  editingDay=when;editRole=state.owner;
  const p=editing||{kind:'med',name:'',note:'',days:week,times:['08:00']};
  show(roles[state.owner]+(editing?' · 修改计划':' · 添加计划'),`<form id="editor">
    <div class="kind">${['med','sup'].map(k=>`<label><input type="radio" name="kind" value="${k}" ${k===p.kind?'checked':''}><span>${icon(k)}${k==='med'?'药品':'补充剂'}</span></label>`).join('')}</div>
    <label>名称<input type="text" id="name" value="${esc(p.name)}" required maxlength="60" placeholder="填写包装上的名称" autocomplete="off"></label>
    <label>用量或备注（选填）<input type="text" id="note" maxlength="120" value="${esc(p.note)}" placeholder="按说明或医嘱填写" autocomplete="off"></label>
    <div class="line"><b>每周哪几天</b><button type="button" data-act="every">选每天</button></div>
    <div class="days">${week.map(d=>`<label><input type="checkbox" value="${d}" ${p.days.includes(d)?'checked':''}><span>周${cn[d]}</span></label>`).join('')}</div>
    <div class="line"><b>服用时间</b><button type="button" data-act="more">${icon('plus')}加时间</button></div>
    <div id="times">${p.times.map(t=>timeInput(t)).join('')}</div>
    <p class="tip">00:00 至 01:59 算作所选日期的次日凌晨。保存后从本用药日生效。</p>
    <button type="submit" class="primary">保存计划</button>
    ${editing?'<button type="button" class="danger" data-act="stop">停用此计划</button>':''}
    </form>`);
}
dialog.addEventListener('submit',e=>{
  e.preventDefault();
  if(e.target.id!=='editor')return;
  const p={id:editing?.id||crypto.randomUUID(),kind:$('input[name=kind]:checked').value,name:$('#name').value,note:$('#note').value,
    times:[...document.querySelectorAll('#times input')].map(el=>el.value),days:[...document.querySelectorAll('.days input:checked')].map(el=>+el.value)};
  const done=Object.values(state[state.owner].logs).some(r=>r.id===p.id&&r.date===when);
  if(done&&!confirm('今天已有记录。修改时间可能新增未记录的项目。旧记录会保留，请勿重复服用。确认修改吗？'))return;
  savePlan(p);
});
function savePlan(p){
  commit(s=>{
    if(editRole!==s.owner||editingDay!==today())throw Error('日期或使用人已变化，请关闭后重新查看。');
    Med.save(s[s.owner],p,when);
  },p.stop?'已停用，历史记录保留':'已保存计划',tab==='plan'?'plan':'today');
}
function optionButtons(k){
  const d=tab==='today'?when:past;
  const r=Med.rows(state[state.owner],d).find(v=>v.key===k);
  if(!r)return;
  choice={k,d,expected:r.status||null,opened:when,role:state.owner};
  const actions=[['taken','已核实，记为已服用'],['unsure','记不清，标为待核实'],['skip','跳过这次'],['','撤销这条记录']];
  show(r.status?'更正记录':'核对这次记录',`<div class="chosen"><strong>${esc(r.name)}</strong><p>${roles[state.owner]} · ${dateLabel(d)} · ${timeLabel(r.time)}</p></div>
    ${actions.filter(([a])=>a!==r.status&&(a||r.status)&&(a!=='taken'||r.status||tab==='history')).map(([a,t])=>`<button class="${a?'secondary':'danger'}" data-act="mark" data-id="${a}">${t}</button>`).join('')}`);
}
function mark(o,status){
  const {k,d,expected,opened,role}=o;
  commit(s=>Med.record(s,role,d,k,status,expected,opened),status?'已保存 · '+labels[status]:'已撤销');
}
function settings(){
  const to=state.owner==='mom'?'dad':'mom';
  show('设置与备份',`<p>本机正在使用<b>${roles[state.owner]}</b>的记录。切换后两个人的资料仍会分开保留。</p>
    <button class="secondary" data-act="pick" data-id="${to}">切换到${roles[to]}</button>
    <h3>本机备份</h3><p>清除网站数据或删除应用可能丢失记录。备份文件包含本机两个人的资料，未加密，请妥善保管。</p>
    <button class="secondary" data-act="export">保存备份文件</button><button class="secondary" data-act="import">从文件恢复</button>
    <button class="secondary" data-act="help">安装与使用</button>${foot()}`);syncOffline();
}
function help(){
  show('安装与使用',`<h3>添加到主屏幕</h3><p>用 Safari 打开网址，轻点分享 ${icon('share')}，选择「添加到主屏幕」。如果看到「作为网页 App 打开」，请开启。轻点「添加」。</p>
  <p>先从主屏幕图标打开，再选使用人和添加计划。浏览器和主屏幕可能不共享记录。首次使用请联网，等页面显示「离线可用」。</p>
  <h3>吃完再点「吃过了」</h3><p>绿色对勾表示已经记录。点错可选「更正记录」。记不清时先核对，不要根据未记录状态自行补吃。</p>
  <h3>每天凌晨 2 点换新</h3><p>按本地时间计算，旧记录可在「历史」查看。旅行时请核对手机时区。</p>
  <h3>到点提醒</h3><p>此版本不发送后台通知。需要提醒时，请在 iPhone「提醒事项」里按计划设置重复提醒。</p>
  <p>本机资料不会自动同步到其他手机。换手机或换网址前，请在设置中备份。</p>${foot()}`);syncOffline();
}
function backup(){
  const blob=new Blob([JSON.stringify(state)],{type:'application/json'});
  const link=document.createElement('a'); link.href=URL.createObjectURL(blob);
  link.download='用药记录-'+when+'.json';dialog.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}
function askImport(){
  restore=null;
  show('恢复备份',`<p>请选择本应用导出的备份文件。确认前不会更改任何记录。</p><input type="file" id="backup" accept=".json,application/json" aria-label="选择备份文件"><div id="review"></div>`);
}
document.addEventListener('change',async e=>{
  const el=e.target;
  if(el.id==='day'&&el.value&&el.validity.valid){past=el.value;render()}
  if(el.id==='backup'){
    restore=null;$('#review').textContent='';$('.error').textContent='';
    try{
      const f=el.files[0];if(!f||f.size>16000000)throw Error();
      const data=Med.validate(JSON.parse(await f.text()));
      if(!el.isConnected||el.files[0]!==f)return;
      restore=data;
      $('#review').innerHTML=`<p>妈妈的记录 ${Object.keys(data.mom.logs).length} 条，爸爸的记录 ${Object.keys(data.dad.logs).length} 条。</p><p class="warn">恢复会覆盖本机两个人的计划和记录。</p><button data-act="restore" class="danger">确认覆盖并恢复</button>`;
    }catch{if(el.isConnected)$('.error').textContent='无法读取有效备份。原记录没有改变。'}
  }
});
document.addEventListener('click',e=>{
  const b=e.target.closest('button[data-act]');if(!b||busy)return;
  const {act,id}=b.dataset;
  if(act==='close'){dialog.close();return}
  if(act==='reload'){location.reload();return}
  if(when!==today()){refresh();say('已开始新的一天，请重新核对。');return}
  switch(act){
    case 'pick':
      if(state.owner&&!confirm('确认切换到'+roles[id]+'？两人的记录会分别保留。'))return;
      navigator.storage?.persist?.().catch(()=>{});
      commit(s=>{s.owner=id},'已选择'+roles[id],'today');break;
    case 'tab':tab=id;if(id==='history')past=shift(when,-1);render();scrollTo(0,0);break;
    case 'prev':case 'next':past=shift(past,act==='next'?1:-1);render();break;
    case 'settings':settings();break;
    case 'help':help();break;
    case 'add':case 'edit':editor(id);break;
    case 'every':document.querySelectorAll('.days input').forEach(i=>i.checked=true);break;
    case 'more':
      if($('#times').children.length>=16){$('.error').textContent='每项最多可设 16 个时间。';return}
      $('#times').insertAdjacentHTML('beforeend',timeInput());$('#times').lastElementChild.querySelector('input').focus();break;
    case 'remove':b.closest('.timeInput').remove();break;
    case 'stop':if(confirm('停用这项计划？未记录的安排会取消，历史记录保留。'))savePlan({...editing,stop:true});break;
    case 'taken':mark({k:id,d:when,expected:null,role:state.owner,opened:when},'taken');break;
    case 'options':optionButtons(id);break;
    case 'mark':mark(choice,id);break;
    case 'export':backup();break;
    case 'import':askImport();break;
    case 'restore':if(restore)commit(s=>Object.assign(s,restore),'已恢复备份','today');break;
  }
});
function syncOffline(){
  document.querySelectorAll('.offline').forEach(n=>n.textContent=ready===true?'离线可用':ready==='failed'?'离线缓存未就绪，请联网重开':'正在检查离线功能');
}
async function start(){
  try { db=await openDB();await refresh() } catch {failed();return}
  window.addEventListener('pageshow',refresh);
  window.addEventListener('focus',refresh);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
  if(channel)channel.onmessage=refresh;
  setInterval(()=>{if(!document.hidden&&when!==today())refresh()},1000);
  try{
    if(!('serviceWorker'in navigator))throw Error();
    const reg=await navigator.serviceWorker.register('./sw.js');
    const installing=reg.installing;
    if(installing)installing.onstatechange=()=>{if(installing.state==='redundant'&&!reg.active){ready='failed';syncOffline()}};
    await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(reject,20000))]);
    ready=!!(await caches.match(new URL('./',location.href).href))||'failed';
  }catch{ready='failed'}
  syncOffline();
}
start();
