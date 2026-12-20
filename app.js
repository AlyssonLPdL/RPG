'use strict';
/* Ficha de RPG — site estático p/ GitHub Pages. Dados no localStorage. */

/* ================= núcleo de dados (puro, testável) ================= */
function uid(){return Math.random().toString(36).slice(2,9)+Date.now().toString(36).slice(-4)}
function d(sides, rng){return 1+Math.floor((rng||Math.random)()*sides)}

/* Aceita: 2d4+5 · 4d20 · 1d8+1d4-2 · +5 · 5 · d20 */
function parseFormula(str){
  if(str==null) return null;
  const s=String(str).trim().toLowerCase().replace(/\s+/g,'');
  if(!s) return null;
  const terms=[]; let rest=s, sign=1, first=true;
  if(rest[0]==='+'||rest[0]==='-'){sign=rest[0]==='-'?-1:1;rest=rest.slice(1);if(!rest.length)return null}
  while(rest.length){
    if(!first){
      if(rest[0]==='+'){sign=1;rest=rest.slice(1)}
      else if(rest[0]==='-'){sign=-1;rest=rest.slice(1)}
      else return null;
      if(!rest.length) return null;
    }
    first=false;
    let m=rest.match(/^(\d*)d(\d+)/);
    if(m){
      const q=m[1]===''?1:+m[1], sides=+m[2];
      if(q<1||q>100||sides<2||sides>1000) return null;
      terms.push({type:'dice',q:q*sign,sides});
      rest=rest.slice(m[0].length); continue;
    }
    m=rest.match(/^\d+/);
    if(m){terms.push({type:'flat',value:sign*(+m[0])});rest=rest.slice(m[0].length);continue}
    return null;
  }
  return terms.length?terms:null;
}
/* crit=true duplica dados E bônus: 2d4+5 -> 4d4+10 */
function rollFormula(str, opts){
  opts=opts||{};
  const terms=parseFormula(str);
  if(!terms) return null;
  const mult=opts.crit?2:1, rng=opts.rng;
  let total=0; const parts=[];
  for(const t of terms){
    if(t.type==='dice'){
      const q=Math.abs(t.q)*mult, sgn=t.q<0?-1:1, rolls=[];
      for(let i=0;i<q;i++) rolls.push(d(t.sides,rng));
      const sum=rolls.reduce((a,b)=>a+b,0);
      total+=sgn*sum;
      parts.push({label:(sgn<0?'−':'')+q+'d'+t.sides,rolls,sum:sgn*sum});
    }else{
      const v=t.value*mult; total+=v;
      parts.push({label:(v<0?'−':'+')+Math.abs(v),rolls:null,sum:v});
    }
  }
  return {total,parts,crit:!!opts.crit,formula:String(str).trim()};
}
function formulaText(r){
  if(!r) return '';
  return r.parts.map(p=>p.rolls? p.label+' ['+p.rolls.join(', ')+']' : p.label).join(' ');
}
/* Bônus da perícia só entra se o atributo da ação bater com o da perícia
   (ou com o atributo alternativo dado por passiva, ex.: Enganador). */
function periciaGate(pericia, actionAttr, passiveBonus){
  if(!pericia) return {bonus:0,active:false,msg:''};
  const extra=passiveBonus?passiveBonus.bonus:0;
  const altAttr=passiveBonus?passiveBonus.altAttr:null;
  const total=pericia.bonus+extra;
  if(pericia.attr===actionAttr || (altAttr && altAttr===actionAttr)){
    const via=(pericia.attr!==actionAttr)?' (via passiva, usando '+actionAttr+')':'';
    const extraTxt=extra? ' ('+pericia.bonus+(extra>0?' + '+extra:' − '+Math.abs(extra))+' de passiva)':'';
    return {bonus:total,active:true,
      msg:'✅ '+pericia.name+' ativa: atributo '+actionAttr+' bate'+via+extraTxt+' → +'+total};
  }
  return {bonus:0,active:false,
    msg:'🚫 '+pericia.name+' NÃO ativa: a ação usa '+actionAttr+', a perícia é '+pericia.attr+' → +0'};
}
/* Combo: tentativa ?d20 + perícia (se ativar) + buffs; dano com crítico duplicando tudo. */
function rollComboCore(cfg, rng){
  const nat=d(20,rng);
  const critAt=cfg.critAt||20;
  const isFail=nat===1;
  const isCrit=!isFail && nat>=critAt;
  const buffHitFlat=cfg.buffHitFlat||0;
  let buffHitDice=null, buffHitDiceTotal=0;
  if(cfg.buffHitDice){
    buffHitDice=rollFormula(cfg.buffHitDice,{rng});
    if(buffHitDice) buffHitDiceTotal=buffHitDice.total;
  }
  const hitTotal=nat+(cfg.periciaBonus||0)+buffHitFlat+buffHitDiceTotal;
  let damage=null;
  if(!isFail && cfg.damageFormula){
    damage=rollFormula(cfg.damageFormula,{crit:isCrit,rng});
    if(damage && cfg.buffDmgFormula){
      const extra=rollFormula(cfg.buffDmgFormula,{crit:isCrit,rng});
      if(extra){damage.total+=extra.total;damage.parts=damage.parts.concat(extra.parts)}
    }
    if(damage && cfg.buffDmgFlat){
      const v=cfg.buffDmgFlat*(isCrit?2:1);
      damage.total+=v;
      damage.parts.push({label:(v<0?'−':'+')+Math.abs(v)+' buff',rolls:null,sum:v});
    }
  }
  return {nat,critAt,isFail,isCrit,hitTotal,damage,
    periciaBonus:cfg.periciaBonus||0,buffHitFlat,buffHitDice};
}
/* Summons: 1 acerto ?d20 por minion em campo, dano e crítico individuais. */
function rollSummonsCore(cfg, rng){
  const results=[];
  for(let i=0;i<cfg.count;i++){
    const r=rollComboCore({
      critAt:cfg.critAt||20,
      periciaBonus:cfg.hitBonus||0,
      damageFormula:cfg.damageFormula
    },rng);
    results.push(r);
  }
  return results;
}
/* Perícias são FIXAS: mesma lista, mesma ordem, nome e atributo travados
   pra todo personagem. Só o bônus muda por personagem. */
const FIXED_PERICIAS=[
  ['Luta','FOR'],['Atirar','DES'],['Arcano','INT'],['Esquiva','DES'],
  ['Investigar','INT'],['Fortitude','CON'],['Furtividade','DES'],
  ['Intimidação','PRE'],['Medicina','INT'],['Percepção','PRE'],
  ['Persuasão','PRE'],['Profissão','INT']
];
function fixedPericias(bonuses){
  return FIXED_PERICIAS.map(([name,attr])=>({id:uid(),name,attr,
    bonus:bonuses&&Number.isFinite(+bonuses[name])?+bonuses[name]:0}));
}
/* Normaliza qualquer lista antiga/importada pra lista fixa: preserva id e
   bônus das que casarem por nome (id preservado mantém o vínculo de
   skill/combo/item), descarta extras e faltantes entram com bônus 0. */
function normalizePericias(list){
  const old=Array.isArray(list)?list:[];
  const usedIds=new Set();
  return FIXED_PERICIAS.map(([name,attr])=>{
    const found=old.find(x=>x&&typeof x.name==='string'&&
      x.name.trim().toLowerCase()===name.toLowerCase());
    let id=found&&found.id!=null&&String(found.id)!==''?found.id:uid();
    if(usedIds.has(id)) id=uid();
    usedIds.add(id);
    return {id,name,attr,bonus:found&&Number.isFinite(+found.bonus)?+found.bonus:0};
  });
}
/* Distribuição de pontos de perícia: total = 19 + Inteligência (bolinhas),
   máximo 5 de bônus base em cada perícia. Bônus de passiva (ex.: Enganador
   +3) é separado: não conta no total nem no limite. Personagem antigo ou
   importado acima do permitido não perde pontos — só trava novos aumentos
   até regularizar. */
const PERICIA_POINTS_BASE=19;
const PERICIA_BONUS_MAX=5;
function periciaPoints(c){
  const int=c&&c.attrs&&Number.isFinite(+c.attrs.INT)?+c.attrs.INT:0;
  const total=PERICIA_POINTS_BASE+int;
  const used=((c&&Array.isArray(c.pericias))?c.pericias:[])
    .reduce((s,p)=>s+(p&&Number.isFinite(+p.bonus)?+p.bonus:0),0);
  return {int,total,used,remaining:total-used};
}
function canIncreasePericia(c,p){
  return !!p&&(Number.isFinite(+p.bonus)?+p.bonus:0)<PERICIA_BONUS_MAX&&
    periciaPoints(c).remaining>0;
}
function canDecreasePericia(p){
  return !!p&&(Number.isFinite(+p.bonus)?+p.bonus:0)>0;
}
/* ECO: reduz o custo de MP de tudo. Custo final nunca é negativo. */
function ecoOf(c){
  const eco=c?+c.eco:0;
  return Number.isFinite(eco)&&eco>0?eco:0;
}
function mpCostWithEco(cost,eco){
  const base=Number.isFinite(+cost)&&+cost>0?+cost:0;
  const discount=Number.isFinite(+eco)&&+eco>0?+eco:0;
  return Math.max(0,base-discount);
}
if(typeof module!=='undefined' && module.exports){
  module.exports={parseFormula,rollFormula,formulaText,periciaGate,rollComboCore,rollSummonsCore,ecoOf,mpCostWithEco,FIXED_PERICIAS,fixedPericias,normalizePericias,PERICIA_POINTS_BASE,PERICIA_BONUS_MAX,periciaPoints,canIncreasePericia,canDecreasePericia};
}

