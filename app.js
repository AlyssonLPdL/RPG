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
/* Acerto pela regra do atributo (Opção A): o atributo da ação diz QUANTOS
   d20 rolam (INT 4 = 4d20), vale o MAIOR dado, soma o bônus da perícia
   (se o gate permitir) e os buffs ligados.
   Crítico: maior dado >= limiar (18 crita 18/19/20), dano duplicado.
   Falha completa: só se o maior dado for 1 (todos os dados 1), sem dano. */
function rollActionCore(cfg, rng){
  cfg=cfg||{};
  const diceCount=Math.max(1,Math.min(20,Math.floor(+cfg.attrValue)||1));
  const rolls=[];
  for(let i=0;i<diceCount;i++) rolls.push(d(20,rng));
  const nat=Math.max.apply(null,rolls);
  const critAt=Math.min(20,Math.max(2,+cfg.critAt||20));
  const isFail=nat===1;
  const isCrit=!isFail && nat>=critAt;
  const buffHitFlat=+cfg.buffHitFlat||0;
  let buffHitDice=null, buffHitDiceTotal=0;
  if(cfg.buffHitDice){
    buffHitDice=rollFormula(cfg.buffHitDice,{rng});
    if(buffHitDice) buffHitDiceTotal=buffHitDice.total;
  }
  const periciaBonus=+cfg.periciaBonus||0;
  const hitTotal=nat+periciaBonus+buffHitFlat+buffHitDiceTotal;
  let damage=null;
  if(!isFail && cfg.damageFormula){
    damage=rollFormula(cfg.damageFormula,{crit:isCrit,rng});
    if(damage && cfg.buffDmgFormula){
      const extra=rollFormula(cfg.buffDmgFormula,{crit:isCrit,rng});
      if(extra){damage.total+=extra.total;damage.parts=damage.parts.concat(extra.parts)}
    }
    if(damage && cfg.buffDmgFlat){
      const v=(+cfg.buffDmgFlat)*(isCrit?2:1);
      damage.total+=v;
      damage.parts.push({label:(v<0?'−':'+')+Math.abs(v)+' buff',rolls:null,sum:v});
    }
  }
  return {rolls,diceCount,attr:cfg.attr||'',nat,critAt,isFail,isCrit,hitTotal,damage,
    periciaBonus,buffHitFlat,buffHitDice};
}
/* Fórmula de acerto do summon: o termo d20 diz quantos ataques cada minion
   faz (2d20+2 = dois ataques, cada um com seu crítico); o bônus fixo vale
   pra cada ataque; dados extras (ex.: 1d20+1d4) rolam por ataque também. */
function parseHitFormula(str){
  const terms=parseFormula(str);
  if(!terms) return null;
  let attacks=0, bonus=0; const extra=[];
  for(const t of terms){
    if(t.type==='dice'&&t.sides===20){
      if(t.q<1) return null;
      attacks+=t.q;
    }else if(t.type==='flat'){ bonus+=t.value; }
    else extra.push(t);
  }
  if(attacks<1||attacks>20) return null;
  const extraFormula=extra.map(t=>t.type==='dice'
    ? (t.q<0?'-':'+')+Math.abs(t.q)+'d'+t.sides
    : (t.value<0?'-':'+')+Math.abs(t.value)).join('').replace(/^\+/,'');
  return {attacks,bonus,extraFormula};
}
/* Summons de verdade: cada minion rola pela fórmula de acerto configurada;
   cada d20 é um ataque com crítico/falha próprios e dano duplicado no crítico. */
function rollSummonAttacksCore(cfg,rng){
  const hit=parseHitFormula(cfg.hitFormula)||{attacks:1,bonus:cfg.hitBonus||0,extraFormula:''};
  const critAt=cfg.critAt||20;
  const results=[];
  for(let i=0;i<cfg.count;i++){
    const attacks=[]; let damageTotal=0;
    for(let k=0;k<hit.attacks;k++){
      const nat=d(20,rng);
      const isFail=nat===1;
      const isCrit=!isFail&&nat>=critAt;
      let extraTotal=0, extraRoll=null;
      if(hit.extraFormula){
        extraRoll=rollFormula(hit.extraFormula,{rng});
        if(extraRoll) extraTotal=extraRoll.total;
      }
      const hitTotal=nat+hit.bonus+extraTotal;
      let damage=null;
      if(!isFail&&cfg.damageFormula){
        damage=rollFormula(cfg.damageFormula,{crit:isCrit,rng});
        if(damage) damageTotal+=damage.total;
      }
      attacks.push({nat,bonus:hit.bonus,extraRoll,hitTotal,critAt,isFail,isCrit,damage});
    }
    results.push({attacks,damageTotal});
  }
  return results;
}
/* Efeitos extras combináveis (ex.: Toxic Bite = dano + veneno contínuo). */
const EFFECT_TYPES=[
  ['dot','☠️ Dano contínuo'],['debuff','📉 Debuff'],['buff','✨ Buff'],
  ['cura','💚 Cura'],['condicao','🕸️ Condição']
];
function effectTypeLabel(type){
  const f=EFFECT_TYPES.find(([k])=>k===type);
  return f?f[1]:'Efeito';
}
function normalizeEffect(e){
  if(!e||typeof e!=='object') return null;
  const type=EFFECT_TYPES.some(([k])=>k===e.type)?e.type:'condicao';
  return {id:e.id||uid(),type,
    name:typeof e.name==='string'?e.name:'',
    formula:typeof e.formula==='string'?e.formula:'',
    duration:Number.isFinite(+e.duration)&&+e.duration>0?+e.duration:0,
    dt:typeof e.dt==='string'?e.dt:'',
    text:typeof e.text==='string'?e.text:''};
}
function effectSummary(e){
  const parts=[effectTypeLabel(e.type)+(e.name?' · '+e.name:'')];
  if(e.formula) parts.push(e.formula+(e.type==='dot'?'/rodada':''));
  if(e.duration>0) parts.push(e.duration+' rodada'+(e.duration>1?'s':''));
  if(e.dt) parts.push(e.dt);
  if(e.text) parts.push(e.text);
  return parts.join(' · ');
}
const SUMMON_ICONS=['🕷️','🌱','🐺','💀','🦇','🐍','🔥','❄️','⚡','🐙','🦂','👻','🐉','🪴','🐗','🦅'];
const SKILL_ICONS=['✨','🔥','💧','🌿','🕷️','🐺','💀','🛡️','💚','☠️','🌀','⚔️','🏹','❄️','⚡','🎭','🌙','☀️','🩸','🧊','🌪️','🔮','👁️','🕸️'];
function defaultSkillIcon(a){
  if(a&&a.icon) return a.icon;
  const el=String((a&&a.element)||'').toLowerCase();
  if(/planta|natureza|floresta/.test(el)) return '🌱';
  if(/fogo/.test(el)) return '🔥';
  if(/gelo|frio/.test(el)) return '❄️';
  if(/ilus/.test(el)) return '🎭';
  if(/veneno|tóx|tox/.test(el)) return '☠️';
  if(a&&a.kind==='summon') return '🐺';
  return a&&a.nature==='fisica'?'⚔️':'✨';
}
/* Migração defensiva de skill antiga/importada: preenche ícone, efeitos e o
   summon flexível sem perder nada. Summon antigo sem fórmula de acerto ganha
   1d20 + bônus que já existia. */
function normalizeAbility(a){
  if(!a||typeof a!=='object') return a;
  if(!a.id) a.id=uid();
  a.kind=a.kind==='summon'?'summon':'skill';
  a.nature=a.nature==='fisica'?'fisica':'magica';
  a.functions=(Array.isArray(a.functions)?a.functions:[])
    .filter(f=>['Dano','Buff','Heal','Suporte','Controle','Utilidade'].includes(f));
  a.mp=Number.isFinite(+a.mp)&&+a.mp>0?+a.mp:0;
  a.cooldown=Number.isFinite(+a.cooldown)&&+a.cooldown>0?Math.floor(+a.cooldown):0;
  a.cooldownLeft=Number.isFinite(+a.cooldownLeft)&&+a.cooldownLeft>0?Math.floor(+a.cooldownLeft):0;
  if(!['FOR','DES','CON','INT','PRE'].includes(a.attr))a.attr='INT';
  a.icon=defaultSkillIcon(a);
  a.effects=(Array.isArray(a.effects)?a.effects:[]).map(normalizeEffect).filter(Boolean);
  a.critAt=Math.min(20,Math.max(2,+a.critAt||20));
  if(a.kind==='summon'||a.summon){
    const s=(a.summon&&typeof a.summon==='object')?a.summon:{};
    const legacyBonus=Number.isFinite(+s.hitBonus)?+s.hitBonus:0;
    s.icon=s.icon||a.icon||'🐺';
    s.minionName=typeof s.minionName==='string'&&s.minionName?s.minionName:(a.name||'Minion');
    s.max=Math.max(1,+s.max||1);
    s.hpMax=Math.max(1,+s.hpMax||1);
    s.hitBonus=legacyBonus;
    if(!s.hitFormula||!parseHitFormula(s.hitFormula))
      s.hitFormula='1d20'+(legacyBonus>0?'+'+legacyBonus:legacyBonus<0?String(legacyBonus):'');
    s.damageFormula=typeof s.damageFormula==='string'&&s.damageFormula?s.damageFormula:'1d6';
    s.critAt=Math.min(20,Math.max(2,+s.critAt||a.critAt||20));
    s.duration=Number.isFinite(+s.duration)&&+s.duration>0?+s.duration:0;
    s.special=typeof s.special==='string'?s.special:'';
    s.inField=(Array.isArray(s.inField)?s.inField:[]).slice(0,s.max).map(m=>{
      const mHpMax=Math.max(1,+((m&&m.hpMax))||s.hpMax);
      const mHp=(m&&m.hp!==undefined&&m.hp!==null&&Number.isFinite(+m.hp))
        ?Math.max(0,Math.min(mHpMax,+m.hp)):mHpMax;
      return {hp:mHp,hpMax:mHpMax,
        roundsLeft:m&&Number.isFinite(+m.roundsLeft)?+m.roundsLeft:null};
    }).filter(m=>m.hp>0);
    a.summon=s;
  }
  return a;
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
   skill/arma/item), descarta extras e faltantes entram com bônus 0. */
function normalizePericias(list){
  const old=Array.isArray(list)?list:[];
  const usedIds=new Set();
  return FIXED_PERICIAS.map(([name,attr])=>{
    const found=old.find(x=>x&&typeof x.name==='string'&&
      x.name.trim().toLowerCase()===name.toLowerCase());
    let id=found&&typeof found.id==='string'&&/^[A-Za-z0-9_-]+$/.test(found.id)?found.id:uid();
    if(usedIds.has(id)) id=uid();
    usedIds.add(id);
    return {id,name,attr,bonus:found&&Number.isFinite(+found.bonus)?+found.bonus:0};
  });
}
/* Distribuição de pontos de perícia: total = 19 + Inteligência (bolinhas)
   + pontos extras liberados no botão ao lado do limite, máximo 5 de bônus
   base em cada perícia. Bônus de passiva (ex.: Enganador +3) é separado:
   não conta no total nem no limite. Personagem antigo ou importado acima
   do permitido não perde pontos — só trava novos aumentos até regularizar. */
const PERICIA_POINTS_BASE=19;
const PERICIA_BONUS_MAX=5;
function periciaExtraOf(c){
  const extra=c?+c.periciaExtra:0;
  return Number.isFinite(extra)&&extra>0?Math.floor(extra):0;
}
function periciaPoints(c){
  const int=c&&c.attrs&&Number.isFinite(+c.attrs.INT)?+c.attrs.INT:0;
  const extra=periciaExtraOf(c);
  const baseTotal=PERICIA_POINTS_BASE+int;
  const total=baseTotal+extra;
  const used=((c&&Array.isArray(c.pericias))?c.pericias:[])
    .reduce((s,p)=>s+(p&&Number.isFinite(+p.bonus)?+p.bonus:0),0);
  return {int,extra,baseTotal,total,used,remaining:total-used};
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
  module.exports={parseFormula,rollFormula,formulaText,periciaGate,rollActionCore,parseHitFormula,rollSummonAttacksCore,EFFECT_TYPES,effectTypeLabel,normalizeEffect,effectSummary,SUMMON_ICONS,SKILL_ICONS,defaultSkillIcon,normalizeAbility,ecoOf,mpCostWithEco,FIXED_PERICIAS,fixedPericias,normalizePericias,PERICIA_POINTS_BASE,PERICIA_BONUS_MAX,periciaExtraOf,periciaPoints,canIncreasePericia,canDecreasePericia};
}

/* ================= dados / estado ================= */
const ATTRS=[['FOR','Força'],['DES','Destreza'],['CON','Constituição'],['INT','Inteligência'],['PRE','Presença']];
const FUNCOES=['Dano','Buff','Heal','Suporte','Controle','Utilidade'];
const CHAR_ICONS=['⚔️','🎭','🕷️','🧙','🧝','💀','🐺','🔥','❄️','⚡','🌙','☀️','🛡️','🏹','🔮','👁️','🩸','🌿','🐉','👻'];
const PASSIVE_ICONS=['🌿','🎭','👁️','🛡️','💚','🔥','❄️','⚡','🌙','🕸️','🐺','💀','✨','🌀','🩸','🧠'];
const BUFF_ICONS=['✨','🙏','💪','🛡️','🔥','⚡','💚','🌙','☀️','🌀','🎯','💢','🧊','🌿','👁️','🩸'];
const WEAPON_ICONS=['⚔️','🗡️','🏹','🪓','🔨','🪄','🔮','🛡️','🥊','🪃','🔱','🌙','🔥','❄️','⚡','🩸'];
const ITEM_ICONS=['🎒','🃏','⚔️','🏹','🛡️','🧪','🔮','📿','💍','🗝️','📜','🔥','❄️','⚡','💎','🍖'];
const ACCENTS=['#8b5cf6','#22c55e','#ef4444','#f59e0b','#06b6d4','#ec4899','#eab308','#64748b'];
const LS_KEY='rpg-site-v1';
const LS_BACKUP_KEY='rpg-site-last-backup';

function blankChar(){
  return {id:uid(),name:'Novo personagem',icon:'⚔️',player:'',classe:'',level:1,race:'',age:'',gender:'',
    photo:'',accent:'#8b5cf6',hp:10,hpMax:10,mp:10,mpMax:10,eco:0,armor:0,initiative:0,round:1,periciaExtra:0,
    attrs:{FOR:1,DES:1,CON:1,INT:1,PRE:1},
    pericias:fixedPericias(),abilities:[],passives:[],buffs:[],items:[],weapons:[],equippedWeaponId:''};
}
let state=null, tab='sessao', skillFilter={nature:'todas',funcao:'todas'};
let lastResult={};   // html por área: weapon, dados, skill:<id>...
let resultCollapsed=new Set(); // chaves de resultado minimizadas
/* Resultado é HTML guardado da rolagem: se atributo/perícia/buff mudar ou o
   turno passar, ele fica velho (ex.: card diz 4d20 e resultado antigo 5d20).
   Por isso toda mudança que afeta a conta limpa os resultados de ação. */
