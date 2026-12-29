import {
  collection, doc, addDoc, updateDoc, onSnapshot, query, orderBy, runTransaction
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

import {
  calcularNecessidadeIngredientesPedido,
  prepararBaixaEstoquePedido,
  prepararEstornoEstoquePedido,
  avaliarAlertasEntregas,
  gerarCSVPedidos
} from "./calc-etapa3.js";
import { calcularAjusteSobreLucro } from "./calc-etapa2.js";
import {
  calcularDescontoETotalPedido,
  calcularLancamentoPagamentoPedido,
  calcularSinalERestante
} from "./calc-etapa4.js";

const LABELS_STATUS = {
  orcamento: "Orçamento",
  confirmado: "Confirmado (Aceito)",
  pronto: "Pronto",
  entregue: "Entregue",
  cancelado: "Cancelado"
};

export function inicializarEtapa3({
  db,
  getUsuarioAtual,
  getIngredientes,
  getReceitasCalculadas,
  onLancarCaixa,
  moeda,
  escapeHtml,
  atualizarIcones,
  onAlertasAtualizados
}) {
  const colPedidos = collection(db, "pedidos");
  let pedidos = [];
  let itensPedidoForm = [];
  let valorRecebidoAntesEdicao = 0;

  const getIngredientesMap = () => new Map(getIngredientes().map((i) => [i.id, i]));
  const getReceitasMap = () =>
    new Map(getReceitasCalculadas().map(({ receita, calc }) => [receita.id, { ...receita, calc }]));

  onSnapshot(query(colPedidos, orderBy("dataEntrega")), (snap) => {
    pedidos = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderizarPedidos();
    onAlertasAtualizados?.();
  });

  function renderizarPedidos() {
    const listaEl = document.getElementById("lista-pedidos");
    const resumoEl = document.getElementById("resumo-pedidos");
    if (!listaEl || !resumoEl) return;

    const confirmados = pedidos.filter((p) => ["confirmado", "pronto"].includes(p.status));
    const totalAtivo = confirmados.reduce((s, p) => s + (Number(p.valorTotal) || 0), 0);

    resumoEl.innerHTML = `
      <div class="resumo-card"><strong>${pedidos.filter((p) => p.status === "orcamento").length}</strong><span>Orçamentos</span></div>
      <div class="resumo-card"><strong>${confirmados.length}</strong><span>Em aberto</span></div>
      <div class="resumo-card"><strong>${moeda(totalAtivo)}</strong><span>Confirmados</span></div>
    `;

    const filtroStatus = document.getElementById("filtro-status-pedido")?.value || "todos";
    const filtrados = pedidos.filter((p) => filtroStatus === "todos" || p.status === filtroStatus);

    if (filtrados.length === 0) {
      listaEl.innerHTML = `<div class="card"><p>Nenhum pedido encontrado. Toque em <strong>+ Novo Pedido</strong>.</p></div>`;
      return;
    }

    listaEl.innerHTML = filtrados
      .map((p) => {
        const badgeClass = p.status === "cancelado" ? "badge-critico" : p.status === "orcamento" ? "badge-aviso" : "badge-ok";
        const sinal30 = calcularSinalERestante(p.valorTotal, 30);
        const recebido = Number(p.valorRecebido) || 0;
        const falta = Math.max(0, (Number(p.valorTotal) || 0) - recebido);

        const botoesAcao = [];
        if (p.status === "orcamento") {
          botoesAcao.push(`<button class="btn btn-primary btn-sm" data-acao-ped="confirmar" data-id="${p.id}">Confirmar e Baixar Estoque</button>`);
        }
        if (p.status === "confirmado") {
          botoesAcao.push(`<button class="btn btn-primary btn-sm" data-acao-ped="pronto" data-id="${p.id}">Marcar Pronto</button>`);
        }
        if (p.status === "pronto") {
          botoesAcao.push(`<button class="btn btn-primary btn-sm" data-acao-ped="entregue" data-id="${p.id}">Marcar Entregue</button>`);
        }
        if (p.status !== "cancelado" && p.status !== "entregue") {
          botoesAcao.push(`<button class="btn btn-perigo btn-sm" data-acao-ped="cancelar" data-id="${p.id}">Cancelar</button>`);
        }
        if (p.status === "cancelado" && p.estoqueBaixado && !p.estoqueEstornado) {
          botoesAcao.push(`<button class="btn btn-sec btn-sm" data-acao-ped="estornar" data-id="${p.id}">Estornar Estoque</button>`);
        }

        return `
          <article class="card">
            <div class="card-topo">
              <div>
                <div class="card-titulo">${escapeHtml(p.clienteNome)}</div>
                <small class="subtitulo">
                  Entrega: ${p.dataEntrega ? p.dataEntrega.split("-").reverse().join("/") : "A definir"} ${p.horaEntrega || ""} • ${p.formaPagamento === "cartao" ? "Cartão" : "PIX/Dinheiro"}
                </small>
              </div>
              <span class="badge ${badgeClass}">${LABELS_STATUS[p.status] || p.status}</span>
            </div>

            <div class="card-dados">
              <div>Total: <strong>${moeda(p.valorTotal)}</strong> ${p.descontoPct ? `<small>(-${p.descontoPct}%)</small>` : ""}</div>
              <div>Sinal 30%: <strong>${moeda(sinal30.valorSinal)}</strong></div>
              <div>Pago: <strong>${moeda(recebido)}</strong> (Falta ${moeda(falta)})</div>
              <div>Estoque: <strong>${p.estoqueEstornado ? "Estornado" : p.estoqueBaixado ? "Baixado" : "Não baixado"}</strong></div>
            </div>
            <div style="font-size:0.83rem;color:var(--muted);margin-bottom:10px;">
              ${(p.itens || []).map((i) => `• ${escapeHtml(i.receitaNome)} (${i.pesoKg} kg) — ${moeda(i.subtotal)}`).join("<br/>")}
            </div>

            <div class="card-acoes">
              ${botoesAcao.join("")}
              <button class="btn btn-ghost btn-sm" data-acao-ped="editar" data-id="${p.id}">Editar / Pagamento</button>
            </div>
          </article>
        `;
      })
      .join("");

    atualizarIcones?.();
  }

  async function confirmarPedidoComBaixa(pedido) {
    const { necessidades } = calcularNecessidadeIngredientesPedido({
      itensPedido: pedido.itens || [],
      receitasMap: getReceitasMap(),
      ingredientesMap: getIngredientesMap()
    });

    const previa = prepararBaixaEstoquePedido({ pedido, necessidades, ingredientesMap: getIngredientesMap() });
    if (previa.temFalta) {
      const msg = previa.faltantes.map((f) => `• ${f.nome}: falta ${f.falta.toFixed(1)} ${f.unidadeBase}`).join("\n");
      if (!confirm(`Estoque insuficiente para:\n${msg}\n\nConfirmar mesmo assim (zerando o saldo disponível)?`)) return false;
    }

    await runTransaction(db, async (tx) => {
      const pedRef = doc(db, "pedidos", pedido.id);
      const pedSnap = await tx.get(pedRef);
      if (!pedSnap.exists() || pedSnap.data().estoqueBaixado) throw new Error("O estoque deste pedido já foi baixado.");

      const ingSnaps = [];
      for (const nec of necessidades) {
        const ref = doc(db, "ingredientes", nec.ingredienteId);
        const snap = await tx.get(ref);
        if (snap.exists()) ingSnaps.push({ id: snap.id, ref, data: snap.data() });
      }

      const mapAtual = new Map(ingSnaps.map((x) => [x.id, { id: x.id, ...x.data }]));
      const baixaFinal = prepararBaixaEstoquePedido({ pedido: pedSnap.data(), necessidades, ingredientesMap: mapAtual });
      const agora = new Date().toISOString();

      for (const item of baixaFinal.itensBaixados) {
        const alvo = ingSnaps.find((x) => x.id === item.ingredienteId);
        if (alvo) tx.update(alvo.ref, { estoqueAtual: item.novoEstoque, atualizadoEm: agora, atualizadoPor: getUsuarioAtual().email });
      }

      tx.update(pedRef, {
        status: "confirmado",
        estoqueBaixado: true,
        estoqueEstornado: false,
        itensBaixados: baixaFinal.itensBaixados,
        confirmadoEm: agora,
        atualizadoEm: agora
      });
    });

    return true;
  }

  async function estornarPedidoNoBanco(pedido) {
    await runTransaction(db, async (tx) => {
      const pedRef = doc(db, "pedidos", pedido.id);
      const pedSnap = await tx.get(pedRef);
      const dadosPed = pedSnap.data();
      if (!pedSnap.exists() || !dadosPed.estoqueBaixado || dadosPed.estoqueEstornado) throw new Error("Pedido não elegível para estorno.");

      const ingSnaps = [];
      for (const item of dadosPed.itensBaixados || []) {
        const ref = doc(db, "ingredientes", item.ingredienteId);
        const snap = await tx.get(ref);
        if (snap.exists()) ingSnaps.push({ id: snap.id, ref, data: snap.data() });
      }

      const mapAtual = new Map(ingSnaps.map((x) => [x.id, { id: x.id, ...x.data }]));
      const devolucoes = prepararEstornoEstoquePedido({ pedido: dadosPed, ingredientesMap: mapAtual });
      const agora = new Date().toISOString();

      for (const dev of devolucoes) {
        const alvo = ingSnaps.find((x) => x.id === dev.ingredienteId);
        if (alvo) tx.update(alvo.ref, { estoqueAtual: dev.novoEstoque, atualizadoEm: agora, atualizadoPor: getUsuarioAtual().email });
      }

      tx.update(pedRef, { estoqueEstornado: true, estornadoEm: agora, atualizadoEm: agora });
    });
  }

  function calcularResumoModalPedido() {
    const forma = document.getElementById("ped-pagamento").value;
    const ajusteLucro = Number(document.getElementById("ped-ajuste-lucro").value || 0);
    const descontoPct = Number(document.getElementById("ped-desconto-pct").value || 0);
    const recMap = getReceitasMap();

    let subtotalBruto = 0;
    let lucroBruto = 0;

    itensPedidoForm = itensPedidoForm.map((it) => {
      const rec = recMap.get(it.receitaId);
      if (!rec) {
        subtotalBruto += Number(it.subtotal) || 0;
        return it;
      }
      const aj = calcularAjusteSobreLucro({
        custoTotalProducaoPorKg: rec.calc.porKg.custoTotalProducao,
        taxaPct: rec.taxaPct ?? 5,
        lucroPct: rec.lucroPct ?? 30,
        ajusteLucroPct: ajusteLucro,
        rendimentoLiquidoKg: it.pesoKg
      });
      const bloco = forma === "cartao" ? aj.cartao : aj.pix;
      const subtotal = Math.round(bloco.precoPorKg * it.pesoKg * 100) / 100;
      subtotalBruto += subtotal;
      lucroBruto += bloco.lucroTotal;
      return { ...it, precoKgAplicado: bloco.precoPorKg, subtotal };
    });

    const resumo = calcularDescontoETotalPedido({
      subtotalBruto,
      descontoPct,
      lucroBrutoEstimado: lucroBruto
    });

    return { forma, resumo };
  }

  function atualizarValorRecebidoSugerido() {
    const { resumo } = calcularResumoModalPedido();
    const statusPag = document.getElementById("ped-status-pagamento").value;
    const parcelas = Number(document.getElementById("ped-parcelas").value || 2);
    document.getElementById("wrap-ped-parcelas").classList.toggle("oculto", statusPag !== "parcelado");

    const calcPag = calcularLancamentoPagamentoPedido({
      valorTotal: resumo.totalFinal,
      valorRecebidoAnterior: valorRecebidoAntesEdicao,
      statusPagamento: statusPag,
      valorRecebidoInformado: null,
      qtdParcelas: parcelas
    });

    document.getElementById("ped-valor-recebido").value = calcPag.novoValorRecebido.toFixed(2);
    atualizarPreviewPedido();
  }

  function atualizarPreviewPedido() {
    const { forma, resumo } = calcularResumoModalPedido();
    const statusPag = document.getElementById("ped-status-pagamento").value;
    const valorRecInf = document.getElementById("ped-valor-recebido").value;
    const parcelas = Number(document.getElementById("ped-parcelas").value || 2);

    const pag = calcularLancamentoPagamentoPedido({
      valorTotal: resumo.totalFinal,
      valorRecebidoAnterior: valorRecebidoAntesEdicao,
      statusPagamento: statusPag,
      valorRecebidoInformado: valorRecInf,
      qtdParcelas: parcelas
    });

    document.getElementById("ped-lista-itens").innerHTML = itensPedidoForm
      .map(
        (it, i) => `
        <div class="hist-item" style="display:flex;justify-content:space-between;align-items:center;">
          <div><strong>${escapeHtml(it.receitaNome)}</strong> (${it.pesoKg} kg) • ${moeda(it.subtotal)}</div>
          <button type="button" class="btn btn-perigo btn-sm" data-rem-ped-item="${i}">Remover</button>
        </div>`
      )
      .join("");

    document.getElementById("ped-preview").innerHTML = `
      <div>Subtotal: <strong>${moeda(resumo.subtotalBruto)}</strong> ${resumo.descontoPct > 0 ? `| Desconto (${resumo.descontoPct}%): <strong>-${moeda(resumo.valorDesconto)}</strong>` : ""}</div>
      <div>Total (${forma === "cartao" ? "Cartão c/ taxa" : "PIX s/ taxa"}): <strong>${moeda(resumo.totalFinal)}</strong></div>
      <div>Sinal (30%): <strong>${moeda(resumo.valorSinal30)}</strong> | Restante (70%): <strong>${moeda(resumo.valorRestante70)}</strong></div>
      <div>Recebido: <strong>${moeda(pag.novoValorRecebido)}</strong> | A receber: <strong>${moeda(pag.saldoAReceber)}</strong> ${statusPag === "parcelado" ? `(${pag.qtdParcelas}x de ${moeda(pag.valorParcela)})` : ""}</div>
      <div>Lucro estimado: <strong>${moeda(resumo.lucroLiquidoEstimado)}</strong></div>
    `;
  }

  function prepararModalPedido(dataPreSelecionada = "") {
    document.getElementById("form-pedido").reset();
    document.getElementById("ped-id").value = "";
    document.getElementById("ped-ajuste-lucro").value = 0;
    document.getElementById("ped-desconto-pct").value = 0;
    document.getElementById("ped-status-pagamento").value = "a_receber";
    document.getElementById("ped-valor-recebido").value = "0.00";
    document.getElementById("wrap-ped-parcelas").classList.add("oculto");
    if (dataPreSelecionada) document.getElementById("ped-data-entrega").value = dataPreSelecionada;

    itensPedidoForm = [];
    valorRecebidoAntesEdicao = 0;
    document.getElementById("ped-select-rec").innerHTML = getReceitasCalculadas()
      .map(({ receita }) => `<option value="${receita.id}">${escapeHtml(receita.nome)}</option>`)
      .join("");
    atualizarPreviewPedido();
    document.getElementById("modal-pedido").showModal();
  }

  function abrirEditarPedidoPorId(id) {
    const ped = pedidos.find((p) => p.id === id);
    if (!ped) return;

    document.getElementById("ped-id").value = ped.id;
    document.getElementById("ped-cliente").value = ped.clienteNome || "";
    document.getElementById("ped-telefone").value = ped.clienteTelefone || "";
    document.getElementById("ped-data-entrega").value = ped.dataEntrega || "";
    document.getElementById("ped-hora-entrega").value = ped.horaEntrega || "";
    document.getElementById("ped-pagamento").value = ped.formaPagamento || "pix";
    document.getElementById("ped-ajuste-lucro").value = ped.ajusteLucroPct || 0;
    document.getElementById("ped-desconto-pct").value = ped.descontoPct || 0;
    document.getElementById("ped-status-pagamento").value = ped.statusPagamento || "a_receber";
    document.getElementById("ped-parcelas").value = ped.qtdParcelas || 2;
    document.getElementById("wrap-ped-parcelas").classList.toggle("oculto", ped.statusPagamento !== "parcelado");

    valorRecebidoAntesEdicao = Number(ped.valorRecebido) || 0;
    document.getElementById("ped-valor-recebido").value = valorRecebidoAntesEdicao.toFixed(2);
    document.getElementById("ped-obs").value = ped.observacao || "";
    itensPedidoForm = [...(ped.itens || [])];

    document.getElementById("ped-select-rec").innerHTML = getReceitasCalculadas()
      .map(({ receita }) => `<option value="${receita.id}">${escapeHtml(receita.nome)}</option>`)
      .join("");

    atualizarPreviewPedido();
    document.getElementById("modal-pedido").showModal();
  }

  document.getElementById("btn-novo-pedido")?.addEventListener("click", () => prepararModalPedido(""));

  document.getElementById("btn-add-item-pedido")?.addEventListener("click", () => {
    const recId = document.getElementById("ped-select-rec").value;
    const pesoKg = Number(document.getElementById("ped-peso-kg").value);
    const rec = getReceitasMap().get(recId);
    if (!rec || !pesoKg || pesoKg <= 0) return;

    itensPedidoForm.push({ receitaId: rec.id, receitaNome: rec.nome, pesoKg, precoKgAplicado: 0, subtotal: 0 });
    document.getElementById("ped-peso-kg").value = "";
    atualizarPreviewPedido();
  });

  document.getElementById("ped-lista-itens")?.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-rem-ped-item]");
    if (!btn) return;
    itensPedidoForm.splice(Number(btn.dataset.remPedItem), 1);
    atualizarPreviewPedido();
  });

  ["ped-pagamento", "ped-ajuste-lucro", "ped-desconto-pct", "ped-valor-recebido"].forEach((id) =>
    document.getElementById(id)?.addEventListener("input", atualizarPreviewPedido)
  );
  document.getElementById("ped-status-pagamento")?.addEventListener("change", atualizarValorRecebidoSugerido);
  document.getElementById("ped-parcelas")?.addEventListener("input", atualizarValorRecebidoSugerido);

  document.getElementById("btn-copiar-orcamento")?.addEventListener("click", async () => {
    const cliente = document.getElementById("ped-cliente").value.trim() || "Cliente";
    const data = document.getElementById("ped-data-entrega").value;
    const { forma, resumo } = calcularResumoModalPedido();

    const linhas = [
      `*Orçamento Atelier Confeitaria*`,
      `Cliente: *${cliente}*`,
      data ? `Entrega: ${data.split("-").reverse().join("/")} ${document.getElementById("ped-hora-entrega").value || ""}` : "",
      "",
      ...itensPedidoForm.map((i) => `• ${i.receitaNome} (${i.pesoKg} kg): ${moeda(i.subtotal)}`),
      "",
      resumo.descontoPct > 0 ? `Desconto (${resumo.descontoPct}%): -${moeda(resumo.valorDesconto)}` : "",
      `*Total (${forma === "cartao" ? "Cartão" : "PIX"}): ${moeda(resumo.totalFinal)}*`,
      `Sinal para confirmação (30%): *${moeda(resumo.valorSinal30)}*`,
      `Restante na entrega (70%): ${moeda(resumo.valorRestante70)}`
    ].filter((l) => l !== "");

    await navigator.clipboard?.writeText(linhas.join("\n"));
    alert("Orçamento copiado! Cole no WhatsApp da cliente.");
  });

  document.getElementById("form-pedido")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (itensPedidoForm.length === 0) return alert("Adicione pelo menos um bolo/receita ao pedido.");

    const { forma, resumo } = calcularResumoModalPedido();
    const id = document.getElementById("ped-id").value;
    const clienteNome = document.getElementById("ped-cliente").value.trim();
    const statusPag = document.getElementById("ped-status-pagamento").value;
    const parcelas = Number(document.getElementById("ped-parcelas").value || 2);
    const pag = calcularLancamentoPagamentoPedido({
      valorTotal: resumo.totalFinal,
      valorRecebidoAnterior: valorRecebidoAntesEdicao,
      statusPagamento: statusPag,
      valorRecebidoInformado: document.getElementById("ped-valor-recebido").value,
      qtdParcelas: parcelas
    });

    const payload = {
      clienteNome,
      clienteTelefone: document.getElementById("ped-telefone").value.trim(),
      dataEntrega: document.getElementById("ped-data-entrega").value,
      horaEntrega: document.getElementById("ped-hora-entrega").value,
      formaPagamento: forma,
      ajusteLucroPct: Number(document.getElementById("ped-ajuste-lucro").value || 0),
      descontoPct: resumo.descontoPct,
      valorDesconto: resumo.valorDesconto,
      valorTotal: resumo.totalFinal,
      statusPagamento: statusPag,
      qtdParcelas: pag.qtdParcelas,
      valorRecebido: pag.novoValorRecebido,
      itens: itensPedidoForm,
      observacao: document.getElementById("ped-obs").value.trim(),
      atualizadoEm: new Date().toISOString(),
      atualizadoPor: getUsuarioAtual().email
    };

    let pedidoSalvoId = id;
    if (id) {
      await updateDoc(doc(db, "pedidos", id), payload);
    } else {
      const ref = await addDoc(colPedidos, {
        ...payload,
        status: "orcamento",
        estoqueBaixado: false,
        estoqueEstornado: false,
        itensBaixados: [],
        criadoEm: new Date().toISOString()
      });
      pedidoSalvoId = ref.id;
    }

    if (pag.diferencaParaCaixa !== 0 && onLancarCaixa) {
      const desc =
        pag.diferencaParaCaixa < 0
          ? "Ajuste/Estorno pagamento"
          : statusPag === "sinal"
            ? "Sinal pedido"
            : statusPag === "parcelado"
              ? "Parcela pedido"
              : "Pagamento pedido";

      await onLancarCaixa({
        pedidoId: pedidoSalvoId,
        clienteNome,
        valor: pag.diferencaParaCaixa,
        formaPagamento: forma,
        descricaoDetalhe: desc
      });
    }

    document.getElementById("modal-pedido").close();
  });

  document.getElementById("lista-pedidos")?.addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-acao-ped]");
    if (!btn) return;
    const ped = pedidos.find((p) => p.id === btn.dataset.id);
    if (!ped) return;
    const acao = btn.dataset.acaoPed;

    if (acao === "confirmar") await confirmarPedidoComBaixa(ped);
    else if (acao === "pronto" || acao === "entregue") {
      await updateDoc(doc(db, "pedidos", ped.id), { status: acao, atualizadoEm: new Date().toISOString() });
    } else if (acao === "cancelar") {
      if (!confirm("Cancelar este pedido?")) return;
      await updateDoc(doc(db, "pedidos", ped.id), { status: "cancelado", atualizadoEm: new Date().toISOString() });
      if (ped.estoqueBaixado && !ped.estoqueEstornado && confirm("Este pedido já baixou o estoque. Estornar ingredientes agora?")) {
        await estornarPedidoNoBanco(ped);
      }
    } else if (acao === "estornar") {
      if (confirm("Devolver os ingredientes deste pedido ao estoque?")) await estornarPedidoNoBanco(ped);
    } else if (acao === "editar") {
      abrirEditarPedidoPorId(ped.id);
    }
  });

  document.getElementById("filtro-status-pedido")?.addEventListener("change", renderizarPedidos);

  return {
    getPedidos: () => pedidos,
    getAlertasEntrega: (hojeISO) => avaliarAlertasEntregas(pedidos, hojeISO, 2),
    exportarCSVPedidos: () => gerarCSVPedidos(pedidos),
    abrirNovoPedidoNaData: prepararModalPedido,
    abrirEditarPedidoPorId
  };
}
