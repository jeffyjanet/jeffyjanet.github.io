'use strict';
const KEY='budget-tracker-v1';
const METHODS=['UPI','Cash','Card','Bank transfer','Other'];
const TYPES=['expense','income','saving'];
const savingCats=()=>['Emergency fund','Mutual funds / SIP','Fixed / Recurring deposit','PPF / NPS','Gold','Other savings'].map((n,i)=>({id:'s'+i,name:n,type:'saving'}));
const defaults=()=>({v:1,hasSaving:true,start:1,backup:null,budgets:{},monthly:{},changes:{},tx:[],cats:[
 ...['Groceries','Food & drinks','Rent / Home','Utilities & bills','Transport','Shopping','Health','Education','Entertainment','Travel','Insurance & EMI','Other'].map((n,i)=>({id:'e'+i,name:n,type:'expense'})),
 ...['Salary','Business','Interest','Other income'].map((n,i)=>({id:'i'+i,name:n,type:'income'})),...savingCats()]});
const $=s=>document.querySelector(s);
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const pad=n=>String(n).padStart(2,'0');
const today=()=>{const d=new Date();return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())};
// all money is stored in paise (integers)
const rs=p=>(p<0?'-':'')+'₹'+(Math.abs(p)/100).toLocaleString('en-IN',{maximumFractionDigits:2});
const paise=v=>Math.round(parseFloat(String(v).replace(/[,₹\s]/g,''))*100);
const sum=a=>a.reduce((s,x)=>s+x.amt,0);

let db=load(),tab='month',editing=null,addType='expense',month='',query='',mview=today().slice(0,7),bmonth='',bscope='onward';
function load(){
  let raw=null;
  try{raw=localStorage.getItem(KEY);if(raw){const d=JSON.parse(raw);if(valid(d))return upgrade(d)}}catch(e){}
  // keep an unreadable copy instead of silently overwriting it
  if(raw){try{localStorage.setItem(KEY+'-damaged',raw)}catch(e){}}
  return defaults();
}
// data saved before savings existed gets the saving categories once
function upgrade(d){d.monthly=d.monthly||{};d.changes=d.changes||{};if(!d.hasSaving){d.cats.push(...savingCats());d.hasSaving=true}return d}
function valid(d){return d&&d.v===1&&(d.start===1||d.start===4)&&Array.isArray(d.tx)&&Array.isArray(d.cats)&&d.budgets&&typeof d.budgets==='object'
  &&[...Object.values(d.monthly||{}),...Object.values(d.changes||{})].every(o=>o&&Object.values(o).every(Number.isInteger))
  &&d.cats.every(c=>c&&typeof c.id==='string'&&typeof c.name==='string'&&TYPES.includes(c.type)&&(!c.from||/^\d{4}-\d{2}$/.test(c.from)))
  &&d.tx.every(t=>t&&typeof t.id==='string'&&Number.isInteger(t.amt)&&/^\d{4}-\d{2}-\d{2}$/.test(t.date)&&TYPES.includes(t.type))}
function save(){try{localStorage.setItem(KEY,JSON.stringify(db));return true}catch(e){toast('Could not save: phone storage is full or blocked');return false}}
function toast(m){const t=$('#toast');t.textContent=m;t.hidden=false;clearTimeout(toast.h);toast.h=setTimeout(()=>t.hidden=true,2500)}