/* ================= dados / estado ================= */
const ATTRS=[['FOR','Força'],['DES','Destreza'],['CON','Constituição'],['INT','Inteligência'],['PRE','Presença']];
const FUNCOES=['Dano','Buff','Heal','Suporte','Controle','Utilidade'];
const ACCENTS=['#8b5cf6','#22c55e','#ef4444','#f59e0b','#06b6d4','#ec4899','#eab308','#64748b'];
const LS_KEY='rpg-site-v1';

function blankChar(){
  return {id:uid(),name:'Novo personagem',player:'',classe:'',level:1,race:'',age:'',gender:'',
    photo:'',accent:'#8b5cf6',hp:10,hpMax:10,mp:10,mpMax:10,eco:0,armor:0,initiative:0,round:1,
    attrs:{FOR:1,DES:1,CON:1,INT:1,PRE:1},
    pericias:fixedPericias(),abilities:[],passives:[],buffs:[],items:[],combos:[]};
}
function zoriel(){
  const c=blankChar();
  Object.assign(c,{name:'Zoriel',player:'Alysson',classe:'Ilusionista',level:6,race:'Elfo',
    age:'????',gender:'Macho alfa',accent:'#8b5cf6',hp:22,hpMax:34,mp:28,mpMax:42,
    armor:2,initiative:3,attrs:{FOR:2,DES:3,CON:2,INT:5,PRE:3}});
  c.pericias=fixedPericias({Atirar:2,Arcano:5,Esquiva:3,Investigar:2,
    Furtividade:3,'Percepção':2,'Persuasão':2});
  const arcano=c.pericias.find(p=>p.name==='Arcano');
  c.abilities=[
    {id:uid(),name:'Canhão de Sementes',kind:'summon',nature:'magica',element:'Planta',
     functions:['Dano','Suporte'],mp:6,range:'Local',duration:'—',cooldown:0,cooldownLeft:0,
     formula:'',attr:'INT',periciaId:arcano.id,critAt:20,
     desc:'O elfo cria uma planta no local. Ela dispara contra inimigos selecionados, causando 2d4 de dano por disparo. Cada planta possui 6 HP e pode causar dano crítico. Até 3 plantas ativas ao mesmo tempo.',
     summon:{max:3,hpMax:6,hitBonus:5,damageFormula:'2d4',inField:[]}},
    {id:uid(),name:'Disfarçar Aparência',kind:'skill',nature:'magica',element:'Ilusão',
     functions:['Buff','Suporte','Utilidade'],mp:4,range:'Toque',duration:'3 rodadas',cooldown:0,cooldownLeft:0,
     formula:'',attr:'INT',periciaId:arcano.id,critAt:20,
     desc:'O ilusionista usa sua magia para se disfarçar, podendo se vestir como outra pessoa, ou até mesmo um animal pequeno. Recebe +3 furtividade por 3 rodadas. Pode ser conjurado em aliados.',
     buffEffect:{name:'Disfarçado (+3 Furtividade)',hitFlat:0,hitDice:'',dmgFlat:0,dmgDice:'',duration:3}}
  ];
  c.passives=[
    {id:uid(),name:'Amigo da Floresta',desc:'Recupera 1 MP por rodada enquanto estiver na floresta.',
     regen:{resource:'mp',amount:1,condition:'na floresta',active:true},periciaBonus:null},
    {id:uid(),name:'Enganador',desc:'Recebe +3 em Persuasão e pode persuadir usando Inteligência.',
     regen:null,periciaBonus:{periciaName:'Persuasão',bonus:3,altAttr:'INT'}}
  ];
  c.items=[
    {id:uid(),name:'Baralho Encantado (lvl 1 INT)',formula:'2d6+2',mp:0,attr:'INT',periciaId:arcano.id,critAt:20,
     desc:'2d6+2 arcano. Trocar o naipe das cartas do baralho: 3 MP.\n• Copas — as cartas passam a curar 1d4+1 quando disparadas em aliados.\n• Paus — dobra o multiplicador de crítico para (20/X2) e o dano base passa a ser 2d4+INT ao disparar 3 cartas; o naipe é resetado.'}
  ];
  c.buffs=[
    {id:uid(),name:'Bênção',hitFlat:2,hitDice:'',dmgFlat:0,dmgDice:'',duration:3,durationLeft:3,active:false},
    {id:uid(),name:'Dano extra',hitFlat:0,hitDice:'',dmgFlat:0,dmgDice:'1d4',duration:0,durationLeft:0,active:false}
  ];
  c.combos=[
    {id:uid(),name:'Baralho Encantado',actionName:'Disparar carta',attr:'INT',periciaId:arcano.id,
     formula:'2d6+2',mp:0,critAt:20,buffIds:[]},
    {id:uid(),name:'Bater (corpo a corpo)',actionName:'Bater',attr:'FOR',
     periciaId:c.pericias.find(p=>p.name==='Luta').id,formula:'1d6+2',mp:0,critAt:20,buffIds:[]}
  ];
  return c;
}

let state=null, tab='sessao', skillFilter={nature:'todas',funcao:'todas'};
let comboDraft=null; // {name,actionName,attr,periciaId,formula,mp,critAt}
let lastResult={};   // html por área: combo, dados, skill:<id>...
function normalizeChar(c){
  if(!c||typeof c!=='object') return c;
  c.eco=ecoOf(c); /* personagem antigo/import sem ECO assume 0 */
  c.pericias=normalizePericias(c.pericias); /* perícias fixas, bônus preservado */
  const validPer=new Set(c.pericias.map(p=>p.id));
  for(const key of ['abilities','items','combos'])
    if(Array.isArray(c[key])) for(const x of c[key])
      if(x&&x.periciaId&&!validPer.has(x.periciaId)) x.periciaId='';
  return c;
}
function loadState(){
  try{
    const raw=localStorage.getItem(LS_KEY);
    if(raw){const s=JSON.parse(raw);
      if(s&&Array.isArray(s.chars)&&s.chars.length){s.chars.forEach(normalizeChar);return s;}}
  }catch(e){}
  const z=zoriel();
  return {chars:[z],activeId:z.id,log:[]};
}
function save(){try{localStorage.setItem(LS_KEY,JSON.stringify(state))}catch(e){}}
function char(){return state.chars.find(c=>c.id===state.activeId)||state.chars[0]}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]))}
function log(t){state.log.unshift({t,when:new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})});
  state.log=state.log.slice(0,80); save();}
function toast(msg){const el=document.getElementById('toast');el.textContent=msg;el.hidden=false;
  clearTimeout(toast._t);toast._t=setTimeout(()=>el.hidden=true,2600)}
function periciaById(c,id){return c.pericias.find(p=>p.id===id)||null}
function passiveBonusFor(c,pericia){
  if(!pericia) return null;
  let bonus=0,altAttr=null,found=false;
  for(const p of c.passives){
    if(p.periciaBonus && p.periciaBonus.periciaName.toLowerCase()===pericia.name.toLowerCase()){
      bonus+=+p.periciaBonus.bonus||0; found=true;
      if(p.periciaBonus.altAttr) altAttr=p.periciaBonus.altAttr;
    }
  }
  return found?{bonus,altAttr}:null;
}
function activeBuffTotals(c){
  let hitFlat=0,dmgFlat=0; const hitDice=[],dmgDice=[];
  for(const b of c.buffs){ if(!b.active) continue;
    hitFlat+=+b.hitFlat||0; dmgFlat+=+b.dmgFlat||0;
    if(b.hitDice) hitDice.push(b.hitDice);
    if(b.dmgDice) dmgDice.push(b.dmgDice);
  }
  return {hitFlat,dmgFlat,hitDice:hitDice.join('+'),dmgDice:dmgDice.join('+')};
}
function mpCostText(c,baseCost){
  const base=Math.max(0,+baseCost||0), eco=ecoOf(c), paid=mpCostWithEco(base,eco);
  if(!base) return '0 MP';
  return eco>0 ? base+' MP → '+paid+' MP (ECO −'+eco+')' : base+' MP';
}
function mpPaidText(c,baseCost,paid){
  const base=Math.max(0,+baseCost||0), eco=ecoOf(c);
  if(!base) return '';
  return eco>0 ? '−'+paid+' MP ('+base+' MP → '+paid+' MP · ECO −'+eco+')' : '−'+paid+' MP';
}
function comboResultHtml(title,r,gateMsg,mpCost,c){
  let h='<b>'+esc(title)+'</b><br>🎲 d20 (<b>'+r.nat+'</b>)';
  if(r.periciaBonus) h+=' + perícia '+r.periciaBonus;
  if(r.buffHitFlat) h+=' + buffs '+(r.buffHitFlat>0?'+':'')+r.buffHitFlat;
  if(r.buffHitDice) h+=' + '+esc(formulaText(r.buffHitDice));
  h+=' = <span class="tot">'+r.hitTotal+'</span>';
  if(gateMsg) h+='<div class="'+(gateMsg.startsWith('✅')?'ok-msg':'warn')+'">'+esc(gateMsg)+'</div>';
  if(r.isFail) h+='<br><span class="fail">💀 1 NATURAL — falha completa, sem dano.</span>';
  else{
    if(r.isCrit) h+='<br><span class="crit">💥 CRÍTICO ('+r.nat+' ≥ '+r.critAt+') — acerto garantido, dano duplicado (dados e bônus)!</span>';
    if(r.damage) h+='<br>💢 Dano: '+esc(formulaText(r.damage))+' = <span class="tot">'+r.damage.total+'</span>';
  }
  if(mpCost&&mpCost.base) h+='<div class="note">'+mpPaidText(c,mpCost.base,mpCost.paid)+'</div>';
  else if(typeof mpCost==='number'&&mpCost) h+='<div class="note">−'+mpCost+' MP</div>';
  return h;
}
/* Desconta já com ECO. Retorna o MP efetivamente pago (pode ser 0) ou false. */
function spendMp(c,cost){
  const paid=mpCostWithEco(cost,ecoOf(c));
  if(c.mp<paid){toast('MP insuficiente: custa '+mpCostText(c,cost)+', você tem '+c.mp);return false}
  c.mp-=paid; return paid;
}

