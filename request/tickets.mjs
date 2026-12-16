import {api,$} from './common.mjs';

export function setupTickets(korean){
 const link=$('ticket-link'),panel=$('my-tickets'),content=$('ticket-content'),note=$('ticket-note');
 const jp=(a,b)=>korean?b:a;
 const title=jp('直リク券','직접 신청권');
 link.firstChild.textContent=title;
 const tabs=[...panel.querySelectorAll('.request-list-tabs button')];
 tabs.forEach((t,i)=>{t.textContent=(korean?['전체','적립','사용']:['すべて','付与','使用'])[i];t.onclick=()=>{filter=i;draw()}});
 const types=korean?{grant:'적립',balance:'잔액 확인',opening:'이월 잔액',gift:'방송 선물',use:'신청권 사용',adjust:'수동 조정'}:
 {grant:'付与',balance:'残高確認',opening:'繰越残高',gift:'配信ギフト',use:'リクエスト使用',adjust:'手動調整'};
 if(korean){
   $('ticket-heading').textContent='현재 잔액';$('ticket-unit').textContent='곡';
   panel.querySelector('h2').textContent='이용 내역';
   panel.querySelectorAll('th').forEach((th,i)=>th.textContent=['날짜','내용','증감','잔액'][i]);
 }
 let filter=0,data,serial=0,signed=false;
 function clear(){
   ++serial;data=null;link.hidden=true;content.hidden=true;
   $('ticket-count').textContent=$('ticket-total').textContent=$('ticket-available').textContent='';
   $('ticket-rows').replaceChildren();note.replaceChildren();filter=0;
 }
 function draw(){
   if(!data)return;
   const n=data.total/2;
   $('ticket-count').textContent=n+jp('曲分','곡');
   $('ticket-total').textContent=n;
   $('ticket-available').textContent=[
     n>=1?Math.floor(n)+jp('曲使えます','곡 사용 가능'):n?jp('1曲から使えます','1곡부터 사용 가능'):'',
     n%1?jp('0.5曲キープ中','0.5곡 보유 중'):''
   ].filter(Boolean).join('　');
   tabs.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===filter)));
   const body=$('ticket-rows');body.replaceChildren();
   for(const r of data.history){
     if((filter===1&&r.type!=='gift'&&r.type!=='grant')||(filter===2&&r.type!=='use'))continue;
     const row=body.insertRow();
     const date=row.insertCell();
     if(r.memo)date.textContent=r.day;
     else{
     const time=document.createElement('time');
     time.dateTime=r.day;time.title=r.day;
     time.textContent=r.day.slice(5).split('-').map(Number).join('/');
     if(r.day.slice(0,4)!==new Date(Date.now()+32400000).toISOString().slice(0,4))
       time.textContent=r.day.slice(2,4)+'/'+time.textContent;
     date.append(time);
     }
     const label=row.insertCell();label.textContent=types[r.type];
     if(r.memo){const tag=document.createElement('small');tag.textContent=jp('メモ','메모');label.append(tag)}
     if(r.bonus){const sub=document.createElement('small');sub.textContent=jp('おまけ 0.5曲含む','보너스 0.5곡 포함');label.append(sub)}
     const delta=row.insertCell();
     if(r.type==='opening'||r.type==='balance')delta.textContent='—';
     else{delta.className=r.units>0?'up':'down';delta.textContent=(r.units>0?'＋':'−')+Math.abs(r.units)/2}
     row.insertCell().textContent=r.total/2;
   }
   if(!body.rows.length){const cell=body.insertRow().insertCell();cell.colSpan=4;cell.textContent=jp('該当する履歴はありません。','내역이 없습니다.')}
 }
 async function load(){
   if(!signed||document.hidden)return;
   const ticket=++serial;
   if(!data)note.textContent=jp('読み込み中…','불러오는 중…');
   try{
     const result=await api('/api/listener-tickets');
     if(ticket!==serial)return;
     note.replaceChildren();
     if(!result.tickets){clear();note.textContent=jp('表示できる直リク券はありません。','표시할 신청권이 없습니다.');return}
     data=result.tickets;draw();link.hidden=false;content.hidden=false;
   }catch(e){
     if(ticket!==serial)return;
     clear();
     note.textContent=e.status===401?jp('ログインしてください。','로그인해 주세요.'):jp('直リク券を読み込めませんでした。','신청권을 불러오지 못했습니다.');
     if(e.status!==401){const retry=document.createElement('button');retry.className='text-button';retry.textContent=jp('再読み込み','다시 시도');retry.onclick=load;note.append(retry)}
   }
 }
 const visible=()=>!$('user-menu').inert||!panel.hidden;
 const check=()=>{if(visible())load()};
 $('user-menu-toggle').addEventListener('click',check);
 window.addEventListener('pagehide',clear);
 window.addEventListener('pageshow',check);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)clear();else check()});
 setInterval(check,20000);
 return {load,session(on){
   signed=on;clear();
   if(signed&&new URLSearchParams(location.search).get('view')==='my-tickets')link.hidden=false;
   if(signed&&!visible())load();
 }};
}
