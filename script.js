{
const OR='#fb6a10',$=id=>document.getElementById(id),N=8;
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
const bars=(id,d,max)=>{$(id).innerHTML=d.map((r,i)=>`<text x="0" y="${i*22+14}" font-size="10" fill="var(--mute)">${r[0]}</text><rect x="52" y="${i*22+3}" width="${r[1]/max*120}" height="14" rx="3" fill="${r[2]||OR}"/><text x="${58+r[1]/max*120}" y="${i*22+14}" font-size="10" fill="var(--ink)">${r[3]||r[1]}</text>`).join('')};
const line=(id,ys,H)=>{const mx=Math.max(...ys),d=ys.map((v,i)=>(i?'L':'M')+(i*190/(ys.length-1)+5)+','+(H-6-v/mx*(H-16))).join('');$(id).innerHTML=`<path d="${d}" fill="none" stroke="${OR}" stroke-width="2.5" pathLength="1" class="ln" stroke-dasharray="1" stroke-dashoffset="1"/><line x1="5" x2="195" y1="${H-6}" y2="${H-6}" stroke="var(--line)"/>`};
bars('n0',[['2023',1],['2024',5],['2025',0]],5);
$('n1').innerHTML=Array.from({length:25},(_,i)=>{const v=20+(i*37)%70;return`<circle cx="${10+v*2.1}" cy="${30+((i%5)-2)*8}" r="4.5" fill="${OR}" opacity=".75"/>`}).join('')+'<text x="10" y="66" font-size="10" fill="var(--mute)">0%</text><text x="190" y="66" text-anchor="end" font-size="10" fill="var(--mute)">−90%</text>';
line('n2',[2,18,34,40,38,30,22],80);
$('n3').innerHTML=[['material',.45,'#ffd2b0'],['labor',.25,'#f6b58a'],['packing',.15,'#e9915c'],['profit',.15,OR]].reduce((a,r)=>{a.s+=`<rect x="${a.x}" y="8" width="${r[1]*190}" height="22" fill="${r[2]}"/><text x="${a.x+2}" y="46" font-size="9" fill="var(--mute)">${r[0]}</text>`;a.x+=r[1]*190;return a},{x:5,s:''}).s;
$('n4').innerHTML=[['factory',1,'#ffd2b0'],['export',3,'#f6b58a'],['wholesale',6,'#e9915c'],['store',15,'#c9733e']].reduce((a,r)=>{a.s+=`<rect x="${a.x}" y="8" width="${r[1]/25*190}" height="22" fill="${r[2]}"/>${r[1]>2?`<text x="${a.x+2}" y="46" font-size="9" fill="var(--mute)">${r[0]}</text>`:''}`;a.x+=r[1]/25*190;return a},{x:5,s:''}).s;
line('n5',[140,220,330,410,500,640,770,690,1000,1300],90);
$('n6').innerHTML=[[5,7.5],[9,14],[6,8],[12,19],[4,5.5]].map(([a,b])=>`<line x1="40" x2="160" y1="${92-a*4}" y2="${92-b*4}" stroke="${OR}" stroke-width="2" opacity=".7"/><circle cx="40" cy="${92-a*4}" r="3" fill="var(--mute)"/><circle cx="160" cy="${92-b*4}" r="3.5" fill="${OR}"/>`).join('')+'<text x="40" y="12" text-anchor="middle" font-size="10" fill="var(--mute)">before</text><text x="160" y="12" text-anchor="middle" font-size="10" fill="var(--mute)">after</text>';
bars('n7',[['suppliers',40,'#c9733e','40%'],['platform',35,OR,'35%'],['planet',25,'#a87442','25%']],40);

const belt=$('belt');belt.innerHTML=Array.from({length:12},(_,i)=>`<rect x="${i*40}" y="200" width="14" height="22" rx="3" fill="${OR}"/>`).join('');
const arc=$('arc'),L=arc.getTotalLength(),layers=[...document.querySelectorAll('.layer')],notes=[...document.querySelectorAll('.note')];
const scr=$('scrolly'),cube=$('cube'),cubein=$('cubein'),clabel=$('clabel');
const pos=(x,y)=>{cube.style.left=x+'%';cube.style.top=y+'%'};
let last=-1;
const frame=()=>{
 const r=scr.getBoundingClientRect(),p=clamp(-r.top/(r.height-innerHeight)),s=p*N;
 layers.forEach(l=>{const a=+l.dataset.from,b=+l.dataset.to;l.style.opacity=clamp(Math.min((s-a+.15)/.2,(b-s+.15)/.2))});
 const idx=clamp(Math.floor(s),0,N-1);if(idx!==last){notes.forEach((n,i)=>n.classList.toggle('on',i===idx));last=idx;notes[idx].querySelectorAll('.ln').forEach(x=>x.style.strokeDashoffset=1)}
 const t=s-idx;
 $('feed').style.transform=`translateY(${-clamp(s)*120}px)`;
 $('sFeed').classList.toggle('on',s<1);$('sProd').classList.toggle('on',s>=1);
 const tg=clamp((s-1.1)/.4)*(s<2.2?1:clamp((2.6-s)/.3));$('tagA').style.opacity=tg;$('tagT').style.opacity=tg;
 $('tagA').style.transform=`translateX(${(1-tg)*-30}px)`;$('tagT').style.transform=`translateX(${(1-tg)*30}px)`;
 const bought=s>2.35;$('buy').classList.toggle('done',bought);$('buy').textContent=bought?'Order placed ✓':'Buy now';$('tap').classList.toggle('on',s>2.15&&s<2.6);
 const sh=clamp((s-2.6)/.4);$('phone').style.transform=`scale(${1-sh*.7}) translateY(${-sh*120}px)`;
 belt.setAttribute('transform',`translate(${-40+clamp(s-3)*40*4%40} 0)`);$('smoke').setAttribute('cy',55-clamp(s-3)*30);
 const ch=clamp(s-4);document.querySelectorAll('#old .mid').forEach((n,i)=>n.classList.toggle('gone',ch>.35+i*.12));$('new').style.opacity=clamp((ch-.5)/.2);
 document.querySelectorAll('.note.on .ln').forEach(x=>x.style.strokeDashoffset=1-clamp(t*1.6));
 let co=0;
 if(s>=5&&s<6){const pt=arc.getPointAtLength(clamp(s-5)*L);pos(pt.x/4,pt.y/3);co=clamp((s-5)/.15);clabel.textContent='AIR MAIL'}
 else if(s>=6&&s<7){const u=clamp((s-6)/.5);pos(8+u*40,72);co=1;clabel.textContent=s>6.55?'DUTY DUE':'IN TRANSIT'}
 else if(s>=7){const u=clamp((s-7)/.4);pos(31,40+u*36);co=clamp((8.6-s)/.2);clabel.textContent='DELIVERED'}
 cube.style.opacity=co;cubein.style.setProperty('--ry',(-35-s*90)+'deg');
 const g=clamp((s-6.2)/.4);$('arm').setAttribute('transform',`rotate(${-60+g*60} 233 154)`);$('stamp').setAttribute('opacity',clamp((s-6.55)/.15));
 $('newprice').textContent=s>6.55?'$__ + duty':'$4.98';
 $('receipt').style.height=clamp((s-7.3)/.6)*150+'px';
};
let q=0;addEventListener('scroll',()=>{if(!q){q=1;requestAnimationFrame(()=>{q=0;frame()})}},{passive:true});addEventListener('resize',frame);frame();
}
