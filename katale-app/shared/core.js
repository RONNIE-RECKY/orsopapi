/* Katale shared core: catalogue, markets, data store and order rules.
   In production this is the shared `katale_core` package talking to the backend.
   In this prototype every app reads and writes the same localStorage store,
   so orders move between the buyer, seller, rider and admin apps live. */
(function(){
const K={};

K.esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
K.ugx=n=>'UGX '+Math.round(n).toLocaleString('en-US');
K.$=s=>document.querySelector(s);

K.CATS=[['veg','Vegetables'],['fruit','Fruits'],['staple','Matooke & tubers'],['grain','Grains & flour'],['legume','Beans & nuts'],['protein','Fish, meat & eggs'],['spice','Spices & herbs']];
K.CATN=Object.fromEntries(K.CATS);

// id, name, Luganda/local name, category, unit, typical price (UGX, sample), colour
K.P=[
['tom','Tomatoes','Nyaanya','veg','kg',3000,'#e2412c'],['oni','Red onions','Butungulu','veg','kg',4000,'#9b2f5a'],['cab','Cabbage','Kabbeeji','veg','head',2000,'#8cc46b'],
['suk','Sukuma wiki','','veg','bundle',1000,'#2f7d3a'],['nak','Nakati','','veg','bundle',1000,'#3f8f4a'],['dod','Dodo (amaranth)','Doodo','veg','bundle',1000,'#4a7a2c'],
['bil','Eggplant','Bbiringanya','veg','kg',2500,'#5b2a6e'],['car','Carrots','Kaloti','veg','kg',3000,'#f08a24'],['gpe','Green pepper','','veg','kg',5000,'#3fa34d'],['ntu','Garden eggs','Entula','veg','kg',3000,'#c9d36a'],
['ndz','Sweet bananas','Ndizi','fruit','bunch',5000,'#f6c437'],['pin','Pineapple','Nnaanansi','fruit','each',4000,'#e6a817'],['man','Mangoes','Muyembe','fruit','kg',3000,'#f4a316'],
['pas','Passion fruit','Butunda','fruit','kg',6000,'#6b2d5c'],['avo','Avocado','Ovakedo','fruit','each',1000,'#4f7a28'],['wat','Watermelon','','fruit','each',8000,'#3c8d3f'],
['jak','Jackfruit','Ffene','fruit','piece',5000,'#c8b02e'],['ora','Oranges','Michungwa','fruit','kg',3500,'#f59b1b'],['pap','Papaya','Paapaali','fruit','each',3000,'#f2803a'],
['mat','Matooke','Matooke','staple','bunch',25000,'#6d9b2e'],['ipo','Irish potatoes','','staple','kg',2500,'#c79a5b'],['spo','Sweet potatoes','Lumonde','staple','kg',2000,'#b4573a'],
['cas','Cassava','Muwogo','staple','kg',1500,'#d8c7a3'],['yam','Yams','','staple','kg',3500,'#8a6a4a'],
['pos','Maize flour (posho)','Kawunga','grain','kg',2800,'#e9cf6a'],['ric','Rice','Muceere','grain','kg',4500,'#d9cfb4'],['mil','Millet flour','Bulo','grain','kg',5000,'#a8835a'],['caf','Cassava flour','','grain','kg',3000,'#d6c9a6'],
['bea','Beans (nambale)','Bijanjaalo','legume','kg',4500,'#8e3b2e'],['gnu','Groundnuts','Binyeebwa','legume','kg',7000,'#c48a52'],['gnp','Groundnut paste','Binyeebwa','legume','500 g jar',6000,'#a8692f'],
['pea','Dry peas','Kawo','legume','kg',6000,'#9bab4e'],['sim','Simsim','Ntungo','legume','kg',9000,'#d8c48a'],
['til','Tilapia (fresh)','Ngege','protein','kg',14000,'#7b95a8'],['muk','Silver fish','Mukene','protein','kg',8000,'#9aa6ae'],['smf','Smoked fish','','protein','piece',10000,'#8a5a33'],
['egs','Eggs','Magi','protein','tray of 30',13000,'#e0b878'],['bef','Beef','Nnyama y’ente','protein','kg',18000,'#a8323a'],['chk','Local chicken','Enkoko','protein','each',35000,'#b9773f'],
['gin','Ginger','Tangawuzi','spice','kg',6000,'#d4a55a'],['gar','Garlic','','spice','kg',10000,'#cfc2a8'],['chi','Hot pepper','Kamulali','spice','250 g',1500,'#d7261e'],
['dha','Coriander','Dhania','spice','bundle',500,'#4c9a3c'],['lem','Lemongrass','Ekisubi','spice','bundle',1000,'#9fbf5a']
].map(([id,n,lg,cat,unit,price,c])=>({id,n,lg,cat,unit,price,c}));
// Approximate weight in kg of one unit, for items not sold by the kilo (used for delivery pricing)
const UW={cab:1.5,suk:.5,nak:.5,dod:.5,ndz:3,pin:1.5,avo:.3,wat:6,jak:8,pap:1.5,mat:20,gnp:.5,smf:.5,egs:2,chk:2,chi:.25,dha:.2,lem:.3};
K.P.forEach(p=>p.w=p.unit==='kg'?1:(UW[p.id]||1));

// Approximate locations; f = the market's usual price level (sample)
K.MK=[
{id:'nks',sig:'avo',n:'Nakasero Market',lat:.3135,lng:32.5786,f:1.12,hrs:'Mon–Sat, 6am–7pm',img:'nks'},
{id:'owi',sig:'tom',n:'Owino Market',lat:.3105,lng:32.5770,f:.92,hrs:'Daily, 6am–8pm',img:'owi'},
{id:'kal',sig:'mat',n:'Kalerwe Market',lat:.3546,lng:32.5717,f:.9,hrs:'Daily, 5am–9pm',img:'kal'},
{id:'nkw',sig:'cab',n:'Nakawa Market',lat:.3290,lng:32.6145,f:1,hrs:'Daily, 6am–8pm',img:'nkw'},
{id:'bug',sig:'ndz',n:'Bugolobi Market',lat:.3178,lng:32.6215,f:1.08,hrs:'Daily, 7am–8pm',img:'bug'},
{id:'wan',sig:'oni',n:'Wandegeya Market',lat:.3337,lng:32.5714,f:1,hrs:'Daily, 6am–9pm',img:'wan'},
{id:'kas',sig:'pin',n:'Kasubi Market',lat:.3290,lng:32.5530,f:.95,hrs:'Daily, 6am–8pm',img:'kas'},
{id:'nti',sig:'car',n:'Ntinda Market',lat:.3530,lng:32.6140,f:1.04,hrs:'Daily, 6am–9pm',img:'nti'},
{id:'nat',sig:'ipo',n:'Nateete Market',lat:.2985,lng:32.5410,f:.93,hrs:'Daily, 6am–8pm',img:'nat'}];
K.MKM=Object.fromEntries(K.MK.map(m=>[m.id,m]));
K.AREAS=[['Kololo',.3310,32.5930],['Ntinda',.3540,32.6150],['Bukoto',.3480,32.5940],['Najjera',.3730,32.6230],['Kira',.3970,32.6400],['Naalya',.3720,32.6430],
['Bugolobi',.3180,32.6200],['Muyenga',.2960,32.6110],['Kansanga',.2930,32.6050],['Munyonyo',.2550,32.6230],['Makindye',.2830,32.5900],['Mengo',.3020,32.5650],
['Rubaga',.3030,32.5530],['Wandegeya',.3340,32.5720],['Kawempe',.3790,32.5620],['Kampala Central',.3136,32.5811]];
K.AR=Object.fromEntries(K.AREAS.map(a=>[a[0],{lat:a[1],lng:a[2]}]));
const ARCH=[
['Greens',['tom','oni','cab','suk','nak','dod','bil','car','gpe','ntu','dha']],
['Fruits',['ndz','pin','man','pas','avo','wat','jak','ora','pap']],
['Matooke & Tubers',['mat','ipo','spo','cas','yam','ndz']],
['Grains & Beans',['pos','ric','mil','caf','bea','gnu','gnp','pea','sim']],
['Fish & Eggs',['til','muk','smf','egs','bef','chk']],
['Fresh Corner',['tom','oni','gin','gar','chi','lem','dha','avo','ipo','cab']]];
const NAMES=['Nakato','Okello','Namusoke','Ssemakula','Achieng','Kato','Nabirye','Mukasa','Akello','Wasswa','Babirye','Tumusiime','Atim','Kizza','Nalwoga','Opio','Namubiru','Byaruhanga','Amongin','Lubega','Nansubuga','Kigozi','Auma','Mugisha'];
K.RIDERS=[{id:'r1',n:'Kato Joseph',bike:'UEX 412K',veh:'bike'},{id:'r2',n:'Ssali Moses',bike:'UFB 087Q',veh:'bike'},{id:'r3',n:'Atim Rose',bike:'UEW 931B',veh:'bike'},
  {id:'r4',n:'Mugisha Paul',bike:'UBK 233T',veh:'car',model:'Toyota Probox'}];
K.STEPS=[['placed','Order placed'],['packing','Vendors packing'],['ready','Ready for pickup'],['picked','On the way'],['delivered','Delivered']];
K.STI=Object.fromEntries(K.STEPS.map((s,i)=>[s[0],i]));
K.NONFOOD=/shirt|dress|shoe|cloth|trouser|jean|bag|phone|charger|radio|tv|television|batter|cable|bulb|laptop|earphone|speaker|soap|sandal|kitenge|gomesi|watch|perfume|lotion|sim card|airtime/i;

// ---------- photos (see img/CREDITS.md); base path is set by each app
K.base='../';
K.HAS=new Set(window.KATALE_IMGS||[]);
K.pimg=p=>K.HAS.has(p.id)?`${K.base}img/p/${p.id}.jpg`:null;
// a market's own photo if we have one, otherwise a photo of its signature produce (never another market's photo)
K.mimg=m=>K.HAS.has('m-'+m.img)?`${K.base}img/m/${m.img}.jpg`:K.pimg(K.prod(m.sig));
// Photo element with a coloured fallback that shows the item's first letter
K.photo=(p,cls='',st='')=>{const u=K.pimg(p);return `<span class="ph ${cls}" style="--c:${p.c};${st}">${u?`<img src="${u}" alt="" loading="lazy" decoding="async">`:`<b>${K.esc(p.n[0])}</b>`}</span>`};

// ---------- weights: weighed items go in 0.5 kg steps, everything else by count
K.isKg=p=>p.unit==='kg';
K.step=p=>K.isKg(p)?.5:1;
K.qtyLabel=(p,q)=>K.isKg(p)?(q%1?q.toFixed(1):q)+' kg':q+' × '+p.unit;
K.unitLabel=p=>K.isKg(p)?'per kg':'per '+p.unit;

// ---------- distance and fees
K.km=(a,b)=>{const R=6371,r=x=>x*Math.PI/180,dl=r(b.lat-a.lat),dg=r(b.lng-a.lng);const h=Math.sin(dl/2)**2+Math.cos(r(a.lat))*Math.cos(r(b.lat))*Math.sin(dg/2)**2;return 2*R*Math.asin(Math.sqrt(h))*1.3};
K.fee=k=>Math.max(3000,Math.round((2000+k*1200)/500)*500);   // standard boda fee by distance
const r5=n=>Math.round(n/500)*500;
// ---------- heavy goods: a boda carries up to 20 kg at the normal fee, 20–40 kg with a heavy-load charge,
// and nothing over 40 kg. A car takes any load for a higher fee.
K.BIKE_FREE=20;K.BIKE_MAX=40;K.HEAVY_PER_KG=300;
K.VEH={bike:'Boda boda',car:'Car'};
K.kgOf=items=>items.reduce((a,x)=>a+x.qty*(K.prod(x.pid).w||1),0);
K.kgLabel=kg=>(kg<10&&kg%1?kg.toFixed(1):Math.round(kg))+' kg';
K.heavy=kg=>kg>K.BIKE_FREE?r5((kg-K.BIKE_FREE)*K.HEAVY_PER_KG):0;
K.carFee=k=>Math.max(12000,r5(7000+k*2200));
K.delivery=(km,kg,veh)=>veh==='car'?{veh,fee:K.carFee(km),heavy:0,ok:true}:{veh:'bike',fee:K.fee(km)+K.heavy(kg),heavy:K.heavy(kg),ok:kg<=K.BIKE_MAX};
// the cheaper allowed vehicle for a load
K.bestVeh=(km,kg)=>{const b=K.delivery(km,kg,'bike'),c=K.delivery(km,kg,'car');return b.ok&&b.fee<=c.fee?'bike':'car'};
K.service=sub=>Math.round(sub*.05/100)*100;
K.eta=k=>Math.round(35+k*6);

// ---------- store
const KEY='katale-store-v2';const VER=3;
const rng=s=>()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
const rp=p=>p<5000?Math.round(p/100)*100:Math.round(p/500)*500;
K.prod=id=>K.P.find(p=>p.id===id)||(K.S&&K.S.extra.find(p=>p.id===id))||{id,n:'Item',lg:'',cat:'veg',unit:'kg',price:0,c:'#888'};

function seed(){
  const r=rng(11),V=[];
  K.MK.forEach((m,mi)=>ARCH.forEach(([label,ids],ai)=>{
    const owner=NAMES[(mi*7+ai*5)%NAMES.length];
    let items=ids.filter(()=>r()<.8);if(items.length<4)items=ids.slice(0,5);
    V.push({id:'v'+V.length,n:owner+"'s "+label,owner,mk:m.id,stall:'ABCDEFG'[Math.floor(r()*7)]+(1+Math.floor(r()*40)),
      phone:'+256 700 555 '+(100+V.length),rating:+(4+r()*.9).toFixed(1),active:true,open:true,
      items:items.map(pid=>({pid,price:rp(K.prod(pid).price*m.f*(.88+r()*.3)),stock:r()>.08,avail:K.isKg(K.prod(pid))?Math.round(10+r()*60):Math.round(5+r()*30)}))});
  }));
  const S={v:VER,vendors:V,orders:[],seq:1040,extra:[],
    riders:K.RIDERS.map((x,i)=>({...x,online:i<2,rating:+(4.5+i*.1).toFixed(1)})),
    apps:[{id:'a1',kind:'vendor',n:"Nambooze's Greens",owner:'Nambooze Harriet',phone:'+256 700 555 190',mk:'nti',stall:'C12',cat:'veg',ts:Date.now()-36e5*5},
          {id:'a2',kind:'rider',n:'Opio David',phone:'+256 700 555 191',bike:'UFA 220M',ts:Date.now()-36e5*2}]};
  K.S=S;
  const mk=(mkId,lines,buyer,area,status,mine,mins,rider)=>{
    const vs=V.filter(v=>v.mk===mkId);
    const items=lines.map(([vi,pid,qty])=>{const v=vs[vi],it=v.items.find(i=>i.pid===pid)||v.items[0];return{vid:v.id,pid:it.pid,qty,price:it.price}});
    const k=K.km(K.MKM[mkId],K.AR[area]),sub=items.reduce((a,x)=>a+x.price*x.qty,0);
    const o={id:'KT-'+(S.seq++),ts:Date.now()-mins*6e4,mk:mkId,buyer:{name:buyer,phone:'+256 772 555 0'+(10+S.seq%80),area,addr:'Near the main gate',pay:'MTN Mobile Money'},
      items,sub,service:K.service(sub),fee:K.fee(k),km:+k.toFixed(1),status,packed:{},rider:rider||null,mine,code:String(1000+Math.floor(r()*9000)),log:[{s:'placed',ts:Date.now()-mins*6e4}]};
    if(K.STI[status]>=2)items.forEach(i=>o.packed[i.vid]=true);
    if(status==='packing')o.packed[items[items.length-1].vid]=true;
    S.orders.push(o);
  };
  mk('nks',[[0,'tom',2],[0,'suk',3],[1,'avo',4]],'Brenda A.','Kololo','placed',false,6);
  mk('nks',[[0,'oni',1.5],[2,'mat',1]],'Daniel K.','Bukoto','packing',false,18);
  mk('owi',[[3,'pos',5],[3,'bea',2]],'Ruth M.','Mengo','ready',false,32);
  mk('nkw',[[1,'pin',2],[4,'egs',1],[0,'tom',1.5]],'You','Kololo','picked',true,48,'r1');
  mk('bug',[[0,'tom',1],[5,'gin',.5]],'Joseph W.','Muyenga','delivered',false,300,'r1');
  mk('kal',[[2,'mat',1],[2,'ipo',3]],'Faith N.','Kawempe','delivered',false,420,'r2');
  mk('wan',[[1,'man',2],[3,'ric',5]],'You','Kololo','delivered',true,1500,'r2');
  mk('kal',[[2,'mat',2],[3,'pos',10]],'Kampala Hope School','Kawempe','ready',false,26);
  return migrate(S);
}
// Bring an older saved store up to date instead of wiping it
function migrate(S){
  S.vendors.forEach((v,vi)=>v.items.forEach(i=>{const p=K.prod(i.pid);
    if(i.cost==null)i.cost=rp(i.price*.68);
    if(i.low==null)i.low=K.isKg(p)?5:3;
    if(i.avail==null)i.avail=K.isKg(p)?20:10;
    if(!i.log)i.log=[{t:'in',q:i.avail,cost:i.cost,ts:new Date().setHours(6,30,0,0)}];}));
  S.riders.forEach(r=>{if(!r.veh)r.veh='bike'});
  K.RIDERS.forEach(x=>{if(!S.riders.find(r=>r.id===x.id))S.riders.push({...x,online:true,rating:4.8})});
  S.orders.forEach(o=>{if(o.kg==null)o.kg=+K.kgOf(o.items).toFixed(1);if(!o.veh){o.veh=o.kg>K.BIKE_MAX?'car':'bike';const d=K.delivery(o.km,o.kg,o.veh);o.fee=d.fee;o.heavy=d.heavy}});
  S.v=VER;return S;
}
K.load=()=>{try{K.S=JSON.parse(localStorage.getItem(KEY))}catch(e){K.S=null}if(!K.S||!K.S.v||K.S.v<2)K.S=seed();else if(K.S.v<VER)migrate(K.S);return K.S};
K.save=()=>{try{localStorage.setItem(KEY,JSON.stringify(K.S))}catch(e){}};
K.reset=()=>{try{localStorage.removeItem(KEY)}catch(e){}K.S=seed();K.save()};
// Live updates when another app (another tab) changes the store
K.onSync=fn=>window.addEventListener('storage',e=>{if(e.key===KEY){K.load();fn()}});
// Per-app preferences (cart, chosen area, signed-in vendor...) kept separately
K.pref=(app,def)=>{let v;try{v=JSON.parse(localStorage.getItem('katale-'+app))}catch(e){}return Object.assign({},def,v||{})};
K.savePref=(app,v)=>{try{localStorage.setItem('katale-'+app,JSON.stringify(v))}catch(e){}};

K.vend=id=>K.S.vendors.find(v=>v.id===id);

// ---------- vendor earnings
// Local calendar day key, e.g. 2026-12-14 (never toISOString: that is UTC)
K.dk=d=>{d=new Date(d);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
K.COMMISSION=0;  // Katale's cut of food sales: 0% during the pilot
// Sample sales history for days before today, generated the same way every time (not stored)
const hash=s=>{let h=2166136261;for(const c of s)h=Math.imul(h^c.charCodeAt(0),16777619);return h>>>0};
K.histDay=(v,key)=>{const d=new Date(key+'T12:00:00'),r=rng(hash(v.id+key)),wk=d.getDay(),f=wk===6?1.5:wk===0?.6:1;
  const n=Math.round((2+r()*5)*f),top={};let s=0,kg=0,cost=0;
  for(let i=0;i<n;i++){const it=v.items[Math.floor(r()*v.items.length)];if(!it)continue;const p=K.prod(it.pid),q=K.isKg(p)?(1+Math.floor(r()*6))/2*2:1+Math.floor(r()*3);
    const amt=it.price*q;s+=amt;cost+=(it.cost||it.price*.68)*q;if(K.isKg(p))kg+=q;top[it.pid]=(top[it.pid]||0)+amt}
  return {o:n,s,kg,cost,waste:r()<.12?Math.round(r()*8)*500:0,top}};
// One day of a vendor's earnings: sample history plus real delivered orders on that day
K.vendorDay=(v,key)=>{const today=K.dk(Date.now()),d=key<today&&new Date(key)>=new Date(v.since||'2026-09-01')?K.histDay(v,key):{o:0,s:0,kg:0,cost:0,waste:0,top:{}};
  K.S.orders.filter(o=>o.status==='delivered'&&K.dk((o.log||[]).find(l=>l.s==='delivered')?.ts||o.ts)===key).forEach(o=>{const xs=o.items.filter(x=>x.vid===v.id);if(!xs.length)return;d.o++;
    xs.forEach(x=>{const p=K.prod(x.pid),it=v.items.find(i=>i.pid===x.pid),amt=x.price*x.qty;d.s+=amt;d.cost+=(it?.cost||x.price*.68)*x.qty;if(K.isKg(p))d.kg+=x.qty;d.top[x.pid]=(d.top[x.pid]||0)+amt})});
  if(key===today)v.items.forEach(i=>(i.log||[]).forEach(l=>{if(l.t==='waste'&&K.dk(l.ts)===key)d.waste+=l.q*(l.cost||i.cost||0)}));
  return d};
K.rider=id=>K.S.riders.find(r=>r.id===id);
K.order=id=>K.S.orders.find(o=>o.id===id);
K.setStatus=(o,s)=>{o.status=s;(o.log||(o.log=[])).push({s,ts:Date.now()})};
K.ago=ts=>{const m=Math.round((Date.now()-ts)/6e4);return m<1?'just now':m<60?m+' min ago':m<1440?Math.round(m/60)+' h ago':Math.round(m/1440)+' d ago'};
K.time=ts=>new Date(ts).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});

// ---------- shared UI: toast, bottom sheet, screen stack with slide transitions
let tt;
K.toast=m=>{let t=K.$('#toast');if(!t){t=document.createElement('div');t.id='toast';t.setAttribute('role','status');document.body.append(t)}
  t.textContent=m;t.classList.add('on');clearTimeout(tt);tt=setTimeout(()=>t.classList.remove('on'),2400)};
K.sheet=h=>{let s=K.$('#sheet');if(!s){s=document.createElement('div');s.id='sheet';s.innerHTML='<div class="sheet-panel" role="dialog" aria-modal="true"></div>';document.body.append(s);
  s.addEventListener('click',e=>{if(e.target===s||e.target.closest('[data-sheet-close]'))K.closeSheet()})}
  s.firstChild.innerHTML='<div class="grab"></div>'+h;requestAnimationFrame(()=>s.classList.add('on'))};
K.closeSheet=()=>K.$('#sheet')?.classList.remove('on');
document.addEventListener('keydown',e=>{if(e.key==='Escape')K.closeSheet()});
K.reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
// Animate a screen change: dir 1 = forward (slide from right), -1 = back, 0 = fade
K.swap=(el,html,dir=0)=>{
  el.innerHTML=html;
  if(K.reduced)return;
  el.classList.remove('in-f','in-b','in-0');void el.offsetWidth;el.classList.add(dir>0?'in-f':dir<0?'in-b':'in-0');
};
K.bump=sel=>{const e=K.$(sel);if(!e||K.reduced)return;e.classList.remove('bump');void e.offsetWidth;e.classList.add('bump')};

window.K=K;
})();