/* ================= render geral ================= */
function render(){
  const c=char();
  document.documentElement.style.setProperty('--accent',c.accent||'#8b5cf6');
  const sel=document.getElementById('charSelect');
  sel.innerHTML=state.chars.map(x=>'<option value="'+x.id+'"'+(x.id===c.id?' selected':'')+'>'+
    esc(x.name)+(x.classe?' · '+esc(x.classe)+' '+x.level:'')+'</option>').join('');
  document.getElementById('charHead').innerHTML=
    (c.photo?'<img src="'+esc(c.photo)+'" alt="">':'<div class="avatar-fallback">'+esc((c.name||'?')[0].toUpperCase())+'</div>')+
    '<div><h1>'+esc(c.name)+'</h1><div class="sub">'+
    [c.classe?esc(c.classe)+' '+c.level:'',esc(c.race),c.player?'jogador: '+esc(c.player):'']
      .filter(Boolean).join(' · ')+'</div></div>';
  document.querySelectorAll('#tabbar button').forEach(b=>b.classList.toggle('on',b.dataset.tab===tab));
  const app=document.getElementById('app');
  app.dataset.tab=tab;
  if(tab==='sessao') app.innerHTML=viewSessao(c);
  else if(tab==='ficha') app.innerHTML=viewFicha(c);
  else if(tab==='skills') app.innerHTML=viewSkills(c);
  else app.innerHTML=viewDados(c);
  bindView(c);
  save();
}
function tagsHtml(c,a){
  let h='';
  if(a.kind==='summon') h+='<span class="tag sum">🪴 Summon</span>';
  h+= a.nature==='magica'
    ? '<span class="tag mag">✨ Mágica'+(a.element?' · '+esc(a.element):'')+'</span>'
    : '<span class="tag fis">💪 Física'+(a.element?' · '+esc(a.element):'')+'</span>';
  for(const f of (a.functions||[])){
    const cls={Dano:'dano',Buff:'buff',Heal:'heal',Suporte:'sup',Controle:'ctrl',Utilidade:'util'}[f]||'';
    h+='<span class="tag '+cls+'">'+esc(f)+'</span>';
  }
  if(a.mp) h+='<span class="tag custo">'+mpCostText(c,a.mp)+'</span>';
  if(a.cooldownLeft>0) h+='<span class="tag cd">⏳ cooldown '+a.cooldownLeft+'</span>';
  return h;
}
function buffDesc(b){
  const parts=[];
  if(b.hitFlat) parts.push((b.hitFlat>0?'+':'')+b.hitFlat+' no acerto');
  if(b.hitDice) parts.push('+'+b.hitDice+' no acerto');
  if(b.dmgFlat) parts.push((b.dmgFlat>0?'+':'')+b.dmgFlat+' no dano');
  if(b.dmgDice) parts.push('+'+b.dmgDice+' no dano');
  if(b.duration>0) parts.push(b.durationLeft+'/'+b.duration+' rodadas');
  else parts.push('sem duração');
  return parts.join(' · ')||'efeito descritivo';
}
function summonBlock(c,a){
  const s=a.summon, inField=s.inField||[];
  let h='<div style="margin-top:10px"><b>Em campo: '+inField.length+'/'+s.max+'</b>'+
    ' <span class="note">acerto d20+'+(s.hitBonus||0)+' · dano '+esc(s.damageFormula)+' · HP '+s.hpMax+' cada</span></div>';
  inField.forEach((m,i)=>{
    h+='<div class="minion"><span style="flex:1">'+esc(a.name)+' #'+(i+1)+'</span>'+
      '<button class="pm" data-act="minion-hp" data-id="'+a.id+'" data-i="'+i+'" data-d="-1">−</button>'+
      '<span class="hp-num">❤️ '+m.hp+'/'+m.hpMax+'</span>'+
      '<button class="pm" data-act="minion-hp" data-id="'+a.id+'" data-i="'+i+'" data-d="1">+</button>'+
      '<button class="pm" data-act="minion-remove" data-id="'+a.id+'" data-i="'+i+'" title="Remover">✕</button></div>';
  });
  h+='<div class="actions">'+
    '<button class="small-btn primary" data-act="summon-add" data-id="'+a.id+'"'+(inField.length>=s.max?' disabled':'')+'>＋ Invocar ('+mpCostText(c,a.mp||0)+')</button>'+
    '<button class="small-btn" data-act="summon-roll" data-id="'+a.id+'"'+(inField.length?'':' disabled')+'>🎲 Rolar '+inField.length+' summon(s)</button></div>';
  if(lastResult['summon:'+a.id]) h+='<div class="result">'+lastResult['summon:'+a.id]+'</div>';
  return h;
}
function abilityCard(c,a,opts){
  opts=opts||{};
  let h='<div class="entry"><div class="head"><b class="name">'+esc(a.name)+'</b></div>'+tagsHtml(c,a);
  const meta=[];
  if(a.formula) meta.push('rolagem '+a.formula);
  if(a.attr) meta.push('atributo '+a.attr);
  const per=periciaById(c,a.periciaId); if(per) meta.push('perícia '+per.name);
  if(a.range) meta.push('alcance '+a.range);
  if(a.duration) meta.push('duração '+a.duration);
  if(a.cooldown) meta.push('cooldown '+a.cooldown);
  if(a.critAt&&a.critAt<20) meta.push('crítico '+a.critAt+'–20');
  if(meta.length) h+='<p>'+esc(meta.join(' · '))+'</p>';
  if(a.desc) h+='<p>'+esc(a.desc)+'</p>';
  if(a.kind==='summon'&&a.summon) h+=summonBlock(c,a);
  h+='<div class="actions">';
  if(a.kind!=='summon')
    h+='<button class="small-btn primary" data-act="ability-use" data-id="'+a.id+'"'+(a.cooldownLeft>0?' disabled':'')+'>▶ Usar'+(a.mp?' ('+mpCostText(c,a.mp)+')':'')+'</button>';
  if(opts.edit){
    h+='<button class="small-btn" data-act="ability-edit" data-id="'+a.id+'">✏️ Editar</button>'+
       '<button class="small-btn danger" data-act="ability-del" data-id="'+a.id+'">Excluir</button>';
  }
  h+='</div>';
  if(lastResult['ability:'+a.id]) h+='<div class="result">'+lastResult['ability:'+a.id]+'</div>';
  return h+'</div>';
}

