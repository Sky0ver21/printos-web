// Aparência e desempenho, em todas as telas (Cinema, fatiador e página inicial). Carrega no fim do <head>, depois dos estilos.
//   localStorage.printosVisual: '' (atual) | 'oficina' | 'bancada' | 'cabine' | 'etiqueta'      localStorage.printosLeve: 'auto' | '1' | '0'
// O visual atual não muda: as três versões novas recalculam as cores e as letras das próprias folhas de estilo e somam visuais.css.
(()=>{
const raiz=document.documentElement,base=new URL('.',document.currentScript.src).href,ler=(k,p='')=>{try{return localStorage[k]??p;}catch{return p;}},por=(k,v)=>{try{localStorage[k]=v;return localStorage[k]===v;}catch{return false;}};
const FONTE={oficina:'"Manrope"',bancada:'"Archivo"',cabine:'"Manrope"',etiqueta:'"Barlow Semi Condensed"'};
// degrau de claridade do original -> cor do visual novo (fundo ... texto)
const V={
  // junta os três: palco e bronze do atual, folhas azuladas e cantos da Cabine, menu ao lado e leitura fácil da Bancada
  oficina:{rampa:[[0,'#070B0E'],[.15,'#0D1418'],[.205,'#1A252C'],[.25,'#24323A'],[.29,'#2D3D47'],[.34,'#43565F'],[.5,'#7C909A'],[.71,'#B9C7CE'],[.87,'#E4EBEE'],[1,'#FFFFFF']],acc:'#E0964A',hi:'#F3BC82',lo:'#A8662A',fundo:'#3B2B1D',pat:'#4FCBB9',patFundo:'#143A38',ruim:'#FF9A8F',ruimFundo:'#41201F',sobre:'#14100B',barra:'#121B20'},
  bancada:{claro:true,rampa:[[0,'#D9E0E5'],[.15,'#E4EAEE'],[.205,'#FFFFFF'],[.25,'#EDF1F4'],[.29,'#E0E6EB'],[.34,'#C2CCD4'],[.5,'#64727E'],[.71,'#4C5A66'],[.87,'#26343F'],[1,'#0F1A23']],acc:'#9C4E12',hi:'#87420C',lo:'#C98A55',fundo:'#F6E9DD',pat:'#0A7466',patFundo:'#DCF0EC',ruim:'#B3261E',ruimFundo:'#FBE6E4',sobre:'#FFFFFF',barra:'#FFFFFF'},
  cabine:{rampa:[[0,'#050D12'],[.15,'#0A161D'],[.205,'#12232C'],[.25,'#1A303B'],[.29,'#213B47'],[.34,'#2F4E5C'],[.5,'#5D7F8E'],[.71,'#A3BCC7'],[.87,'#D5E3E9'],[1,'#F4FAFC']],acc:'#58D8C3',hi:'#8CEBDB',lo:'#2B8C7E',fundo:'#113A3A',pat:'#F5B85C',patFundo:'#3A2C14',ruim:'#FF9A8F',ruimFundo:'#41201F',sobre:'#04201C',barra:'#0E1D25'},
  etiqueta:{claro:true,rampa:[[0,'#E9E9E9'],[.15,'#FFFFFF'],[.205,'#FFFFFF'],[.25,'#F0F0F0'],[.29,'#E2E2E2'],[.34,'#111111'],[.5,'#5A5A5A'],[.71,'#3F3F3F'],[.87,'#1C1C1C'],[1,'#000000']],acc:'#FFD500',hi:'#000000',lo:'#8F7700',fundo:'#FFF3B0',pat:'#0052B4',patF:'#8CCBFF',destaque:'#D6D6D6',patFundo:'#DCEBFF',ruim:'#C40018',ruimFundo:'#FFE3E6',sobre:'#000000',barra:'#FFD500'}};
let visual=ler('printosVisual');if(!V[visual])visual='';const T=V[visual];
/* ---------- desempenho ---------- */
function placaFraca(){let r=ler('printosPlaca');if(!r){r='?';try{const g=document.createElement('canvas').getContext('webgl2'),x=g?.getExtension('WEBGL_debug_renderer_info');r=g?/swiftshader|llvmpipe|software|basic render/i.test(g.getParameter(x?x.UNMASKED_RENDERER_WEBGL:g.RENDERER))?'soft':'ok':'sem';g?.getExtension('WEBGL_lose_context')?.loseContext();}catch{}if(r==='soft'||r==='ok')por('printosPlaca',r);}return r==='soft'||r==='sem';}
const escolha=ler('printosLeve','auto'),fraco=()=>(navigator.hardwareConcurrency||8)<=2||(navigator.deviceMemory||8)<=2||placaFraca(),leve=escolha==='1'||escolha!=='0'&&fraco();
window.PrintOSLeve=leve;
if(leve){raiz.dataset.desempenho='leve';
  const mm=window.matchMedia.bind(window);window.matchMedia=q=>/prefers-reduced-motion:\s*reduce/.test(q)?mm('all'):mm(q);
  const gc=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(t,o,...r){return gc.call(this,t,/^webgl/.test(t)?{...o,antialias:false}:o,...r);};
  const e=document.createElement('style');e.textContent='*,*::before,*::after,::details-content{animation:none!important;transition:none!important;scroll-behavior:auto!important;backdrop-filter:none!important}@view-transition{navigation:none}';document.head.append(e);}
/** Quantos pontos desenhar por ponto da tela no 3D. */
window.PrintOSNitidez=()=>leve?Math.min(.75,devicePixelRatio||1):Math.min(2,devicePixelRatio||1);
/* ---------- cores ---------- */
const hex=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)),txt=(c,a)=>a<1?`rgba(${c.join(', ')}, ${+a.toFixed(3)})`:`rgb(${c.join(', ')})`;
const lin=v=>(v/=255)<=.04045?v/12.92:((v+.055)/1.055)**2.4;
function claridade([r,g,b]){r=lin(r);g=lin(g);b=lin(b);const l=Math.cbrt(.4122*r+.5363*g+.0515*b),m=Math.cbrt(.2119*r+.6807*g+.1074*b),s=Math.cbrt(.0883*r+.2817*g+.63*b);return .2105*l+.7936*m-.0041*s;}
function matiz([r,g,b]){const M=Math.max(r,g,b),m=Math.min(r,g,b),d=M-m;if(!d)return[0,0];const h=M===r?(g-b)/d%6:M===g?(b-r)/d+2:(r-g)/d+4;return[(h*60+360)%360,d/M];}
function degrau(L){const R=T.rampa;for(let i=1;i<R.length;i++)if(L<=R[i][0]){const k=(L-R[i-1][0])/(R[i][0]-R[i-1][0]),a=hex(R[i-1][1]),b=hex(R[i][1]);return a.map((v,j)=>Math.round(v+(b[j]-v)*k));}return hex(R.at(-1)[1]);}
function trocar(rgb,a,prop){
  if(/^--.*sobre$/.test(prop))return txt(hex(T.sobre),a);if(/^--(\w-)?acc$/.test(prop))return txt(hex(T.acc),a);
  const L=claridade(rgb),[h,s]=matiz(rgb),fundo=/^background/.test(prop),letra=prop==='color'||prop==='fill'||prop==='stroke';
  if(/shadow/.test(prop)&&L<.2)return txt([8,18,26],T.claro?a*.22:a);
  if(s>.42&&L>.3){
    if(h<16||h>335)return txt(hex(L<.4?T.ruimFundo:T.ruim),a);
    if(h<=48)return txt(hex(L<.42?T.lo:L>.72?(fundo?T.acc:T.hi):letra&&T.claro?T.hi:T.acc),a);
    if(h>150&&h<195)return txt(hex(fundo&&T.patF||T.pat),a);
    return null;}
  if(s>.3&&L<.36&&L>.1){if(h<8||h>335)return txt(hex(T.ruimFundo),a);if(h<=48)return txt(hex(T.fundo),a);if(h>150&&h<195)return txt(hex(T.patFundo),a);}
  if(fundo&&T.destaque&&L>.55&&a>.5)return txt(hex(T.destaque),a);
  if(prop==='color'&&L<.3)return txt(hex(T.sobre),a);
  return txt(degrau(L),a);}
