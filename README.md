# Ficha de RPG

Site estático (HTML/CSS/JS puro, sem build) pra jogar RPG: vários personagens,
skills com natureza (mágica/física) e função, passivas, buffs, summons, combos
com crítico duplicando dados e bônus, rolador universal e modo sessão com
passar turno. Pensado pra celular primeiro. Os dados salvam sozinhos no
navegador (localStorage) — usa Exportar/Importar JSON na aba Ficha pra backup
e pra levar de um aparelho pro outro.

## Como subir no GitHub Pages (3 passos)

1. Cria um repositório novo no GitHub (público) e sobe estes arquivos na raiz
   dele: `index.html`, `styles.css`, `app.js` e `.nojekyll`.
2. No repositório, vai em **Settings → Pages** e em "Build and deployment"
   escolhe **Deploy from a branch**, branch `main`, pasta `/ (root)`. Salva.
3. Espera ~1 minuto e abre o endereço que aparece ali
   (`https://SEU-USUARIO.github.io/NOME-DO-REPO/`). Pronto — salva nos
   favoritos do celular.

## Regras implementadas

- Tentativa sempre `?d20`; **1 natural = falha completa** (sem dano);
  **20 = acerto garantido e crítico** (limiar configurável por skill/combo).
- Bônus da perícia só entra se o atributo da ação bater com o da perícia
  (passiva pode liberar atributo alternativo, ex.: Enganador).
- **Crítico duplica dados e bônus**: `2d4+5` vira `4d4+10`.
- Summon: cada minion em campo rola seu próprio acerto/dano/crítico.
- Passar turno: cooldowns −1, buffs com duração −1 (avisa quando acaba),
  regeneração de passiva com condição ligada.
- Só mostra o total — sem defesa de alvo, é ferramenta pessoal.