const fyOf=date=>{const y=+date.slice(0,4),m=+date.slice(5,7);return m>=db.start?y:y-1};
let year=fyOf(today());
const fyLabel=y=>db.start===1?String(y):'FY '+y+'-'+pad((y+1)%100);
const fyMonths=y=>Array.from({length:12},(_,i)=>{const m=db.start-1+i;return (y+Math.floor(m/12))+'-'+pad(m%12+1)});
const yearTx=()=>db.tx.filter(t=>fyOf(t.date)===year);
const budgetKey=()=>db.start+':'+year;
const budgets=()=>db.budgets[budgetKey()]||{};
const defaultYear=(id,y)=>(db.budgets[db.start+':'+y]||{})[id]||0;
const startOf=id=>(db.cats.find(c=>c.id===id)||{}).from||'';
const activeMonths=(id,y)=>fyMonths(y).filter(m=>m>=startOf(id));
// an amount stays in force until a later one: each year's usual amount counts from its first month, a change from its own month
function rawLimit(id,m){
  if(m<startOf(id))return 0;
  const o=db.monthly[m];if(o&&id in o)return o[id];
  let at='',v=0;
  for(const k in db.budgets){const [s,y]=k.split(':').map(Number);if(s!==db.start||!(id in db.budgets[k]))continue;const first=fyMonths(y)[0];if(first<=m&&first>at){at=first;v=db.budgets[k][id]/12}}
  for(const k in db.changes)if(k<=m&&k>=at&&id in db.changes[k]){at=k;v=db.changes[k][id]}
  return v;
}
const limit=(id,m)=>Math.round(rawLimit(id,m));
const usualYear=(id,y)=>Math.round(defaultYear(id,y)*activeMonths(id,y).length/12);
const yearLimit=(id,y)=>Math.round(activeMonths(id,y).reduce((s,m)=>s+rawLimit(id,m),0));
const monthBudget=m=>db.cats.filter(c=>c.type==='expense').reduce((s,c)=>s+limit(c.id,m),0);
const catName=id=>(db.cats.find(c=>c.id===id)||{name:'Deleted category'}).name;
const mName=(m,o)=>new Date(m+'-01T00:00').toLocaleDateString('en-IN',o||{month:'long',year:'numeric'});
const bar=(v,max)=>`<div class="track"><i class="${v>max?'over':''}" style="width:${max>0?Math.min(100,v/max*100):v?100:0}%"></i></div>`;
const tile=(label,value,cls)=>`<div class="card"><small>${label}</small><span class="big ${cls||''}">${rs(value)}</span></div>`;

const shiftMonth=(m,n)=>{const d=new Date(Date.UTC(+m.slice(0,4),+m.slice(5,7)-1+n,1));return d.toISOString().slice(0,7)};