function setResult(key,html){lastResult[key]=html;resultCollapsed.delete(key)}
function clearResult(key){delete lastResult[key];resultCollapsed.delete(key)}
function clearActionResults(){
  for(const k of Object.keys(lastResult))
    if(k!=='freeFormula'&&k!=='turn') clearResult(k);
}
function resetResults(){lastResult={};resultCollapsed=new Set()}
function resultBox(key){
  const html=lastResult[key]; if(!html) return '';
  const collapsed=resultCollapsed.has(key);
  const keyAttr=String(key).replace(/"/g,'&quot;');
  return '<div class="result'+(collapsed?' collapsed':'')+'">'+
    '<div class="result-bar">'+
    '<button class="result-ctl" data-act="result-toggle" data-key="'+keyAttr+'" '+
      'aria-expanded="'+(!collapsed)+'" title="'+(collapsed?'Expandir resultado':'Minimizar resultado')+'" '+
      'aria-label="'+(collapsed?'Expandir resultado':'Minimizar resultado')+'">'+(collapsed?'▸':'▾')+'</button>'+
    '<button class="result-ctl" data-act="result-close" data-key="'+keyAttr+'" '+
      'title="Fechar resultado" aria-label="Fechar resultado">✕</button></div>'+
    '<div class="result-body">'+html+'</div></div>';
}
function safeId(id){return typeof id==='string'&&/^[A-Za-z0-9_-]+$/.test(id)?id:uid()}
function numOr(v,fb){return Number.isFinite(+v)?+v:fb}
function strOr(v,fb){return typeof v==='string'?v:(fb||'')}
function normalizeWeapon(w){
  if(!w||typeof w!=='object') return null;
  return {id:safeId(w.id),name:strOr(w.name,'Arma sem nome')||'Arma sem nome',
    icon:strOr(w.icon,'⚔️')||'⚔️',
    formula:strOr(w.formula,'1d6')||'1d6',
    mp:Math.max(0,numOr(w.mp,0)),
    attr:ATTRS.some(([k])=>k===w.attr)?w.attr:'FOR',
    periciaId:strOr(w.periciaId,''),
    critAt:Math.min(20,Math.max(2,numOr(w.critAt,20))),
    desc:strOr(w.desc,'')};
}
function dedupeIds(list){
  const seen=new Set();
  for(const x of list){ x.id=safeId(x.id);
    if(seen.has(x.id)) x.id=uid();
    seen.add(x.id); }
  return list;
}
function normalizeChar(c){
  if(!c||typeof c!=='object') return c;
  c.id=safeId(c.id);
  c.name=strOr(c.name,'Sem nome')||'Sem nome';
  c.icon=strOr(c.icon,'⚔️')||'⚔️';
  for(const k of ['player','classe','race','age','gender','photo']) c[k]=strOr(c[k],'');
  c.level=Math.max(1,Math.floor(numOr(c.level,1)));
  c.accent=/^#[0-9a-f]{6}$/i.test(c.accent||'')?c.accent:'#8b5cf6';
  c.hpMax=Math.max(1,numOr(c.hpMax,10)); c.mpMax=Math.max(0,numOr(c.mpMax,10));
  c.hp=Math.max(0,Math.min(c.hpMax,numOr(c.hp,c.hpMax)));
  c.mp=Math.max(0,Math.min(c.mpMax,numOr(c.mp,c.mpMax)));
  c.eco=ecoOf(c);
  c.periciaExtra=periciaExtraOf(c);
  c.armor=numOr(c.armor,0); c.initiative=numOr(c.initiative,0);
  c.round=Math.max(1,Math.floor(numOr(c.round,1)));
  if(!c.attrs||typeof c.attrs!=='object') c.attrs={};
  for(const [k] of ATTRS)
    c.attrs[k]=Math.max(0,Math.min(6,Math.floor(numOr(c.attrs[k],1))));
  /* perícias fixas preservando bônus; mapa de id antigo -> novo pro vínculo */
  const oldPer=Array.isArray(c.pericias)?c.pericias:[];
  c.pericias=normalizePericias(oldPer);
  const perIdMap={};
  for(const p of c.pericias){
    const old=oldPer.find(x=>x&&typeof x.name==='string'&&
      x.name.trim().toLowerCase()===p.name.toLowerCase());
    if(old&&old.id!=null) perIdMap[old.id]=p.id;
  }
  const fixPerRef=x=>{
    if(x.periciaId&&perIdMap[x.periciaId]) x.periciaId=perIdMap[x.periciaId];
    if(x.periciaId&&!c.pericias.some(p=>p.id===x.periciaId)) x.periciaId='';
  };
  c.abilities=dedupeIds((Array.isArray(c.abilities)?c.abilities:[])
    .filter(a=>a&&typeof a==='object'));
  c.abilities.forEach(a=>{normalizeAbility(a);a.name=strOr(a.name,'Skill sem nome')||'Skill sem nome';fixPerRef(a)});
  c.passives=dedupeIds((Array.isArray(c.passives)?c.passives:[])
    .filter(x=>x&&typeof x==='object').map(x=>{
      x.name=strOr(x.name,'Passiva sem nome')||'Passiva sem nome';
      x.icon=strOr(x.icon,'🌿')||'🌿'; x.desc=strOr(x.desc,'');
      if(x.regen&&typeof x.regen==='object'&&numOr(x.regen.amount,0)>0){
        x.regen={resource:x.regen.resource==='hp'?'hp':'mp',
          amount:numOr(x.regen.amount,0),condition:strOr(x.regen.condition,''),
          active:x.regen.active!==false};
      }else x.regen=null;
      if(x.periciaBonus&&typeof x.periciaBonus==='object'&&
          FIXED_PERICIAS.some(([n])=>n===x.periciaBonus.periciaName)){
        x.periciaBonus={periciaName:x.periciaBonus.periciaName,
          bonus:numOr(x.periciaBonus.bonus,0),
          altAttr:ATTRS.some(([k])=>k===x.periciaBonus.altAttr)?x.periciaBonus.altAttr:null};
      }else x.periciaBonus=null;
      return x;
    }));
  c.buffs=dedupeIds((Array.isArray(c.buffs)?c.buffs:[])
    .filter(x=>x&&typeof x==='object').map(x=>{
      x.name=strOr(x.name,'Buff sem nome')||'Buff sem nome';
      x.icon=strOr(x.icon,'✨')||'✨';
      x.hitFlat=numOr(x.hitFlat,0); x.dmgFlat=numOr(x.dmgFlat,0);
      x.hitDice=strOr(x.hitDice,''); x.dmgDice=strOr(x.dmgDice,'');
      if(x.hitDice&&!parseFormula(x.hitDice))x.hitDice='';
      if(x.dmgDice&&!parseFormula(x.dmgDice))x.dmgDice='';
      x.duration=Math.max(0,Math.floor(numOr(x.duration,0)));
      x.durationLeft=x.duration>0
        ?Math.max(0,Math.min(x.duration,Math.floor(numOr(x.durationLeft,x.duration)))):0;
      x.active=x.active===true;
      return x;
    }));
  c.items=dedupeIds((Array.isArray(c.items)?c.items:[])
    .filter(x=>x&&typeof x==='object').map(x=>{
      x.name=strOr(x.name,'Item sem nome')||'Item sem nome';
      x.icon=strOr(x.icon,'🎒')||'🎒'; x.formula=strOr(x.formula,'');
      x.mp=Math.max(0,numOr(x.mp,0));
      if(!ATTRS.some(([k])=>k===x.attr))x.attr='FOR';
      x.critAt=Math.min(20,Math.max(2,numOr(x.critAt,20)));
      x.desc=strOr(x.desc,''); fixPerRef(x);
      return x;
    }));
  c.weapons=dedupeIds((Array.isArray(c.weapons)?c.weapons:[])
    .map(normalizeWeapon).filter(Boolean));
  c.weapons.forEach(fixPerRef);
  if(!c.weapons.some(w=>w.id===c.equippedWeaponId))
    c.equippedWeaponId=c.weapons.length?c.weapons[0].id:'';
  delete c.combos; /* presets de combo antigos: ignorados e limpos */
  return c;
}
function normalizeState(s){
  if(!s||typeof s!=='object'||!Array.isArray(s.chars)) return null;
  s.chars=s.chars.filter(c=>c&&typeof c==='object');
  /* lista vazia é estado válido: sem personagem padrão de fábrica */
  const seen=new Set();
  for(const c of s.chars){ normalizeChar(c);
    if(seen.has(c.id)) c.id=uid();
    seen.add(c.id); }
  if(!s.chars.some(c=>c.id===s.activeId)) s.activeId=s.chars.length?s.chars[0].id:'';
  s.log=(Array.isArray(s.log)?s.log:[])
    .filter(e=>e&&typeof e==='object')
    .map(e=>({t:strOr(e.t,''),when:strOr(e.when,'')})).slice(0,80);
  return s;
}
function loadState(){
  try{
    const raw=localStorage.getItem(LS_KEY);
    if(raw){const s=normalizeState(JSON.parse(raw)); if(s)return s;}
  }catch(e){}
  return {chars:[],activeId:'',log:[]};
}
let saveWarned=false;
function save(){
  try{localStorage.setItem(LS_KEY,JSON.stringify(state))}
  catch(e){
    if(!saveWarned){saveWarned=true;
      try{toast('⚠️ Não consegui salvar neste navegador (armazenamento cheio?). Exporta um backup JSON.')}catch(_){}}
  }
}
/* Backup: nome do arquivo com data/hora (não sobrescreve o anterior) e
   registro do último export NESTE navegador (chave separada: importar um
   backup de outro aparelho não finge que este aqui já exportou). */
function pad2(n){return String(n).padStart(2,'0')}
function backupFileName(now){
  const d=now instanceof Date?now:new Date(now);
  return 'rpg-backup-'+d.getFullYear()+'-'+pad2(d.getMonth()+1)+'-'+pad2(d.getDate())+'-'+pad2(d.getHours())+pad2(d.getMinutes())+'.json';
}
function lastBackupAt(){
  try{
    const raw=localStorage.getItem(LS_BACKUP_KEY);
    if(!raw)return null;
    const d=new Date(raw);
    return isNaN(d.getTime())?null:d;
  }catch(e){return null}
}
function markBackup(now){
  try{localStorage.setItem(LS_BACKUP_KEY,(now instanceof Date?now:new Date(now)).toISOString())}catch(e){}
}
function lastBackupText(now){
  const last=lastBackupAt();
  if(!last)return '⚠️ Nenhum backup exportado neste navegador ainda.';
  const ref=now instanceof Date?now:new Date();
  const when=pad2(last.getDate())+'/'+pad2(last.getMonth()+1)+'/'+last.getFullYear()+' às '+pad2(last.getHours())+':'+pad2(last.getMinutes());
  const days=Math.floor((ref-last)/86400000);
  if(days>=7)return '⚠️ Último backup: '+when+' (há '+days+' dias). Vale exportar um novo.';
  return '✅ Último backup: '+when+'.';
}
function char(){return state.chars.find(c=>c.id===state.activeId)||state.chars[0]||null}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]))}
function log(t){state.log.unshift({t,when:new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})});
  state.log=state.log.slice(0,80); save();}
function toast(msg){const el=document.getElementById('toast');el.textContent=msg;el.hidden=false;
  clearTimeout(toast._t);toast._t=setTimeout(()=>el.hidden=true,2600)}