const COR=/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|\b(?:white|black)\b/gi;
function ler1(c){c=c.toLowerCase();if(c==='white')return[[255,255,255],1];if(c==='black')return[[0,0,0],1];
  if(c[0]==='#'){if(c.length<6)c='#'+[...c.slice(1)].map(x=>x+x).join('');return[hex(c),c.length>7?parseInt(c.slice(7,9),16)/255:1];}
  const n=c.match(/[\d.]+%?/g);if(!n||n.length<3)return null;return[n.slice(0,3).map(x=>Math.round(+x)),n[3]?n[3].endsWith('%')?parseFloat(n[3])/100:+n[3]:1];}
const fundoVar=v=>v.replace(/var\(--(b-|p-)?(acc-)?hi\)/g,(_,b='')=>`var(--${b}acc)`).replace(/var\((--(?:b-|p-)?pat)\)/g,'var(--v-patF,var($1))');
const FORA=/#palco|\.palco|#quadros|#letreiro|\.letreiro|\.claquete|#claquete|\.fundo|::(?:-webkit-)?backdrop|\.tela\b|\.cen\b|\[data-tema|#brilho|#fotoImg/;
function estilo(st){
  for(const p of[...st]){const v=st.getPropertyValue(p),pr=st.getPropertyPriority(p);let n=v;
    if(p==='font-style'){if(v==='italic')n='normal';}
    else if(p[0]==='-'&&/poppins/i.test(v))n=v.replace(/['"]?Poppins['"]?/i,FONTE[visual]);
    else if(p==='font-family'){if(/poppins/i.test(v))n=FONTE[visual]+', sans-serif';}
    else if(/color|background|shadow|fill|stroke|border|outline|^--|image/.test(p)&&!/url\(/.test(v)){n=v.replace(COR,c=>{const r=ler1(c);return r&&trocar(r[0],r[1],p)||c;});
      if(T.claro){if(/^background/.test(p))n=fundoVar(n);else if(p==='color')n=n.replace(/var\(--(b-|p-)?acc\)/g,()=>'var(--v-hi)');}}
    if(n!==v)st.setProperty(p,n,pr);}
  // atalhos com var() não aparecem abertos: "font: italic 500 14px var(--f-t)"
  const f=st.getPropertyValue('font');if(f&&/italic|poppins/i.test(f))st.setProperty('font',f.replace(/italic\s*/,'').replace(/["']?Poppins["']?/i,FONTE[visual]),st.getPropertyPriority('font'));
  for(const p of['background','border','border-top','border-bottom','border-left','border-right','outline','box-shadow']){const v=st.getPropertyValue(p);if(v&&v.includes('var(')){let n=v.replace(COR,c=>{const r=ler1(c);return r&&trocar(r[0],r[1],p)||c;});if(T.claro&&p==='background')n=fundoVar(n);if(n!==v)st.setProperty(p,n,st.getPropertyPriority(p));}}}
function regras(l){for(const r of l){if(r.selectorText!==undefined&&FORA.test(r.selectorText)){if(r.cssRules?.length)regras(r.cssRules);continue;}if(r.type===5)continue;if(r.style)estilo(r.style);if(r.cssRules)regras(r.cssRules);}}
const feitas=new WeakSet();function pintar(){for(const s of document.styleSheets){if(feitas.has(s)||/visuais\.css/.test(s.href||'')||s.ownerNode?.dataset?.ap)continue;let l;try{l=s.cssRules;}catch{continue;}if(!l?.length)continue;feitas.add(s);regras(l);}}
if(T){raiz.dataset.visual=visual;raiz.style.colorScheme=T.claro?'light':'dark';
  const c=document.createElement('style');c.dataset.ap=1;c.textContent=`:root{--v-bg:${T.rampa[1][1]};--v-card:${T.rampa[2][1]};--v-card2:${T.rampa[3][1]};--v-lin:${T.rampa[5][1]};--v-mut:${T.rampa[7][1]};--v-tx:${T.rampa.at(-1)[1]};--v-acc:${T.acc};--v-hi:${T.hi};--v-fundo:${T.fundo};--v-sobre:${T.sobre};--v-barra:${T.barra};${T.patF?`--v-patF:${T.patF};`:''}--v-f:${FONTE[visual]},sans-serif}`;document.head.append(c);
  const l=document.createElement('link');l.rel='stylesheet';l.href=base+'visuais.css';document.head.append(l);
  pintar();new MutationObserver(m=>{if(m.some(x=>[...x.addedNodes].some(n=>n.nodeName==='STYLE'||n.nodeName==='LINK'))){pintar();for(const x of m)for(const n of x.addedNodes)if(n.nodeName==='LINK')n.addEventListener('load',pintar);}}).observe(document.head,{childList:true});
  document.querySelector('meta[name=theme-color]')?.setAttribute('content',T.barra);}
/* ---------- escolher ---------- */
const NOMES=[['','Atual','Escuro, bronze'],['oficina','Oficina','A mistura dos três'],['bancada','Bancada','Claro, limpo, menu ao lado'],['cabine','Cabine','Escuro azulado, menu embaixo'],['etiqueta','Etiqueta','Alto contraste, letras grandes']];
window.abrirAparencia=()=>{const d=document.createElement('dialog');d.className='apD';d.setAttribute('aria-labelledby','apT');
  d.innerHTML='<h2 id="apT">Aparência</h2><div class="apV" role="radiogroup" aria-label="Visual"></div><h3>Desempenho</h3><div class="apL" role="radiogroup" aria-label="Desempenho"></div><p class="apN"></p><button type="button" class="apR" hidden>Relatar um problema</button><div class="apF"><button type="button" class="apX">Cancelar</button><button type="button" class="apS">Aplicar</button></div>';
  const naWeb=!!window.CINEMA_WEB||location.pathname.startsWith('/printos-');let v=visual,l=escolha;const cria=(onde,lista,atual,ao)=>{for(const[id,n,t]of lista){const b=document.createElement('button');b.type='button';b.setAttribute('role','radio');b.dataset.id=id;b.innerHTML=(onde.className==='apV'?`<i class="apM m-${id||'atual'}"><u></u><s></s><s></s></i>`:'')+`<b>${n}</b><small>${t}</small>`;b.setAttribute('aria-checked',id===atual);b.onclick=()=>{ao(id);for(const x of onde.children)x.setAttribute('aria-checked',x===b);};onde.append(b);}};
  cria(d.querySelector('.apV'),NOMES,v,x=>v=x);cria(d.querySelector('.apL'),[['auto','Automático','O PrintOS decide'],['1','Computador fraco','Mais rápido, menos detalhe'],['0','Completo','Todos os efeitos']],l,x=>l=x);
  d.querySelector('.apN').textContent=leve?'O modo leve está ligado agora: sem animações, 3D mais simples'+(naWeb?' e vídeo em 720p.':'.'):'O modo leve tira as animações, simplifica o 3D na tela'+(naWeb?' e grava o vídeo em 720p.':'.');
  d.querySelector('.apX').onclick=()=>d.close();d.querySelector('.apS').onclick=()=>{if(por('printosVisual',v)&&por('printosLeve',l))location.reload();else d.querySelector('.apN').textContent='Não consegui guardar a escolha: o navegador está sem espaço ou bloqueia o armazenamento.';};const rel=d.querySelector('.apR');if(window.relatarPrintOS){rel.hidden=false;rel.onclick=()=>{d.close();relatarPrintOS();};}d.addEventListener('keydown',e=>e.stopPropagation());d.onclose=()=>d.remove();document.body.append(d);d.showModal();};
const css=document.createElement('style');css.dataset.ap=1;css.textContent=`.apB{all:unset;box-sizing:border-box;cursor:pointer;min-width:44px;height:44px;display:inline-grid;place-items:center;color:inherit;flex:none;opacity:.85}.apB svg{width:21px;height:21px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round}.apB:focus-visible{outline:2px solid currentColor;outline-offset:-2px;border-radius:10px}
.apD{margin:auto;border:0;padding:22px;box-sizing:border-box;width:min(640px,calc(100vw - 24px));max-height:calc(100dvh - 24px);overflow:auto;border-radius:14px;background:var(--v-card,#18171A);color:var(--v-tx,#fff);font:500 15px/1.4 var(--v-f,Poppins,sans-serif)}.apD::backdrop{background:#050505c0}.apD h2{margin:0 0 14px;font-size:22px;line-height:1.2}.apD h3{margin:20px 0 10px;font-size:16px}
.apV,.apL{display:grid;grid-template-columns:repeat(auto-fit,minmax(132px,1fr));gap:10px}.apD [role=radio],.apF button{all:unset;box-sizing:border-box;cursor:pointer;display:block;padding:10px;min-height:48px;border-radius:10px;background:var(--v-card2,#232124);clip-path:none}.apD [role=radio][aria-checked=true]{box-shadow:0 0 0 3px var(--v-acc,#C47F3A)}.apD [role=radio] b,.apD [role=radio] small{display:block}.apD small,.apN{color:var(--v-mut,#CDC3B8);font-size:13px}.apN{margin:12px 0 0}
.apR{all:unset;box-sizing:border-box;cursor:pointer;min-height:44px;display:inline-flex;align-items:center;margin-top:8px;text-decoration:underline;text-underline-offset:4px}.apR[hidden]{display:none}@media(max-width:480px){.acct .apB{display:none}}
.apF{display:flex;justify-content:flex-end;gap:10px;margin-top:18px}.apF button{padding:0 20px;display:grid;place-items:center;font-weight:700}.apF .apS{background:var(--v-acc,#C47F3A);color:var(--v-sobre,#0B0B0C)}.apD :focus-visible{outline:3px solid var(--v-hi,#E3AE74)!important;outline-offset:2px}
.apM{display:block;position:relative;height:74px;border-radius:6px;margin-bottom:8px;overflow:hidden;background:var(--a)}.apM u{position:absolute;background:var(--b)}.apM s{position:absolute;background:var(--c);height:22px}.apM s:nth-of-type(1){left:26%;right:10%;top:24px}.apM s:nth-of-type(2){left:26%;width:34%;top:52px;height:10px;background:var(--b)}
.m-atual{--a:#0B0B0C;--b:#C47F3A;--c:#2b272c}.m-atual u{inset:7px 30% auto;height:9px;border-radius:9px}.m-bancada{--a:#E4EAEE;--b:#9C4E12;--c:#fff}.m-bancada u{inset:0 auto 0 0;width:14%;background:#fff;border-right:4px solid var(--b)}.m-oficina{--a:#0D1418;--b:#E0964A;--c:#24323A}.m-oficina u{inset:0 auto 0 0;width:14%;background:#1A252C;border-right:4px solid var(--b)}.m-oficina s{border-radius:7px}.m-cabine{--a:#0A161D;--b:#58D8C3;--c:#1A303B}.m-cabine u{inset:auto 22% 4px;height:9px;border-radius:9px}.m-cabine s{border-radius:7px;translate:0 -10px}.m-etiqueta{--a:#fff;--b:#FFD500;--c:#fff}.m-etiqueta u{inset:0 0 auto;height:16px;border-bottom:2px solid #000}.m-etiqueta s{border:2px solid #000;box-sizing:border-box}`;document.head.append(css);
const botao=()=>{const b=document.createElement('button');b.type='button';b.className='apB';b.title='Aparência';b.setAttribute('aria-label','Aparência e desempenho');b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/></svg>';b.onclick=abrirAparencia;return b;};
function pronto(){const nav=document.getElementById('nav'),loja=document.getElementById('menu')||document.querySelector('.acct');
  if(nav)nav.append(botao());else if(document.querySelector('.acct'))document.querySelector('.acct').prepend(botao());else document.querySelector('nav .wrap')?.append(botao());
  const mg=document.querySelector('#menu .mgrid.small');if(mg){const b=document.createElement('button');b.type='button';b.className='mcard s';b.innerHTML='<span class="art"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="3"/><circle cx="8" cy="17" r="3"/></svg></span><span class="lbl">Aparência e desempenho</span>';b.onclick=abrirAparencia;mg.append(b);const o=b.cloneNode(true);o.querySelector('.lbl').textContent='Pedidos';o.querySelector('svg').innerHTML='<path d="M6 3h12v18l-3-2-3 2-3-2-3 2ZM9 8h6M9 12h6"/>';o.onclick=()=>{location.href=location.pathname.split('/')[1]==='printos'?'../pedidos.html':'../printos-cinema/pedidos.html';};mg.append(o);}
  // o fatiador na web não tem a barra das telas: nos visuais novos ela aparece também ali
  if(T&&!nav&&document.querySelector('.steps')&&loja){const n=document.createElement('div');n.id='nav';n.className='navF';n.innerHTML='<nav class="nv" aria-label="Telas do PrintOS">'+[['Fatiar','','<path d="M12 3 21 7.5 12 12 3 7.5Z"/><path d="m3 12 9 4.5 9-4.5M3 16.5 12 21l9-4.5"/>'],['Montar','montagem.html','<path d="M4 9h5V7.5a2.5 2.5 0 0 1 5 0V9h5v11H4Z"/>'],['Filmar','','<rect x="3" y="6" width="12" height="12" rx="2"/><path d="m15 11 6-3.5v9L15 13Z"/>'],['Biblioteca','biblioteca.html','<path d="M4 4h4v16H4ZM10 4h4v16h-4ZM16.5 5l3.5-1 1 15.5-3.500.5Z"/>'],['Pedidos','pedidos.html','<path d="M6 3h12v18l-3-2-3 2-3-2-3 2ZM9 8h6M9 12h6"/>']].map(([t,h,d],i)=>`<a ${i?`href="../printos-cinema/${h}"`:'href="app.html" aria-current="page"'}><svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg><span>${t}</span></a>`).join('')+'</nav>';document.body.prepend(n);}}
document.readyState==='loading'?document.addEventListener('DOMContentLoaded',()=>setTimeout(pronto)):setTimeout(pronto);
})();
