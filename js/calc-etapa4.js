import { dataHojeLocalISO } from "./calc-etapa1.js";

const arred2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

export function calcularSinalERestante(valorTotal, pctSinal = 30) {
  const total = Math.max(0, Number(valorTotal) || 0);
  const pct = Math.min(100, Math.max(0, Number(pctSinal) || 0));
  const valorSinal = arred2(total * (pct / 100));
  const valorRestante = arred2(total - valorSinal);
  return { valorTotal: arred2(total), pctSinal: pct, valorSinal, valorRestante };
}

export function calcularDescontoETotalPedido({
  subtotalBruto = 0,
  descontoPct = 0,
  lucroBrutoEstimado = 0
}) {
  const bruto = arred2(Math.max(0, Number(subtotalBruto) || 0));
  const pct = Math.min(100, Math.max(0, Number(descontoPct) || 0));
  const valorDesconto = arred2(bruto * (pct / 100));
  const totalFinal = arred2(Math.max(0, bruto - valorDesconto));
  const sinal = calcularSinalERestante(totalFinal, 30);

  return {
    subtotalBruto: bruto,
    descontoPct: pct,
    valorDesconto,
    totalFinal,
    valorSinal30: sinal.valorSinal,
    valorRestante70: sinal.valorRestante,
    lucroLiquidoEstimado: arred2((Number(lucroBrutoEstimado) || 0) - valorDesconto)
  };
}

export function calcularLancamentoPagamentoPedido({
  valorTotal,
  valorRecebidoAnterior = 0,
  statusPagamento = "a_receber",
  valorRecebidoInformado = null,
  qtdParcelas = 1
}) {
  const total = arred2(Math.max(0, Number(valorTotal) || 0));
  const anterior = arred2(Math.max(0, Number(valorRecebidoAnterior) || 0));
  const parcelas = Math.max(1, Math.floor(Number(qtdParcelas) || 1));

  let novoValorRecebido = 0;
  if (valorRecebidoInformado !== null && valorRecebidoInformado !== "") {
    novoValorRecebido = arred2(Math.max(0, Number(valorRecebidoInformado) || 0));
  } else if (statusPagamento === "pago") {
    novoValorRecebido = total;
  } else if (statusPagamento === "sinal") {
    novoValorRecebido = calcularSinalERestante(total, 30).valorSinal;
  } else if (statusPagamento === "parcelado") {
    novoValorRecebido = arred2(total / parcelas);
  }

  return {
    statusPagamento,
    qtdParcelas: parcelas,
    valorParcela: arred2(total / parcelas),
    novoValorRecebido,
    saldoAReceber: arred2(Math.max(0, total - novoValorRecebido)),
    diferencaParaCaixa: arred2(novoValorRecebido - anterior)
  };
}

export function filtrarMovimentosCaixa(
  movimentos = [],
  { periodo = "mes_atual", tipo = "todos", dataInicio = "", dataFim = "", hojeISO = dataHojeLocalISO() } = {}
) {
  const mesAtualPrefixo = hojeISO.slice(0, 7);
  const [y, m, d] = hojeISO.split("-").map(Number);
  const dtLimite30 = new Date(Date.UTC(y, m - 1, d - 30)).toISOString().slice(0, 10);

  return movimentos.filter((mov) => {
    if (tipo !== "todos" && mov.tipo !== tipo) return false;
    const dataMov = mov.data || "";
    if (periodo === "hoje") return dataMov === hojeISO;
    if (periodo === "mes_atual") return dataMov.startsWith(mesAtualPrefixo);
    if (periodo === "30_dias") return dataMov >= dtLimite30 && dataMov <= hojeISO;
    if (periodo === "personalizado") {
      if (dataInicio && dataMov < dataInicio) return false;
      if (dataFim && dataMov > dataFim) return false;
      return true;
    }
    return true;
  });
}

export function calcularResumoCaixa(movimentosFiltrados = [], pedidos = []) {
  let entradas = 0;
  let saidas = 0;

  for (const m of movimentosFiltrados) {
    const val = Number(m.valor) || 0;
    if (m.tipo === "entrada") entradas += val;
    else if (m.tipo === "saida") saidas += val;
  }

  let aReceberPedidos = 0;
  for (const p of pedidos) {
    if (p.status === "cancelado") continue;
    const total = Number(p.valorTotal) || 0;
    const recebido = Number(p.valorRecebido) || 0;
    if (total > recebido) aReceberPedidos += total - recebido;
  }

  return {
    entradas: arred2(entradas),
    saidas: arred2(saidas),
    saldo: arred2(entradas - saidas),
    aReceberPedidos: arred2(aReceberPedidos)
  };
}

export function gerarCSVCaixa(movimentos = []) {
  const cab = ["Data", "Tipo", "Origem", "Categoria", "Descricao", "Pagamento", "Valor (R$)"];
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const num = (n) => Number(n || 0).toFixed(2).replace(".", ",");

  const linhas = movimentos.map((m) =>
    [
      esc(m.data || ""),
      esc(m.tipo === "entrada" ? "Entrada" : "Saída"),
      esc(m.origem === "pedido" ? "Pedido" : "Manual"),
      esc(m.categoria || ""),
      esc(m.descricao || ""),
      esc(m.formaPagamento || ""),
      num(m.valor)
    ].join(";")
  );

  return "\uFEFF" + [cab.join(";"), ...linhas].join("\n");
}
