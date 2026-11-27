/* Fungsi bersama untuk halaman pelanggan dan layar kasir. */
(function(){
'use strict';
var $=function(s,r){return(r||document).querySelector(s)};
var $$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]})}
function rp(n){return 'Rp '+Math.round(n||0).toLocaleString('id-ID')}
function clone(o){return JSON.parse(JSON.stringify(o))}
function hash(s){var h=0;for(var i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))|0;return Math.abs(h)}
var ls={get:function(k,d){try{var v=localStorage.getItem(k);return v?JSON.parse(v):d}catch(e){return d}},set:function(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}};
function hhmm(ts){try{return new Date(ts).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'})}catch(e){return''}}
function toast(msg){var t=$('#toast');if(!t)return;t.textContent=msg;t.classList.add('on');clearTimeout(toast.h);toast.h=setTimeout(function(){t.classList.remove('on')},2800)}
function copy(txt,okMsg){
 try{navigator.clipboard.writeText(txt).then(function(){toast(okMsg)},function(){toast('Salin manual: '+txt)})}catch(e){toast('Salin manual: '+txt)}
}
function api(path,body){
 var o={method:body!==undefined?'POST':'GET',headers:{},credentials:'same-origin'};
 if(body!==undefined){o.headers['Content-Type']='application/json';o.body=JSON.stringify(body)}
 return fetch(path,o).then(function(r){
  return r.json().catch(function(){return{}}).then(function(j){
   if(!r.ok){var e=new Error(j.error||'Terjadi masalah. Coba lagi.');e.status=r.status;throw e}
   return j;
  });
 },function(){var e=new Error('Tidak bisa terhubung ke server. Periksa koneksi.');e.status=0;throw e});
}
function qrCanvas(text,px,fg){
 var q=window.QRMini(text,0),n=q.size,quiet=4,cell=Math.max(2,Math.floor((px||240)/(n+quiet*2))),W=cell*(n+quiet*2);
 var c=document.createElement('canvas');c.width=c.height=W;
 var x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,W,W);x.fillStyle=fg||'#2B1612';
 for(var r=0;r<n;r++)for(var k=0;k<n;k++)if(q.dark(r,k))x.fillRect((k+quiet)*cell,(r+quiet)*cell,cell,cell);
 return c;
}
function fileToData(file,maxW,q,type){
 return new Promise(function(res,rej){
  var img=new Image(),u=URL.createObjectURL(file);
  img.onload=function(){var sc=Math.min(1,maxW/Math.max(img.width,img.height)),w=Math.max(1,Math.round(img.width*sc)),h=Math.max(1,Math.round(img.height*sc));
   var c=document.createElement('canvas');c.width=w;c.height=h;var x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,w,h);x.drawImage(img,0,0,w,h);URL.revokeObjectURL(u);res(c.toDataURL(type,q))};
  img.onerror=function(){URL.revokeObjectURL(u);rej(new Error('bad image'))};img.src=u;
 });
}
var SPRITE='<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">'+
'<symbol id="i-plus" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></symbol>'+
'<symbol id="i-minus" viewBox="0 0 24 24"><path d="M5 12h14"/></symbol>'+
'<symbol id="i-bag" viewBox="0 0 24 24"><path d="M6 8h12l-1 12H7L6 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></symbol>'+
'<symbol id="i-search" viewBox="0 0 24 24"><circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/></symbol>'+
'<symbol id="i-check" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></symbol>'+
'<symbol id="i-cash" viewBox="0 0 24 24"><rect x="3" y="7" width="18" height="10" rx="2"/><circle cx="12" cy="12" r="2.5"/></symbol>'+
'<symbol id="i-qr" viewBox="0 0 24 24"><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h3v3h-3zM19 14v1M14 19h1M18 18h2v2h-2z"/></symbol>'+
'<symbol id="i-chat" viewBox="0 0 24 24"><path d="M4 20l1.2-4A8 8 0 1 1 8 18.8L4 20z"/></symbol>'+
'<symbol id="i-gear" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8"/></symbol>'+
'<symbol id="i-trash" viewBox="0 0 24 24"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/></symbol>'+
'<symbol id="i-edit" viewBox="0 0 24 24"><path d="M5 19l1-4 9-9 3 3-9 9-4 1zM14 7l3 3"/></symbol>'+
'<symbol id="i-close" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></symbol>'+
'<symbol id="i-back" viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></symbol>'+
'<symbol id="i-receipt" viewBox="0 0 24 24"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3z"/><path d="M9 8h6M9 12h6"/></symbol>'+
'<symbol id="i-copy" viewBox="0 0 24 24"><rect x="8" y="8" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/></symbol>'+
'<symbol id="i-pin" viewBox="0 0 24 24"><path d="M12 21s6-5.5 6-11a6 6 0 0 0-12 0c0 5.5 6 11 6 11z"/><circle cx="12" cy="10" r="2"/></symbol>'+
'<symbol id="i-bowl" viewBox="0 0 24 24"><path d="M4 11h16a8 8 0 0 1-16 0z"/><path d="M9 7c0-1.5 1-1.5 1-3M14 7c0-1.5 1-1.5 1-3"/></symbol>'+
'<symbol id="i-bell" viewBox="0 0 24 24"><path d="M6 17h12l-1.5-2V11a4.5 4.5 0 0 0-9 0v4L6 17zM10 20h4"/></symbol>'+
'<symbol id="i-store" viewBox="0 0 24 24"><path d="M4 9l1.5-5h13L20 9M4 9v11h16V9M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0A2.7 2.7 0 0 0 20 9"/></symbol>'+
'<symbol id="i-cap" viewBox="0 0 24 24"><path d="M3 9l9-4 9 4-9 4-9-4zM7 11.5V16c1.5 1.3 3.2 2 5 2s3.5-.7 5-2v-4.5"/></symbol>'+
'<symbol id="i-flame" viewBox="0 0 24 24"><path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 .3 1.2 1 2 2 2 0-3-1-5 1-8z"/></symbol>'+
'<symbol id="i-up" viewBox="0 0 24 24"><path d="M12 16V5M7.5 9.5L12 5l4.5 4.5M5 19h14"/></symbol>'+
'</svg>';
function ic(n,c){return '<svg class="ic '+(c||'')+'" aria-hidden="true"><use href="#i-'+n+'"/></svg>'}