/* ================= aba Sessão ================= */
function viewSessao(c){
  const hpPct=c.hpMax?Math.max(0,Math.min(100,100*c.hp/c.hpMax)):0;
  const mpPct=c.mpMax?Math.max(0,Math.min(100,100*c.mp/c.mpMax)):0;
  let h='<section class="card"><h2>Modo sessão <span class="mini">Rodada '+c.round+
    ' · 🛡️ '+c.armor+' · ⚡ iniciativa '+c.initiative+' · 🌀 ECO '+ecoOf(c)+'</span></h2>';
  h+='<div class="res-row"><b>❤️ HP</b></div><div class="bar hp"><i style="width:'+hpPct+'%"></i></div>'+
    '<div class="res-row"><div class="pm-group">'+
    '<button class="pm" data-act="res" data-k="hp" data-d="-5">−5</button>'+
    '<button class="pm" data-act="res" data-k="hp" data-d="-1">−1</button></div>'+
    '<div class="res-num">'+c.hp+' / '+c.hpMax+'</div><div class="pm-group">'+
    '<button class="pm" data-act="res" data-k="hp" data-d="1">+1</button>'+
    '<button class="pm" data-act="res" data-k="hp" data-d="5">+5</button></div></div>';
  h+='<div class="res-row" style="margin-top:14px"><b>🔵 MP</b></div><div class="bar mp"><i style="width:'+mpPct+'%"></i></div>'+
    '<div class="res-row"><div class="pm-group">'+
    '<button class="pm" data-act="res" data-k="mp" data-d="-5">−5</button>'+
    '<button class="pm" data-act="res" data-k="mp" data-d="-1">−1</button></div>'+
    '<div class="res-num">'+c.mp+' / '+c.mpMax+'</div><div class="pm-group">'+
    '<button class="pm" data-act="res" data-k="mp" data-d="1">+1</button>'+
    '<button class="pm" data-act="res" data-k="mp" data-d="5">+5</button></div></div>';
  for(const p of c.passives){
    if(p.regen) h+='<label class="switch-row" style="margin-top:12px"><span>🌿 '+esc(p.name)+
      '<span class="sub">+'+p.regen.amount+' '+(p.regen.resource==='mp'?'MP':'HP')+'/rodada'+
      (p.regen.condition?' — '+esc(p.regen.condition):'')+'</span></span>'+
      '<input type="checkbox" data-act-change="regen-toggle" data-id="'+p.id+'"'+(p.regen.active?' checked':'')+'></label>';
  }
  h+='<button class="big" data-act="pass-turn">⏭️ PASSAR TURNO</button>'+
    '<div class="btn-row"><button class="big ghost" data-act="rest" data-k="mp">Descanso: MP cheio</button>'+
    '<button class="big ghost" data-act="rest" data-k="hp">Descanso: HP cheio</button></div>';
  if(lastResult.turn) h+='<div class="note">'+esc(lastResult.turn)+'</div>';
  h+='</section>';

  /* combo */
  if(!comboDraft) comboDraft={name:'',actionName:'Ataque',attr:'FOR',periciaId:'',formula:'1d6',mp:0,critAt:20};
  const cd=comboDraft;
  const per=periciaById(c,cd.periciaId);
  const gate=periciaGate(per,cd.attr,passiveBonusFor(c,per));
  h+='<section class="card"><h2>⚔️ Combo <span class="mini">acerto + buffs + dano</span></h2>';
  if(c.combos.length){
    h+='<div class="chips">'+c.combos.map(x=>'<button class="chip" data-act="combo-load" data-id="'+x.id+'">'+esc(x.name)+'</button>').join('')+'</div>';
  }
  h+='<div class="grid2"><div><label class="f">Ação / golpe</label>'+
    '<input type="text" id="cbAction" value="'+esc(cd.actionName)+'"></div>'+
    '<div><label class="f">Atributo da ação</label><select id="cbAttr">'+
    ATTRS.map(([k,n])=>'<option value="'+k+'"'+(cd.attr===k?' selected':'')+'>'+k+' · '+n+'</option>').join('')+
    '</select></div></div>';
  h+='<label class="f">Perícia (só vale se o atributo bater)</label><select id="cbPericia">'+
    '<option value="">Nenhuma</option>'+
    c.pericias.map(p=>'<option value="'+p.id+'"'+(cd.periciaId===p.id?' selected':'')+'>'+
      esc(p.name)+' +'+p.bonus+' ('+p.attr+')</option>').join('')+'</select>';
  if(per) h+='<div class="'+(gate.active?'ok-msg':'warn')+'">'+esc(gate.msg)+'</div>';
  h+='<div class="grid3"><div><label class="f">Dano</label><input type="text" id="cbFormula" value="'+esc(cd.formula)+'" placeholder="2d4+5"></div>'+
    '<div><label class="f">Custo MP</label><input type="number" id="cbMp" min="0" value="'+cd.mp+'"></div>'+
    '<div><label class="f">Crítico ≥</label><input type="number" id="cbCrit" min="2" max="20" value="'+cd.critAt+'"></div></div>';
  if(cd.mp) h+='<div class="note">Custo com ECO: '+mpCostText(c,cd.mp)+'</div>';

  h+='<label class="f">Buffs ligados neste combo</label>';
  if(!c.buffs.length) h+='<div class="note">Nenhum buff cadastrado. Cadastra na aba Skills.</div>';
  for(const b of c.buffs){
    h+='<label class="switch-row"><span>✨ '+esc(b.name)+'<span class="sub">'+esc(buffDesc(b))+'</span></span>'+
      '<input type="checkbox" data-act-change="buff-toggle" data-id="'+b.id+'"'+(b.active?' checked':'')+'></label>';
  }
  h+='<button class="big" data-act="combo-roll">🎲 ROLAR COMBO'+(cd.mp?' ('+mpCostText(c,cd.mp)+')':'')+'</button>'+
    '<div class="btn-row"><button class="big ghost" data-act="combo-save">💾 Salvar como preset</button></div>';
  if(lastResult.combo) h+='<div class="result">'+lastResult.combo+'</div>';
  h+='</section>';

  /* skills usáveis rápidas */
  h+='<section class="card"><h2>Skills usáveis <button class="small-btn" data-act="ability-new">＋ Skill</button></h2>';
  if(!c.abilities.length) h+='<div class="empty">Nenhuma skill ainda. Toca em ＋ Skill.</div>';
  for(const a of c.abilities) h+=abilityCard(c,a,{});
  h+='</section>';
  h+=logCard(6);
  return h;
}
function logCard(n){
  let h='<section class="card"><h2>Histórico</h2>';
  if(!state.log.length) h+='<div class="empty">Nada rolado ainda.</div>';
  else h+='<div class="log">'+state.log.slice(0,n).map(e=>'<div>'+esc(e.when)+' · '+esc(e.t)+'</div>').join('')+'</div>';
  return h+'</section>';
}

/* ================= aba Ficha ================= */
function viewFicha(c){
  let h='<section class="card"><h2>Personagem <button class="small-btn" data-act="char-edit">✏️ Editar</button></h2>';
  const info=[['Jogador',c.player],['Classe',c.classe?c.classe+' · nível '+c.level:''],
    ['Raça',c.race],['Idade',c.age],['Gênero',c.gender],
    ['HP',c.hp+'/'+c.hpMax],['MP',c.mp+'/'+c.mpMax],
    ['ECO',ecoOf(c)],['Armadura',c.armor],['Iniciativa',c.initiative]];
  h+=info.filter(([,v])=>v!==''&&v!=null).map(([k,v])=>
    '<div class="per-row"><span>'+k+'</span><b>'+esc(v)+'</b></div>').join('');
  h+='<label class="f">Cor de destaque</label><div class="chips">'+
    ACCENTS.map(a=>'<button class="chip" style="background:'+a+';border-color:'+a+';color:#fff" data-act="accent" data-v="'+a+'">'+(c.accent===a?'✓':'&nbsp;')+'</button>').join('')+
    '</div></section>';

  h+='<section class="card"><h2>Atributos <span class="mini">toca nas bolinhas</span></h2>';
  for(const [k,n] of ATTRS){
    h+='<div class="attr-row"><span><b>'+k+'</b> · '+n+'</span><span class="dots">'+
      [1,2,3,4,5,6].map(i=>'<button class="'+(i<=c.attrs[k]?'f':'')+'" data-act="attr" data-k="'+k+'" data-v="'+i+'" aria-label="'+n+' '+i+'"></button>').join('')+
      '</span></div>';
  }
  h+='<div class="note">Tocar na bolinha já preenchida mais alta diminui. Valor atual aparece no título ao segurar.</div></section>';

  const pp=periciaPoints(c);
  h+='<section class="card"><h2>Perícias <span class="mini">fixas · ajusta só o bônus</span></h2>';
  h+='<div class="per-points'+(pp.remaining<0?' over':'')+'">Pontos: <b>'+pp.used+'/'+pp.total+'</b> · '+
    (pp.remaining<0
      ?'⚠️ <b>'+Math.abs(pp.remaining)+' acima do limite</b> — diminui alguma perícia ou sobe a INT pra regularizar'
      :'restam <b>'+pp.remaining+'</b>')+
    '<span class="per-points-sub">Total = 19 + INT ('+pp.int+') · máx. '+PERICIA_BONUS_MAX+' em cada · bônus de passiva não conta</span></div>';
  for(const p of c.pericias){
    const pb=passiveBonusFor(c,p);
    const canInc=canIncreasePericia(c,p), canDec=canDecreasePericia(p);
    const incWhy=p.bonus>=PERICIA_BONUS_MAX?'Limite de '+PERICIA_BONUS_MAX+' nesta perícia':'Sem pontos sobrando';
    h+='<div class="per-row"><span class="per-name">'+esc(p.name)+' <span class="attr-tag">'+p.attr+
      (pb&&pb.altAttr?' / '+pb.altAttr+' (passiva)':'')+
      (pb?' · '+(pb.bonus>=0?'+':'')+pb.bonus+' passiva':'')+'</span></span>'+
      '<span class="per-bonus-ctl">'+
      '<button class="small-btn" data-act="pericia-bonus" data-id="'+p.id+'" data-d="-1"'+(canDec?'':' disabled')+' aria-label="Diminuir bônus de '+esc(p.name)+'">−</button>'+
      '<span class="bonus">'+(p.bonus>=0?'+':'')+p.bonus+'</span>'+
      '<button class="small-btn" data-act="pericia-bonus" data-id="'+p.id+'" data-d="1"'+(canInc?'':' disabled title="'+incWhy+'"')+' aria-label="Aumentar bônus de '+esc(p.name)+'">＋</button>'+
      '<button class="small-btn" data-act="pericia-roll" data-id="'+p.id+'" aria-label="Rolar '+esc(p.name)+'">🎲</button>'+
      '</span></div>';
  }
  if(lastResult.pericia) h+='<div class="result">'+lastResult.pericia+'</div>';
  h+='</section>';

  h+='<section class="card"><h2>Inventário <button class="small-btn" data-act="item-new">＋ Item</button></h2>';
  if(!c.items.length) h+='<div class="empty">Inventário vazio.</div>';
  for(const it of c.items){
    h+='<div class="entry"><div class="head"><b class="name">'+esc(it.name)+'</b></div>';
    if(it.formula) h+='<span class="tag dano">'+esc(it.formula)+'</span>';
    if(it.mp) h+='<span class="tag custo">'+mpCostText(c,it.mp)+'</span>';
    if(it.desc) h+='<p>'+esc(it.desc)+'</p>';
    h+='<div class="actions"><button class="small-btn primary" data-act="item-use" data-id="'+it.id+'">▶ Usar / rolar'+(it.mp?' ('+mpCostText(c,it.mp)+')':'')+'</button>'+
      '<button class="small-btn" data-act="item-edit" data-id="'+it.id+'">✏️ Editar</button>'+
      '<button class="small-btn danger" data-act="item-del" data-id="'+it.id+'">Excluir</button></div>';
    if(lastResult['item:'+it.id]) h+='<div class="result">'+lastResult['item:'+it.id]+'</div>';
    h+='</div>';
  }
  h+='</section>';

  h+='<section class="card"><h2>Backup</h2>'+
    '<div class="note">Tudo salva sozinho neste navegador. Exporta o JSON pra guardar ou levar pra outro aparelho.</div>'+
    '<div class="btn-row"><button class="big ghost" data-act="export">⬇️ Exportar JSON</button>'+
    '<button class="big ghost" data-act="import">⬆️ Importar JSON</button></div>'+
    '<input type="file" id="importFile" accept="application/json,.json" hidden>'+
    '<button class="big ghost" data-act="char-del" style="color:var(--bad)">Excluir este personagem</button></section>';
  return h;
}

