import {api,$} from './common.mjs';

export function setupTickets(korean){
 const link=$('ticket-link'),panel=$('my-tickets'),content=$('ticket-content'),note=$('ticket-note');
 const jp=(a,b)=>korean?b:a;
 const title=jp('直リク券','직접 신청권');
 link.firstChild.textContent=title;
 const card=document.querySelector('.ticket-balance'),stub=card.lastElementChild;
 new ResizeObserver(()=>{
 if(!card.clientWidth)return;
 const w=card.clientWidth,h=card.clientHeight,x=stub.getBoundingClientRect().left-card.getBoundingClientRect().left;
 card.querySelector('.edge path').setAttribute('d','M3 3H'+(x-10)+'a10 10 0 0 0 20 0H'+(w-3)+'V'+(h-3)+'H'+(x+10)+'a10 10 0 0 0 -20 0H3Z');
 const half=Math.floor((h-44)/14)*7+2.5;
 card.querySelector('.edge path:last-child').setAttribute('d','M'+x+' '+(h/2-half)+'v'+(2*half));
 }).observe(card);
 const help=document.createElement('button');help.id='ticket-info';help.type='button';help.setAttribute('aria-label',jp('直リク券の獲得条件','직접 신청권 적립 조건'));help.setAttribute('aria-haspopup','dialog');
 help.innerHTML='<svg width="19" height="19" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="10" cy="10" r="8.4"/><path d="M7.6 7.6a2.45 2.3 0 1 1 3.8 1.9Q10 10.3 10 11.5M10 14h.01"/></svg>';
 const dialog=document.createElement('dialog');
 dialog.id='ticket-conditions';
 dialog.className='listener-dialog';
 dialog.setAttribute('aria-labelledby','ticket-conditions-title');
 dialog.innerHTML='<form method="dialog"><h2 id="ticket-conditions-title" tabindex="-1" autofocus></h2><p></p><div class="buttons"><button class="secondary"></button></div></form>';
 dialog.querySelector('h2').textContent=help.getAttribute('aria-label');
 dialog.querySelector('button').textContent=jp('閉じる','닫기');
 dialog.querySelector('p').innerHTML=jp(
   'その日の締め時間（22時）までのギフト合計10,000コインごとに、0.5曲分たまります。<br><br>1曲分たまると、抽選なしでリクエストできます。<span class="note">※22時以降のギフト分は、翌日の配信時に付与します。</span>',
   '매일 마감 시간(일본 시간 22시)까지 선물한 코인 10,000개당 0.5곡이 적립됩니다.<br><br>1곡이 모이면 추첨 없이 신청할 수 있습니다.<span class="note">※22시 이후의 선물은 다음 날 방송 때 적립됩니다.</span>'
 );
 document.body.append(dialog);
 help.onclick=()=>dialog.showModal();

 const tabs=[...panel.querySelectorAll('.request-list-tabs button')];
 tabs.forEach((t,i)=>{t.textContent=(korean?['전체','적립','사용']:['すべて','付与','使用'])[i];t.onclick=()=>{filter=i;draw()}});
 const types=korean?{grant:'적립',balance:'잔액 확인',opening:'이월 잔액',gift:'방송 선물',use:'신청권 사용',adjust:'수동 조정'}:
 {grant:'付与',balance:'残高確認',opening:'繰越残高',gift:'配信ギフト',use:'リクエスト使用',adjust:'手動調整'};
 if(korean){
   $('ticket-heading').textContent='현재 잔액';$('ticket-unit').textContent='곡';
   panel.querySelector('h2').textContent='이용 내역';
 }
 let filter=0,data,serial=0,signed=false,passcode=false;
 function clear(){
   ++serial;data=null;link.hidden=true;content.hidden=true;
   $('ticket-count').textContent=$('ticket-total').textContent='';
   $('ticket-rows').replaceChildren();note.replaceChildren();filter=0;
 }
 function draw(){
   if(!data)return;
   const n=data.total/2;
   $('ticket-count').textContent=n+jp('曲','곡');
   $('ticket-total').textContent=n;
   $('ticket-total').classList.toggle('long-total',String(n).length>4);
   tabs.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===filter)));

   const body=$('ticket-rows'),fragment=document.createDocumentFragment();
   let previous,section;
   for(const r of data.history){
     if(r.type==='opening'||r.type==='balance')continue;
     const used=r.type==='use',earned=r.type==='gift'||r.type==='grant';
     if((filter===1&&!earned)||(filter===2&&!used))continue;
     if(previous!==r.day){
       previous=r.day;
       section=document.createElement('section');
       const heading=document.createElement('h3');
       const parts=r.day.split(/[-/]/);
       const day=Number(parts.pop()),month=Number(parts.pop()),year=parts.pop();
       const currentYear=new Date(Date.now()+32400000).toISOString().slice(0,4);
       heading.textContent=(year&&year!==currentYear?year+jp('年','년 '):'')+
         month+jp('月','월 ')+day+jp('日','일');
       section.append(heading);
       fragment.append(section);
     }
     const entry=document.createElement('div');
     entry.className='ticket-event '+(r.units>0?'earned':'spent');
     entry.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24">'+(!used?'<use href="#ticket-symbol"/>':'<path d="M10 17V5l10-2v12M10 9l10-2"/><ellipse cx="7" cy="17.5" rx="3" ry="2.5"/><ellipse cx="17" cy="15.5" rx="3" ry="2.5"/>')+'</svg><b></b><strong></strong>';
     entry.querySelector('b').textContent=earned?jp('直リク券の付与','직접 신청권 적립'):types[r.type];
     const delta=entry.querySelector('strong'),unit=document.createElement('span');
     delta.textContent=(r.units>0?'+':'−')+Math.abs(r.units)/2;
     unit.textContent=jp('曲','곡');
     delta.append(unit);
     section.append(entry);
   }
   if(!fragment.childElementCount){
     const empty=document.createElement('p');
     empty.className='note';
     empty.textContent=data.history.length?jp('該当する履歴はありません。','내역이 없습니다.'):jp('まだ履歴はありません。','아직 내역이 없습니다.');
     fragment.append(empty);
   }
   body.replaceChildren(fragment);
 }
 async function load(){
   if(!signed||document.hidden)return;
   const ticket=++serial;
   if(!data)note.textContent=jp('読み込み中…','불러오는 중…');
   try{
     const result=await api('/api/listener-tickets');
     if(ticket!==serial)return;
     note.replaceChildren();
     // Only a successful no-record response represents an empty ticket wallet.
     if(result.tickets===null && passcode){
       data={total:0,history:[]};
     }else if(result.tickets){
       data=result.tickets;
     }else if(result.tickets===null){clear();note.textContent=jp('表示できる直リク券はありません。','표시할 신청권이 없습니다.');return}
     else throw new Error('Missing ticket data');
     draw();link.hidden=false;content.hidden=false;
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
 return {load,help,session(on,method){
   signed=on;passcode=on&&method==='passcode';clear();
   if(signed&&new URLSearchParams(location.search).get('view')==='my-tickets')link.hidden=false;
   if(signed&&!visible())load();
 }};
}