/* ---------- ilustrasi makanan ---------- */
var TONES=['#E4572E','#F4A259','#8B5E3C','#C8201B','#5B8E55','#6D3FA0'];
var LIQ=['#D9822B','#7A4A2B','#F2A93B','#5A3322'];
function kind(m){var s=((m.cat||'')+' '+(m.name||'')).toLowerCase();
 if(/dimsum|pisang|tahu|tempe|cireng|gorengan|kentang|bakwan|risol|sosis|camilan/.test(s))return'snack';
 if(/minum|\bes\b|kopi|teh|jus|susu|coklat|cokelat|boba|jeruk/.test(s))return'drink';
 if(/\bmie\b|\bmi\b|bakso|ramen|soto|bihun/.test(s))return'mie';
 if(/nasi|ayam|geprek|bento|rice/.test(s))return'nasi';
 return'snack'}
function dishArt(m){
 var k=kind(m),h=hash(m.name||''),id='g'+h,T=TONES[h%TONES.length],L=LIQ[h%LIQ.length];
 var bg={mie:['#FBE3C4','#F6BE8E'],nasi:['#FCE9D4','#F4C3A6'],snack:['#FDF0CC','#F5D27F'],drink:['#FBE0D8','#F2AE9E']}[k];
 var b='';
 if(k==='mie'){
  b='<ellipse cx="100" cy="128" rx="58" ry="7" fill="#000" opacity=".12"/>'+
  '<path d="M40 74h120c0 32-25 52-60 52S40 106 40 74z" fill="#C8201B"/><path d="M40 74h120" stroke="#8E140F" stroke-width="3"/>'+
  '<ellipse cx="100" cy="74" rx="60" ry="12" fill="#F4C25B"/>'+
  '<path d="M50 74q12-9 25 0t25 0 25 0 25 0M54 70q12-8 23 0t23 0 23 0 23 0M56 78q12-8 22 0t22 0 22 0 22 0" fill="none" stroke="#E29A22" stroke-width="3" stroke-linecap="round"/>'+
  '<circle cx="82" cy="72" r="5.5" fill="'+T+'"/><circle cx="112" cy="76" r="5" fill="#B3261E"/><circle cx="128" cy="71" r="4" fill="#4C8B4A"/><circle cx="94" cy="79" r="3.5" fill="#4C8B4A"/>'+
  '<path d="M86 52q-7-8 0-15t0-13M102 50q-7-8 0-15t0-13M118 52q-7-8 0-15t0-13" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="3" stroke-linecap="round"/>'+
  '<path d="M132 30l34 36M142 26l34 36" stroke="#6B3E26" stroke-width="3.5" stroke-linecap="round"/>';
 }else if(k==='nasi'){
  b='<ellipse cx="100" cy="116" rx="70" ry="9" fill="#000" opacity=".12"/>'+
  '<ellipse cx="100" cy="92" rx="72" ry="30" fill="#fff"/><ellipse cx="100" cy="92" rx="58" ry="22" fill="#F3EEE6"/>'+
  '<path d="M64 92q4-30 36-30t36 30q-36 14-72 0z" fill="#fff"/><path d="M80 80q6-8 14-8" stroke="#E7E0D3" stroke-width="3" fill="none" stroke-linecap="round"/>'+
  '<rect x="104" y="70" width="40" height="26" rx="13" fill="#C97B2E" transform="rotate(-12 124 83)"/><path d="M112 76q10-4 20 0" stroke="#A55F1D" stroke-width="3" fill="none" stroke-linecap="round"/>'+
  '<path d="M52 98q-6-10 6-14t16 6q0 12-12 12z" fill="#fff"/><circle cx="62" cy="92" r="5" fill="#F4B400"/>'+
  '<ellipse cx="86" cy="104" rx="10" ry="4" fill="'+T+'" transform="rotate(-18 86 104)"/>'+
  '<circle cx="148" cy="100" r="7" fill="#7FB069"/><circle cx="148" cy="100" r="4.5" fill="#B5D99C"/>';
 }else if(k==='drink'){
  b='<ellipse cx="100" cy="128" rx="40" ry="6" fill="#000" opacity=".12"/>'+
  '<path d="M70 42h60l-8 82H78z" fill="#fff" fill-opacity=".55" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>'+
  '<path d="M73 64h54l-5 58H78z" fill="'+L+'"/>'+
  '<rect x="82" y="70" width="16" height="16" rx="4" fill="#fff" fill-opacity=".6" transform="rotate(12 90 78)"/><rect x="102" y="86" width="15" height="15" rx="4" fill="#fff" fill-opacity=".5" transform="rotate(-10 110 94)"/>'+
  '<path d="M114 18l-8 56" stroke="#C8201B" stroke-width="5" stroke-linecap="round"/>'+
  '<circle cx="134" cy="46" r="14" fill="#F7D84A"/><circle cx="134" cy="46" r="9" fill="#FBEB9A"/>';
 }else{
  var dm=function(cx){return '<path d="M'+(cx-18)+' 84q0-28 18-28t18 28z" fill="#FFF6E6"/><path d="M'+(cx-8)+' 66v8M'+cx+' 63v10M'+(cx+8)+' 66v8" stroke="#E4CFA6" stroke-width="2.5" stroke-linecap="round"/>'};
  b='<ellipse cx="100" cy="126" rx="64" ry="7" fill="#000" opacity=".12"/>'+
  '<path d="M34 82h132l-11 42H45z" fill="#C79A5B"/><path d="M34 82h132" stroke="#A97B3F" stroke-width="4"/><path d="M50 96h100M54 108h92" stroke="#A97B3F" stroke-width="2.5" opacity=".7"/>'+
  dm(72)+dm(104)+dm(136)+'<circle cx="168" cy="108" r="9" fill="'+T+'"/>';
 }
 return '<svg viewBox="0 0 200 150" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Ilustrasi '+esc(m.name)+'"><defs><linearGradient id="'+id+'" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="'+bg[0]+'"/><stop offset="1" stop-color="'+bg[1]+'"/></linearGradient></defs><rect width="200" height="150" fill="url(#'+id+')"/>'+b+'</svg>';
}
SPRITE=SPRITE.replace('</svg>',
'<symbol id="i-scan" viewBox="0 0 24 24"><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M7 12h10"/></symbol>'+
'<symbol id="i-print" viewBox="0 0 24 24"><path d="M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v5a1 1 0 0 1-1 1h-2"/><rect x="7" y="14" width="10" height="6" rx="1"/></symbol>'+
'<symbol id="i-logout" viewBox="0 0 24 24"><path d="M10 5H6a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h4M15 8l4 4-4 4M19 12H9"/></symbol>'+
'<symbol id="i-vol" viewBox="0 0 24 24"><path d="M5 10v4h3l4 3V7l-4 3H5zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/></symbol>'+
'<symbol id="i-volx" viewBox="0 0 24 24"><path d="M5 10v4h3l4 3V7l-4 3H5zM16 9.5l4 5M20 9.5l-4 5"/></symbol>'+
'<symbol id="i-list" viewBox="0 0 24 24"><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/></symbol>'+
'<symbol id="i-phone" viewBox="0 0 24 24"><path d="M6 4h3l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v3a2 2 0 0 1-2 2A15 15 0 0 1 4 6a2 2 0 0 1 2-2z"/></symbol>'+
'</svg>');
function imgOf(m){return m.img?'<img src="'+esc(m.img)+'" alt="'+esc(m.name)+'" loading="lazy">':dishArt(m)}
window.K={$:$,$$:$$,esc:esc,rp:rp,clone:clone,ls:ls,hhmm:hhmm,toast:toast,copy:copy,api:api,qrCanvas:qrCanvas,fileToData:fileToData,ic:ic,dishArt:dishArt,imgOf:imgOf,SPRITE:SPRITE};
})();