function periciaById(c,id){return c.pericias.find(p=>p.id===id)||null}
function passiveBonusFor(c,pericia){
  if(!pericia) return null;
  let bonus=0,altAttr=null,found=false;
  for(const p of (c.passives||[])){
    if(p.periciaBonus && typeof p.periciaBonus.periciaName==='string' && p.periciaBonus.periciaName.toLowerCase()===pericia.name.toLowerCase()){
      bonus+=+p.periciaBonus.bonus||0; found=true;
      if(p.periciaBonus.altAttr) altAttr=p.periciaBonus.altAttr;
    }
  }
  return found?{bonus,altAttr}:null;
}
function activeBuffTotals(c){
  let hitFlat=0,dmgFlat=0; const hitDice=[],dmgDice=[];
  for(const b of (c.buffs||[])){ if(!b.active) continue;
    hitFlat+=+b.hitFlat||0; dmgFlat+=+b.dmgFlat||0;
    if(b.hitDice) hitDice.push(b.hitDice);
    if(b.dmgDice) dmgDice.push(b.dmgDice);
  }
  const joinDice=list=>list.map(f=>String(f).trim()).filter(Boolean)
    .map((f,i)=>i===0?f:(f[0]==='-'||f[0]==='+'?f:'+'+f)).join('');
  return {hitFlat,dmgFlat,hitDice:joinDice(hitDice),dmgDice:joinDice(dmgDice)};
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
function attrValue(c,attr){
  const v=c&&c.attrs?+c.attrs[attr]:1;
  return Number.isFinite(v)?Math.max(1,Math.min(20,Math.floor(v))):1;
}
function equippedWeapon(c){
  return (c.weapons||[]).find(w=>w.id===c.equippedWeaponId)||null;
}
function diceListHtml(r){
  return r.rolls.map(v=>v===r.nat
    ?'<b class="die-best" title="maior dado, é o que vale">'+v+'</b>'
    :'<span class="die">'+v+'</span>').join(', ');
}
function actionResultHtml(title,r,gateMsg,mpCost,c){
  let h='<b class="result-title">'+esc(title)+'</b>🎲 '+
    (r.attr?esc(r.attr)+' ':'')+r.diceCount+'d20 ['+diceListHtml(r)+'] → <b>'+r.nat+'</b>';
  if(r.periciaBonus) h+=' + perícia '+r.periciaBonus;
  if(r.buffHitFlat) h+=' + buffs '+(r.buffHitFlat>0?'+':'')+r.buffHitFlat;
  if(r.buffHitDice) h+=' + '+esc(formulaText(r.buffHitDice));
  h+=' = <span class="tot">'+r.hitTotal+'</span>';
  if(gateMsg) h+='<div class="'+(gateMsg.startsWith('✅')?'ok-msg':'warn')+'">'+esc(gateMsg)+'</div>';
  if(r.isFail) h+='<br><span class="fail">💀 FALHA COMPLETA — maior dado 1, sem dano.</span>';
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
function viewEmpty(){
  return '<section class="card empty-hero">'+
    '<span class="empty-hero-icon">🎲</span>'+
    '<h2 class="empty-hero-title">Nenhum personagem ainda</h2>'+
    '<p>Cria seu primeiro personagem pra montar a ficha, cadastrar skills e summons, equipar arma e rolar os dados da sessão.</p>'+
    '<button class="big" data-act="char-new">＋ Criar personagem</button>'+
    '<button class="big ghost" data-act="import">⬆️ Importar backup JSON</button>'+
    '<input type="file" id="importFile" accept="application/json,.json" hidden>'+
    '<div class="note">Tudo fica salvo neste navegador. Sem personagem de exemplo: a ficha nasce sua, do zero.</div>'+
    '</section>';
}
function render(){
  const c=char();
  document.documentElement.style.setProperty('--accent',(c&&c.accent)||'#8b5cf6');
  const sel=document.getElementById('charSelect');
  sel.disabled=!c;
  sel.innerHTML=c
    ? state.chars.map(x=>'<option value="'+x.id+'"'+(x.id===c.id?' selected':'')+'>'+
      esc(x.name)+(x.classe?' · '+esc(x.classe)+' '+x.level:'')+'</option>').join('')
    : '<option value="">Nenhum personagem</option>';
  const btnEdit=document.getElementById('btnEditChar');
  if(btnEdit)btnEdit.disabled=!c;
  document.getElementById('charHead').innerHTML=c
    ? (c.photo?'<img src="'+esc(c.photo)+'" alt="">':'<div class="avatar-fallback">'+esc(c.icon||'⚔️')+'</div>')+
      '<div><h1>'+esc(c.name)+'<span class="level-badge">Nv. '+esc(c.level)+'</span></h1><div class="sub">'+
      [esc(c.classe),esc(c.race),c.player?'jogador: '+esc(c.player):'']
        .filter(Boolean).join(' · ')+'</div></div>'
    : '<div class="avatar-fallback">🎲</div>'+
      '<div><h1>Sua ficha de RPG</h1><div class="sub">Crie o primeiro personagem pra começar</div></div>';
  document.querySelectorAll('#tabbar button').forEach(b=>b.classList.toggle('on',b.dataset.tab===tab));
  const app=document.getElementById('app');
  app.dataset.tab=tab;
  if(!c) app.innerHTML=viewEmpty();
  else if(tab==='sessao') app.innerHTML=viewSessao(c);
  else if(tab==='ficha') app.innerHTML=viewFicha(c);
  else if(tab==='skills') app.innerHTML=viewSkills(c);
  else app.innerHTML=viewDados(c);
  bindView(c);
  save();
}
function tagsHtml(c,a){
  let h='';
  if(a.kind==='summon') h+='<span class="tag sum">'+esc((a.summon&&a.summon.icon)||a.icon||'🐺')+' Summon</span>';
  h+= a.nature==='magica'
    ? '<span class="tag mag">✨ Mágica'+(a.element?' · '+esc(a.element):'')+'</span>'
    : '<span class="tag fis">💪 Física'+(a.element?' · '+esc(a.element):'')+'</span>';
  for(const f of (a.functions||[])){
    const cls={Dano:'dano',Buff:'buff',Heal:'heal',Suporte:'sup',Controle:'ctrl',Utilidade:'util'}[f]||'';
    h+='<span class="tag '+cls+'">'+esc(f)+'</span>';
  }
  for(const e of (a.effects||[])) h+='<span class="tag ctrl">'+esc(effectSummary(e))+'</span>';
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
  const icon=s.icon||a.icon||'🐺', mName=s.minionName||a.name;
  let h='<div class="summon-head"><b>'+esc(icon)+' '+esc(mName)+' em campo</b>'+
    '<span class="tag sum">'+inField.length+'/'+s.max+'</span></div>'+
    '<div class="note">ataque '+esc(s.hitFormula||('1d20+'+(s.hitBonus||0)))+
    ' · dano '+esc(s.damageFormula)+' · HP '+s.hpMax+' cada'+
    (s.critAt&&s.critAt<20?' · crítico '+s.critAt+'–20':'')+
    (s.duration>0?' · dura '+s.duration+' rodada'+(s.duration>1?'s':''):'')+'</div>';
  if(s.special) h+='<p>'+esc(s.special)+'</p>';
  inField.forEach((m,i)=>{
    const pct=m.hpMax?Math.max(0,Math.min(100,100*m.hp/m.hpMax)):0;
    h+='<div class="minion"><div class="minion-top"><span class="icon-tile">'+esc(icon)+'</span>'+
      '<span class="grow"><b>'+esc(mName)+' #'+(i+1)+'</b>'+
      (m.roundsLeft!=null?'<span class="attr-tag" style="display:block;color:var(--mut);font-size:11.5px;font-weight:700">⏳ '+m.roundsLeft+' rodada'+(m.roundsLeft>1?'s':'')+' restante'+(m.roundsLeft>1?'s':'')+'</span>':'')+
      '</span><span class="hp-num">❤️ '+m.hp+'/'+m.hpMax+'</span></div>'+
      '<div class="bar"><i style="width:'+pct+'%"></i></div>'+
      '<div class="minion-controls">'+
      '<button class="pm" data-act="minion-hp" data-id="'+a.id+'" data-i="'+i+'" data-d="-1" aria-label="Dano no '+esc(mName)+' '+(i+1)+'">−1</button>'+
      '<button class="pm" data-act="minion-hp" data-id="'+a.id+'" data-i="'+i+'" data-d="1" aria-label="Curar '+esc(mName)+' '+(i+1)+'">+1</button>'+
      '<span class="spacer"></span>'+
      '<button class="pm" data-act="minion-remove" data-id="'+a.id+'" data-i="'+i+'" title="Remover de campo" aria-label="Remover '+esc(mName)+' '+(i+1)+'">✕</button></div></div>';
  });
  h+='<div class="actions">'+
    '<button class="small-btn primary" data-act="summon-add" data-id="'+a.id+'"'+(inField.length>=s.max?' disabled':'')+'>＋ Invocar '+esc(icon)+' ('+mpCostText(c,a.mp||0)+')</button>'+
    '<button class="small-btn" data-act="summon-roll" data-id="'+a.id+'"'+(inField.length?'':' disabled')+'>🎲 Rolar '+inField.length+' '+esc(mName)+'(s)</button></div>';
  h+=resultBox('summon:'+a.id);
  return h;
}
function abilityCard(c,a,opts){
  opts=opts||{};
  let h='<div class="entry"><div class="head"><span class="icon-tile">'+esc(a.icon||defaultSkillIcon(a))+'</span>'+
    '<span class="grow"><b class="name">'+esc(a.name)+'</b><br>'+tagsHtml(c,a)+'</span></div>';
  const meta=[];
  if(a.kind!=='summon'&&a.formula) meta.push('rolagem '+a.formula);
  if(a.attr&&a.kind!=='summon') meta.push('acerto '+attrValue(c,a.attr)+'d20 ('+a.attr+' '+attrValue(c,a.attr)+', vale o maior)');
  const per=periciaById(c,a.periciaId); if(per) meta.push('perícia '+per.name);
  if(a.range) meta.push('alcance '+a.range);
  if(a.duration) meta.push('duração '+a.duration);
  if(a.cooldown) meta.push('cooldown '+a.cooldown);
  if(a.kind!=='summon'&&a.critAt&&a.critAt<20) meta.push('crítico '+a.critAt+'–20');
  if(meta.length) h+='<p class="meta">'+esc(meta.join(' · '))+'</p>';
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
  h+=resultBox('ability:'+a.id);
  return h+'</div>';
}

/* ================= aba Sessão ================= */
function resPanel(c,k,icon,label){
  const cur=c[k],max=c[k+'Max'];
  const pct=max?Math.max(0,Math.min(100,100*cur/max)):0;
  return '<div class="res-panel"><div class="res-head"><b>'+icon+' '+label+'</b>'+
    '<span class="res-num">'+cur+' <small>/ '+max+'</small></span></div>'+
    '<div class="bar '+k+(pct<=25?' low':'')+'"><i style="width:'+pct+'%"></i></div>'+
    '<div class="res-controls"><div class="pm-group">'+
    '<button class="pm" data-act="res" data-k="'+k+'" data-d="-5" aria-label="'+label+' menos 5">−5</button>'+
    '<button class="pm" data-act="res" data-k="'+k+'" data-d="-1" aria-label="'+label+' menos 1">−1</button></div>'+
    '<span class="res-mid">'+Math.round(pct)+'%</span><div class="pm-group">'+
    '<button class="pm" data-act="res" data-k="'+k+'" data-d="1" aria-label="'+label+' mais 1">+1</button>'+
    '<button class="pm" data-act="res" data-k="'+k+'" data-d="5" aria-label="'+label+' mais 5">+5</button></div></div></div>';
}
function viewSessao(c){
  let h='<section class="card"><h2>⚔️ Modo sessão</h2>'+
    '<div class="stat-chips">'+
    '<span class="stat-chip">🔄 Rodada '+c.round+'</span>'+
    '<span class="stat-chip">🛡️ Armadura '+c.armor+'</span>'+
    '<span class="stat-chip">⚡ Iniciativa '+c.initiative+'</span>'+
    '<span class="stat-chip">🌀 ECO '+ecoOf(c)+'</span></div>';
  h+=resPanel(c,'hp','❤️','HP');
  h+=resPanel(c,'mp','🔵','MP');
  for(const p of c.passives){
    if(p.regen) h+='<label class="switch-row'+(p.regen.active?' on':'')+'"><span>'+esc(p.icon||'🌿')+' <b>'+esc(p.name)+'</b>'+
      '<span class="sub">+'+p.regen.amount+' '+(p.regen.resource==='mp'?'MP':'HP')+'/rodada'+
      (p.regen.condition?' — '+esc(p.regen.condition):'')+'</span></span>'+
      '<input type="checkbox" data-act-change="regen-toggle" data-id="'+p.id+'"'+(p.regen.active?' checked':'')+'></label>';
  }
  h+='<button class="big" data-act="pass-turn">⏭️ PASSAR TURNO</button>'+
    '<div class="btn-row"><button class="big ghost" data-act="rest" data-k="mp">💤 MP cheio</button>'+
    '<button class="big ghost" data-act="rest" data-k="hp">💤 HP cheio</button></div>';
  if(lastResult.turn) h+='<div class="note">'+esc(lastResult.turn)+'</div>';
  h+='</section>';

  /* arma equipada */
  h+='<section class="card"><h2>⚔️ Arma <button class="small-btn primary" data-act="weapon-new">＋ Arma</button></h2>';
  const weapon=equippedWeapon(c);
  if(!c.weapons.length){
    h+='<div class="empty"><span class="empty-icon">⚔️</span>Nenhuma arma cadastrada ainda.<br>'+
      '<button class="small-btn primary" data-act="weapon-new">＋ Cadastrar arma</button></div>';
  }else{
    if(c.weapons.length>1){
      h+='<div class="section-label">Equipar</div><div class="chips">'+
        c.weapons.map(w=>'<button class="chip'+(weapon&&w.id===weapon.id?' on':'')+
          '" data-act="weapon-equip" data-id="'+esc(w.id)+'">'+esc(w.icon)+' '+esc(w.name)+'</button>').join('')+'</div>';
    }
    if(weapon){
      const wper=periciaById(c,weapon.periciaId);
      const wgate=periciaGate(wper,weapon.attr,passiveBonusFor(c,wper));
      h+='<div class="entry weapon-entry"><div class="head"><span class="icon-tile">'+esc(weapon.icon)+'</span>'+
        '<span class="grow"><b class="name">'+esc(weapon.name)+'</b> <span class="tag dano">equipada</span><br>'+
        '<span class="tag dano">💢 '+esc(weapon.formula)+'</span>'+
        '<span class="tag sup">🎲 acerto '+attrValue(c,weapon.attr)+'d20 ('+esc(weapon.attr)+' '+attrValue(c,weapon.attr)+', vale o maior)</span>'+
        (wper?'<span class="tag">perícia '+esc(wper.name)+'</span>':'')+
        (weapon.critAt<20?'<span class="tag cd">💥 crítico '+weapon.critAt+'–20</span>':'')+
        (weapon.mp?'<span class="tag custo">'+mpCostText(c,weapon.mp)+'</span>':'')+
        '</span></div>';
      if(weapon.desc)h+='<p>'+esc(weapon.desc)+'</p>';
      if(wper)h+='<div class="'+(wgate.active?'ok-msg':'warn')+'">'+esc(wgate.msg)+'</div>';
      h+='<button class="big" data-act="weapon-attack">🎲 ATACAR com '+esc(weapon.name)+
        (weapon.mp?' ('+mpCostText(c,weapon.mp)+')':'')+'</button>'+
        '<div class="actions"><button class="small-btn" data-act="weapon-edit" data-id="'+esc(weapon.id)+'">✏️ Editar</button>'+
        '<button class="small-btn danger" data-act="weapon-del" data-id="'+esc(weapon.id)+'">Excluir</button></div>';
      h+=resultBox('weapon');
      h+='</div>';
    }
  }
  h+='</section>';

  /* buffs liga/desliga (somam no acerto/dano de skill, arma e item) */
  h+='<section class="card"><h2>✨ Buffs <button class="small-btn primary" data-act="buff-new">＋ Buff</button></h2>';
  if(!c.buffs.length) h+='<div class="empty"><span class="empty-icon">✨</span>Nenhum buff cadastrado ainda.<br>'+
    '<button class="small-btn primary" data-act="buff-new">＋ Criar buff</button></div>';
  for(const b of c.buffs){
    h+='<label class="switch-row'+(b.active?' on':'')+'"><span>'+esc(b.icon||'✨')+' <b>'+esc(b.name)+'</b>'+
      '<span class="sub">'+esc(buffDesc(b))+'</span></span>'+
      '<input type="checkbox" data-act-change="buff-toggle" data-id="'+esc(b.id)+'"'+(b.active?' checked':'')+'></label>';
  }
  h+='</section>';

  /* skills usáveis rápidas */
  h+='<section class="card"><h2>✨ Skills usáveis <button class="small-btn primary" data-act="ability-new">＋ Skill</button></h2>';
  if(!c.abilities.length) h+='<div class="empty"><span class="empty-icon">🪄</span>Nenhuma skill ainda.<br>'+
    '<button class="small-btn primary" data-act="ability-new">＋ Criar primeira skill</button></div>';
  for(const a of c.abilities) h+=abilityCard(c,a,{});
  h+='</section>';
  h+=logCard(6);
  return h;
}
function logCard(n){
  let h='<section class="card"><h2>🕘 Histórico</h2>';
  if(!state.log.length) h+='<div class="empty"><span class="empty-icon">🎲</span>Nada rolado ainda.<br>Suas rolagens aparecem aqui.</div>';
  else h+='<div class="log">'+state.log.slice(0,n).map(e=>'<div><span class="when">'+esc(e.when)+'</span><span>'+esc(e.t)+'</span></div>').join('')+'</div>';
  return h+'</section>';
}

/* ================= aba Ficha ================= */
function viewFicha(c){
  let h='<section class="card"><h2>📋 Personagem <button class="small-btn" data-act="char-edit">✏️ Editar</button></h2>';
  h+='<div class="hero">'+
    (c.photo?'<img src="'+esc(c.photo)+'" alt="">':'<div class="avatar-fallback">'+esc(c.icon||'⚔️')+'</div>')+
    '<div><h3>'+esc(c.name)+'<span class="level-badge">Nv. '+esc(c.level)+'</span></h3>'+
    '<div class="sub">'+[esc(c.classe),esc(c.race),c.player?'jogador: '+esc(c.player):'']
      .filter(Boolean).join(' · ')+'</div></div></div>';
  const info=[['❤️ HP',c.hp+' / '+c.hpMax],['🔵 MP',c.mp+' / '+c.mpMax],
    ['🌀 ECO',ecoOf(c)],['🛡️ Armadura',c.armor],
    ['⚡ Iniciativa',c.initiative],['🎂 Idade',c.age],['⚧ Gênero',c.gender]];
  h+='<div class="info-grid">'+info.filter(([,v])=>v!==''&&v!=null).map(([k,v])=>
    '<div class="info-cell"><span class="k">'+k+'</span><span class="v">'+esc(v)+'</span></div>').join('')+'</div>';
  h+='<button class="big danger-ghost" data-act="char-del">🗑️ Excluir personagem</button>';
  h+='<div class="section-label">Cor de destaque</div><div class="swatch-row">'+
    ACCENTS.map(a=>'<button class="swatch'+(c.accent===a?' on':'')+'" style="background:'+a+';color:'+a+'" data-act="accent" data-v="'+a+'" aria-label="Cor '+a+'">'+(c.accent===a?'<span style="color:#fff">✓</span>':'')+'</button>').join('')+
    '</div></section>';

  h+='<section class="card"><h2>💪 Atributos <span class="mini">toca nas bolinhas</span></h2>';
  for(const [k,n] of ATTRS){
    h+='<div class="attr-row"><span class="attr-name"><span class="attr-top"><b>'+k+'</b>'+
      '<span class="attr-val">'+c.attrs[k]+'</span></span>'+
      '<span class="attr-full">'+n+'</span></span><span class="dots">'+
      [1,2,3,4,5,6].map(i=>'<button class="'+(i<=c.attrs[k]?'f':'')+'" data-act="attr" data-k="'+k+'" data-v="'+i+'" aria-label="'+n+' '+i+'"></button>').join('')+
      '</span><button class="attr-roll-btn" data-act="attr-roll" data-k="'+k+'" aria-label="Rolar '+n+'" title="Rolar '+n+'">🎲</button></div>';
  }
  h+=resultBox('attr');
  h+='<div class="note">O atributo diz quantos d20 você rola pra acertar (INT 4 = 4d20, vale o maior). Tocar na bolinha mais alta já preenchida diminui o atributo. A Inteligência define os pontos de perícia (19 + INT + extras do botão ＋ limite).</div></section>';

  const pp=periciaPoints(c);
  const ppPct=pp.total?Math.max(0,Math.min(100,100*pp.used/pp.total)):0;
  h+='<section class="card"><h2>🎯 Perícias <span class="mini">fixas · ajusta só o bônus</span></h2>';
  h+='<div class="per-points'+(pp.remaining<0?' over':'')+'"><div class="per-points-top"><span>Pontos: <b>'+pp.used+'/'+pp.total+'</b> · '+
    (pp.remaining<0
      ?'⚠️ <b>'+Math.abs(pp.remaining)+' acima do limite</b> — diminui alguma perícia, sobe a INT ou aumenta o limite pra regularizar'
      :'restam <b>'+pp.remaining+'</b>')+'</span>'+
    '<span class="per-limit-ctl">'+
    (pp.extra>0?'<button class="small-btn" data-act="pericia-limit" data-d="-1"'+(pp.remaining>0?'':' disabled title="Tira um ponto de alguma perícia antes de diminuir o limite"')+' aria-label="Diminuir limite de pontos de perícia">−</button>':'')+
    '<button class="small-btn primary" data-act="pericia-limit" data-d="1" aria-label="Aumentar limite de pontos de perícia">＋ limite</button></span></div>'+
    '<div class="bar"><i style="width:'+ppPct+'%"></i></div>'+
    '<span class="per-points-sub">Total = 19 + INT ('+pp.int+')'+(pp.extra?' + '+pp.extra+' extra'+(pp.extra>1?'s':''):'')+' · máx. '+PERICIA_BONUS_MAX+' em cada · bônus de passiva não conta</span></div>';
  for(const p of c.pericias){
    const pb=passiveBonusFor(c,p);
    const canInc=canIncreasePericia(c,p), canDec=canDecreasePericia(p);
    const incWhy=p.bonus>=PERICIA_BONUS_MAX?'Limite de '+PERICIA_BONUS_MAX+' nesta perícia':'Sem pontos sobrando';
    h+='<div class="per-row"><span class="per-name">'+esc(p.name)+
      '<span class="attr-tag">'+p.attr+
      (pb&&pb.altAttr?' / '+pb.altAttr+' (passiva)':'')+
      (pb?' · '+(pb.bonus>=0?'+':'')+pb.bonus+' de passiva':'')+'</span></span>'+
      '<span class="per-bonus-ctl">'+
      '<button class="small-btn" data-act="pericia-bonus" data-id="'+p.id+'" data-d="-1"'+(canDec?'':' disabled')+' aria-label="Diminuir bônus de '+esc(p.name)+'">−</button>'+
      '<span class="bonus">'+(p.bonus>=0?'+':'')+p.bonus+'</span>'+
      '<button class="small-btn" data-act="pericia-bonus" data-id="'+p.id+'" data-d="1"'+(canInc?'':' disabled title="'+incWhy+'"')+' aria-label="Aumentar bônus de '+esc(p.name)+'">＋</button>'+
      '<button class="small-btn" data-act="pericia-roll" data-id="'+p.id+'" aria-label="Rolar '+esc(p.name)+'">🎲</button>'+
      '</span></div>';
  }
  h+=resultBox('pericia');
  h+='</section>';

  h+='<section class="card"><h2>⚔️ Armas <button class="small-btn primary" data-act="weapon-new">＋ Arma</button></h2>';
  if(!c.weapons.length) h+='<div class="empty"><span class="empty-icon">⚔️</span>Nenhuma arma cadastrada.<br>'+
    '<button class="small-btn primary" data-act="weapon-new">＋ Cadastrar arma</button></div>';
  for(const w of c.weapons){
    const isEq=c.equippedWeaponId===w.id;
    const wper=periciaById(c,w.periciaId);
    h+='<div class="entry"><div class="head"><span class="icon-tile">'+esc(w.icon)+'</span>'+
      '<span class="grow"><b class="name">'+esc(w.name)+'</b>'+(isEq?' <span class="tag dano">equipada</span>':'')+'<br>'+
      '<span class="tag dano">💢 '+esc(w.formula)+'</span>'+
      '<span class="tag sup">🎲 '+attrValue(c,w.attr)+'d20 ('+esc(w.attr)+')</span>'+
      (wper?'<span class="tag">perícia '+esc(wper.name)+'</span>':'')+
      (w.critAt<20?'<span class="tag cd">💥 crítico '+w.critAt+'–20</span>':'')+
      (w.mp?'<span class="tag custo">'+mpCostText(c,w.mp)+'</span>':'')+'</span></div>';
    if(w.desc)h+='<p>'+esc(w.desc)+'</p>';
    h+='<div class="actions">'+
      (isEq?'<button class="small-btn primary" data-act="weapon-attack">🎲 Atacar</button>'
           :'<button class="small-btn primary" data-act="weapon-equip" data-id="'+esc(w.id)+'">Equipar</button>')+
      '<button class="small-btn" data-act="weapon-edit" data-id="'+esc(w.id)+'">✏️ Editar</button>'+
      '<button class="small-btn danger" data-act="weapon-del" data-id="'+esc(w.id)+'">Excluir</button></div>';
    if(isEq)h+=resultBox('weapon');
    h+='</div>';
  }
  h+='</section>';

  h+='<section class="card"><h2>🎒 Inventário <button class="small-btn primary" data-act="item-new">＋ Item</button></h2>';
  if(!c.items.length) h+='<div class="empty"><span class="empty-icon">🎒</span>Inventário vazio.<br>'+
    '<button class="small-btn primary" data-act="item-new">＋ Adicionar item</button></div>';
  for(const it of c.items){
    h+='<div class="entry"><div class="head"><span class="icon-tile">'+esc(it.icon||'🎒')+'</span>'+
      '<span class="grow"><b class="name">'+esc(it.name)+'</b><br>';
    if(it.formula) h+='<span class="tag dano">🎲 '+esc(it.formula)+'</span>';
    if(it.mp) h+='<span class="tag custo">'+mpCostText(c,it.mp)+'</span>';
    if(it.critAt&&it.critAt<20) h+='<span class="tag cd">💥 crítico '+it.critAt+'–20</span>';
    h+='</span></div>';
    if(it.desc) h+='<p>'+esc(it.desc)+'</p>';
    h+='<div class="actions"><button class="small-btn primary" data-act="item-use" data-id="'+it.id+'">▶ Usar / rolar'+(it.mp?' ('+mpCostText(c,it.mp)+')':'')+'</button>'+
      '<button class="small-btn" data-act="item-edit" data-id="'+it.id+'">✏️ Editar</button>'+
      '<button class="small-btn danger" data-act="item-del" data-id="'+it.id+'">Excluir</button></div>';
    h+=resultBox('item:'+it.id);
    h+='</div>';
  }
  h+='</section>';

  h+='<section class="card"><h2>💾 Backup</h2>'+
    '<div class="note">Tudo salva sozinho neste navegador (localStorage). Exporta o JSON pra guardar uma cópia ou levar pra outro aparelho — importar substitui os personagens atuais.</div>'+
    '<div class="note">'+esc(lastBackupText())+'</div>'+
    '<div class="btn-row"><button class="big ghost" data-act="export">⬇️ Exportar JSON</button>'+
    '<button class="big ghost" data-act="import">⬆️ Importar JSON</button></div>'+
    '<input type="file" id="importFile" accept="application/json,.json" hidden></section>';
  return h;
}

/* ================= aba Skills ================= */
function viewSkills(c){
  let h='<section class="card"><h2>✨ Skills <button class="small-btn primary" data-act="ability-new">＋ Skill</button></h2>';
  h+='<div class="chips">'+
    [['todas','Todas'],['magica','✨ Mágica'],['fisica','💪 Física'],['summon','🐾 Summon']]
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
  if(!list.length) h+='<div class="empty"><span class="empty-icon">🪄</span>'+
    (c.abilities.length?'Nenhuma skill nesse filtro.':'Nenhuma skill ainda.')+'<br>'+
    '<button class="small-btn primary" data-act="ability-new">＋ Criar skill</button></div>';
  for(const a of list) h+=abilityCard(c,a,{edit:true});
  h+='</section>';

  h+='<section class="card"><h2>🌿 Passivas <button class="small-btn primary" data-act="passive-new">＋ Passiva</button></h2>';
  if(!c.passives.length) h+='<div class="empty"><span class="empty-icon">🌿</span>Nenhuma passiva.<br>'+
    '<button class="small-btn primary" data-act="passive-new">＋ Criar passiva</button></div>';
  for(const p of c.passives){
    h+='<div class="entry"><div class="head"><span class="icon-tile">'+esc(p.icon||'🌿')+'</span>'+
      '<span class="grow"><b class="name">'+esc(p.name)+'</b><br><span class="tag sup">Passiva</span>';
    if(p.regen) h+='<span class="tag heal">+'+p.regen.amount+' '+(p.regen.resource==='mp'?'MP':'HP')+'/rodada'+(p.regen.condition?' · '+esc(p.regen.condition):'')+'</span>';
    if(p.periciaBonus) h+='<span class="tag buff">+'+p.periciaBonus.bonus+' '+esc(p.periciaBonus.periciaName)+(p.periciaBonus.altAttr?' · usa '+p.periciaBonus.altAttr:'')+'</span>';
    h+='</span></div>';
    if(p.desc) h+='<p>'+esc(p.desc)+'</p>';
    if(p.regen) h+='<label class="switch-row'+(p.regen.active?' on':'')+'" style="margin-top:11px"><span>Condição ativa agora'+
      (p.regen.condition?' <span class="sub">'+esc(p.regen.condition)+'</span>':'')+'</span>'+
      '<input type="checkbox" data-act-change="regen-toggle" data-id="'+p.id+'"'+(p.regen.active?' checked':'')+'></label>';
    h+='<div class="actions"><button class="small-btn" data-act="passive-edit" data-id="'+p.id+'">✏️ Editar</button>'+
      '<button class="small-btn danger" data-act="passive-del" data-id="'+p.id+'">Excluir</button></div></div>';
  }
  h+='</section>';

  h+='<section class="card"><h2>✨ Buffs reutilizáveis <button class="small-btn primary" data-act="buff-new">＋ Buff</button></h2>'+
    '<div class="note">Cadastra uma vez, liga/desliga na Sessão — buff ligado soma no acerto e no dano de skill, arma e item. Duração desconta ao passar turno. Skill de função Buff também pode gerar um efeito ao usar.</div>';
  if(!c.buffs.length) h+='<div class="empty" style="margin-top:12px"><span class="empty-icon">✨</span>Nenhum buff cadastrado.<br>'+
    '<button class="small-btn primary" data-act="buff-new">＋ Criar buff</button></div>';
  for(const b of c.buffs){
    h+='<div class="entry"><div class="head"><span class="icon-tile">'+esc(b.icon||'✨')+'</span>'+
      '<span class="grow"><b class="name">'+esc(b.name)+'</b><br>'+
      '<span class="tag '+(b.active?'buff':'')+'">'+(b.active?'🟢 ligado':'⚪ desligado')+'</span>'+
      '<span class="tag">'+esc(buffDesc(b))+'</span></span></div>'+
      '<label class="switch-row'+(b.active?' on':'')+'" style="margin-top:11px"><span>Ligado (soma nas ações)</span>'+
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
    '<div class="section-label">Toque num dado</div><div class="dice-row">'+
    [4,6,8,10,12,20,100].map(n=>'<button class="dice-btn" data-act="free-chip" data-v="1d'+n+'"><small>🎲</small>d'+n+'</button>').join('')+
    '</div>'+
    '<div class="section-label">Ou monte a fórmula</div>'+
    '<div class="formula-row"><input type="text" id="freeFormula" value="'+esc(lastResult.freeFormula||'1d20+5')+'" inputmode="text" aria-label="Fórmula de dados">'+
    '<button class="small-btn primary" data-act="free-roll">Rolar</button></div>'+
    '<div class="chips" style="margin-top:12px">'+
    ['1d20','1d20+5','2d4','2d4+5','4d20','2d6+2','1d8+1d4','1d100']
      .map(f=>'<button class="chip" data-act="free-chip" data-v="'+f+'">'+f+'</button>').join('')+'</div>';
  h+=resultBox('free');
  h+='<div class="note">Aceita <b>4d20</b>, <b>2d4+5</b>, <b>1d8+1d4</b>, <b>+5</b> fixo... Em 1d20, 20 natural é crítico e 1 natural é falha completa.</div></section>';
  h+=logCard(30);
  return h;
}

/* ================= ações de jogo ================= */
function attackWithWeapon(c){
  const w=equippedWeapon(c);
  if(!w){toast('Nenhuma arma equipada.');return}
  if(w.formula&&!parseFormula(w.formula)){toast('Fórmula de dano da arma inválida: '+w.formula);return}
  const paidMp=spendMp(c,w.mp||0); if(paidMp===false)return;
  const per=periciaById(c,w.periciaId);
  const gate=periciaGate(per,w.attr,passiveBonusFor(c,per));
  const bt=activeBuffTotals(c);
  const r=rollActionCore({attr:w.attr,attrValue:attrValue(c,w.attr),
    critAt:w.critAt||20,periciaBonus:gate.bonus,
    buffHitFlat:bt.hitFlat,buffHitDice:bt.hitDice||null,
    damageFormula:w.formula||null,buffDmgFormula:bt.dmgDice||null,buffDmgFlat:bt.dmgFlat});
  setResult('weapon',actionResultHtml((w.icon||'⚔️')+' '+w.name,r,per?gate.msg:'',
    {base:w.mp||0,paid:paidMp},c));
  log(c.name+' · '+w.name+': acerto '+r.hitTotal+
    (r.isCrit?' CRÍTICO':'')+(r.isFail?' FALHA COMPLETA':'')+
    (r.damage?' · dano '+r.damage.total:''));
  render();
}
function useAbility(c,a){
  if(a.cooldownLeft>0){toast(a.name+' em cooldown por '+a.cooldownLeft+' rodada(s)');return}
  /* valida tudo ANTES de gastar MP/cooldown */
  const isHeal=(a.functions||[]).includes('Heal');
  if(a.formula&&!parseFormula(a.formula)){toast('Fórmula inválida: '+a.formula);return}
  for(const e of (a.effects||[]))
    if(e.formula&&!parseFormula(e.formula)){toast('Fórmula do efeito extra inválida: '+e.formula);return}
  const bt=activeBuffTotals(c); /* buffs já ligados; o buff gerado por esta skill não entra nela mesma */
  const paidMp=spendMp(c,a.mp||0); if(paidMp===false) return;
  if(a.cooldown) a.cooldownLeft=a.cooldown;
  const parts=[];
  let hitFailed=false;
  if(a.formula){
    if(isHeal){
      const r=rollFormula(a.formula);
      if(r){const before=c.hp;c.hp=Math.min(c.hpMax,c.hp+r.total);
        parts.push('💚 Cura: '+esc(formulaText(r))+' = <span class="tot">'+r.total+'</span> (HP '+before+' → '+c.hp+')');
        log(c.name+' · '+a.name+': curou '+r.total);}
    }else{
      const per=periciaById(c,a.periciaId);
      const gate=periciaGate(per,a.attr||'',passiveBonusFor(c,per));
      const r=rollActionCore({attr:a.attr,attrValue:attrValue(c,a.attr),
        critAt:a.critAt||20,periciaBonus:gate.bonus,
        buffHitFlat:bt.hitFlat,buffHitDice:bt.hitDice||null,
        damageFormula:a.formula,buffDmgFormula:bt.dmgDice||null,buffDmgFlat:bt.dmgFlat});
      hitFailed=r.isFail;
      parts.push(actionResultHtml(a.name,r,per?gate.msg:'',0));
      log(c.name+' · '+a.name+': acerto '+r.hitTotal+(r.isCrit?' CRÍTICO':'')+(r.isFail?' FALHA COMPLETA':'')+(r.damage?' · dano '+r.damage.total:''));
    }
  }
  /* skill de Buff gera/ativa efeito reutilizável (depois da rolagem) */
  if((a.functions||[]).includes('Buff')&&a.buffEffect&&a.buffEffect.name){
    let b=c.buffs.find(x=>x.name===a.buffEffect.name);
    if(!b){b=Object.assign({id:uid(),icon:'✨',durationLeft:a.buffEffect.duration||0,active:true},a.buffEffect);c.buffs.push(b)}
    else{b.active=true; if(b.duration>0)b.durationLeft=b.duration}
    parts.push('✨ Buff <b>'+esc(b.name)+'</b> ligado'+(b.duration>0?' por '+b.duration+' rodadas':'')+'.');
  }
  if(hitFailed&&(a.effects||[]).length)
    parts.push('<span class="note">Efeitos extras não aplicaram (falha completa).</span>');
  else for(const e of (a.effects||[])){
    let line=esc(effectSummary(e));
    if(e.formula&&(e.type==='dot'||e.type==='cura'||e.type==='debuff')){
      const er=rollFormula(e.formula);
      if(er){
        line+=' → 🎲 '+esc(formulaText(er))+' = <b>'+er.total+'</b>'+(e.type==='dot'?'/rodada':'');
        if(e.type==='cura'){const before=c.hp;c.hp=Math.min(c.hpMax,c.hp+er.total);
          line+=' (HP '+before+' → '+c.hp+')'}
      }
    }
    parts.push(line);
  }
  if(!parts.length) parts.push('▶ <b>'+esc(a.icon||'')+' '+esc(a.name)+'</b> usada.'+(a.duration?' Duração: '+esc(a.duration)+'.':''));
  if(a.mp||a.cooldown) parts.push('<span class="note">'+
    [a.mp?mpPaidText(c,a.mp,paidMp):'',a.cooldown?'cooldown '+a.cooldown+' rodadas':''].filter(Boolean).join(' · ')+'</span>');
  setResult('ability:'+a.id,parts.join('<br>'));
  if(!a.formula) log(c.name+' usou '+a.name+(a.mp?' ('+mpPaidText(c,a.mp,paidMp)+')':''));
  render();
}
function passTurn(c){
  c.round++;
  const notes=[];
  for(const a of c.abilities){
    if(a.cooldownLeft>0){a.cooldownLeft--;
      notes.push(a.name+' cooldown −1'+(a.cooldownLeft===0?' (pronta!)':' ('+a.cooldownLeft+')'))}
    if(a.kind==='summon'&&a.summon&&a.summon.duration>0&&a.summon.inField.length){
      const icon=a.summon.icon||a.icon||'🐺', mName=a.summon.minionName||a.name;
      a.summon.inField.forEach(m=>{if(m.roundsLeft!=null)m.roundsLeft--});
      const gone=a.summon.inField.filter(m=>m.roundsLeft!=null&&m.roundsLeft<=0).length;
      a.summon.inField=a.summon.inField.filter(m=>m.roundsLeft==null||m.roundsLeft>0);
      if(gone) notes.push(icon+' '+gone+' '+mName+' sumiu (fim da duração)');
      else if(a.summon.inField.length) notes.push(icon+' '+mName+' −1 rodada de duração');
    }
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
  clearActionResults(); /* resultado da rodada anterior sai da tela; histórico guarda */
  lastResult.turn='Rodada '+c.round+': '+(notes.length?notes.join(' · '):'nada pra descontar.');
  log(c.name+' passou pra rodada '+c.round);
  render();
}
function rollFree(c,formula){
  const f=(formula||'').trim();
  lastResult.freeFormula=f;
  const r=rollFormula(f);
  if(!r){setResult('free','⚠️ Fórmula inválida. Ex.: 2d4+5, 4d20, +5');render();return}
  let extra='';
  const terms=parseFormula(f);
  if(terms.length===1&&terms[0].type==='dice'&&terms[0].q===1&&terms[0].sides===20){
    const nat=r.parts[0].rolls[0];
    if(nat===20) extra='<br><span class="crit">💥 20 NATURAL — crítico!</span>';
    if(nat===1) extra='<br><span class="fail">💀 1 NATURAL — falha completa!</span>';
  }
  setResult('free','<b class="result-title">🎲 '+esc(f)+'</b>'+esc(formulaText(r))+' = <span class="tot">'+r.total+'</span>'+extra);
  log(c.name+' · rolador livre '+f+' = '+r.total);
  render();
}

/* ================= modal / formulários =================
   Todos os editores seguem a linguagem do editor de magia: seções claras,
   chips tocáveis, ícone escolhível, prévia ao vivo e ações fixas embaixo. */
let modalOnClose=null;
function closeForm(){
  document.getElementById('modalWrap').hidden=true;
  const f=modalOnClose; modalOnClose=null;
  if(f)f();
}
function modalShell(title,bodyHtml,opts){
  opts=opts||{};
  document.getElementById('modalTitle').textContent=title;
  const form=document.getElementById('modalForm');
  form.innerHTML=bodyHtml+
    '<div class="modal-actions sticky-actions">'+
    '<button type="button" class="big ghost" id="modalCancel">'+esc(opts.cancelLabel||'Cancelar')+'</button>'+
    (opts.onDelete?'<button type="button" class="big danger-ghost" id="modalDelete">'+esc(opts.deleteLabel||'Excluir')+'</button>':'')+
    '<button type="submit" class="big'+(opts.danger?' danger-ghost':'')+'">'+esc(opts.saveLabel||'Salvar')+'</button></div>';
  document.getElementById('modalWrap').hidden=false;
  document.getElementById('modalCancel').onclick=closeForm;
  const del=document.getElementById('modalDelete');
  if(del)del.onclick=()=>{closeForm();opts.onDelete()};
  return form;
}
function confirmModal(title,msg,confirmLabel,onYes,onCancel){
  const form=modalShell(title,'<div class="confirm-msg">'+esc(msg)+'</div>',
    {saveLabel:confirmLabel||'Confirmar',danger:true});
  form.oninput=null; form.onclick=null;
  if(onCancel)document.getElementById('modalCancel').onclick=()=>{closeForm();onCancel()};
  form.onsubmit=e=>{e.preventDefault();closeForm();onYes()};
}
function fieldVal(form,name){
  const el=form.elements[name];
  return el?el.value:undefined;
}
function fieldNum(form,name,fb){
  const v=fieldVal(form,name);
  return v===undefined||v===''?fb:+v;
}

function charPreviewHtml(d){
  const icon=(d.iconCustom&&d.iconCustom.trim())||d.icon||'⚔️';
  return '<div class="entry preview-entry"><div class="hero" style="margin:0">'+
    (d.photo?'<img src="'+esc(d.photo)+'" alt="">':'<div class="avatar-fallback">'+esc(icon)+'</div>')+
    '<div><h3>'+esc(d.name||'Novo personagem')+'<span class="level-badge">Nv. '+esc(d.level||1)+'</span></h3>'+
    '<div class="sub">'+[esc(d.classe),esc(d.race),d.player?'jogador: '+esc(d.player):'']
      .filter(Boolean).join(' · ')+'</div>'+
    '<div style="margin-top:7px"><span class="tag dano">❤️ '+esc(d.hp)+'/'+esc(d.hpMax)+'</span>'+
    '<span class="tag sup">🔵 '+esc(d.mp)+'/'+esc(d.mpMax)+'</span>'+
    '<span class="tag custo">🌀 ECO '+esc(ecoOf(d))+'</span></div></div></div></div>';
}
function editChar(c,isNew){
  const d=Object.assign({},c,{iconCustom:''});
  const savedAccent=c.accent||'#8b5cf6';
  function read(form){
    const v=n=>fieldVal(form,n);
    if(v('name')!==undefined)d.name=v('name').trim();
    if(v('iconCustom')!==undefined)d.iconCustom=v('iconCustom');
    if(v('player')!==undefined)d.player=v('player').trim();
    if(v('classe')!==undefined)d.classe=v('classe').trim();
    if(v('level')!==undefined)d.level=Math.max(1,fieldNum(form,'level',1));
    if(v('race')!==undefined)d.race=v('race').trim();
    if(v('age')!==undefined)d.age=v('age').trim();
    if(v('gender')!==undefined)d.gender=v('gender').trim();
    if(v('photo')!==undefined)d.photo=v('photo').trim();
    for(const k of ['hp','hpMax','mp','mpMax','armor','initiative'])
      if(v(k)!==undefined)d[k]=fieldNum(form,k,0);
    if(v('eco')!==undefined)d.eco=Math.max(0,fieldNum(form,'eco',0));
    if(v('accentColor')!==undefined&&v('accentColor'))d.accent=v('accentColor');
  }
  function body(){
    return '<div id="chPreview">'+charPreviewHtml(d)+'</div>'+
    '<section class="form-section"><h3>🪪 Identidade</h3>'+
      '<label class="f">Nome</label><input type="text" name="name" value="'+esc(d.name)+'" placeholder="Nome do personagem">'+
      '<label class="f">Ícone (quando não tem foto)</label>'+iconGridHtml(CHAR_ICONS,d.icon,'pick-charicon')+
      '<input type="text" name="iconCustom" value="'+esc(d.iconCustom||'')+'" placeholder="…ou digita outro emoji aqui" maxlength="8">'+
      '<div class="grid2"><div><label class="f">Jogador</label><input type="text" name="player" value="'+esc(d.player||'')+'"></div>'+
      '<div><label class="f">Classe</label><input type="text" name="classe" value="'+esc(d.classe||'')+'" placeholder="Ilusionista, Invocador..."></div>'+
      '<div><label class="f">Nível</label><input type="number" name="level" min="1" value="'+esc(d.level)+'" inputmode="numeric"></div>'+
      '<div><label class="f">Raça</label><input type="text" name="race" value="'+esc(d.race||'')+'"></div>'+
      '<div><label class="f">Idade</label><input type="text" name="age" value="'+esc(d.age||'')+'"></div>'+
      '<div><label class="f">Gênero</label><input type="text" name="gender" value="'+esc(d.gender||'')+'"></div></div></section>'+
    '<section class="form-section"><h3>⚔️ Combate</h3>'+
      '<div class="grid2"><div><label class="f">❤️ HP atual</label><input type="number" name="hp" value="'+esc(d.hp)+'" inputmode="numeric"></div>'+
      '<div><label class="f">❤️ HP máximo</label><input type="number" name="hpMax" value="'+esc(d.hpMax)+'" inputmode="numeric"></div>'+
      '<div><label class="f">🔵 MP atual</label><input type="number" name="mp" value="'+esc(d.mp)+'" inputmode="numeric"></div>'+
      '<div><label class="f">🔵 MP máximo</label><input type="number" name="mpMax" value="'+esc(d.mpMax)+'" inputmode="numeric"></div>'+
      '<div><label class="f">🌀 ECO (reduz o custo de MP de tudo)</label><input type="number" name="eco" min="0" value="'+esc(ecoOf(d))+'" inputmode="numeric"></div>'+
      '<div><label class="f">🛡️ Armadura</label><input type="number" name="armor" value="'+esc(d.armor)+'" inputmode="numeric"></div>'+
      '<div><label class="f">⚡ Iniciativa</label><input type="number" name="initiative" value="'+esc(d.initiative)+'" inputmode="numeric"></div></div></section>'+
    '<section class="form-section"><h3>🎨 Aparência</h3>'+
      '<label class="f">Foto (URL da imagem, opcional)</label>'+
      '<input type="url" name="photo" value="'+esc(d.photo||'')+'" placeholder="https://...">'+
      '<div class="note">Foto por URL: upload estouraria o armazenamento do navegador.</div>'+
      '<label class="f">Cor de destaque</label><div class="swatch-row">'+
      ACCENTS.map(a=>'<button type="button" class="swatch'+(d.accent===a?' on':'')+'" style="background:'+a+';color:'+a+'" data-pick-accent="'+a+'" aria-label="Cor '+a+'">'+(d.accent===a?'<span style="color:#fff">✓</span>':'')+'</button>').join('')+
      '</div><label class="f">…ou cor personalizada</label>'+
      '<input type="color" name="accentColor" value="'+esc(/^#[0-9a-f]{6}$/i.test(d.accent||'')?d.accent:'#8b5cf6')+'"></section>';
  }
  function paint(){
    const form=modalShell(isNew?'Novo personagem':'Editar personagem',body(),
      isNew?{}:{deleteLabel:'🗑️ Excluir',onDelete:()=>deleteChar(c,()=>editChar(c,false))});
    form.oninput=()=>{
      read(form);
      document.documentElement.style.setProperty('--accent',d.accent||savedAccent);
      const pv=document.getElementById('chPreview');
      if(pv)pv.innerHTML=charPreviewHtml(d);
    };
    form.onclick=e=>{
      const btn=e.target.closest('button'); if(!btn)return;
      read(form);
      if(btn.dataset.pickCharicon){d.icon=btn.dataset.pickCharicon;d.iconCustom='';paint()}
      else if(btn.dataset.pickAccent){
        d.accent=btn.dataset.pickAccent;
        document.documentElement.style.setProperty('--accent',d.accent);
        paint();
      }
    };
    form.onsubmit=e=>{
      e.preventDefault(); read(form);
      const iconCustom=d.iconCustom; delete d.iconCustom;
      if(iconCustom&&iconCustom.trim())d.icon=iconCustom.trim();
      Object.assign(c,d);
      c.eco=ecoOf(c);
      if(!c.name)c.name='Sem nome';
      modalOnClose=null;
      if(isNew){state.chars.push(c);state.activeId=c.id;resetResults()}
      closeForm(); render(); toast(isNew?'Personagem criado!':'Personagem salvo.');
    };
  }
  modalOnClose=()=>document.documentElement.style.setProperty('--accent',savedAccent);
  paint();
  const first=document.querySelector('#modalForm input[name="name"]');
  if(first)setTimeout(()=>first.focus(),60);
}
const attrOptions=()=>ATTRS.map(([k,n])=>[k,k+' · '+n]);
const periciaOptions=c=>[['','Nenhuma']].concat(c.pericias.map(p=>[p.id,p.name+' +'+p.bonus+' ('+p.attr+')']));

/* ================= editor de skill/magia (construtor dinâmico) ================= */
function abilityDraft(a){
  const base=a?JSON.parse(JSON.stringify(a)):{id:uid(),name:'',icon:'✨',kind:'skill',
    nature:'magica',element:'',functions:['Dano'],mp:0,range:'',duration:'',
    cooldown:0,cooldownLeft:0,formula:'',attr:'INT',periciaId:'',critAt:20,desc:'',
    effects:[],buffEffect:null,
    summon:{icon:'🕷️',minionName:'',max:3,hpMax:6,hitBonus:0,hitFormula:'1d20+2',
      damageFormula:'1d6',critAt:20,duration:0,special:'',inField:[]}};
  normalizeAbility(base);
  if(!base.summon) base.summon={icon:'🕷️',minionName:'',max:3,hpMax:6,hitBonus:0,
    hitFormula:'1d20+2',damageFormula:'1d6',critAt:20,duration:0,special:'',inField:[]};
  if(!base.buffEffect) base.buffEffect={name:'',hitFlat:0,hitDice:'',dmgFlat:0,dmgDice:'',duration:0};
  base.iconCustom=''; base.summon.iconCustom='';
  return base;
}
function draftIcon(d){return (d.iconCustom&&d.iconCustom.trim())||d.icon||'✨'}
function draftSummonIcon(d){return (d.summon.iconCustom&&d.summon.iconCustom.trim())||d.summon.icon||'🐺'}
function abilityPreviewHtml(c,d){
  const t=Object.assign({},d,{icon:draftIcon(d),
    summon:Object.assign({},d.summon,{icon:draftSummonIcon(d)})});
  let h='<div class="entry preview-entry"><div class="head"><b class="name">'+
    esc(t.icon)+' '+esc(t.name||'Nova magia')+'</b><span class="tag">prévia</span></div>'+tagsHtml(c,t);
  const meta=[];
  if(t.kind==='summon'){
    meta.push(draftSummonIcon(d)+' '+(t.summon.minionName||'Minion')+' · ataque '+(t.summon.hitFormula||'—')+
      ' · dano '+(t.summon.damageFormula||'—')+' · HP '+t.summon.hpMax+' · lim. '+t.summon.max+
      (t.summon.critAt<20?' · crítico '+t.summon.critAt+'–20':'')+
      (t.summon.duration>0?' · dura '+t.summon.duration+' rodadas':''));
    if(t.summon.special) meta.push(t.summon.special);
  }else{
    if(t.formula) meta.push('rolagem '+t.formula);
    if(t.attr) meta.push('atributo '+t.attr);
    const per=periciaById(c,t.periciaId); if(per) meta.push('perícia '+per.name);
    if(t.critAt<20) meta.push('crítico '+t.critAt+'–20');
    if((t.functions||[]).includes('Buff')&&t.buffEffect&&t.buffEffect.name)
      meta.push('gera buff: '+t.buffEffect.name);
  }
  if(t.range) meta.push('alcance '+t.range);
  if(t.duration) meta.push('duração '+t.duration);
  if(t.cooldown) meta.push('cooldown '+t.cooldown);
  if(meta.length) h+='<p class="meta">'+esc(meta.join(' · '))+'</p>';
  if(t.desc) h+='<p>'+esc(t.desc)+'</p>';
  return h+'</div>';
}
function iconGridHtml(icons,current,attr){
  return '<div class="icon-grid">'+icons.map(i=>
    '<button type="button" class="icon-pick'+(i===current?' on':'')+'" data-'+attr+'="'+esc(i)+
    '" aria-label="Ícone '+esc(i)+'">'+esc(i)+'</button>').join('')+'</div>';
}
function pickChipsHtml(options,current,attr){
  return '<div class="chips pick-chips">'+options.map(([v,n])=>
    '<button type="button" class="chip'+(v===current?' on':'')+'" data-'+attr+'="'+esc(v)+'">'+esc(n)+'</button>').join('')+'</div>';
}
function effectRowHtml(e,i){
  return '<div class="effect-row" data-effect-row="'+i+'">'+
    '<div class="effect-head"><b>'+esc(effectTypeLabel(e.type))+'</b>'+
    '<button type="button" class="small-btn danger" data-effect-del="'+i+'">Remover</button></div>'+
    '<div class="grid2"><div><label class="f">Tipo</label><select name="effType'+i+'">'+
      EFFECT_TYPES.map(([v,n])=>'<option value="'+v+'"'+(e.type===v?' selected':'')+'>'+esc(n)+'</option>').join('')+
    '</select></div>'+
    '<div><label class="f">Nome do efeito</label><input type="text" name="effName'+i+'" value="'+esc(e.name)+'" placeholder="Ex.: Veneno, Lentidão..."></div></div>'+
    '<div class="grid3"><div><label class="f">Fórmula</label><input type="text" name="effFormula'+i+'" value="'+esc(e.formula)+'" placeholder="1d4"></div>'+
    '<div><label class="f">Duração (rodadas)</label><input type="number" name="effDuration'+i+'" min="0" value="'+e.duration+'" inputmode="numeric"></div>'+
    '<div><label class="f">DT / teste</label><input type="text" name="effDt'+i+'" value="'+esc(e.dt)+'" placeholder="Fortitude DT 10+INT"></div></div>'+
    '<label class="f">Detalhe (opcional)</label><input type="text" name="effText'+i+'" value="'+esc(e.text)+
    '" placeholder="Ex.: acumulável, causa lentidão..."></div>';
}
function abilityEditorHtml(c,d){
  const isSummon=d.kind==='summon';
  const funcs=d.functions||[];
  let h='<div id="abPreview">'+abilityPreviewHtml(c,d)+'</div>';

  h+='<section class="form-section"><h3>🪪 Identidade</h3>'+
    '<label class="f">Nome da magia / skill</label>'+
    '<input type="text" name="name" value="'+esc(d.name)+'" placeholder="Ex.: Toxic Bite, Summon Aranha...">'+
    '<label class="f">Ícone</label>'+iconGridHtml(SKILL_ICONS,d.icon,'pick-icon')+
    '<input type="text" name="iconCustom" value="'+esc(d.iconCustom||'')+'" placeholder="…ou digita outro emoji aqui" maxlength="8">'+
    '<label class="f">Tipo</label>'+
    pickChipsHtml([['skill','✨ Magia / skill normal'],['summon','🐾 Summon (invocação)']],d.kind,'pick-kind')+
    '</section>';

  h+='<section class="form-section"><h3>🌌 Natureza e função</h3>'+
    '<label class="f">Natureza</label>'+
    pickChipsHtml([['magica','✨ Mágica'],['fisica','💪 Física']],d.nature,'pick-nature')+
    '<label class="f">Elemento / escola</label>'+
    '<input type="text" name="element" value="'+esc(d.element||'')+'" placeholder="Veneno, Ilusão, Fogo, Planta...">'+
    '<label class="f">Função (pode marcar várias)</label><div class="chips pick-chips">'+
    FUNCOES.map(f=>'<button type="button" class="chip'+(funcs.includes(f)?' on':'')+
      '" data-pick-func="'+esc(f)+'">'+(funcs.includes(f)?'✓ ':'')+esc(f)+'</button>').join('')+
    '</div></section>';

  h+='<section class="form-section"><h3>🔵 Custo e uso</h3>'+
    '<div class="grid3"><div><label class="f">Custo de MP'+(isSummon?' por invocação':'')+'</label>'+
    '<input type="number" name="mp" min="0" value="'+(+d.mp||0)+'" inputmode="numeric"></div>'+
    '<div><label class="f">Alcance</label><input type="text" name="range" value="'+esc(d.range||'')+'" placeholder="Toque, 9m, Local..."></div>'+
    '<div><label class="f">Cooldown (rodadas)</label><input type="number" name="cooldown" min="0" value="'+(+d.cooldown||0)+'" inputmode="numeric"></div></div>'+
    '<div class="note" id="abEcoNote">'+(d.mp?'Custo pra você: <b>'+mpCostText(c,d.mp)+'</b>':'Sem custo de MP.')+'</div>'+
    (isSummon?'':'<label class="f">Duração</label><input type="text" name="duration" value="'+esc(d.duration||'')+'" placeholder="Instantânea, 3 rodadas, cena...">')+
    '</section>';

  if(isSummon){
    const s=d.summon;
    h+='<section class="form-section"><h3>'+esc(draftSummonIcon(d))+' Summon</h3>'+
      '<label class="f">Ícone do minion</label>'+iconGridHtml(SUMMON_ICONS,s.icon,'pick-sumicon')+
      '<input type="text" name="sumIconCustom" value="'+esc(s.iconCustom||'')+'" placeholder="…ou digita outro emoji aqui" maxlength="8">'+
      '<div class="grid2"><div><label class="f">Nome do minion</label>'+
      '<input type="text" name="sumMinionName" value="'+esc(s.minionName||'')+'" placeholder="Ex.: Aranha, Planta..."></div>'+
      '<div><label class="f">Limite em campo</label><input type="number" name="sumMax" min="1" value="'+s.max+'" inputmode="numeric"></div></div>'+
      '<div class="grid2"><div><label class="f">HP de cada um</label><input type="number" name="sumHp" min="1" value="'+s.hpMax+'" inputmode="numeric"></div>'+
      '<div><label class="f">Duração (rodadas, 0 = até cair)</label><input type="number" name="sumDuration" min="0" value="'+s.duration+'" inputmode="numeric"></div></div>'+
      '<div class="grid3"><div><label class="f">🎲 Ataque do summon</label>'+
      '<input type="text" name="sumHitFormula" value="'+esc(s.hitFormula||'')+'" placeholder="2d20+2"></div>'+
      '<div><label class="f">💢 Dano de cada ataque</label>'+
      '<input type="text" name="sumDmg" value="'+esc(s.damageFormula||'')+'" placeholder="1d4+1"></div>'+
      '<div><label class="f">Crítico a partir de</label><input type="number" name="sumCritAt" min="2" max="20" value="'+s.critAt+'" inputmode="numeric"></div></div>'+
      '<div class="note">A fórmula de ataque manda: <b>2d20+2</b> = dois ataques por minion, cada um com seu crítico (dano duplicado) e seu 1 natural. <b>1d20+5</b> = um ataque só.</div>'+
      '<label class="f">Efeito especial do minion (opcional)</label>'+
      '<input type="text" name="sumSpecial" value="'+esc(s.special||'')+'" placeholder="Ex.: teia causa lentidão por 1 rodada ao acertar">'+
      '</section>';
  }else{
    const be=d.buffEffect||{name:'',hitFlat:0,hitDice:'',dmgFlat:0,dmgDice:'',duration:0};
    h+='<section class="form-section"><h3>🎲 Efeito</h3>'+
      '<div class="grid2"><div><label class="f">'+(funcs.includes('Heal')?'Fórmula de cura':'Fórmula de dano / efeito')+' (vazio se não rola)</label>'+
      '<input type="text" name="formula" value="'+esc(d.formula||'')+'" placeholder="3d6, 2d4+5..."></div>'+
      '<div><label class="f">Crítico a partir de (20 = padrão)</label><input type="number" name="critAt" min="2" max="20" value="'+d.critAt+'" inputmode="numeric"></div></div>'+
      '<label class="f">Atributo da ação (define quantos d20 rolam — vale o maior)</label>'+
      pickChipsHtml(ATTRS.map(([k])=>[k,k+' · '+attrValue(c,k)+'d20']),d.attr,'pick-attr')+
      '<label class="f">Perícia associada (só vale se o atributo bater)</label><select name="periciaId">'+
      periciaOptions(c).map(([v,n])=>'<option value="'+esc(v)+'"'+(String(d.periciaId)===String(v)?' selected':'')+'>'+esc(n)+'</option>').join('')+
      '</select>';
    if(funcs.includes('Heal'))
      h+='<div class="note">💚 Função Heal: ao usar, a fórmula rola e cura direto no seu HP.</div>';
    if(funcs.includes('Buff')){
      h+='<div class="sub-section"><b>✨ Buff gerado ao usar</b>'+
        '<label class="f">Nome do efeito</label><input type="text" name="buffName" value="'+esc(be.name)+'" placeholder="Ex.: Disfarçado (+3 Furtividade)">'+
        '<div class="grid2"><div><label class="f">Bônus fixo no acerto</label><input type="number" name="buffHitFlat" value="'+(+be.hitFlat||0)+'" inputmode="numeric"></div>'+
        '<div><label class="f">Dado extra no acerto</label><input type="text" name="buffHitDice" value="'+esc(be.hitDice||'')+'" placeholder="1d4"></div>'+
        '<div><label class="f">Bônus fixo no dano</label><input type="number" name="buffDmgFlat" value="'+(+be.dmgFlat||0)+'" inputmode="numeric"></div>'+
        '<div><label class="f">Dado extra no dano</label><input type="text" name="buffDmgDice" value="'+esc(be.dmgDice||'')+'" placeholder="1d4"></div></div>'+
        '<label class="f">Duração do buff (rodadas, 0 = sem duração)</label><input type="number" name="buffDuration" min="0" value="'+(+be.duration||0)+'" inputmode="numeric"></div>';
    }
    h+='</section>';
  }

  h+='<section class="form-section"><h3>➕ Efeitos extras</h3>'+
    '<div class="note">Pra combinar efeitos: dano + veneno contínuo, acerto + lentidão, cura + buff...</div>'+
    '<div id="abEffects">'+(d.effects||[]).map((e,i)=>effectRowHtml(e,i)).join('')+'</div>'+
    '<button type="button" class="small-btn primary" data-effect-add="1" style="margin-top:10px">＋ Adicionar efeito extra</button>'+
    '</section>';

  h+='<section class="form-section"><h3>📝 Descrição</h3>'+
    '<textarea name="desc" placeholder="Como a magia funciona, regras especiais, sabor...">'+esc(d.desc||'')+'</textarea>'+
    '</section>';
  return h;
}
function readAbilityDraft(form,d){
  const v=n=>{const el=form.elements[n];return el?el.value:undefined};
  const num=(n,fb)=>{const x=v(n);return x===undefined||x===''?fb:+x};
  if(v('name')!==undefined)d.name=v('name').trim();
  if(v('iconCustom')!==undefined)d.iconCustom=v('iconCustom');
  if(v('element')!==undefined)d.element=v('element').trim();
  if(v('mp')!==undefined)d.mp=Math.max(0,num('mp',0));
  if(v('range')!==undefined)d.range=v('range').trim();
  if(v('cooldown')!==undefined)d.cooldown=Math.max(0,num('cooldown',0));
  if(v('duration')!==undefined)d.duration=v('duration').trim();
  if(v('formula')!==undefined)d.formula=v('formula').trim();
  if(v('critAt')!==undefined)d.critAt=Math.min(20,Math.max(2,num('critAt',20)));
  if(v('periciaId')!==undefined)d.periciaId=v('periciaId');
  if(v('desc')!==undefined)d.desc=v('desc').trim();
  if(v('buffName')!==undefined){
    d.buffEffect={name:v('buffName').trim(),hitFlat:num('buffHitFlat',0),
      hitDice:(v('buffHitDice')||'').trim(),dmgFlat:num('buffDmgFlat',0),
      dmgDice:(v('buffDmgDice')||'').trim(),duration:Math.max(0,num('buffDuration',0))};
  }
  const s=d.summon;
  if(v('sumIconCustom')!==undefined)s.iconCustom=v('sumIconCustom');
  if(v('sumMinionName')!==undefined)s.minionName=v('sumMinionName').trim();
  if(v('sumMax')!==undefined)s.max=Math.max(1,num('sumMax',1));
  if(v('sumHp')!==undefined)s.hpMax=Math.max(1,num('sumHp',1));
  if(v('sumDuration')!==undefined)s.duration=Math.max(0,num('sumDuration',0));
  if(v('sumHitFormula')!==undefined)s.hitFormula=v('sumHitFormula').trim();
  if(v('sumDmg')!==undefined)s.damageFormula=v('sumDmg').trim();
  if(v('sumCritAt')!==undefined)s.critAt=Math.min(20,Math.max(2,num('sumCritAt',20)));
  if(v('sumSpecial')!==undefined)s.special=v('sumSpecial').trim();
  const rows=form.querySelectorAll('[data-effect-row]');
  if(rows.length||form.querySelector('#abEffects')){
    d.effects=Array.from(rows).map((row,i)=>normalizeEffect({
      id:(d.effects[i]&&d.effects[i].id)||uid(),
      type:v('effType'+i),name:(v('effName'+i)||'').trim(),
      formula:(v('effFormula'+i)||'').trim(),
      duration:Math.max(0,num('effDuration'+i,0)),
      dt:(v('effDt'+i)||'').trim(),text:(v('effText'+i)||'').trim()
    })).filter(Boolean);
  }
  return d;
}
function editAbility(c,a){
  const isNew=!a;
  const d=abilityDraft(a);
  const form=document.getElementById('modalForm');
  function paint(){
    modalShell(isNew?'Nova magia / skill':'Editar magia / skill',abilityEditorHtml(c,d),
      isNew?{}:{onDelete:()=>confirmModal('Excluir skill',
        'Excluir a skill '+d.name+' de vez?','Excluir',()=>{
          c.abilities=c.abilities.filter(x=>x.id!==d.id);render();},
        ()=>editAbility(c,a))});
  }
  paint();
  form.oninput=()=>{
    readAbilityDraft(form,d);
    const pv=document.getElementById('abPreview');
    if(pv)pv.innerHTML=abilityPreviewHtml(c,d);
    const eco=document.getElementById('abEcoNote');
    if(eco)eco.innerHTML=d.mp?'Custo pra você: <b>'+mpCostText(c,d.mp)+'</b>':'Sem custo de MP.';
  };
  form.onclick=e=>{
    const btn=e.target.closest('button'); if(!btn)return;
    const ds=btn.dataset;
    let structural=false;
    readAbilityDraft(form,d);
    if(ds.pickIcon){d.icon=ds.pickIcon;d.iconCustom='';structural=true}
    else if(ds.pickSumicon){d.summon.icon=ds.pickSumicon;d.summon.iconCustom='';structural=true}
    else if(ds.pickKind){d.kind=ds.pickKind;structural=true}
    else if(ds.pickNature){d.nature=ds.pickNature;structural=true}
    else if(ds.pickAttr){d.attr=ds.pickAttr;structural=true}
    else if(ds.pickFunc){
      const i=d.functions.indexOf(ds.pickFunc);
      if(i>=0)d.functions.splice(i,1); else d.functions.push(ds.pickFunc);
      structural=true;
    }
    else if(ds.effectAdd){
      d.effects.push(normalizeEffect({type:'dot',name:'',formula:'',duration:0,dt:'',text:''}));
      structural=true;
    }
    else if(ds.effectDel!==undefined&&ds.effectDel!==''){
      d.effects.splice(+ds.effectDel,1);structural=true;
    }
    if(structural)paint();
  };
  form.onsubmit=e=>{
    e.preventDefault();
    readAbilityDraft(form,d);
    if(!d.name){toast('Dá um nome pra magia.');return}
    if(d.kind!=='summon'&&d.formula&&!parseFormula(d.formula)){
      toast('Fórmula de efeito inválida: '+d.formula);return}
    if(d.kind==='summon'){
      if(!parseHitFormula(d.summon.hitFormula)){
        toast('Ataque do summon inválido: usa algo tipo 2d20+2 ou 1d20+5.');return}
      if(d.summon.damageFormula&&!parseFormula(d.summon.damageFormula)){
        toast('Dano do summon inválido: '+d.summon.damageFormula);return}
    }
    for(const ef of d.effects){
      if(ef.formula&&!parseFormula(ef.formula)){
        toast('Fórmula do efeito extra inválida: '+ef.formula);return}
    }
    if(d.buffEffect&&(d.buffEffect.hitDice&&!parseFormula(d.buffEffect.hitDice)||
        d.buffEffect.dmgDice&&!parseFormula(d.buffEffect.dmgDice))){
      toast('Dado extra do buff inválido.');return}
    const hit=parseHitFormula(d.summon.hitFormula);
    const saved={
      id:d.id,name:d.name,icon:draftIcon(d),kind:d.kind,nature:d.nature,
      element:d.element,functions:d.functions.slice(),mp:d.mp,range:d.range,
      duration:d.duration,cooldown:d.cooldown,cooldownLeft:d.cooldownLeft||0,
      formula:d.formula,attr:d.attr,periciaId:d.periciaId,critAt:d.critAt,
      desc:d.desc,
      effects:d.effects.filter(ef=>ef.name||ef.formula||ef.dt||ef.text),
      buffEffect:(d.functions.includes('Buff')&&d.buffEffect&&d.buffEffect.name)?d.buffEffect:null,
      summon:{icon:draftSummonIcon(d),
        minionName:d.summon.minionName||d.name,
        max:d.summon.max,hpMax:d.summon.hpMax,
        hitBonus:hit?hit.bonus:0,hitFormula:d.summon.hitFormula,
        damageFormula:d.summon.damageFormula||'1d6',critAt:d.summon.critAt,
        duration:d.summon.duration,special:d.summon.special,
        inField:(d.summon.inField||[]).slice(0,d.summon.max)}
    };
    normalizeAbility(saved);
    if(isNew)c.abilities.push(saved);
    else{const i=c.abilities.findIndex(x=>x.id===saved.id);
      if(i>=0)c.abilities[i]=saved; else c.abilities.push(saved);}
    closeForm();render();toast('Skill salva!');
  };
  const first=form.querySelector('input[name="name"]');
  if(first)setTimeout(()=>first.focus(),60);
}
function editPassive(c,p){
  const isNew=!p;
  const orig=p;
  const d=p?JSON.parse(JSON.stringify(p))
    :{id:uid(),name:'',icon:'🌿',desc:'',regen:null,periciaBonus:null};
  if(!d.icon)d.icon='🌿';
  d.iconCustom='';
  if(!d.regen)d.regen={resource:'mp',amount:0,condition:'',active:true};
  if(!d.periciaBonus)d.periciaBonus={periciaName:'',bonus:0,altAttr:''};
  const form=document.getElementById('modalForm');
  function preview(){
    const icon=(d.iconCustom&&d.iconCustom.trim())||d.icon;
    let tags='<span class="tag sup">Passiva</span>';
    if(d.regen.amount>0)tags+='<span class="tag heal">+'+d.regen.amount+' '+(d.regen.resource==='mp'?'MP':'HP')+'/rodada'+(d.regen.condition?' · '+esc(d.regen.condition):'')+'</span>';
    if(d.periciaBonus.periciaName)tags+='<span class="tag buff">+'+d.periciaBonus.bonus+' '+esc(d.periciaBonus.periciaName)+(d.periciaBonus.altAttr?' · usa '+d.periciaBonus.altAttr:'')+'</span>';
    return '<div class="entry preview-entry"><div class="head"><span class="icon-tile">'+esc(icon)+'</span>'+
      '<span class="grow"><b class="name">'+esc(d.name||'Nova passiva')+'</b><br>'+tags+'</span></div>'+
      (d.desc?'<p>'+esc(d.desc)+'</p>':'')+'</div>';
  }
  function read(){
    const v=n=>fieldVal(form,n);
    if(v('name')!==undefined)d.name=v('name').trim();
    if(v('iconCustom')!==undefined)d.iconCustom=v('iconCustom');
    if(v('desc')!==undefined)d.desc=v('desc').trim();
    if(v('regenAmount')!==undefined)d.regen.amount=Math.max(0,fieldNum(form,'regenAmount',0));
    if(v('regenCondition')!==undefined)d.regen.condition=v('regenCondition').trim();
    if(v('pbPericia')!==undefined)d.periciaBonus.periciaName=v('pbPericia');
    if(v('pbBonus')!==undefined)d.periciaBonus.bonus=fieldNum(form,'pbBonus',0);
  }
  function body(){
    return '<div id="pvPreview">'+preview()+'</div>'+
    '<section class="form-section"><h3>🪪 Identidade</h3>'+
      '<label class="f">Nome</label><input type="text" name="name" value="'+esc(d.name)+'" placeholder="Ex.: Amigo da Floresta">'+
      '<label class="f">Ícone</label>'+iconGridHtml(PASSIVE_ICONS,d.icon,'pick-icon')+
      '<input type="text" name="iconCustom" value="'+esc(d.iconCustom||'')+'" placeholder="…ou digita outro emoji aqui" maxlength="8">'+
      '<label class="f">Descrição</label><textarea name="desc" placeholder="O que a passiva faz...">'+esc(d.desc||'')+'</textarea></section>'+
    '<section class="form-section"><h3>🌿 Regeneração por rodada</h3>'+
      '<div class="note">Aplicada ao passar turno, se a condição estiver ligada na sessão. 0 = não regenera.</div>'+
      '<div class="grid2"><div><label class="f">Quantidade</label>'+
      '<input type="number" name="regenAmount" min="0" value="'+esc(d.regen.amount)+'" inputmode="numeric"></div>'+
      '<div><label class="f">Recupera</label><div class="chips pick-chips">'+
      [['mp','🔵 MP'],['hp','❤️ HP']].map(([v,n])=>'<button type="button" class="chip'+(d.regen.resource===v?' on':'')+'" data-pick-resource="'+v+'">'+n+'</button>').join('')+
      '</div></div></div>'+
      '<label class="f">Condição</label><input type="text" name="regenCondition" value="'+esc(d.regen.condition||'')+'" placeholder="Ex.: na floresta"></section>'+
    '<section class="form-section"><h3>🎯 Bônus em perícia</h3>'+
      '<div class="note">Fora da conta de pontos (19 + INT) e do limite de 5.</div>'+
      '<div class="grid2"><div><label class="f">Perícia</label><select name="pbPericia">'+
      [['','Nenhuma']].concat(FIXED_PERICIAS.map(([n,a])=>[n,n+' ('+a+')']))
        .map(([v,n])=>'<option value="'+esc(v)+'"'+(d.periciaBonus.periciaName===v?' selected':'')+'>'+esc(n)+'</option>').join('')+
      '</select></div>'+
      '<div><label class="f">Valor do bônus</label><input type="number" name="pbBonus" value="'+esc(d.periciaBonus.bonus)+'" inputmode="numeric"></div></div>'+
      '<label class="f">Pode usar atributo alternativo</label><div class="chips pick-chips">'+
      [['','Não']].concat(ATTRS.map(([k])=>[k,k]))
        .map(([v,n])=>'<button type="button" class="chip'+((d.periciaBonus.altAttr||'')===v?' on':'')+'" data-pick-altattr="'+v+'">'+n+'</button>').join('')+
      '</div></section>';
  }
  function paint(){
    modalShell(isNew?'Nova passiva':'Editar passiva',body(),
      isNew?{}:{onDelete:()=>confirmModal('Excluir passiva',
        'Excluir a passiva '+d.name+' de vez?','Excluir',()=>{
          c.passives=c.passives.filter(x=>x.id!==d.id);render();},
        ()=>editPassive(c,orig))});
  }
  paint();
  form.oninput=()=>{read();const pv=document.getElementById('pvPreview');if(pv)pv.innerHTML=preview()};
  form.onclick=e=>{
    const btn=e.target.closest('button'); if(!btn)return;
    read();
    if(btn.dataset.pickIcon){d.icon=btn.dataset.pickIcon;d.iconCustom='';paint()}
    else if(btn.dataset.pickResource){d.regen.resource=btn.dataset.pickResource;paint()}
    else if(btn.dataset.pickAltattr!==undefined){d.periciaBonus.altAttr=btn.dataset.pickAltattr;paint()}
  };
  form.onsubmit=e=>{
    e.preventDefault(); read();
    if(!d.name){toast('Dá um nome pra passiva.');return}
    const saved={id:d.id,name:d.name,
      icon:(d.iconCustom&&d.iconCustom.trim())||d.icon,desc:d.desc,
      regen:d.regen.amount>0?{resource:d.regen.resource,amount:d.regen.amount,
        condition:d.regen.condition,active:d.regen.active!==false}:null,
      periciaBonus:d.periciaBonus.periciaName?{periciaName:d.periciaBonus.periciaName,
        bonus:d.periciaBonus.bonus,altAttr:d.periciaBonus.altAttr||null}:null};
    if(isNew)c.passives.push(saved);
    else{const i=c.passives.findIndex(x=>x.id===saved.id);
      if(i>=0)c.passives[i]=saved; else c.passives.push(saved);}
    closeForm();render();toast('Passiva salva!');
  };
  const first=form.querySelector('input[name="name"]');
  if(first)setTimeout(()=>first.focus(),60);
}
function editBuff(c,b){
  const isNew=!b;
  const orig=b;
  const d=b?Object.assign({},b)
    :{id:uid(),name:'',icon:'✨',hitFlat:0,hitDice:'',dmgFlat:0,dmgDice:'',duration:0,durationLeft:0,active:true};
  if(!d.icon)d.icon='✨';
  d.iconCustom='';
  const form=document.getElementById('modalForm');
  function preview(){
    const icon=(d.iconCustom&&d.iconCustom.trim())||d.icon;
    return '<div class="entry preview-entry"><div class="head"><span class="icon-tile">'+esc(icon)+'</span>'+
      '<span class="grow"><b class="name">'+esc(d.name||'Novo buff')+'</b><br>'+
      '<span class="tag buff">'+esc(buffDesc(d))+'</span></span></div></div>';
  }
  function read(){
    const v=n=>fieldVal(form,n);
    if(v('name')!==undefined)d.name=v('name').trim();
    if(v('iconCustom')!==undefined)d.iconCustom=v('iconCustom');
    for(const k of ['hitFlat','dmgFlat','duration'])
      if(v(k)!==undefined)d[k]=fieldNum(form,k,0);
    if(v('hitDice')!==undefined)d.hitDice=v('hitDice').trim();
    if(v('dmgDice')!==undefined)d.dmgDice=v('dmgDice').trim();
  }
  function body(){
    return '<div id="bfPreview">'+preview()+'</div>'+
    '<section class="form-section"><h3>🪪 Identidade</h3>'+
      '<label class="f">Nome</label><input type="text" name="name" value="'+esc(d.name)+'" placeholder="Ex.: Bênção">'+
      '<label class="f">Ícone</label>'+iconGridHtml(BUFF_ICONS,d.icon,'pick-icon')+
      '<input type="text" name="iconCustom" value="'+esc(d.iconCustom||'')+'" placeholder="…ou digita outro emoji aqui" maxlength="8"></section>'+
    '<section class="form-section"><h3>🎯 Efeito nas ações</h3>'+
      '<div class="grid2"><div><label class="f">Bônus fixo no acerto</label><input type="number" name="hitFlat" value="'+esc(d.hitFlat)+'" inputmode="numeric"></div>'+
      '<div><label class="f">Dado extra no acerto</label><input type="text" name="hitDice" value="'+esc(d.hitDice||'')+'" placeholder="1d4"></div>'+
      '<div><label class="f">Bônus fixo no dano</label><input type="number" name="dmgFlat" value="'+esc(d.dmgFlat)+'" inputmode="numeric"></div>'+
      '<div><label class="f">Dado extra no dano</label><input type="text" name="dmgDice" value="'+esc(d.dmgDice||'')+'" placeholder="1d4"></div></div>'+
      '<div class="note">No crítico, o dano extra também duplica (dados e bônus).</div></section>'+
    '<section class="form-section"><h3>⏳ Duração</h3>'+
      '<label class="f">Rodadas (0 = sem duração)</label>'+
      '<input type="number" name="duration" min="0" value="'+esc(d.duration)+'" inputmode="numeric">'+
      '<div class="note">Desconta ao passar turno e desliga sozinho quando acaba.</div></section>';
  }
  function paint(){
    modalShell(isNew?'Novo buff':'Editar buff',body(),
      isNew?{}:{onDelete:()=>confirmModal('Excluir buff',
        'Excluir o buff '+d.name+' de vez?','Excluir',()=>{
          c.buffs=c.buffs.filter(x=>x.id!==d.id);render();},
        ()=>editBuff(c,orig))});
  }
  paint();
  form.oninput=()=>{read();const pv=document.getElementById('bfPreview');if(pv)pv.innerHTML=preview()};
  form.onclick=e=>{
    const btn=e.target.closest('button'); if(!btn)return;
    read();
    if(btn.dataset.pickIcon){d.icon=btn.dataset.pickIcon;d.iconCustom='';paint()}
  };
  form.onsubmit=e=>{
    e.preventDefault(); read();
    if(!d.name){toast('Dá um nome pro buff.');return}
    if(d.hitDice&&!parseFormula(d.hitDice)){toast('Dado extra de acerto inválido: '+d.hitDice);return}
    if(d.dmgDice&&!parseFormula(d.dmgDice)){toast('Dado extra de dano inválido: '+d.dmgDice);return}
    d.duration=Math.max(0,d.duration);
    const saved={id:d.id,name:d.name,icon:(d.iconCustom&&d.iconCustom.trim())||d.icon,
      hitFlat:d.hitFlat,hitDice:d.hitDice,dmgFlat:d.dmgFlat,dmgDice:d.dmgDice,
      duration:d.duration,durationLeft:d.durationLeft||0,active:d.active!==false};
    if(saved.duration>0&&(!saved.durationLeft||saved.durationLeft>saved.duration))
      saved.durationLeft=saved.duration;
    if(isNew)c.buffs.push(saved);
    else{const i=c.buffs.findIndex(x=>x.id===saved.id);
      if(i>=0)c.buffs[i]=saved; else c.buffs.push(saved);}
    closeForm();render();toast('Buff salvo!');
  };
  const first=form.querySelector('input[name="name"]');
  if(first)setTimeout(()=>first.focus(),60);
}
function editItem(c,it){
  const isNew=!it;
  const orig=it;
  const d=it?Object.assign({},it)
    :{id:uid(),name:'',icon:'🎒',formula:'',mp:0,attr:'FOR',periciaId:'',critAt:20,desc:''};
  if(!d.icon)d.icon='🎒';
  d.iconCustom='';
  const form=document.getElementById('modalForm');
  function preview(){
    const icon=(d.iconCustom&&d.iconCustom.trim())||d.icon;
    let tags='';
    if(d.formula)tags+='<span class="tag dano">🎲 '+esc(d.formula)+'</span>';
    if(d.mp)tags+='<span class="tag custo">'+mpCostText(c,d.mp)+'</span>';
    if(d.critAt&&d.critAt<20)tags+='<span class="tag cd">💥 crítico '+d.critAt+'–20</span>';
    return '<div class="entry preview-entry"><div class="head"><span class="icon-tile">'+esc(icon)+'</span>'+
      '<span class="grow"><b class="name">'+esc(d.name||'Novo item')+'</b>'+(tags?'<br>'+tags:'')+'</span></div>'+
      (d.desc?'<p>'+esc(d.desc)+'</p>':'')+'</div>';
  }
  function read(){
    const v=n=>fieldVal(form,n);
    if(v('name')!==undefined)d.name=v('name').trim();
    if(v('iconCustom')!==undefined)d.iconCustom=v('iconCustom');
    if(v('formula')!==undefined)d.formula=v('formula').trim();
    if(v('mp')!==undefined)d.mp=Math.max(0,fieldNum(form,'mp',0));
    if(v('periciaId')!==undefined)d.periciaId=v('periciaId');
    if(v('critAt')!==undefined)d.critAt=Math.min(20,Math.max(2,fieldNum(form,'critAt',20)));
    if(v('desc')!==undefined)d.desc=v('desc').trim();
  }
  function body(){
    return '<div id="itPreview">'+preview()+'</div>'+
    '<section class="form-section"><h3>🪪 Identidade</h3>'+
      '<label class="f">Nome</label><input type="text" name="name" value="'+esc(d.name)+'" placeholder="Ex.: Baralho Encantado">'+
      '<label class="f">Ícone</label>'+iconGridHtml(ITEM_ICONS,d.icon,'pick-icon')+
      '<input type="text" name="iconCustom" value="'+esc(d.iconCustom||'')+'" placeholder="…ou digita outro emoji aqui" maxlength="8"></section>'+
    '<section class="form-section"><h3>🎲 Rolagem ao usar</h3>'+
      '<div class="grid3"><div><label class="f">Fórmula</label><input type="text" name="formula" value="'+esc(d.formula||'')+'" placeholder="2d6+2"></div>'+
      '<div><label class="f">🔵 Custo MP</label><input type="number" name="mp" min="0" value="'+esc(d.mp)+'" inputmode="numeric"></div>'+
      '<div><label class="f">💥 Crítico ≥</label><input type="number" name="critAt" min="2" max="20" value="'+esc(d.critAt||20)+'" inputmode="numeric"></div></div>'+
      '<div class="note">'+(d.mp?'Custo pra você: <b>'+mpCostText(c,d.mp)+'</b>':'Sem custo de MP.')+'</div>'+
      '<label class="f">Atributo da ação (define quantos d20 rolam — vale o maior)</label>'+
      pickChipsHtml(ATTRS.map(([k])=>[k,k+' · '+attrValue(c,k)+'d20']),d.attr,'pick-attr')+
      '<label class="f">Perícia associada (só vale se o atributo bater)</label><select name="periciaId">'+
      periciaOptions(c).map(([v,n])=>'<option value="'+esc(v)+'"'+(String(d.periciaId)===String(v)?' selected':'')+'>'+esc(n)+'</option>').join('')+
      '</select></section>'+
    '<section class="form-section"><h3>📝 Descrição / efeitos</h3>'+
      '<textarea name="desc" placeholder="Efeitos especiais, naipes, cargas...">'+esc(d.desc||'')+'</textarea></section>';
  }
  function paint(){
    modalShell(isNew?'Novo item':'Editar item',body(),
      isNew?{}:{onDelete:()=>confirmModal('Excluir item',
        'Excluir o item '+d.name+' de vez?','Excluir',()=>{
          c.items=c.items.filter(x=>x.id!==d.id);render();},
        ()=>editItem(c,orig))});
  }
  paint();
  form.oninput=()=>{read();const pv=document.getElementById('itPreview');if(pv)pv.innerHTML=preview()};
  form.onclick=e=>{
    const btn=e.target.closest('button'); if(!btn)return;
    read();
    if(btn.dataset.pickIcon){d.icon=btn.dataset.pickIcon;d.iconCustom='';paint()}
    else if(btn.dataset.pickAttr){d.attr=btn.dataset.pickAttr;paint()}
  };
  form.onsubmit=e=>{
    e.preventDefault(); read();
    if(!d.name){toast('Dá um nome pro item.');return}
    if(d.formula&&!parseFormula(d.formula)){toast('Fórmula inválida: '+d.formula);return}
    const saved={id:d.id,name:d.name,icon:(d.iconCustom&&d.iconCustom.trim())||d.icon,
      formula:d.formula,mp:d.mp,attr:d.attr,periciaId:d.periciaId,
      critAt:d.critAt,desc:d.desc};
    if(isNew)c.items.push(saved);
    else{const i=c.items.findIndex(x=>x.id===saved.id);
      if(i>=0)c.items[i]=saved; else c.items.push(saved);}
    closeForm();render();toast('Item salvo!');
  };
  const first=form.querySelector('input[name="name"]');
  if(first)setTimeout(()=>first.focus(),60);
}

function editWeapon(c,w){
  const isNew=!w;
  const orig=w;
  const d=w?Object.assign({},w)
    :{id:uid(),name:'',icon:'⚔️',formula:'1d6',mp:0,attr:'FOR',periciaId:'',critAt:20,desc:''};
  if(!d.icon)d.icon='⚔️';
  d.iconCustom='';
  const form=document.getElementById('modalForm');
  function preview(){
    const icon=(d.iconCustom&&d.iconCustom.trim())||d.icon;
    const per=periciaById(c,d.periciaId);
    let tags='<span class="tag dano">💢 '+esc(d.formula||'—')+'</span>'+
      '<span class="tag sup">🎲 acerto '+attrValue(c,d.attr)+'d20 ('+esc(d.attr)+' '+attrValue(c,d.attr)+', vale o maior)</span>';
    if(per)tags+='<span class="tag">perícia '+esc(per.name)+'</span>';
    if(d.critAt<20)tags+='<span class="tag cd">💥 crítico '+d.critAt+'–20</span>';
    if(d.mp)tags+='<span class="tag custo">'+mpCostText(c,d.mp)+'</span>';
    return '<div class="entry preview-entry"><div class="head"><span class="icon-tile">'+esc(icon)+'</span>'+
      '<span class="grow"><b class="name">'+esc(d.name||'Nova arma')+'</b><br>'+tags+'</span></div>'+
      (d.desc?'<p>'+esc(d.desc)+'</p>':'')+'</div>';
  }
  function read(){
    const v=n=>fieldVal(form,n);
    if(v('name')!==undefined)d.name=v('name').trim();
    if(v('iconCustom')!==undefined)d.iconCustom=v('iconCustom');
    if(v('formula')!==undefined)d.formula=v('formula').trim();
    if(v('mp')!==undefined)d.mp=Math.max(0,fieldNum(form,'mp',0));
    if(v('periciaId')!==undefined)d.periciaId=v('periciaId');
    if(v('critAt')!==undefined)d.critAt=Math.min(20,Math.max(2,fieldNum(form,'critAt',20)));
    if(v('desc')!==undefined)d.desc=v('desc').trim();
  }
  function body(){
    return '<div id="wpPreview">'+preview()+'</div>'+
    '<section class="form-section"><h3>🪪 Identidade</h3>'+
      '<label class="f">Nome da arma</label><input type="text" name="name" value="'+esc(d.name)+'" placeholder="Ex.: Espada longa, Arco élfico, Orbe...">'+
      '<label class="f">Ícone</label>'+iconGridHtml(WEAPON_ICONS,d.icon,'pick-icon')+
      '<input type="text" name="iconCustom" value="'+esc(d.iconCustom||'')+'" placeholder="…ou digita outro emoji aqui" maxlength="8"></section>'+
    '<section class="form-section"><h3>⚔️ Ataque</h3>'+
      '<div class="grid3"><div><label class="f">💢 Fórmula de dano</label><input type="text" name="formula" value="'+esc(d.formula||'')+'" placeholder="1d8+2"></div>'+
      '<div><label class="f">🔵 Custo MP (0 = nenhum)</label><input type="number" name="mp" min="0" value="'+esc(d.mp)+'" inputmode="numeric"></div>'+
      '<div><label class="f">💥 Crítico ≥</label><input type="number" name="critAt" min="2" max="20" value="'+esc(d.critAt||20)+'" inputmode="numeric"></div></div>'+
      '<div class="note">'+(d.mp?'Custo pra você: <b>'+mpCostText(c,d.mp)+'</b>':'Sem custo de MP.')+'</div>'+
      '<label class="f">Atributo do ataque (define quantos d20 rolam)</label>'+
      pickChipsHtml(ATTRS.map(([k])=>[k,k+' · '+attrValue(c,k)+'d20']),d.attr,'pick-attr')+
      '<label class="f">Perícia associada (só vale se o atributo bater)</label><select name="periciaId">'+
      periciaOptions(c).map(([v,n])=>'<option value="'+esc(v)+'"'+(String(d.periciaId)===String(v)?' selected':'')+'>'+esc(n)+'</option>').join('')+
      '</select></section>'+
    '<section class="form-section"><h3>📝 Descrição / efeitos</h3>'+
      '<textarea name="desc" placeholder="Efeitos especiais, encantamentos...">'+esc(d.desc||'')+'</textarea></section>';
  }
  function paint(){
    modalShell(isNew?'Nova arma':'Editar arma',body(),
      isNew?{}:{onDelete:()=>confirmModal('Excluir arma',
        'Excluir a arma '+d.name+' de vez?','Excluir',()=>{
          c.weapons=c.weapons.filter(x=>x.id!==d.id);
          if(c.equippedWeaponId===d.id)c.equippedWeaponId=c.weapons.length?c.weapons[0].id:'';
          clearResult('weapon');render();},
        ()=>editWeapon(c,orig))});
  }
  paint();
  form.oninput=()=>{read();const pv=document.getElementById('wpPreview');if(pv)pv.innerHTML=preview()};
  form.onclick=e=>{
    const btn=e.target.closest('button'); if(!btn)return;
    read();
    if(btn.dataset.pickIcon){d.icon=btn.dataset.pickIcon;d.iconCustom='';paint()}
    else if(btn.dataset.pickAttr){d.attr=btn.dataset.pickAttr;paint()}
  };
  form.onsubmit=e=>{
    e.preventDefault(); read();
    if(!d.name){toast('Dá um nome pra arma.');return}
    if(!d.formula||!parseFormula(d.formula)){toast('Fórmula de dano inválida: '+(d.formula||'(vazia)'));return}
    const saved=normalizeWeapon({id:d.id,name:d.name,
      icon:(d.iconCustom&&d.iconCustom.trim())||d.icon,formula:d.formula,mp:d.mp,
      attr:d.attr,periciaId:d.periciaId,critAt:d.critAt,desc:d.desc});
    if(isNew){c.weapons.push(saved);c.equippedWeaponId=saved.id;}
    else{const i=c.weapons.findIndex(x=>x.id===saved.id);
      if(i>=0)c.weapons[i]=saved; else c.weapons.push(saved);}
    closeForm();render();toast(isNew?'Arma cadastrada e equipada!':'Arma salva!');
  };
  const first=form.querySelector('input[name="name"]');
  if(first)setTimeout(()=>first.focus(),60);
}

/* ================= ligação dos botões ================= */
function bindView(c){
  const app=document.getElementById('app');
  app.querySelectorAll('[data-act]').forEach(el=>{
    el.onclick=()=>handleAction(c,el.dataset,el);
  });
  /* tocar no título do resultado minimiza/expande */
  app.querySelectorAll('.result').forEach(box=>{
    const title=box.querySelector('.result-title');
    const toggle=box.querySelector('[data-act="result-toggle"]');
    if(title&&toggle){title.style.cursor='pointer';
      title.title='Minimizar/expandir resultado';
      title.onclick=()=>handleAction(c,toggle.dataset,toggle);}
  });
  app.querySelectorAll('[data-act-change]').forEach(el=>{
    el.onchange=()=>handleChange(c,el.dataset,el);
  });
  const ff=document.getElementById('freeFormula');
  if(ff) ff.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();rollFree(c,ff.value)}};
  const imp=document.getElementById('importFile');
  if(imp) imp.onchange=()=>{
    const file=imp.files[0]; if(!file)return;
    file.text().then(txt=>{
      let data;
      try{data=JSON.parse(txt)}
      catch(e){toast('Arquivo inválido. Tem que ser o JSON exportado daqui.');return}
      const chars=Array.isArray(data)?data:(data&&data.chars);
      if(!Array.isArray(chars)||!chars.some(x=>x&&typeof x==='object')){
        toast('Arquivo inválido. Tem que ser o JSON exportado daqui.');return}
      confirmModal('Importar backup',
        'Importar '+chars.filter(x=>x&&typeof x==='object').length+
        ' personagem(ns)? Isso substitui os atuais neste navegador.',
        'Importar',()=>{
          const imported=normalizeState({chars,
            activeId:data&&data.activeId,log:data&&data.log});
          if(!imported){toast('Arquivo inválido. Tem que ser o JSON exportado daqui.');return}
          state=imported;resetResults();render();toast('Backup importado!');
        });
    }).catch(()=>toast('Não consegui ler o arquivo.'));
    imp.value='';
  };
}
function handleChange(c,ds,el){
  if(ds.actChange==='buff-toggle'){
    const b=c.buffs.find(x=>x.id===ds.id); if(!b)return;
    b.active=el.checked;
    if(b.active&&b.duration>0&&b.durationLeft<=0)b.durationLeft=b.duration;
    clearActionResults();
    render();
  }
  if(ds.actChange==='regen-toggle'){
    const p=c.passives.find(x=>x.id===ds.id); if(!p||!p.regen)return;
    p.regen.active=el.checked; render();
  }
}
function deleteChar(c,onCancel){
  if(!c)return;
  const last=state.chars.length<=1;
  confirmModal('Excluir personagem',
    'Excluir '+c.name+' de vez? Skills, passivas, arma e inventário dele somem junto.'+
    (last?' É o último personagem: o site volta pra tela de criar o primeiro.':''),
    'Excluir',()=>{
      state.chars=state.chars.filter(x=>x.id!==c.id);
      state.activeId=state.chars.length?state.chars[0].id:'';
      resetResults();render();
      toast(last?'Personagem excluído.':'Personagem excluído — troquei pro próximo.');
    },onCancel);
}
function handleAction(c,ds,el){
  const a=ds.act;
  if(a==='char-new'){editChar(blankChar(),true);return}
  if(a==='import'){const f=document.getElementById('importFile');if(f)f.click();return}
  if(!c)return;
  if(a==='result-close'){clearResult(ds.key);render();return}
  if(a==='result-toggle'){
    if(resultCollapsed.has(ds.key)) resultCollapsed.delete(ds.key);
    else resultCollapsed.add(ds.key);
    render();return;
  }
  if(a==='res'){const k=ds.k,max=k==='hp'?c.hpMax:c.mpMax;
    c[k]=Math.max(0,Math.min(max,c[k]+(+ds.d)));render();return}
  if(a==='rest'){const k=ds.k;c[k]=k==='hp'?c.hpMax:c.mpMax;
    log(c.name+' descansou: '+k.toUpperCase()+' cheio');render();return}
  if(a==='pass-turn'){passTurn(c);return}
  if(a==='weapon-attack'){attackWithWeapon(c);return}
  if(a==='weapon-equip'){
    if(c.weapons.some(w=>w.id===ds.id)){c.equippedWeaponId=ds.id;clearResult('weapon');render()}
    return}
  if(a==='weapon-new'){editWeapon(c,null);return}
  if(a==='weapon-edit'){editWeapon(c,c.weapons.find(y=>y.id===ds.id));return}
  if(a==='weapon-del'){const x=c.weapons.find(y=>y.id===ds.id);
    if(x)confirmModal('Excluir arma','Excluir a arma '+x.name+' de vez?','Excluir',()=>{
      c.weapons=c.weapons.filter(y=>y.id!==ds.id);
      if(c.equippedWeaponId===ds.id)c.equippedWeaponId=c.weapons.length?c.weapons[0].id:'';
      clearResult('weapon');render();});return}
  if(a==='ability-use'){const x=c.abilities.find(y=>y.id===ds.id);if(x)useAbility(c,x);return}
  if(a==='ability-new'){editAbility(c,null);return}
  if(a==='ability-edit'){editAbility(c,c.abilities.find(y=>y.id===ds.id));return}
  if(a==='ability-del'){const x=c.abilities.find(y=>y.id===ds.id);
    if(x)confirmModal('Excluir skill','Excluir a skill '+x.name+' de vez?','Excluir',()=>{
      c.abilities=c.abilities.filter(y=>y.id!==ds.id);render();});return}
  if(a==='summon-add'){
    const x=c.abilities.find(y=>y.id===ds.id); if(!x)return;
    if(x.cooldownLeft>0){toast(x.name+' em cooldown.');return}
    if(x.summon.inField.length>=x.summon.max){toast('Já tem '+x.summon.max+' em campo (máximo).');return}
    const paidMp=spendMp(c,x.mp||0); if(paidMp===false)return;
    if(x.cooldown)x.cooldownLeft=x.cooldown;
    x.summon.inField.push({hp:x.summon.hpMax,hpMax:x.summon.hpMax,roundsLeft:x.summon.duration>0?x.summon.duration:null});
    log(c.name+' invocou '+(x.summon.icon||'')+' '+(x.summon.minionName||x.name)+' ('+x.summon.inField.length+' em campo'+(x.mp?', '+mpPaidText(c,x.mp,paidMp):'')+')');
    render();return;
  }
  if(a==='summon-roll'){
    const x=c.abilities.find(y=>y.id===ds.id); if(!x)return;
    const sm=x.summon, icon=sm.icon||x.icon||'🐺', mName=sm.minionName||x.name;
    const results=rollSummonAttacksCore({count:sm.inField.length,
      hitFormula:sm.hitFormula,hitBonus:sm.hitBonus,
      damageFormula:sm.damageFormula,critAt:sm.critAt||x.critAt||20});
    let totalDmg=0;
    setResult('summon:'+x.id,'<b class="result-title">'+esc(icon)+' '+esc(mName)+' — '+results.length+' em campo</b> '+
      '<span class="note">ataque '+esc(sm.hitFormula)+' · dano '+esc(sm.damageFormula)+'</span><br>'+
      results.map((r,i)=>{
        totalDmg+=r.damageTotal;
        const lines=r.attacks.map((atk,k)=>
          (r.attacks.length>1?'ataque '+(k+1)+': ':'')+'🎲 d20 (<b>'+atk.nat+'</b>)'+
          (atk.bonus?' '+(atk.bonus>0?'+':'−')+' '+Math.abs(atk.bonus):'')+
          (atk.extraRoll?' + '+esc(formulaText(atk.extraRoll)):'')+
          ' = <b>'+atk.hitTotal+'</b>'+
          (atk.isFail?' <span class="fail">💀 1 natural — falha completa</span>':
           (atk.isCrit?' <span class="crit">💥 CRÍTICO ('+atk.nat+' ≥ '+atk.critAt+'), dano duplicado!</span>':'')+
           (atk.damage?' · 💢 '+esc(formulaText(atk.damage))+' = <b>'+atk.damage.total+'</b>':'')));
        return esc(icon)+' <b>'+esc(mName)+' #'+(i+1)+'</b><br>'+lines.join('<br>');
      }).join('<br>')+'<br>Dano total: <span class="tot">'+totalDmg+'</span>');
    log(c.name+' · '+icon+' '+mName+' x'+results.length+': dano total '+totalDmg);
    render();return;
  }
  if(a==='minion-hp'){
    const x=c.abilities.find(y=>y.id===ds.id); if(!x)return;
    const m=x.summon.inField[+ds.i]; if(!m)return;
    m.hp=Math.max(0,Math.min(m.hpMax,m.hp+(+ds.d)));
    if(m.hp===0){x.summon.inField.splice(+ds.i,1);toast((x.summon.icon||'')+' '+(x.summon.minionName||x.name)+' #'+(+ds.i+1)+' caiu!')}
    render();return;
  }
  if(a==='minion-remove'){
    const x=c.abilities.find(y=>y.id===ds.id); if(!x)return;
    x.summon.inField.splice(+ds.i,1);render();return;
  }
  if(a==='passive-new'){editPassive(c,null);return}
  if(a==='passive-edit'){editPassive(c,c.passives.find(y=>y.id===ds.id));return}
  if(a==='passive-del'){const x=c.passives.find(y=>y.id===ds.id);
    if(x)confirmModal('Excluir passiva','Excluir a passiva '+x.name+' de vez?','Excluir',()=>{
      c.passives=c.passives.filter(y=>y.id!==ds.id);render();});return}
  if(a==='buff-new'){editBuff(c,null);return}
  if(a==='buff-edit'){editBuff(c,c.buffs.find(y=>y.id===ds.id));return}
  if(a==='buff-del'){const x=c.buffs.find(y=>y.id===ds.id);
    if(x)confirmModal('Excluir buff','Excluir o buff '+x.name+' de vez?','Excluir',()=>{
      c.buffs=c.buffs.filter(y=>y.id!==ds.id);render();});return}
  if(a==='item-new'){editItem(c,null);return}
  if(a==='item-edit'){editItem(c,c.items.find(y=>y.id===ds.id));return}
  if(a==='item-del'){const x=c.items.find(y=>y.id===ds.id);
    if(x)confirmModal('Excluir item','Excluir o item '+x.name+' de vez?','Excluir',()=>{
      c.items=c.items.filter(y=>y.id!==ds.id);render();});return}
  if(a==='item-use'){
    const it=c.items.find(y=>y.id===ds.id); if(!it)return;
    if(it.formula&&!parseFormula(it.formula)){toast('Fórmula do item inválida: '+it.formula);return}
    const paidMp=spendMp(c,it.mp||0); if(paidMp===false)return;
    if(it.formula){
      const per=periciaById(c,it.periciaId);
      const gate=periciaGate(per,it.attr||'',passiveBonusFor(c,per));
      const bt=activeBuffTotals(c);
      const r=rollActionCore({attr:it.attr,attrValue:attrValue(c,it.attr),
        critAt:it.critAt||20,periciaBonus:gate.bonus,
        buffHitFlat:bt.hitFlat,buffHitDice:bt.hitDice||null,
        damageFormula:it.formula,buffDmgFormula:bt.dmgDice||null,buffDmgFlat:bt.dmgFlat});
      setResult('item:'+it.id,actionResultHtml(it.name,r,per?gate.msg:'',{base:it.mp,paid:paidMp},c));
      log(c.name+' · '+it.name+': acerto '+r.hitTotal+(r.isCrit?' CRÍTICO':'')+(r.isFail?' FALHA COMPLETA':'')+(r.damage?' · dano '+r.damage.total:''));
    }else{
      setResult('item:'+it.id,'▶ <b>'+esc(it.name)+'</b> usado.'+(it.mp?' '+mpPaidText(c,it.mp,paidMp):''));
      log(c.name+' usou '+it.name);
    }
    render();return;
  }
  if(a==='pericia-limit'){
    const d=+ds.d||0;
    if(d>0) c.periciaExtra=periciaExtraOf(c)+1;
    else if(d<0){
      if(periciaExtraOf(c)<=0) return;
      if(periciaPoints(c).remaining<=0){toast('Tira um ponto de alguma perícia antes de diminuir o limite.');return}
      c.periciaExtra=periciaExtraOf(c)-1;
    }else return;
    render();return;
  }
  if(a==='pericia-bonus'){
    const p=c.pericias.find(y=>y.id===ds.id); if(!p)return;
    const d=+ds.d||0, cur=Number.isFinite(+p.bonus)?+p.bonus:0;
    if(d>0){
      if(cur>=PERICIA_BONUS_MAX){toast(p.name+' já tá no limite de '+PERICIA_BONUS_MAX+'.');return}
      if(periciaPoints(c).remaining<=0){toast('Sem pontos de perícia sobrando — aumenta o limite no botão ＋ limite.');return}
      p.bonus=Math.min(PERICIA_BONUS_MAX,cur+d);
    }else if(d<0){
      if(cur<=0)return;
      p.bonus=Math.max(0,cur+d);
    }
    clearActionResults(); /* bônus mudou: resultado antigo não vale mais */
    render();return;
  }
  if(a==='pericia-roll'){
    const p=c.pericias.find(y=>y.id===ds.id); if(!p)return;
    const pb=passiveBonusFor(c,p);
    const useAttr=(pb&&pb.altAttr)?pb.altAttr:p.attr;
    const bonus=p.bonus+(pb?pb.bonus:0);
    const r=rollActionCore({attr:useAttr,attrValue:attrValue(c,useAttr),
      critAt:20,periciaBonus:bonus});
    setResult('pericia','<b class="result-title">🎲 '+esc(p.name)+'</b> '+
      esc(useAttr)+' '+r.diceCount+'d20 ['+diceListHtml(r)+'] → <b>'+r.nat+'</b> + '+bonus+
      ' = <span class="tot">'+r.hitTotal+'</span>'+
      (pb&&pb.altAttr?'<div class="note">usando '+esc(useAttr)+' pela passiva (perícia é '+esc(p.attr)+')</div>':'')+
      (r.isCrit?'<br><span class="crit">💥 CRÍTICO — maior dado '+r.nat+', acerto garantido!</span>':'')+
      (r.isFail?'<br><span class="fail">💀 FALHA COMPLETA — maior dado 1!</span>':''));
    log(c.name+' · '+p.name+': '+r.hitTotal+(r.isCrit?' CRÍTICO':r.isFail?' FALHA COMPLETA':''));
    render();return;
  }
  if(a==='attr-roll'){
    const k=ds.k, found=ATTRS.find(([x])=>x===k); if(!found)return;
    const r=rollActionCore({attr:k,attrValue:attrValue(c,k),critAt:20});
    setResult('attr','<b class="result-title">🎲 '+esc(found[1])+' ('+k+' '+r.diceCount+')</b> '+
      r.diceCount+'d20 ['+diceListHtml(r)+'] → maior <span class="tot">'+r.nat+'</span>'+
      (r.isCrit?'<br><span class="crit">💥 CRÍTICO — maior dado '+r.nat+'!</span>':'')+
      (r.isFail?'<br><span class="fail">💀 FALHA COMPLETA — maior dado 1!</span>':''));
    log(c.name+' · '+found[1]+': maior dado '+r.nat+(r.isCrit?' CRÍTICO':r.isFail?' FALHA COMPLETA':''));
    render();return;
  }
  if(a==='attr'){
    const k=ds.k,v=+ds.v;
    c.attrs[k]=(c.attrs[k]===v)?v-1:v;
    clearActionResults(); /* nº de d20 mudou: resultado antigo não vale mais */
    render();return;
  }
  if(a==='accent'){c.accent=ds.v;render();return}
  if(a==='char-edit'){editChar(c,false);return}
  if(a==='char-del'){deleteChar(c);return}
  if(a==='filter-nature'){skillFilter.nature=ds.v;render();return}
  if(a==='filter-funcao'){skillFilter.funcao=ds.v;render();return}
  if(a==='free-roll'){rollFree(c,document.getElementById('freeFormula').value);return}
  if(a==='free-chip'){rollFree(c,ds.v);return}
  if(a==='export'){
    normalizeState(state);
    const now=new Date();
    const blob=new Blob([JSON.stringify(state,null,2)],{type:'application/json'});
    const link=document.createElement('a');
    link.href=URL.createObjectURL(blob);
    link.download=backupFileName(now);
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(()=>URL.revokeObjectURL(link.href),4000);
    markBackup(now); render();
    toast('Backup exportado!');return;
  }
}

/* ================= início ================= */
if(typeof document!=='undefined'){
  state=loadState();
  document.getElementById('charSelect').onchange=e=>{
    state.activeId=e.target.value;resetResults();render();
  };
  document.getElementById('btnNewChar').onclick=()=>editChar(blankChar(),true);
  document.getElementById('btnEditChar').onclick=()=>{const c=char();if(c)editChar(c,false)};
  document.getElementById('modalClose').onclick=closeForm;
  document.getElementById('modalWrap').addEventListener('click',e=>{
    if(e.target.id==='modalWrap')closeForm();
  });
  document.querySelectorAll('#tabbar button').forEach(b=>{
    b.onclick=()=>{tab=b.dataset.tab;render();window.scrollTo(0,0)};
  });
  render();
}
if(typeof module!=='undefined' && module.exports){
  module.exports.abilityDraft=abilityDraft;
  module.exports.abilityEditorHtml=abilityEditorHtml;
  module.exports.abilityPreviewHtml=abilityPreviewHtml;
  module.exports.blankChar=blankChar;
  module.exports.normalizeChar=normalizeChar;
  module.exports.viewSessao=viewSessao;
  module.exports.viewFicha=viewFicha;
  module.exports.viewSkills=viewSkills;
  module.exports.viewDados=viewDados;
  module.exports.charPreviewHtml=charPreviewHtml;
  module.exports.activeBuffTotals=activeBuffTotals;
  module.exports.passTurn=passTurn;
  module.exports.editChar=editChar;
  module.exports.editPassive=editPassive;
  module.exports.editBuff=editBuff;
  module.exports.editItem=editItem;
  module.exports.editWeapon=editWeapon;
  module.exports.normalizeWeapon=normalizeWeapon;
  module.exports.normalizeState=normalizeState;
  module.exports.loadState=loadState;
  module.exports.viewEmpty=viewEmpty;
  module.exports.deleteChar=deleteChar;
  module.exports.getState=()=>state;
  module.exports.attrValue=attrValue;
  module.exports.equippedWeapon=equippedWeapon;
  module.exports.actionResultHtml=actionResultHtml;
  module.exports.attackWithWeapon=attackWithWeapon;
  module.exports.useAbility=useAbility;
  module.exports.confirmModal=confirmModal;
  module.exports.closeForm=closeForm;
  module.exports.handleAction=handleAction;
  module.exports.resultBox=resultBox;
  module.exports.clearActionResults=clearActionResults;
  module.exports.getLastResult=()=>lastResult;
  module.exports.backupFileName=backupFileName;
  module.exports.lastBackupText=lastBackupText;
  module.exports.markBackup=markBackup;
  module.exports.setStateForTest=(st,lr)=>{state=normalizeState(st)||st;lastResult=lr||{};resultCollapsed=new Set()};
}
