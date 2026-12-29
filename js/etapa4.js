import {
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

import { dataHojeLocalISO } from "./calc-etapa1.js";
import {
  filtrarMovimentosCaixa,
  calcularResumoCaixa,
  gerarCSVCaixa
} from "./calc-etapa4.js";

export function inicializarEtapa4({
  db,
  getUsuarioAtual,
  getPedidos,
  moeda,
  escapeHtml,
  atualizarIcones
}) {
  const colCaixa = collection(db, "caixa_movimentos");
  let movimentos = [];

  onSnapshot(query(colCaixa, orderBy("data", "desc")), (snap) => {
    movimentos = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderizarCaixa();
  });

  function obterFiltrosAtuais() {
    return {
      periodo: document.getElementById("filtro-caixa-periodo")?.value || "mes_atual",
      tipo: document.getElementById("filtro-caixa-tipo")?.value || "todos",
      dataInicio: document.getElementById("filtro-caixa-inicio")?.value || "",
      dataFim: document.getElementById("filtro-caixa-fim")?.value || ""
    };
  }

  function renderizarCaixa() {
    const listaEl = document.getElementById("lista-caixa");
    const resumoEl = document.getElementById("resumo-caixa");
    if (!listaEl || !resumoEl) return;

    const filtros = obterFiltrosAtuais();
    const filtrados = filtrarMovimentosCaixa(movimentos, filtros);
    const resumo = calcularResumoCaixa(filtrados, getPedidos());

    resumoEl.innerHTML = `
      <div class="resumo-card"><strong>${moeda(resumo.entradas)}</strong><span>Entradas</span></div>
      <div class="resumo-card"><strong>${moeda(resumo.saidas)}</strong><span>Saídas</span></div>
      <div class="resumo-card"><strong>${moeda(resumo.saldo)}</strong><span>Saldo</span></div>
      <div class="resumo-card"><strong>${moeda(resumo.aReceberPedidos)}</strong><span>A receber</span></div>
    `;

    if (filtrados.length === 0) {
      listaEl.innerHTML = `<div class="card"><p>Nenhum lançamento encontrado no período selecionado.</p></div>`;
      return;
    }

    listaEl.innerHTML = filtrados
      .map((m) => {
        const ehEntrada = m.tipo === "entrada";
        return `
          <article class="card">
            <div class="card-topo">
              <div>
                <div class="card-titulo">${escapeHtml(m.descricao)}</div>
                <small class="subtitulo">
                  ${m.data ? m.data.split("-").reverse().join("/") : ""} • ${escapeHtml(m.categoria || "Geral")} • ${escapeHtml(m.formaPagamento || "PIX")} ${m.origem === "pedido" ? "• Automático (Pedido)" : ""}
                </small>
              </div>
              <span class="badge ${ehEntrada ? "badge-ok" : "badge-critico"}">
                ${ehEntrada ? "+" : "-"} ${moeda(m.valor)}
              </span>
            </div>
            <div class="card-acoes" style="margin-top:10px;">
              <button class="btn btn-ghost btn-sm" data-acao-cx="editar" data-id="${m.id}">Editar</button>
            </div>
          </article>
        `;
      })
      .join("");

    atualizarIcones?.();
  }

  async function lancarEntradaDePedido({
    pedidoId,
    clienteNome,
    valor,
    formaPagamento,
    descricaoDetalhe
  }) {
    const val = Math.round((Number(valor) || 0) * 100) / 100;
    if (val === 0) return;

    const ehEstorno = val < 0;
    await addDoc(colCaixa, {
      data: dataHojeLocalISO(),
      tipo: ehEstorno ? "saida" : "entrada",
      origem: "pedido",
      pedidoId,
      categoria: ehEstorno ? "Estorno de Pedido" : "Venda de Encomenda",
      descricao: `${descricaoDetalhe} — ${clienteNome}`,
      formaPagamento: formaPagamento === "cartao" ? "Cartão" : "PIX/Dinheiro",
      valor: Math.abs(val),
      criadoEm: new Date().toISOString(),
      criadoPor: getUsuarioAtual().email
    });
  }

  document.getElementById("btn-novo-caixa")?.addEventListener("click", () => {
    document.getElementById("form-caixa").reset();
    document.getElementById("cx-id").value = "";
    document.getElementById("cx-data").value = dataHojeLocalISO();
    document.getElementById("titulo-modal-caixa").textContent = "Novo Lançamento";
    document.getElementById("btn-excluir-caixa").classList.add("oculto");
    document.getElementById("modal-caixa").showModal();
  });

  document.getElementById("form-caixa")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = document.getElementById("cx-id").value;
    const payload = {
      data: document.getElementById("cx-data").value,
      tipo: document.getElementById("cx-tipo").value,
      categoria: document.getElementById("cx-categoria").value.trim(),
      formaPagamento: document.getElementById("cx-pagamento").value,
      valor: Number(document.getElementById("cx-valor").value),
      descricao: document.getElementById("cx-descricao").value.trim(),
      atualizadoEm: new Date().toISOString(),
      atualizadoPor: getUsuarioAtual().email
    };

    if (id) {
      await updateDoc(doc(db, "caixa_movimentos", id), payload);
    } else {
      await addDoc(colCaixa, {
        ...payload,
        origem: "manual",
        criadoEm: new Date().toISOString()
      });
    }
    document.getElementById("modal-caixa").close();
  });

  document.getElementById("btn-excluir-caixa")?.addEventListener("click", async () => {
    const id = document.getElementById("cx-id").value;
    if (!id || !confirm("Excluir este lançamento do caixa?")) return;
    await deleteDoc(doc(db, "caixa_movimentos", id));
    document.getElementById("modal-caixa").close();
  });

  document.getElementById("lista-caixa")?.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-acao-cx='editar']");
    if (!btn) return;
    const mov = movimentos.find((m) => m.id === btn.dataset.id);
    if (!mov) return;

    document.getElementById("titulo-modal-caixa").textContent = "Editar Lançamento";
    document.getElementById("cx-id").value = mov.id;
    document.getElementById("cx-data").value = mov.data;
    document.getElementById("cx-tipo").value = mov.tipo;
    document.getElementById("cx-categoria").value = mov.categoria || "";
    document.getElementById("cx-pagamento").value = mov.formaPagamento || "PIX/Dinheiro";
    document.getElementById("cx-valor").value = mov.valor;
    document.getElementById("cx-descricao").value = mov.descricao || "";
    document.getElementById("btn-excluir-caixa").classList.remove("oculto");
    document.getElementById("modal-caixa").showModal();
  });

  document.getElementById("filtro-caixa-periodo")?.addEventListener("change", (e) => {
    document
      .getElementById("wrap-caixa-personalizado")
      ?.classList.toggle("oculto", e.target.value !== "personalizado");
    renderizarCaixa();
  });
  ["filtro-caixa-tipo", "filtro-caixa-inicio", "filtro-caixa-fim"].forEach((id) => {
    document.getElementById(id)?.addEventListener("change", renderizarCaixa);
  });

  return {
    lancarEntradaDePedido,
    recalcular: renderizarCaixa,
    getMovimentos: () => movimentos,
    exportarCSVCaixa: () => gerarCSVCaixa(filtrarMovimentosCaixa(movimentos, obterFiltrosAtuais()))
  };
}
