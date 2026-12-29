import { dataHojeLocalISO } from "./calc-etapa1.js";
import {
  NOMES_MESES_PT,
  gerarGradeMes,
  agruparEventosCalendario,
  resumirMesCalendario
} from "./calc-calendario.js";

const STORAGE_LIMITE_DIA = "atelier_limite_entregas_dia";

export function inicializarCalendario({
  getPedidos,
  getIngredientes,
  moeda,
  escapeHtml,
  onAgendarPedidoNaData,
  onEditarPedido,
  onEditarIngrediente
}) {
  const hojeISO = dataHojeLocalISO();
  let anoAtual = new Date().getFullYear();
  let mesAtual = new Date().getMonth();
  let diaSelecionadoISO = hojeISO;
  let filtroTipo = "todos";

  const lerLimiteDia = () => Number(localStorage.getItem(STORAGE_LIMITE_DIA)) || 3;

  function renderizar() {
    const gridEl = document.getElementById("cal-grid");
    const tituloEl = document.getElementById("cal-mes-titulo");
    const resumoMesEl = document.getElementById("cal-resumo-mes");
    const detalheEl = document.getElementById("cal-detalhe-dia");
    if (!gridEl || !tituloEl || !detalheEl) return;

    const limiteDia = lerLimiteDia();
    const limiteInput = document.getElementById("cal-limite-dia");
    if (limiteInput) limiteInput.value = limiteDia;

    tituloEl.textContent = `${NOMES_MESES_PT[mesAtual]} ${anoAtual}`;

    const mapa = agruparEventosCalendario({
      pedidos: getPedidos(),
      ingredientes: getIngredientes(),
      limiteEntregasDia: limiteDia
    });

    const resumoMes = resumirMesCalendario(mapa, anoAtual, mesAtual);
    resumoMesEl.innerHTML = `
      <div class="resumo-card"><strong>${resumoMes.entregasMes}</strong><span>Entregas no mês</span></div>
      <div class="resumo-card"><strong>${resumoMes.pesoMesKg} kg</strong><span>Volume do mês</span></div>
      <div class="resumo-card"><strong>${resumoMes.validadesMes}</strong><span>Validades no mês</span></div>
    `;

    const celulas = gerarGradeMes(anoAtual, mesAtual);
    gridEl.innerHTML = celulas
      .map((cel) => {
        if (!cel) return `<div class="cal-celula cal-vazia"></div>`;

        const ev = mapa.get(cel.iso);
        const qtdEnt = filtroTipo !== "validades" ? ev?.qtdEntregas || 0 : 0;
        const qtdVal = filtroTipo !== "entregas" ? ev?.qtdValidades || 0 : 0;

        const classes = ["cal-celula"];
        if (cel.iso === hojeISO) classes.push("cal-hoje");
        if (cel.iso === diaSelecionadoISO) classes.push("cal-selecionado");
        if (ev?.diaCheio && filtroTipo !== "validades") classes.push("cal-lotado");

        return `
          <button type="button" class="${classes.join(" ")}" data-cal-dia="${cel.iso}">
            <span class="cal-num">${cel.dia}</span>
            <div class="cal-badges">
              ${qtdEnt > 0 ? `<span class="cal-pill cal-pill-ent" title="Entregas">🎂${qtdEnt}</span>` : ""}
              ${qtdVal > 0 ? `<span class="cal-pill cal-pill-val" title="Validades">⏳${qtdVal}</span>` : ""}
            </div>
          </button>
        `;
      })
      .join("");

    renderizarDetalheDia(mapa.get(diaSelecionadoISO));
  }

  function renderizarDetalheDia(dadosDia) {
    const detalheEl = document.getElementById("cal-detalhe-dia");
    const dataBR = diaSelecionadoISO.split("-").reverse().join("/");

    const entregas = filtroTipo !== "validades" ? dadosDia?.entregas || [] : [];
    const validades = filtroTipo !== "entregas" ? dadosDia?.validades || [] : [];

    let html = `
      <div class="card-topo" style="margin-bottom:10px;">
        <div>
          <strong>Dia ${dataBR}</strong>
          <small class="subtitulo">
            ${entregas.length} entrega(s) (${dadosDia?.pesoTotalKg || 0} kg) • ${validades.length} validade(s)
            ${dadosDia?.diaCheio ? " • ⚠️ Limite diário atingido" : ""}
          </small>
        </div>
        <button type="button" id="btn-cal-novo-pedido" class="btn btn-primary btn-sm">+ Pedido neste dia</button>
      </div>
    `;

    if (entregas.length === 0 && validades.length === 0) {
      html += `<p class="subtitulo">Nenhuma entrega ou vencimento registrado para esta data.</p>`;
    }

    if (entregas.length > 0) {
      html += `<div class="subtitulo" style="font-weight:700;margin:6px 0;">Entregas</div>`;
      html += entregas
        .map(
          (p) => `
          <div class="hist-item" style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
            <div>
              <strong>${p.horaEntrega || "--:--"} • ${escapeHtml(p.clienteNome)}</strong>
              <div>${(p.itens || []).map((i) => `${escapeHtml(i.receitaNome)} (${i.pesoKg}kg)`).join(", ")}</div>
              <small class="subtitulo">${p.status.toUpperCase()} • ${moeda(p.valorTotal)}</small>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" data-cal-ped="${p.id}">Abrir</button>
          </div>`
        )
        .join("");
    }

    if (validades.length > 0) {
      html += `<div class="subtitulo" style="font-weight:700;margin:10px 0 6px;">Validades no Estoque</div>`;
      html += validades
        .map(
          (ing) => `
          <div class="hist-item" style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;border-left:3px solid var(--warn);">
            <div>
              <strong>${escapeHtml(ing.nome)}</strong>
              <div>Saldo: ${ing.estoqueAtual} ${ing.unidadeBase}</div>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" data-cal-ing="${ing.id}">Ver item</button>
          </div>`
        )
        .join("");
    }

    detalheEl.innerHTML = html;

    document.getElementById("btn-cal-novo-pedido")?.addEventListener("click", () => {
      document.getElementById("modal-calendario").close();
      onAgendarPedidoNaData?.(diaSelecionadoISO);
    });
  }

  function abrirCalendario(filtroInicial = "todos") {
    filtroTipo = filtroInicial;
    const selFiltro = document.getElementById("cal-filtro");
    if (selFiltro) selFiltro.value = filtroTipo;
    renderizar();
    document.getElementById("modal-calendario").showModal();
  }

  document.getElementById("btn-abrir-calendario")?.addEventListener("click", () => abrirCalendario("todos"));
  document.getElementById("btn-cal-entregas")?.addEventListener("click", () => abrirCalendario("entregas"));
  document.getElementById("btn-cal-validades")?.addEventListener("click", () => abrirCalendario("validades"));

  document.getElementById("cal-prev")?.addEventListener("click", () => {
    mesAtual -= 1;
    if (mesAtual < 0) {
      mesAtual = 11;
      anoAtual -= 1;
    }
    renderizar();
  });

  document.getElementById("cal-next")?.addEventListener("click", () => {
    mesAtual += 1;
    if (mesAtual > 11) {
      mesAtual = 0;
      anoAtual += 1;
    }
    renderizar();
  });

  document.getElementById("cal-hoje")?.addEventListener("click", () => {
    const agora = new Date();
    anoAtual = agora.getFullYear();
    mesAtual = agora.getMonth();
    diaSelecionadoISO = dataHojeLocalISO(agora);
    renderizar();
  });

  document.getElementById("cal-filtro")?.addEventListener("change", (e) => {
    filtroTipo = e.target.value;
    renderizar();
  });

  document.getElementById("cal-limite-dia")?.addEventListener("change", (e) => {
    localStorage.setItem(STORAGE_LIMITE_DIA, String(Math.max(1, Number(e.target.value) || 3)));
    renderizar();
  });

  document.getElementById("cal-grid")?.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-cal-dia]");
    if (!btn) return;
    diaSelecionadoISO = btn.dataset.calDia;
    renderizar();
  });

  document.getElementById("cal-detalhe-dia")?.addEventListener("click", (e) => {
    const btnPed = e.target.closest("button[data-cal-ped]");
    if (btnPed) {
      document.getElementById("modal-calendario").close();
      onEditarPedido?.(btnPed.dataset.calPed);
      return;
    }
    const btnIng = e.target.closest("button[data-cal-ing]");
    if (btnIng) {
      document.getElementById("modal-calendario").close();
      onEditarIngrediente?.(btnIng.dataset.calIng);
    }
  });

  return {
    abrirCalendario,
    atualizarSeAberto: () => {
      if (document.getElementById("modal-calendario")?.open) renderizar();
    }
  };
}