const views={
month(){
  const tx=db.tx.filter(t=>t.date.startsWith(mview)),of=type=>sum(tx.filter(t=>t.type===type));
  const spent=of('expense'),income=of('income'),saved=of('saving');
  const list=type=>db.cats.filter(c=>c.type===type).map(c=>({c,v:sum(tx.filter(t=>t.cat===c.id)),b:limit(c.id,mview)})).filter(x=>x.v||x.b).sort((a,z)=>z.v-a.v);
  const total=monthBudget(mview),left=total-spent;
  return `<div class="grid">${tile('Monthly budget',total)}${tile('Spent',spent)}</div>
  <div class="card"><small>Monthly balance (budget − spent)</small><span class="big ${total&&left<0?'bad':''}">${total?rs(left):'Set a budget first'}</span>${total?bar(spent,total):''}</div>
  <div class="grid">${tile('Income',income)}${tile('Saved',saved)}</div>
  <div class="card"><small>Unused (income − spent − saved)</small><span class="big ${income<spent+saved?'bad':''}">${rs(income-spent-saved)}</span></div>
  <h2>Spending by category</h2>${list('expense').map(x=>`<div class="card"><div class="line"><b>${esc(x.c.name)}</b><span>${rs(x.v)}${x.b?' / '+rs(x.b):''}</span></div>${x.b?bar(x.v,x.b)+`<small class="${x.v>x.b?'bad':''}">${x.v>x.b?'Over by '+rs(x.v-x.b):rs(x.b-x.v)+' left'}</small>`:'<small>No budget set</small>'}</div>`).join('')||'<div class="card mute">No budgets or spends for this month.</div>'}
  <h2>Savings</h2>${list('saving').map(x=>`<div class="card"><div class="line"><b>${esc(x.c.name)}</b><span>${rs(x.v)}${x.b?' / '+rs(x.b):''}</span></div>${x.b?`<div class="track"><i style="width:${Math.max(0,Math.min(100,x.v/x.b*100))}%"></i></div><small>${x.v>=x.b?'Target reached':rs(x.b-x.v)+' to go'}</small>`:''}</div>`).join('')||'<div class="card mute">No savings or targets for this month.</div>'}`;
},
home(){
  const tx=yearTx(),exp=tx.filter(t=>t.type==='expense'),spent=sum(exp),income=sum(tx.filter(t=>t.type==='income')),sav=tx.filter(t=>t.type==='saving'),saved=sum(sav);
  const b=Object.fromEntries(db.cats.map(c=>[c.id,yearLimit(c.id,year)])),total=db.cats.filter(c=>c.type==='expense').reduce((s,c)=>s+b[c.id],0);
  const ms=fyMonths(year),now=today().slice(0,7);
  const elapsed=ms.filter(m=>m<=now).length;
  const per=ms.map(m=>sum(exp.filter(t=>t.date.startsWith(m))));
  const max=Math.max(1,...per);
  let pace='Set yearly limits in the Budget tab to see how you are tracking.';
  if(total){const due=ms.slice(0,elapsed).reduce((s,m)=>s+monthBudget(m),0),d=spent-due;pace=elapsed?`Through ${mName(ms[elapsed-1],{month:'short'})} you are <b class="${d>0?'bad':''}">${rs(Math.abs(d))} ${d>0?'over':'under'}</b> your monthly budgets.`:'This year has not started yet.'}
  const cats=db.cats.filter(c=>c.type==='expense').map(c=>({c,v:sum(exp.filter(t=>t.cat===c.id)),b:b[c.id]||0})).filter(x=>x.v||x.b).sort((a,z)=>z.v-a.v);
  const goals=db.cats.filter(c=>c.type==='saving').map(c=>({c,v:sum(sav.filter(t=>t.cat===c.id)),b:b[c.id]||0})).filter(x=>x.v||x.b);
  return `<div class="grid">${tile('Yearly budget',total)}${tile('Spent',spent)}${tile('Budget left',total-spent,total&&spent>total?'bad':'')}${tile('Income',income)}${tile('Saved',saved)}${tile('Unused (income − spent − saved)',income-spent-saved,income<spent+saved?'bad':'')}</div>
  <div class="card">${pace}</div>
  <h2>Month by month</h2><div class="card"><div class="months">${ms.map((m,i)=>`<div title="${rs(per[i])}"><i class="${total&&per[i]>monthBudget(ms[i])?'over':''}" style="height:${per[i]/max*85}%"></i>${mName(m,{month:'narrow'})}</div>`).join('')}</div><small>Red means above that month’s budget.</small></div>
  <div class="card">${ms.map((m,i)=>per[i]?`<div class="line"><span>${mName(m)}</span><b>${rs(per[i])}</b></div>`:'').join('')||'<span class="mute">No spends yet. Tap Add to log one.</span>'}</div>
  <h2>Savings</h2>${goals.map(x=>`<div class="card"><div class="line"><b>${esc(x.c.name)}</b><span>${rs(x.v)}${x.b?' / '+rs(x.b):''}</span></div>${x.b?`<div class="track"><i style="width:${Math.max(0,Math.min(100,x.v/x.b*100))}%"></i></div><small>${x.v>=x.b?'Target reached':rs(x.b-x.v)+' to go'}</small>`:'<small>No target set</small>'}</div>`).join('')||'<div class="card mute">Set targets in Budget, or add a saving from the Add tab.</div>'}
  <h2>Spending by category</h2>${cats.map(x=>`<div class="card"><div class="line"><b>${esc(x.c.name)}</b><span>${rs(x.v)}${x.b?' / '+rs(x.b):''}</span></div>${x.b?bar(x.v,x.b)+`<small class="${x.v>x.b?'bad':''}">${x.v>x.b?'Over by '+rs(x.v-x.b):rs(x.b-x.v)+' left'}</small>`:'<small>No budget set</small>'}</div>`).join('')||'<div class="card mute">Nothing to show yet.</div>'}`;
},
add(){
  const e=editing,type=e?e.type:addType;
  return `<div class="two" style="margin-bottom:10px;grid-template-columns:1fr 1fr 1fr">${TYPES.map(t=>`<button data-a="type" data-v="${t}" class="${t===type?'primary':''}">${{expense:'Spend',income:'Income',saving:'Saving'}[t]}</button>`).join('')}</div>
  <form id="txf" class="card" autocomplete="off">
  <input id="amt" inputmode="decimal" placeholder="₹ Amount" aria-label="Amount" value="${e?e.amt/100:''}">
  <select id="cat" aria-label="Category">${db.cats.filter(c=>c.type===type).map(c=>`<option value="${esc(c.id)}" ${e&&e.cat===c.id?'selected':''}>${esc(c.name)}</option>`).join('')}</select>
  <select id="method" aria-label="Payment method">${METHODS.map(m=>`<option ${e&&e.method===m?'selected':''}>${m}</option>`).join('')}</select>
  <input id="note" maxlength="120" placeholder="Note (optional)" aria-label="Note" value="${e?esc(e.note):''}">
  <input id="date" type="date" aria-label="Date" value="${e?e.date:today()}">
  <button class="primary">${e?'Save changes':'Add'}</button>${e?'<button type="button" data-a="cancel">Cancel</button>':''}</form>`;
},
hist(){
  return `<div class="stack"><select id="month" aria-label="Month"><option value="">All months</option>${fyMonths(year).map(m=>`<option value="${m}" ${m===month?'selected':''}>${mName(m)}</option>`).join('')}</select><input id="q" type="search" placeholder="Search note or category" value="${esc(query)}"></div><div id="rows">${rows()}</div>`;
},
budget(){
  const b=budgets(),m=bmonth,own=(bscope==='only'?db.monthly:db.changes)[m]||{};
  const val=p=>p/100;
  const starts=c=>`<label><small>Starts from (empty = whole year)</small><input type="month" style="width:100%" data-from="${esc(c.id)}" value="${esc(c.from||'')}"></label>`;
  const card=c=>m
    ?(m<(c.from||'')?'':`<div class="card"><label><b>${esc(c.name)}</b>${c.id in own?` <small>· ${bscope==='only'?'set for this month':'changed from this month'}</small>`:''}<input style="width:100%" inputmode="decimal" data-mb="${esc(c.id)}" value="${c.id in own?val(own[c.id]):''}" placeholder="Now: ${rs(limit(c.id,m))}"></label></div>`)
    :`<div class="card"><b>${esc(c.name)}</b><div class="two"><label><small>Per month</small><input inputmode="decimal" data-b="${esc(c.id)}" data-k="m" value="${b[c.id]?Math.round(b[c.id]/12)/100:''}"></label><label><small>${activeMonths(c.id,year).length<12?'This year ('+activeMonths(c.id,year).length+' months)':'Per year'}</small><input inputmode="decimal" data-b="${esc(c.id)}" data-k="y" value="${b[c.id]?val(usualYear(c.id,year)):''}" ${activeMonths(c.id,year).length?'':'disabled'}></label></div>${yearLimit(c.id,year)!==usualYear(c.id,year)?`<small>Total for ${fyLabel(year)} with monthly changes: <b>${rs(yearLimit(c.id,year))}</b></small>`:''}${starts(c)}</div>`;
  return `<div class="stack" style="margin-bottom:10px"><select id="bmonth" aria-label="Budget for"><option value="">Usual amount (from the start of the year)</option>${fyMonths(year).map(x=>`<option value="${x}" ${x===m?'selected':''}>${mName(x)}${db.monthly[x]||db.changes[x]?' ✓':''}</option>`).join('')}</select>
  ${m?`<select id="bscope" aria-label="Apply to"><option value="onward">From ${mName(m)} onwards</option><option value="only" ${bscope==='only'?'selected':''}>${mName(m)} only</option></select>`:''}
  <div class="card mute" style="margin:0">${m?(bscope==='only'?'Amounts typed here apply to '+mName(m)+' alone.':'Amounts typed here apply from '+mName(m)+' until you change them again. Earlier months stay as they are.'):'These apply from the start of '+fyLabel(year)+'. To change an amount from a later month, pick that month above.'}</div>
  ${m?'<button data-a="resetm">Remove changes made in this month</button>':`<button data-a="copy">Copy usual budget from ${fyLabel(year-1)}</button>`}</div>
  ${['expense','saving'].map(type=>`<h2>${type==='expense'?'Spending limits':'Saving targets'}</h2>`+db.cats.filter(c=>c.type===type).map(card).join('')).join('')}`;
},
more(){
  return `<h2>Backup</h2><div class="card stack"><small>Your data exists only on this phone. Last backup: ${db.backup||'never'}.</small><button class="primary" data-a="backup">Download backup</button><button data-a="restore">Restore from backup</button><button data-a="csv">Export to Excel (CSV)</button><button data-a="import">Import CSV</button></div>
  <h2>Year starts in</h2><div class="card"><select id="start"><option value="4" ${db.start===4?'selected':''}>April (financial year)</option><option value="1" ${db.start===1?'selected':''}>January (calendar year)</option></select><br><small>Budgets are kept separately for each choice.</small></div>
  <h2>Categories</h2><div class="card stack">${db.cats.map(c=>`<div class="row"><span class="t">${esc(c.name)} <small>${c.type}</small></span><button data-a="ren" data-v="${esc(c.id)}">Rename</button><button data-a="delcat" data-v="${esc(c.id)}" aria-label="Delete ${esc(c.name)}">✕</button></div>`).join('')}
  <form id="catf"><input id="cname" maxlength="40" placeholder="New category name"><select id="ctype"><option value="expense">Spend category</option><option value="income">Income category</option><option value="saving">Saving category</option></select><label><small>Budget starts from</small><input id="cfrom" type="month" style="width:100%" value="${today().slice(0,7)}"></label><button>Add category</button></form></div>
  <h2>Reset</h2><button data-a="wipe" class="bad">Erase all data</button>
  <input type="file" id="fjson" accept=".json,application/json" hidden><input type="file" id="fcsv" accept=".csv,text/csv" hidden>`;
}};