/* ================= aba Skills ================= */
function viewSkills(c){
  let h='<section class="card"><h2>Skills <button class="small-btn primary" data-act="ability-new">＋ Skill</button></h2>';
  h+='<div class="chips">'+
    [['todas','Todas'],['magica','✨ Mágica'],['fisica','💪 Física'],['summon','🪴 Summon']]
      .map(([v,n])=>'<button class="chip'+(skillFilter.nature===v?' on':'')+'" data-act="filter-nature" data-v="'+v+'">'+n+'</button>').join('')+
    '</div><div class="chips">'+
    ['todas'].concat(FUNCOES).map(f=>'<button class="chip'+(skillFilter.funcao===f?' on':'')+'" data-act="filter-funcao" data-v="'+f+'">'+(f==='todas'?'Todas funções':f)+'</button>').join('')+
    '</div>';
  const list=c.abilities.filter(a=>{
    if(skillFilter.nature==='summon'&&a.kind!=='summon') return false;
    if((skillFilter.nature==='magica'||skillFilter.nature==='fisica')&&a.nature!==skillFilter.nature) return false;
    if(skillFilter.funcao!=='todas'&&!(a.functions||[]).includes(skillFilter.funcao)) return false;
    return true;
  });
  if(!list.length) h+='<div class="empty">Nenhuma skill nesse filtro.</div>';
  for(const a of list) h+=abilityCard(c,a,{edit:true});
  h+='</section>';

  h+='<section class="card"><h2>Passivas <button class="small-btn primary" data-act="passive-new">＋ Passiva</button></h2>';
  if(!c.passives.length) h+='<div class="empty">Nenhuma passiva.</div>';
  for(const p of c.passives){
    h+='<div class="entry"><div class="head"><b class="name">'+esc(p.name)+'</b></div><span class="tag sup">Passiva</span>';
    if(p.regen) h+='<span class="tag heal">+'+p.regen.amount+' '+(p.regen.resource==='mp'?'MP':'HP')+'/rodada'+(p.regen.condition?' · '+esc(p.regen.condition):'')+'</span>';
    if(p.periciaBonus) h+='<span class="tag buff">+'+p.periciaBonus.bonus+' '+esc(p.periciaBonus.periciaName)+(p.periciaBonus.altAttr?' · usa '+p.periciaBonus.altAttr:'')+'</span>';
    if(p.desc) h+='<p>'+esc(p.desc)+'</p>';
    if(p.regen) h+='<label class="switch-row" style="margin-top:10px"><span>Condição ativa agora'+
      (p.regen.condition?' ('+esc(p.regen.condition)+')':'')+'</span>'+
      '<input type="checkbox" data-act-change="regen-toggle" data-id="'+p.id+'"'+(p.regen.active?' checked':'')+'></label>';
    h+='<div class="actions"><button class="small-btn" data-act="passive-edit" data-id="'+p.id+'">✏️ Editar</button>'+
      '<button class="small-btn danger" data-act="passive-del" data-id="'+p.id+'">Excluir</button></div></div>';
  }
  h+='</section>';

  h+='<section class="card"><h2>Buffs reutilizáveis <button class="small-btn primary" data-act="buff-new">＋ Buff</button></h2>'+
    '<div class="note">Cadastra uma vez, liga/desliga no combo. Duração desconta ao passar turno. Skill de função Buff também pode gerar um efeito ao usar.</div>';
  if(!c.buffs.length) h+='<div class="empty">Nenhum buff cadastrado.</div>';
  for(const b of c.buffs){
    h+='<div class="entry"><label class="switch-row" style="border:0;padding:0;margin:0"><span><b>✨ '+esc(b.name)+'</b>'+
      '<span class="sub">'+esc(buffDesc(b))+'</span></span>'+
      '<input type="checkbox" data-act-change="buff-toggle" data-id="'+b.id+'"'+(b.active?' checked':'')+'></label>'+
      '<div class="actions"><button class="small-btn" data-act="buff-edit" data-id="'+b.id+'">✏️ Editar</button>'+
      '<button class="small-btn danger" data-act="buff-del" data-id="'+b.id+'">Excluir</button></div></div>';
  }
  h+='</section>';
  return h;
}

/* ================= aba Dados ================= */
function viewDados(c){
  let h='<section class="card"><h2>🎲 Rolador universal</h2>'+
    '<label class="f">Fórmula (ex.: 4d20, 2d4+5, 1d8+1d4, +5)</label>'+
    '<div style="display:flex;gap:8px"><input type="text" id="freeFormula" value="'+esc(lastResult.freeFormula||'1d20+5')+'" style="flex:1" inputmode="text">'+
    '<button class="small-btn primary" data-act="free-roll" style="padding:0 20px">Rolar</button></div>'+
    '<div class="chips" style="margin-top:12px">'+
    ['1d20','1d20+5','2d4','2d4+5','4d20','2d6+2','1d8','1d100']
      .map(f=>'<button class="chip" data-act="free-chip" data-v="'+f+'">'+f+'</button>').join('')+'</div>';
  if(lastResult.free) h+='<div class="result">'+lastResult.free+'</div>';
  h+='<div class="note">Crítico/falha destacados quando é 1d20: 20 = crítico, 1 = falha completa.</div></section>';
  h+=logCard(30);
  return h;
}

/* ================= ações de jogo ================= */
function readComboDraft(){
  const g=id=>document.getElementById(id);
  if(!g('cbAction')) return comboDraft;
  comboDraft={name:comboDraft?comboDraft.name:'',
    actionName:g('cbAction').value.trim()||'Ataque',
    attr:g('cbAttr').value, periciaId:g('cbPericia').value,
    formula:g('cbFormula').value.trim(), mp:Math.max(0,+g('cbMp').value||0),
    critAt:Math.min(20,Math.max(2,+g('cbCrit').value||20))};
  return comboDraft;
}
function doComboRoll(c){
  const cd=readComboDraft();
  if(cd.formula&&!parseFormula(cd.formula)){toast('Fórmula de dano inválida: '+cd.formula);return}
  const paidMp=spendMp(c,cd.mp); if(paidMp===false) return;
  const per=periciaById(c,cd.periciaId);
  const gate=periciaGate(per,cd.attr,passiveBonusFor(c,per));
  const bt=activeBuffTotals(c);
  const r=rollComboCore({critAt:cd.critAt,periciaBonus:gate.bonus,
    buffHitFlat:bt.hitFlat,buffHitDice:bt.hitDice||null,
    damageFormula:cd.formula||null,buffDmgFormula:bt.dmgDice||null,buffDmgFlat:bt.dmgFlat});
  lastResult.combo=comboResultHtml(cd.actionName,r,per?gate.msg:'',{base:cd.mp,paid:paidMp},c);
  log(c.name+' · '+cd.actionName+': acerto '+r.hitTotal+
    (r.isCrit?' CRÍTICO':'')+(r.isFail?' FALHA COMPLETA':'')+
    (r.damage?' · dano '+r.damage.total:''));
  render();
}
function useAbility(c,a){
  if(a.cooldownLeft>0){toast(a.name+' em cooldown por '+a.cooldownLeft+' rodada(s)');return}
  const paidMp=spendMp(c,a.mp||0); if(paidMp===false) return;
  if(a.cooldown) a.cooldownLeft=a.cooldown;
  const parts=[];
  /* skill de Buff gera/ativa efeito reutilizável */
  if((a.functions||[]).includes('Buff')&&a.buffEffect&&a.buffEffect.name){
    let b=c.buffs.find(x=>x.name===a.buffEffect.name);
    if(!b){b=Object.assign({id:uid(),durationLeft:a.buffEffect.duration||0,active:true},a.buffEffect);c.buffs.push(b)}
    else{b.active=true; if(b.duration>0)b.durationLeft=b.duration}
    parts.push('✨ Buff <b>'+esc(b.name)+'</b> ligado'+(b.duration>0?' por '+b.duration+' rodadas':'')+'.');
  }
  if(a.formula){
    const per=periciaById(c,a.periciaId);
    const gate=periciaGate(per,a.attr||'',passiveBonusFor(c,per));
    const bt=activeBuffTotals(c);
    const isHeal=(a.functions||[]).includes('Heal');
    if(isHeal){
      const r=rollFormula(a.formula);
      if(r){const before=c.hp;c.hp=Math.min(c.hpMax,c.hp+r.total);
        parts.push('💚 Cura: '+esc(formulaText(r))+' = <span class="tot">'+r.total+'</span> (HP '+before+' → '+c.hp+')');
        log(c.name+' · '+a.name+': curou '+r.total);}
    }else{
      const r=rollComboCore({critAt:a.critAt||20,periciaBonus:gate.bonus,
        buffHitFlat:bt.hitFlat,buffHitDice:bt.hitDice||null,
        damageFormula:a.formula,buffDmgFormula:bt.dmgDice||null,buffDmgFlat:bt.dmgFlat});
      parts.push(comboResultHtml(a.name,r,per?gate.msg:'',0));
      log(c.name+' · '+a.name+': acerto '+r.hitTotal+(r.isCrit?' CRÍTICO':'')+(r.isFail?' FALHA':'')+(r.damage?' · dano '+r.damage.total:''));
    }
  }
  if(!parts.length) parts.push('▶ <b>'+esc(a.name)+'</b> usada.'+(a.duration?' Duração: '+esc(a.duration)+'.':''));
  if(a.mp) parts.push('<span class="note">'+mpPaidText(c,a.mp,paidMp)+(a.cooldown?' · cooldown '+a.cooldown+' rodadas':'')+'</span>');
  lastResult['ability:'+a.id]=parts.join('<br>');
  if(!a.formula) log(c.name+' usou '+a.name+(a.mp?' ('+mpPaidText(c,a.mp,paidMp)+')':''));
  render();
}
function passTurn(c){
  c.round++;
  const notes=[];
  for(const a of c.abilities){
    if(a.cooldownLeft>0){a.cooldownLeft--;
      notes.push(a.name+' cooldown −1'+(a.cooldownLeft===0?' (pronta!)':' ('+a.cooldownLeft+')'))}
  }
  for(const b of c.buffs){
    if(b.active&&b.duration>0){
      b.durationLeft--;
      if(b.durationLeft<=0){b.active=false;b.durationLeft=b.duration;notes.push('✨ '+b.name+' ACABOU')}
      else notes.push('✨ '+b.name+' −1 rodada ('+b.durationLeft+' restantes)');
    }
  }
  for(const p of c.passives){
    if(p.regen&&p.regen.active){
      const k=p.regen.resource==='mp'?'mp':'hp', max=k==='mp'?c.mpMax:c.hpMax;
      const before=c[k]; c[k]=Math.min(max,c[k]+(+p.regen.amount||0));
      if(c[k]>before) notes.push('🌿 '+p.name+': +'+(c[k]-before)+' '+k.toUpperCase());
    }
  }
  lastResult.turn='Rodada '+c.round+': '+(notes.length?notes.join(' · '):'nada pra descontar.');
  log(c.name+' passou pra rodada '+c.round);
  render();
}
function rollFree(c,formula){
  const f=(formula||'').trim();
  lastResult.freeFormula=f;
  const r=rollFormula(f);
  if(!r){lastResult.free='⚠️ Fórmula inválida. Ex.: 2d4+5, 4d20, +5';render();return}
  let extra='';
  const terms=parseFormula(f);
  if(terms.length===1&&terms[0].type==='dice'&&terms[0].q===1&&terms[0].sides===20){
    const nat=r.parts[0].rolls[0];
    if(nat===20) extra='<br><span class="crit">💥 20 NATURAL — crítico!</span>';
    if(nat===1) extra='<br><span class="fail">💀 1 NATURAL — falha completa!</span>';
  }
  lastResult.free='🎲 <b>'+esc(f)+'</b> '+esc(formulaText(r))+' = <span class="tot">'+r.total+'</span>'+extra;
  log(c.name+' · rolador livre '+f+' = '+r.total);
  render();
}

