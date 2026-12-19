'use strict';
const Med = (() => {
  const roles = {mom:'妈妈',dad:'爸爸'}, labels = {taken:'已服用',unsure:'待核实',skip:'已跳过'};
  const week=[1,2,3,4,5,6,0], cn='日一二三四五六';
  const pad = n=>String(n).padStart(2,'0');
  const day = d=>[d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-');
  const parse = s=>new Date(s+'T12:00:00');
  const shift=(s,n)=>{const d=parse(s);d.setDate(d.getDate()+n);return day(d)};
  const today=(d=new Date())=>d.getHours()<2?shift(day(d),-1):day(d);
  const timeLabel=t=>t<'02:00'?'次日 '+t:t;
  const order=t=>t<'02:00'?'z'+t:t;
  const dateLabel=s=>{const d=parse(s);return (d.getMonth()+1)+'月'+d.getDate()+'日 周'+cn[d.getDay()]};
  const stamp=d=>day(d)+' '+pad(d.getHours())+':'+pad(d.getMinutes());
  const fresh=()=>({version:1,seq:0,owner:null,mom:{plans:[],logs:{}},dad:{plans:[],logs:{}}});
  const assert=(v,m='文件格式不正确，原记录未改动。')=>{if(!v)throw Error(m)};
  const validDay=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&day(parse(s))===s;
  const validTime=s=>typeof s==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s);
  const checkName=p=>{
    assert(typeof p.name==='string'&&p.name.trim()&&p.name.length<=60,'请填写名称，最多 60 个字。');
    assert(typeof p.note==='string'&&p.note.length<=120,'备注请限制在 120 个字以内。');
    assert(['med','sup'].includes(p.kind)&&typeof p.id==='string'&&/^[a-zA-Z0-9-]{1,48}$/.test(p.id));
  };
  function checkPlan(p){
    checkName(p);
    assert(validDay(p.from)&&typeof p.stop==='boolean');
    assert(Array.isArray(p.days)&&p.days.length&&p.days.every(d=>week.includes(d))&&new Set(p.days).size===p.days.length,'请至少选择一天。');
    assert(Array.isArray(p.times)&&p.times.length&&p.times.length<=16&&p.times.every(validTime),'请填写有效的服用时间。');
    assert(new Set(p.times).size===p.times.length,'时间重复，请修改后再保存。');
  }
  const key=(d,id,t)=>[d,id,t].join('/');
  function validate(s) {
    assert(s?.version===1&&Number.isSafeInteger(s.seq)&&s.seq>=0&&[null,'mom','dad'].includes(s.owner));
    for (const role of Object.keys(roles)){
      const b=s[role];
      assert(Array.isArray(b?.plans)&&b.logs&&typeof b.logs==='object'&&!Array.isArray(b.logs));
      b.plans.forEach(checkPlan);
      for(const [k,e] of Object.entries(b.logs)) {
        checkName(e);
        assert(validDay(e.date)&&validTime(e.time)&&Object.keys(labels).includes(e.status)&&k===key(e.date,e.id,e.time));
        assert(typeof e.at==='string'&&validDay(e.at.slice(0,10))&&e.at[10]===' '&&validTime(e.at.slice(11)));
      }
    }
    return s;
  }
  function active(b,d){
    const versions=new Map();
    for (const p of b.plans) if(p.from<=d&&(!versions.has(p.id)||versions.get(p.id).from<=p.from))versions.set(p.id,p);
    return [...versions.values()].filter(p=>!p.stop);
  }
  function save(b,p,d){
    const next={...p,name:p.name.trim(),note:p.note.trim(),from:d,stop:!!p.stop};
    checkPlan(next);
    assert(next.stop||!active(b,d).some(v=>v.id!==p.id&&v.name.toLowerCase()===next.name.toLowerCase()),'已有同名计划。请在原计划里添加时间，或在名称中注明规格。');
    b.plans=b.plans.filter(v=>v.id!==p.id||v.from!==d);
    b.plans.push(next);
  }
  function rows(b,d){
    const map=new Map();
    for (const p of active(b,d)) if (p.days.includes(parse(d).getDay())){
      for (const time of p.times) {
        const k=key(d,p.id,time);
        map.set(k,{key:k,id:p.id,kind:p.kind,name:p.name,note:p.note,date:d,time});
      }
    }
    for(const [k,e] of Object.entries(b.logs)) if(e.date===d)map.set(k,{...e,key:k,retired:!map.has(k)});
    return [...map.values()].sort((a,b)=>order(a.time).localeCompare(order(b.time))||a.name.localeCompare(b.name,'zh-CN'));
  }
  function record(s,role,d,k,status,expected,opened,now=new Date()){
    assert(s.owner===role&&opened===today(now)&&d<=opened,'日期或使用人已变化。请重新核对。');
    const b=s[role],r=rows(b,d).find(v=>v.key===k);
    assert(r&&(r.status||null)===expected,'记录已变化，请重新核对。');
    if(!status){delete b.logs[k]; return}
    assert(Object.keys(labels).includes(status));
    const {id,kind,name,note,time}=r;
    b.logs[k]={id,name,note,kind,time,status,date:d,at:stamp(now)};
  }
  return {roles,labels,week,cn,day,shift,today,order,timeLabel,dateLabel,stamp,fresh,validate,active,save,rows,record};
})();
if(typeof module!=='undefined') module.exports=Med;