function rows(){
  const q=query.toLowerCase();
  const list=yearTx().filter(t=>(!month||t.date.startsWith(month))&&(!q||(t.note+' '+catName(t.cat)).toLowerCase().includes(q))).sort((a,b)=>b.date.localeCompare(a.date)||b.created-a.created);
  return `<h2>${list.length} entries · spent ${rs(sum(list.filter(t=>t.type==='expense')))}</h2>`+list.map(t=>`<div class="card row"><span class="t">${esc(t.note||catName(t.cat))}<br><small>${new Date(t.date+'T00:00').toLocaleDateString('en-IN',{day:'numeric',month:'short'})} · ${esc(catName(t.cat))} · ${esc(t.method)}</small></span><b>${t.type==='income'?'+':''}${rs(t.amt)}</b><button data-a="edit" data-v="${esc(t.id)}">Edit</button><button data-a="del" data-v="${esc(t.id)}" aria-label="Delete">✕</button></div>`).join('');
}
function render(){
  $('#view').innerHTML=views[tab]();
  $('#fy').textContent=tab==='month'?mName(mview,{month:'short',year:'numeric'}):fyLabel(year);
  document.querySelectorAll('#yr button').forEach(b=>b.setAttribute('aria-label',(b.dataset.a==='prev'?'Previous ':'Next ')+(tab==='month'?'month':'year')));
  $('#title').textContent={month:'Monthly',home:'Yearly',add:editing?'Edit entry':'Add entry',hist:'History',budget:'Budget',more:'More'}[tab];
  $('#yr').hidden=tab==='add'||tab==='more';
  document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('on',b.dataset.tab===tab));
}
function go(t){tab=t;render();scrollTo(0,0)}