/* ================= modal / formulários ================= */
/* campo: {k,label,type:text|number|select|textarea|checks|color,options:[[v,n]],value,placeholder} */
function openForm(title,fields,onSave,onDelete){
  document.getElementById('modalTitle').textContent=title;
  const form=document.getElementById('modalForm');
  form.innerHTML=fields.map(f=>{
    if(f.type==='checks'){
      return '<label class="f">'+esc(f.label)+'</label><div class="checks">'+
        f.options.map(([v,n])=>'<label><input type="checkbox" name="'+f.k+'" value="'+esc(v)+'"'+
          ((f.value||[]).includes(v)?' checked':'')+'>'+esc(n)+'</label>').join('')+'</div>';
    }
    if(f.type==='select'){
      return '<label class="f">'+esc(f.label)+'</label><select name="'+f.k+'">'+
        f.options.map(([v,n])=>'<option value="'+esc(v)+'"'+(String(f.value)===String(v)?' selected':'')+'>'+esc(n)+'</option>').join('')+'</select>';
    }
    if(f.type==='textarea')
      return '<label class="f">'+esc(f.label)+'</label><textarea name="'+f.k+'" placeholder="'+esc(f.placeholder||'')+'">'+esc(f.value||'')+'</textarea>';
    if(f.type==='color')
      return '<label class="f">'+esc(f.label)+'</label><input type="color" name="'+f.k+'" value="'+esc(f.value||'#8b5cf6')+'">';
    return '<label class="f">'+esc(f.label)+'</label><input type="'+(f.type||'text')+'" name="'+f.k+
      '" value="'+esc(f.value==null?'':f.value)+'" placeholder="'+esc(f.placeholder||'')+'"'+
      (f.type==='number'?' inputmode="numeric"':'')+'>';
  }).join('')+
  '<div class="modal-actions"><button type="button" class="big ghost" id="modalCancel">Cancelar</button>'+
  (onDelete?'<button type="button" class="big ghost" id="modalDelete" style="color:var(--bad)">Excluir</button>':'')+
  '<button type="submit" class="big">Salvar</button></div>';
  document.getElementById('modalWrap').hidden=false;
  document.getElementById('modalCancel').onclick=closeForm;
  if(onDelete) document.getElementById('modalDelete').onclick=()=>{closeForm();onDelete()};
  form.onsubmit=e=>{
    e.preventDefault();
    const data={};
    for(const f of fields){
      if(f.type==='checks') data[f.k]=Array.from(form.querySelectorAll('input[name="'+f.k+'"]:checked')).map(i=>i.value);
      else{
        const el=form.elements[f.k];
        data[f.k]=f.type==='number'?(el.value===''?0:+el.value):el.value.trim();
      }
    }
    closeForm(); onSave(data);
  };
  const first=form.querySelector('input,select,textarea');
  if(first) setTimeout(()=>first.focus(),60);
}
function closeForm(){document.getElementById('modalWrap').hidden=true}
const attrOptions=()=>ATTRS.map(([k,n])=>[k,k+' · '+n]);
const periciaOptions=c=>[['','Nenhuma']].concat(c.pericias.map(p=>[p.id,p.name+' +'+p.bonus+' ('+p.attr+')']));

function editChar(c,isNew){
  openForm(isNew?'Novo personagem':'Editar personagem',[
    {k:'name',label:'Nome',value:c.name},
    {k:'player',label:'Jogador',value:c.player},
    {k:'classe',label:'Classe',value:c.classe},
    {k:'level',label:'Nível',type:'number',value:c.level},
    {k:'race',label:'Raça',value:c.race},
    {k:'age',label:'Idade',value:c.age},
    {k:'gender',label:'Gênero',value:c.gender},
    {k:'photo',label:'Foto (URL da imagem, opcional)',value:c.photo,placeholder:'https://...'},
    {k:'hp',label:'HP atual',type:'number',value:c.hp},
    {k:'hpMax',label:'HP máximo',type:'number',value:c.hpMax},
    {k:'mp',label:'MP atual',type:'number',value:c.mp},
    {k:'mpMax',label:'MP máximo',type:'number',value:c.mpMax},
    {k:'eco',label:'ECO (reduz o custo de MP de tudo)',type:'number',value:ecoOf(c)},
    {k:'armor',label:'Armadura',type:'number',value:c.armor},
    {k:'initiative',label:'Iniciativa',type:'number',value:c.initiative},
    {k:'accent',label:'Cor de destaque',type:'color',value:c.accent}
  ],data=>{
    Object.assign(c,data);
    c.eco=ecoOf(c);
    if(!c.name) c.name='Sem nome';
    if(isNew){state.chars.push(c);state.activeId=c.id;comboDraft=null;lastResult={}}
    render(); toast(isNew?'Personagem criado!':'Personagem salvo.');
  });
}
function editAbility(c,a){
  const isNew=!a;
  if(isNew)a={id:uid(),name:'',kind:'skill',nature:'magica',element:'',functions:['Dano'],
    mp:0,range:'',duration:'',cooldown:0,cooldownLeft:0,formula:'',attr:'INT',periciaId:'',
    critAt:20,desc:'',summon:{max:3,hpMax:6,hitBonus:0,damageFormula:'1d6',inField:[]},
    buffEffect:{name:'',hitFlat:0,hitDice:'',dmgFlat:0,dmgDice:'',duration:0}};
  const s=a.summon||{max:3,hpMax:6,hitBonus:0,damageFormula:'1d6',inField:[]};
  const be=a.buffEffect||{name:'',hitFlat:0,hitDice:'',dmgFlat:0,dmgDice:'',duration:0};
  openForm(isNew?'Nova skill':'Editar skill',[
    {k:'name',label:'Nome',value:a.name},
    {k:'kind',label:'Tipo',type:'select',value:a.kind,
     options:[['skill','Skill normal'],['summon','🪴 Summon (invocação)']]},
    {k:'nature',label:'Natureza',type:'select',value:a.nature,
     options:[['magica','✨ Mágica'],['fisica','💪 Física']]},
    {k:'element',label:'Elemento / escola (se mágica)',value:a.element,placeholder:'Ilusão, Fogo, Planta...'},
    {k:'functions',label:'Função',type:'checks',value:a.functions||[],
     options:FUNCOES.map(f=>[f,f])},
    {k:'mp',label:'Custo de MP',type:'number',value:a.mp},
    {k:'formula',label:'Fórmula de rolagem/dano (vazio se não rola)',value:a.formula,placeholder:'2d4+5'},
    {k:'attr',label:'Atributo da ação',type:'select',options:attrOptions(),value:a.attr},
    {k:'periciaId',label:'Perícia associada',type:'select',options:periciaOptions(c),value:a.periciaId},
    {k:'critAt',label:'Crítico a partir de (20 = padrão)',type:'number',value:a.critAt||20},
    {k:'range',label:'Alcance',value:a.range},
    {k:'duration',label:'Duração',value:a.duration,placeholder:'3 rodadas, cena, instantânea...'},
    {k:'cooldown',label:'Cooldown (rodadas)',type:'number',value:a.cooldown},
    {k:'desc',label:'Descrição',type:'textarea',value:a.desc},
    {k:'sumMax',label:'🪴 Summon: máximo em campo',type:'number',value:s.max},
    {k:'sumHp',label:'🪴 Summon: HP de cada um',type:'number',value:s.hpMax},
    {k:'sumHit',label:'🪴 Summon: bônus de acerto (d20 + isso)',type:'number',value:s.hitBonus},
    {k:'sumDmg',label:'🪴 Summon: dano de cada um',value:s.damageFormula,placeholder:'2d4'},
    {k:'buffName',label:'✨ Se função Buff: nome do efeito gerado ao usar',value:be.name,placeholder:'Ex.: Disfarçado (+3 Furtividade)'},
    {k:'buffHitFlat',label:'✨ Efeito: bônus fixo no acerto',type:'number',value:be.hitFlat},
    {k:'buffHitDice',label:'✨ Efeito: dado extra no acerto',value:be.hitDice,placeholder:'1d4'},
    {k:'buffDmgFlat',label:'✨ Efeito: bônus fixo no dano',type:'number',value:be.dmgFlat},
    {k:'buffDmgDice',label:'✨ Efeito: dado extra no dano',value:be.dmgDice,placeholder:'1d4'},
    {k:'buffDuration',label:'✨ Efeito: duração (rodadas, 0 = sem duração)',type:'number',value:be.duration}
  ],data=>{
    if(!data.name){toast('Dá um nome pra skill.');return}
    if(data.formula&&!parseFormula(data.formula)){toast('Fórmula inválida: '+data.formula);return}
    Object.assign(a,{name:data.name,kind:data.kind,nature:data.nature,element:data.element,
      functions:data.functions,mp:data.mp,formula:data.formula,attr:data.attr,
      periciaId:data.periciaId,critAt:Math.min(20,Math.max(2,data.critAt||20)),
      range:data.range,duration:data.duration,cooldown:data.cooldown,desc:data.desc});
    a.summon={max:Math.max(1,data.sumMax||1),hpMax:Math.max(1,data.sumHp||1),
      hitBonus:data.sumHit||0,damageFormula:data.sumDmg||'1d6',
      inField:(s.inField||[]).slice(0,Math.max(1,data.sumMax||1))};
    a.buffEffect=data.buffName?{name:data.buffName,hitFlat:data.buffHitFlat,
      hitDice:data.buffHitDice,dmgFlat:data.buffDmgFlat,dmgDice:data.buffDmgDice,
      duration:data.buffDuration}:null;
    if(isNew)c.abilities.push(a);
    render(); toast('Skill salva!');
  },isNew?null:()=>{c.abilities=c.abilities.filter(x=>x.id!==a.id);render()});
}
function editPassive(c,p){
  const isNew=!p;
  if(isNew)p={id:uid(),name:'',desc:'',regen:null,periciaBonus:null};
  const rg=p.regen||{resource:'mp',amount:0,condition:'',active:true};
  const pb=p.periciaBonus||{periciaName:'',bonus:0,altAttr:''};
  openForm(isNew?'Nova passiva':'Editar passiva',[
    {k:'name',label:'Nome',value:p.name},
    {k:'desc',label:'Descrição',type:'textarea',value:p.desc},
    {k:'regenAmount',label:'Regeneração por rodada (0 = não regenera)',type:'number',value:rg.amount},
    {k:'regenResource',label:'Regenera',type:'select',value:rg.resource,options:[['mp','🔵 MP'],['hp','❤️ HP']]},
    {k:'regenCondition',label:'Condição da regeneração',value:rg.condition,placeholder:'Ex.: na floresta'},
    {k:'pbPericia',label:'Bônus em perícia',type:'select',value:pb.periciaName,
     options:[['','Nenhuma']].concat(FIXED_PERICIAS.map(([n,a])=>[n,n+' ('+a+')']))},
    {k:'pbBonus',label:'Bônus em perícia: valor',type:'number',value:pb.bonus},
    {k:'pbAltAttr',label:'Pode usar atributo alternativo',type:'select',value:pb.altAttr,
     options:[['','Não']].concat(attrOptions())}
  ],data=>{
    if(!data.name){toast('Dá um nome pra passiva.');return}
    p.name=data.name; p.desc=data.desc;
    p.regen=data.regenAmount>0?{resource:data.regenResource,amount:data.regenAmount,
      condition:data.regenCondition,active:rg.active!==false}:null;
    p.periciaBonus=data.pbPericia?{periciaName:data.pbPericia,bonus:data.pbBonus,
      altAttr:data.pbAltAttr||null}:null;
    if(isNew)c.passives.push(p);
    render(); toast('Passiva salva!');
  },isNew?null:()=>{c.passives=c.passives.filter(x=>x.id!==p.id);render()});
}
function editBuff(c,b){
  const isNew=!b;
  if(isNew)b={id:uid(),name:'',hitFlat:0,hitDice:'',dmgFlat:0,dmgDice:'',duration:0,durationLeft:0,active:true};
  openForm(isNew?'Novo buff':'Editar buff',[
    {k:'name',label:'Nome',value:b.name,placeholder:'Ex.: Bênção'},
    {k:'hitFlat',label:'Bônus fixo no acerto',type:'number',value:b.hitFlat},
    {k:'hitDice',label:'Dado extra no acerto',value:b.hitDice,placeholder:'1d4'},
    {k:'dmgFlat',label:'Bônus fixo no dano',type:'number',value:b.dmgFlat},
    {k:'dmgDice',label:'Dado extra no dano',value:b.dmgDice,placeholder:'1d4'},
    {k:'duration',label:'Duração (rodadas, 0 = sem duração)',type:'number',value:b.duration}
  ],data=>{
    if(!data.name){toast('Dá um nome pro buff.');return}
    Object.assign(b,data);
    if(b.duration>0&&(!b.durationLeft||b.durationLeft>b.duration))b.durationLeft=b.duration;
    if(isNew)c.buffs.push(b);
    render(); toast('Buff salvo!');
  },isNew?null:()=>{c.buffs=c.buffs.filter(x=>x.id!==b.id);render()});
}
function editItem(c,it){
  const isNew=!it;
  if(isNew)it={id:uid(),name:'',formula:'',mp:0,attr:'FOR',periciaId:'',critAt:20,desc:''};
  openForm(isNew?'Novo item':'Editar item',[
    {k:'name',label:'Nome',value:it.name},
    {k:'formula',label:'Fórmula de rolagem/dano',value:it.formula,placeholder:'2d6+2'},
    {k:'mp',label:'Custo de MP ao usar',type:'number',value:it.mp},
    {k:'attr',label:'Atributo da ação',type:'select',options:attrOptions(),value:it.attr},
    {k:'periciaId',label:'Perícia associada',type:'select',options:periciaOptions(c),value:it.periciaId},
    {k:'critAt',label:'Crítico a partir de (20 = padrão)',type:'number',value:it.critAt||20},
    {k:'desc',label:'Descrição / efeitos',type:'textarea',value:it.desc}
  ],data=>{
    if(!data.name){toast('Dá um nome pro item.');return}
    if(data.formula&&!parseFormula(data.formula)){toast('Fórmula inválida: '+data.formula);return}
    Object.assign(it,data);
    it.critAt=Math.min(20,Math.max(2,data.critAt||20));
    if(isNew)c.items.push(it);
    render(); toast('Item salvo!');
  },isNew?null:()=>{c.items=c.items.filter(x=>x.id!==it.id);render()});
}