function download(name,text,type){
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
function toCSV(){
  const q=v=>{let s=String(v);if(/^[=+\-@]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'};
  return '\ufeff'+[['Date','Amount','Category','Paid by','Note','Type'],...db.tx.slice().sort((a,b)=>a.date.localeCompare(b.date)).map(t=>[t.date,t.amt/100,catName(t.cat),t.method,t.note,t.type])].map(r=>r.map(q).join(',')).join('\r\n');
}
function parseCSV(s){
  const out=[];let row=[],f='',inQ=false;s=s.replace(/^\ufeff/,'');
  for(let i=0;i<s.length;i++){const c=s[i];
    if(inQ){if(c==='"'){if(s[i+1]==='"'){f+='"';i++}else inQ=false}else f+=c}
    else if(c==='"')inQ=true;else if(c===','){row.push(f);f=''}
    else if(c==='\n'){row.push(f);out.push(row);row=[];f=''}else if(c!=='\r')f+=c}
  if(f||row.length){row.push(f);out.push(row)}
  return out;
}
const realDate=s=>{const d=new Date(s+'T00:00:00Z');return !isNaN(d)&&d.toISOString().slice(0,10)===s};
function importCSV(text){
  const [head,...data]=parseCSV(text);
  const at=n=>(head||[]).findIndex(h=>h.trim().toLowerCase()===n);
  const d=at('date'),a=at('amount'),c=at('category'),p=at('paid by'),n=at('note'),ty=at('type');
  if(d<0||a<0)return toast('CSV needs Date and Amount columns');
  const sig=t=>[t.date,t.amt,t.cat,t.note,t.type].join('|'),have={};
  db.tx.forEach(t=>have[sig(t)]=(have[sig(t)]||0)+1);
  let added=0,skipped=0;
  for(const r of data){
    if(r.length===1&&!r[0])continue;
    const date=(r[d]||'').trim(),amt=paise(r[a]||''),type=TYPES.includes((r[ty]||'').trim())?r[ty].trim():'expense';
    if(!realDate(date)||!(amt>0)){skipped++;continue}
    const name=(r[c]||'Other').trim()||'Other';
    let cat=db.cats.find(x=>x.type===type&&x.name.toLowerCase()===name.toLowerCase());
    if(!cat){cat={id:uid(),name,type};db.cats.push(cat)}
    const t={id:uid(),type,amt,date,cat:cat.id,method:(r[p]||'Other'),note:(r[n]||'').replace(/^'(?=[=+\-@])/,''),created:Date.now()};
    if(have[sig(t)]>0){have[sig(t)]--;skipped++;continue}
    db.tx.push(t);added++;
  }
  if(save())toast(`Imported ${added}, skipped ${skipped}`);render();
}

const actions={
  prev(){if(tab==='month')mview=shiftMonth(mview,-1);else{year--;month='';bmonth=''}render()},
  next(){if(tab==='month')mview=shiftMonth(mview,1);else{year++;month='';bmonth=''}render()},
  type(v){const keep={amt:$('#amt').value,note:$('#note').value,date:$('#date').value};addType=v;if(editing)editing={...editing,type:v};render();for(const k in keep)$('#'+k).value=keep[k]},
  cancel(){editing=null;go('hist')},
  edit(id){editing={...db.tx.find(t=>t.id===id)};go('add')},
  del(id){if(confirm('Delete this entry?')){db.tx=db.tx.filter(t=>t.id!==id);save();render()}},
  resetm(){if(confirm('Remove the changes made in this month?')){delete db.monthly[bmonth];delete db.changes[bmonth];save();render()}},
  copy(){const prev=db.budgets[db.start+':'+(year-1)];if(!prev)return toast('No budget in '+fyLabel(year-1));if(Object.keys(budgets()).length&&!confirm('Replace this year\'s budget?'))return;db.budgets[budgetKey()]={...prev};save();render()},
  backup(){db.backup=today();save();download('budget-backup-'+today()+'.json',JSON.stringify(db),'application/json');render()},
  restore(){$('#fjson').click()},import(){$('#fcsv').click()},
  csv(){download('budget-'+today()+'.csv',toCSV(),'text/csv')},
  ren(id){const c=db.cats.find(x=>x.id===id),n=(prompt('New name',c.name)||'').trim();if(n){c.name=n.slice(0,40);save();render()}},
  delcat(id){
    if(db.tx.some(t=>t.cat===id))return toast('This category has entries. Rename it instead.');
    if(confirm('Delete this category?')){db.cats=db.cats.filter(c=>c.id!==id);Object.values(db.budgets).forEach(b=>delete b[id]);[...Object.values(db.monthly),...Object.values(db.changes)].forEach(o=>delete o[id]);save();render()}},
  wipe(){if(confirm('Erase every entry and budget? This cannot be undone.')){db=defaults();year=fyOf(today());month='';editing=null;save();render()}}
};
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.tab){editing=null;
    if(b.dataset.tab==='budget'){const now=today().slice(0,7);bscope='onward';bmonth=fyOf(now)===year&&now>fyMonths(year)[0]&&Object.keys(budgets()).length?now:''}
    go(b.dataset.tab)}
  else if(b.dataset.a)actions[b.dataset.a](b.dataset.v);
});
document.addEventListener('submit',e=>{
  e.preventDefault();
  if(e.target.id==='catf'){
    const name=$('#cname').value.trim(),type=$('#ctype').value;
    if(!name)return;
    if(db.cats.some(c=>c.type===type&&c.name.toLowerCase()===name.toLowerCase()))return toast('That category already exists');
    const from=$('#cfrom').value;db.cats.push({id:uid(),name,type,...(/^\d{4}-\d{2}$/.test(from)&&{from})});save();render();return;
  }
  const amt=paise($('#amt').value),date=$('#date').value,cat=$('#cat').value;
  if(!(amt>0))return toast('Enter an amount above zero');
  if(!realDate(date))return toast('Pick a date');
  if(!cat)return toast('Add a category first, under More');
  const was=editing;
  const t={id:was?was.id:uid(),type:was?was.type:addType,amt,date,cat,method:$('#method').value,note:$('#note').value.trim(),created:was?was.created:Date.now()};
  const old=db.tx;
  db.tx=was?db.tx.map(x=>x.id===t.id?t:x):[...db.tx,t];
  if(!save()){db.tx=old;return}
  year=fyOf(date);editing=null;toast('Saved '+rs(amt));
  was?go('hist'):render();
});
document.addEventListener('input',e=>{
  const el=e.target;
  if(el.id==='q'){query=el.value;$('#rows').innerHTML=rows()}
  if(el.dataset.mb){
    const v=paise(el.value),store=bscope==='only'?db.monthly:db.changes,o=store[bmonth]||(store[bmonth]={});
    // an onward change replaces a one-month amount in the same month
    if(bscope!=='only'&&db.monthly[bmonth])delete db.monthly[bmonth][el.dataset.mb];
    if(v>=0)o[el.dataset.mb]=v;else delete o[el.dataset.mb];
    if(!Object.keys(o).length)delete store[bmonth];
    save();
  }
  if(el.dataset.b){
    const v=paise(el.value)||0,n=activeMonths(el.dataset.b,year).length,yearly=Math.max(0,el.dataset.k==='m'?v*12:Math.round(v*12/n)||0);
    const b=db.budgets[budgetKey()]||(db.budgets[budgetKey()]={});
    if(yearly)b[el.dataset.b]=yearly;else delete b[el.dataset.b];
    save();
    const other=el.closest('.two').querySelector(`[data-k="${el.dataset.k==='m'?'y':'m'}"]`);
    other.value=yearly?Math.round(el.dataset.k==='m'?yearly*n/12:yearly/12)/100:'';
  }
});
document.addEventListener('change',async e=>{
  const el=e.target;
  if(el.dataset.from){const c=db.cats.find(x=>x.id===el.dataset.from);if(el.value)c.from=el.value;else delete c.from;save();render()}
  if(el.id==='bscope'){bscope=el.value;render()}
  if(el.id==='bmonth'){bmonth=el.value;render()}
  if(el.id==='month'){month=el.value;$('#rows').innerHTML=rows()}
  if(el.id==='start'){db.start=+el.value;year=fyOf(today());month='';bmonth='';save();render()}
  if((el.id==='fjson'||el.id==='fcsv')&&el.files[0]){
    const text=await el.files[0].text();el.value='';
    if(el.id==='fcsv')return importCSV(text);
    try{const d=JSON.parse(text);if(!valid(d))throw 0;
      if(confirm(`Replace current data with this backup (${d.tx.length} entries)?`)){db=upgrade(d);save();year=fyOf(today());month='';render();toast('Backup restored')}
    }catch(err){toast('That is not a valid backup file')}
  }
});
render();
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js');
if(navigator.storage&&navigator.storage.persist)navigator.storage.persist();