/* ================= ligação dos botões ================= */
function bindView(c){
  const app=document.getElementById('app');
  app.querySelectorAll('[data-act]').forEach(el=>{
    el.onclick=()=>handleAction(c,el.dataset,el);
  });
  app.querySelectorAll('[data-act-change]').forEach(el=>{
    el.onchange=()=>handleChange(c,el.dataset,el);
  });
  ['cbAction','cbAttr','cbPericia','cbFormula','cbMp','cbCrit'].forEach(id=>{
    const el=document.getElementById(id);
    if(el) el.onchange=()=>{readComboDraft();render()};
  });
  const ff=document.getElementById('freeFormula');
  if(ff) ff.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();rollFree(c,ff.value)}};
  const imp=document.getElementById('importFile');
  if(imp) imp.onchange=()=>{
    const file=imp.files[0]; if(!file)return;
    file.text().then(txt=>{
      try{
        const data=JSON.parse(txt);
        const chars=Array.isArray(data)?data:data.chars;
        if(!Array.isArray(chars)||!chars.length||!chars[0].name) throw new Error('formato');
        if(!confirm('Importar '+chars.length+' personagem(ns)? Isso substitui os atuais.'))return;
        chars.forEach(normalizeChar);
        state={chars,activeId:(data.activeId&&chars.some(x=>x.id===data.activeId))?data.activeId:chars[0].id,
          log:Array.isArray(data.log)?data.log:[]};
        comboDraft=null;lastResult={};render();toast('Backup importado!');
      }catch(e){toast('Arquivo inválido. Tem que ser o JSON exportado daqui.')}
    });
  };
}
function handleChange(c,ds,el){
  if(ds.actChange==='buff-toggle'){
    const b=c.buffs.find(x=>x.id===ds.id); if(!b)return;
    b.active=el.checked;
    if(b.active&&b.duration>0&&b.durationLeft<=0)b.durationLeft=b.duration;
    render();
  }
  if(ds.actChange==='regen-toggle'){
    const p=c.passives.find(x=>x.id===ds.id); if(!p||!p.regen)return;
    p.regen.active=el.checked; render();
  }
}
function handleAction(c,ds,el){
  const a=ds.act;
  if(a==='res'){const k=ds.k,max=k==='hp'?c.hpMax:c.mpMax;
    c[k]=Math.max(0,Math.min(max,c[k]+(+ds.d)));render();return}
  if(a==='rest'){const k=ds.k;c[k]=k==='hp'?c.hpMax:c.mpMax;
    log(c.name+' descansou: '+k.toUpperCase()+' cheio');render();return}
  if(a==='pass-turn'){passTurn(c);return}
  if(a==='combo-roll'){doComboRoll(c);return}
  if(a==='combo-load'){
    const x=c.combos.find(y=>y.id===ds.id); if(!x)return;
    comboDraft={name:x.name,actionName:x.actionName,attr:x.attr,periciaId:x.periciaId,
      formula:x.formula,mp:x.mp,critAt:x.critAt};
    c.buffs.forEach(b=>b.active=(x.buffIds||[]).includes(b.id));
    render();return;
  }
  if(a==='combo-save'){
    const cd=readComboDraft();
    openForm('Salvar preset de combo',[{k:'name',label:'Nome do preset',value:cd.name||cd.actionName}],
      data=>{
        if(!data.name)return;
        const preset={id:uid(),name:data.name,actionName:cd.actionName,attr:cd.attr,
          periciaId:cd.periciaId,formula:cd.formula,mp:cd.mp,critAt:cd.critAt,
          buffIds:c.buffs.filter(b=>b.active).map(b=>b.id)};
        const old=c.combos.findIndex(x=>x.name.toLowerCase()===data.name.toLowerCase());
        if(old>=0)c.combos[old]=preset; else c.combos.push(preset);
        comboDraft.name=data.name; render(); toast('Preset salvo!');
      });
    return;
  }
  if(a==='ability-use'){const x=c.abilities.find(y=>y.id===ds.id);if(x)useAbility(c,x);return}
  if(a==='ability-new'){editAbility(c,null);return}
  if(a==='ability-edit'){editAbility(c,c.abilities.find(y=>y.id===ds.id));return}
  if(a==='ability-del'){const x=c.abilities.find(y=>y.id===ds.id);
    if(x&&confirm('Excluir a skill '+x.name+'?')){c.abilities=c.abilities.filter(y=>y.id!==ds.id);render()}return}
  if(a==='summon-add'){
    const x=c.abilities.find(y=>y.id===ds.id); if(!x)return;
    if(x.cooldownLeft>0){toast(x.name+' em cooldown.');return}
    if(x.summon.inField.length>=x.summon.max){toast('Já tem '+x.summon.max+' em campo (máximo).');return}
    const paidMp=spendMp(c,x.mp||0); if(paidMp===false)return;
    if(x.cooldown)x.cooldownLeft=x.cooldown;
    x.summon.inField.push({hp:x.summon.hpMax,hpMax:x.summon.hpMax});
    log(c.name+' invocou '+x.name+' ('+x.summon.inField.length+' em campo'+(x.mp?', '+mpPaidText(c,x.mp,paidMp):'')+')');
    render();return;
  }
  if(a==='summon-roll'){
    const x=c.abilities.find(y=>y.id===ds.id); if(!x)return;
    const results=rollSummonsCore({count:x.summon.inField.length,
      hitBonus:x.summon.hitBonus,damageFormula:x.summon.damageFormula,critAt:x.critAt||20});
    let totalDmg=0;
    lastResult['summon:'+x.id]='<b>'+esc(x.name)+' — '+results.length+' summon(s)</b><br>'+
      results.map((r,i)=>{
        if(r.damage)totalDmg+=r.damage.total;
        return '#'+(i+1)+' 🎲 d20 (<b>'+r.nat+'</b>) + '+(x.summon.hitBonus||0)+' = <b>'+r.hitTotal+'</b>'+
          (r.isFail?' <span class="fail">💀 falha completa</span>':
           (r.isCrit?' <span class="crit">💥 CRÍTICO, dano duplicado!</span>':'')+
           (r.damage?' · 💢 '+esc(formulaText(r.damage))+' = <b>'+r.damage.total+'</b>':''));
      }).join('<br>')+'<br>Dano total: <span class="tot">'+totalDmg+'</span>';
    log(c.name+' · '+x.name+' x'+results.length+': dano total '+totalDmg);
    render();return;
  }
  if(a==='minion-hp'){
    const x=c.abilities.find(y=>y.id===ds.id); if(!x)return;
    const m=x.summon.inField[+ds.i]; if(!m)return;
    m.hp=Math.max(0,Math.min(m.hpMax,m.hp+(+ds.d)));
    if(m.hp===0){x.summon.inField.splice(+ds.i,1);toast(x.name+' #'+(+ds.i+1)+' caiu!')}
    render();return;
  }
  if(a==='minion-remove'){
    const x=c.abilities.find(y=>y.id===ds.id); if(!x)return;
    x.summon.inField.splice(+ds.i,1);render();return;
  }
  if(a==='passive-new'){editPassive(c,null);return}
  if(a==='passive-edit'){editPassive(c,c.passives.find(y=>y.id===ds.id));return}
  if(a==='passive-del'){const x=c.passives.find(y=>y.id===ds.id);
    if(x&&confirm('Excluir a passiva '+x.name+'?')){c.passives=c.passives.filter(y=>y.id!==ds.id);render()}return}
  if(a==='buff-new'){editBuff(c,null);return}
  if(a==='buff-edit'){editBuff(c,c.buffs.find(y=>y.id===ds.id));return}
  if(a==='buff-del'){const x=c.buffs.find(y=>y.id===ds.id);
    if(x&&confirm('Excluir o buff '+x.name+'?')){c.buffs=c.buffs.filter(y=>y.id!==ds.id);render()}return}
  if(a==='item-new'){editItem(c,null);return}
  if(a==='item-edit'){editItem(c,c.items.find(y=>y.id===ds.id));return}
  if(a==='item-del'){const x=c.items.find(y=>y.id===ds.id);
    if(x&&confirm('Excluir o item '+x.name+'?')){c.items=c.items.filter(y=>y.id!==ds.id);render()}return}
  if(a==='item-use'){
    const it=c.items.find(y=>y.id===ds.id); if(!it)return;
    const paidMp=spendMp(c,it.mp||0); if(paidMp===false)return;
    if(it.formula){
      const per=periciaById(c,it.periciaId);
      const gate=periciaGate(per,it.attr||'',passiveBonusFor(c,per));
      const bt=activeBuffTotals(c);
      const r=rollComboCore({critAt:it.critAt||20,periciaBonus:gate.bonus,
        buffHitFlat:bt.hitFlat,buffHitDice:bt.hitDice||null,
        damageFormula:it.formula,buffDmgFormula:bt.dmgDice||null,buffDmgFlat:bt.dmgFlat});
      lastResult['item:'+it.id]=comboResultHtml(it.name,r,per?gate.msg:'',{base:it.mp,paid:paidMp},c);
      log(c.name+' · '+it.name+': acerto '+r.hitTotal+(r.isCrit?' CRÍTICO':'')+(r.isFail?' FALHA':'')+(r.damage?' · dano '+r.damage.total:''));
    }else{
      lastResult['item:'+it.id]='▶ <b>'+esc(it.name)+'</b> usado.'+(it.mp?' '+mpPaidText(c,it.mp,paidMp):'');
      log(c.name+' usou '+it.name);
    }
    render();return;
  }
  if(a==='pericia-bonus'){
    const p=c.pericias.find(y=>y.id===ds.id); if(!p)return;
    const d=+ds.d||0, cur=Number.isFinite(+p.bonus)?+p.bonus:0;
    if(d>0){
      if(cur>=PERICIA_BONUS_MAX){toast(p.name+' já tá no limite de '+PERICIA_BONUS_MAX+'.');return}
      if(periciaPoints(c).remaining<=0){toast('Sem pontos de perícia sobrando (19 + INT).');return}
      p.bonus=Math.min(PERICIA_BONUS_MAX,cur+d);
    }else if(d<0){
      if(cur<=0)return;
      p.bonus=Math.max(0,cur+d);
    }
    render();return;
  }
  if(a==='pericia-roll'){
    const p=c.pericias.find(y=>y.id===ds.id); if(!p)return;
    const pb=passiveBonusFor(c,p);
    const bonus=p.bonus+(pb?pb.bonus:0);
    const nat=d(20), total=nat+bonus;
    lastResult.pericia='🎲 <b>'+esc(p.name)+'</b> ('+p.attr+') d20 (<b>'+nat+'</b>) + '+bonus+
      ' = <span class="tot">'+total+'</span>'+
      (nat===20?'<br><span class="crit">💥 20 NATURAL — crítico, acerto garantido!</span>':'')+
      (nat===1?'<br><span class="fail">💀 1 NATURAL — falha completa!</span>':'');
    log(c.name+' · '+p.name+': '+total+(nat===20?' CRÍTICO':nat===1?' FALHA':''));
    render();return;
  }
  if(a==='attr'){
    const k=ds.k,v=+ds.v;
    c.attrs[k]=(c.attrs[k]===v)?v-1:v;
    render();return;
  }
  if(a==='accent'){c.accent=ds.v;render();return}
  if(a==='char-edit'){editChar(c,false);return}
  if(a==='char-del'){
    if(state.chars.length<=1){toast('Tem que sobrar pelo menos um personagem.');return}
    if(confirm('Excluir '+c.name+' de vez?')){
      state.chars=state.chars.filter(x=>x.id!==c.id);
      state.activeId=state.chars[0].id;comboDraft=null;lastResult={};render();
    }return;
  }
  if(a==='filter-nature'){skillFilter.nature=ds.v;render();return}
  if(a==='filter-funcao'){skillFilter.funcao=ds.v;render();return}
  if(a==='free-roll'){rollFree(c,document.getElementById('freeFormula').value);return}
  if(a==='free-chip'){rollFree(c,ds.v);return}
  if(a==='export'){
    const blob=new Blob([JSON.stringify(state,null,2)],{type:'application/json'});
    const link=document.createElement('a');
    link.href=URL.createObjectURL(blob);
    link.download='rpg-backup.json';
    link.click(); URL.revokeObjectURL(link.href);
    toast('Backup exportado!');return;
  }
  if(a==='import'){document.getElementById('importFile').click();return}
}

/* ================= início ================= */
if(typeof document!=='undefined'){
  state=loadState();
  document.getElementById('charSelect').onchange=e=>{
    state.activeId=e.target.value;comboDraft=null;lastResult={};render();
  };
  document.getElementById('btnNewChar').onclick=()=>editChar(blankChar(),true);
  document.getElementById('btnEditChar').onclick=()=>editChar(char(),false);
  document.getElementById('modalClose').onclick=closeForm;
  document.getElementById('modalWrap').addEventListener('click',e=>{
    if(e.target.id==='modalWrap')closeForm();
  });
  document.querySelectorAll('#tabbar button').forEach(b=>{
    b.onclick=()=>{tab=b.dataset.tab;render();window.scrollTo(0,0)};
  });
  render();
}
