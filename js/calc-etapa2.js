export function calcularCustoFixoPorKg({
  custosFixosMensais = 0,
  producaoMensalEstimadaKg = 1
}) {
  const fixo = Number(custosFixosMensais) || 0;
  const prod = Number(producaoMensalEstimadaKg);
  if (fixo < 0) throw new Error("Custos fixos mensais não podem ser negativos.");
  if (!Number.isFinite(prod) || prod <= 0) throw new Error("Produção mensal estimada (kg) deve ser maior que zero.");
  return fixo / prod;
}

export function calcularAjusteSobreLucro({
  custoTotalProducaoPorKg,
  taxaPct = 0,
  lucroPct = 0,
  ajusteLucroPct = 0,
  rendimentoLiquidoKg = 1
}) {
  const custo = Number(custoTotalProducaoPorKg) || 0;
  const taxa = Number(taxaPct) || 0;
  const lucro = Number(lucroPct) || 0;
  const ajuste = Number(ajusteLucroPct) || 0;
  const rend = Number(rendimentoLiquidoKg) || 1;

  if (taxa < 0 || lucro < 0 || taxa + lucro >= 100) throw new Error("A soma de taxa (%) e lucro (%) deve ser menor que 100%.");
  if (ajuste <= -100) throw new Error("O ajuste sobre o lucro deve ser maior que -100%.");

  const precoBasePixPorKg = custo / (1 - lucro / 100);
  const lucroAjustadoPixPorKg = (precoBasePixPorKg - custo) * (1 + ajuste / 100);
  const precoFinalPixPorKg = custo + lucroAjustadoPixPorKg;

  const precoBaseCartaoPorKg = custo / (1 - (taxa + lucro) / 100);
  const lucroAjustadoCartaoPorKg = (precoBaseCartaoPorKg * (lucro / 100)) * (1 + ajuste / 100);
  const precoFinalCartaoPorKg = (custo + lucroAjustadoCartaoPorKg) / (1 - taxa / 100);

  return {
    pix: {
      precoPorKg: precoFinalPixPorKg,
      precoReceita: precoFinalPixPorKg * rend,
      lucroPorKg: lucroAjustadoPixPorKg,
      lucroTotal: lucroAjustadoPixPorKg * rend,
      margemRealPct: precoFinalPixPorKg > 0 ? (lucroAjustadoPixPorKg / precoFinalPixPorKg) * 100 : 0
    },
    cartao: {
      precoPorKg: precoFinalCartaoPorKg,
      precoReceita: precoFinalCartaoPorKg * rend,
      taxaPorKg: precoFinalCartaoPorKg * (taxa / 100),
      lucroPorKg: lucroAjustadoCartaoPorKg,
      lucroTotal: lucroAjustadoCartaoPorKg * rend,
      margemRealPct: precoFinalCartaoPorKg > 0 ? (lucroAjustadoCartaoPorKg / precoFinalCartaoPorKg) * 100 : 0
    }
  };
}

export function calcularPrecificacaoReceita({
  itens = [],
  itensAvulsos = [],
  ingredientesMap = new Map(),
  rendimentoBrutoKg,
  perdaReceitaPct = 0,
  tempoMaoDeObraMin = 0,
  valorHoraMaoDeObra = 0,
  tempoGasMin = 0,
  custoGasPorHora = 0,
  custoGasManual = null,
  tempoEnergiaMin = 0,
  custoEnergiaPorHora = 0,
  custoEnergiaManual = null,
  custoEmbalagemReceita = 0,
  custoFixoPorKg = 0,
  taxaPct = 0,
  lucroPct = 0,
  ajusteLucroPct = 0
}) {
  const rendBruto = Number(rendimentoBrutoKg);
  const perdaPct = Number(perdaReceitaPct) || 0;
  const taxa = Number(taxaPct) || 0;
  const lucro = Number(lucroPct) || 0;

  if (!Number.isFinite(rendBruto) || rendBruto <= 0) throw new Error("Rendimento bruto (kg) deve ser maior que zero.");
  if (perdaPct < 0 || perdaPct >= 100) throw new Error("Perda da receita (%) deve estar entre 0 e 99,9.");
  if (taxa < 0 || lucro < 0 || taxa + lucro >= 100) throw new Error("A soma de taxa (%) e lucro (%) deve ser menor que 100%.");

  const rendimentoLiquidoKg = rendBruto * (1 - perdaPct / 100);

  let custoIngredientesReceita = 0;
  const itensDetalhados = itens.map((item) => {
    const qtd = Number(item.quantidade) || 0;
    const ingAtual = ingredientesMap.get(item.ingredienteId);
    const custoUnit = ingAtual
      ? Number(ingAtual.custoEfetivoUnitario) || 0
      : Number(item.custoUnitarioSnapshot) || 0;

    const subtotal = qtd * custoUnit;
    custoIngredientesReceita += subtotal;

    return {
      ...item,
      nome: ingAtual ? ingAtual.nome : item.nome,
      unidadeBase: ingAtual ? ingAtual.unidadeBase : item.unidadeBase,
      custoUnitarioUsado: custoUnit,
      subtotal,
      ingredienteAusente: !ingAtual
    };
  });

  for (const av of itensAvulsos) {
    custoIngredientesReceita += Number(av.valorTotal) || 0;
  }

  const custoMaoDeObraReceita = ((Number(tempoMaoDeObraMin) || 0) / 60) * (Number(valorHoraMaoDeObra) || 0);
  const custoGasReceita =
    custoGasManual !== null && custoGasManual !== "" && Number(custoGasManual) >= 0
      ? Number(custoGasManual)
      : ((Number(tempoGasMin) || 0) / 60) * (Number(custoGasPorHora) || 0);
  const custoEnergiaReceita =
    custoEnergiaManual !== null && custoEnergiaManual !== "" && Number(custoEnergiaManual) >= 0
      ? Number(custoEnergiaManual)
      : ((Number(tempoEnergiaMin) || 0) / 60) * (Number(custoEnergiaPorHora) || 0);

  const custoEmbalagem = Number(custoEmbalagemReceita) || 0;
  const fixoPorKg = Number(custoFixoPorKg) || 0;
  const custoFixoReceita = fixoPorKg * rendimentoLiquidoKg;

  const custoTotalReceita =
    custoIngredientesReceita + custoMaoDeObraReceita + custoGasReceita +
    custoEnergiaReceita + custoEmbalagem + custoFixoReceita;

  const custoTotalProducaoPorKg = custoTotalReceita / rendimentoLiquidoKg;
  const cenarios = calcularAjusteSobreLucro({
    custoTotalProducaoPorKg,
    taxaPct: taxa,
    lucroPct: lucro,
    ajusteLucroPct,
    rendimentoLiquidoKg
  });

  return {
    rendimentoLiquidoKg,
    itensDetalhados,
    totaisReceita: {
      ingredientes: custoIngredientesReceita,
      maoDeObra: custoMaoDeObraReceita,
      gas: custoGasReceita,
      energia: custoEnergiaReceita,
      embalagem: custoEmbalagem,
      custoFixo: custoFixoReceita,
      custoTotal: custoTotalReceita,
      precoVendaTotal: cenarios.cartao.precoReceita
    },
    porKg: {
      ingredientes: custoIngredientesReceita / rendimentoLiquidoKg,
      maoDeObra: custoMaoDeObraReceita / rendimentoLiquidoKg,
      gas: custoGasReceita / rendimentoLiquidoKg,
      energia: custoEnergiaReceita / rendimentoLiquidoKg,
      embalagem: custoEmbalagem / rendimentoLiquidoKg,
      custoFixo: fixoPorKg,
      custoTotalProducao: custoTotalProducaoPorKg,
      taxa: cenarios.cartao.taxaPorKg,
      lucro: cenarios.cartao.lucroPorKg,
      precoVendaSugerido: cenarios.cartao.precoPorKg,
      precoPix: cenarios.pix.precoPorKg,
      precoCartao: cenarios.cartao.precoPorKg,
      lucroPix: cenarios.pix.lucroPorKg,
      lucroCartao: cenarios.cartao.lucroPorKg,
      precoMinimoSemPrejuizo: custoTotalProducaoPorKg / (1 - taxa / 100)
    }
  };
}

export function simularPorPrecoVendaManual({
  custoTotalProducaoPorKg,
  taxaPct = 0,
  precoVendaManualPorKg,
  rendimentoLiquidoKg = 1
}) {
  const custo = Number(custoTotalProducaoPorKg) || 0;
  const taxa = Number(taxaPct) || 0;
  const preco = Number(precoVendaManualPorKg);
  const rend = Number(rendimentoLiquidoKg) || 1;

  if (!Number.isFinite(preco) || preco <= 0) throw new Error("Preço manual por kg deve ser maior que zero.");

  const valorTaxaPorKg = preco * (taxa / 100);
  const lucroRealPorKg = preco - valorTaxaPorKg - custo;
  const lucroRealPct = (lucroRealPorKg / preco) * 100;

  return {
    precoVendaManualPorKg: preco,
    precoReceitaManual: preco * rend,
    valorTaxaPorKg,
    lucroRealPorKg,
    lucroRealPct,
    abaixoDoCusto: lucroRealPorKg < 0
  };
}

export function gerarCSVReceitas(receitasCalculadas) {
  const cab = [
    "Receita", "Categoria", "Rendimento Liquido (kg)", "Ingredientes/kg (R$)",
    "Mao de Obra/kg (R$)", "Gas/kg (R$)", "Energia/kg (R$)", "Embalagem/kg (R$)",
    "Custo Fixo/kg (R$)", "Custo Total/kg (R$)", "Preco PIX/kg (R$)",
    "Preco Cartao/kg (R$)", "Preco Manual/kg (R$)"
  ];
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const num = (n, d = 2) => Number(n || 0).toFixed(d).replace(".", ",");

  const linhas = receitasCalculadas.map(({ receita, calc }) =>
    [
      esc(receita.nome),
      esc(receita.categoria || ""),
      num(calc.rendimentoLiquidoKg, 3),
      num(calc.porKg.ingredientes),
      num(calc.porKg.maoDeObra),
      num(calc.porKg.gas),
      num(calc.porKg.energia),
      num(calc.porKg.embalagem),
      num(calc.porKg.custoFixo),
      num(calc.porKg.custoTotalProducao),
      num(calc.porKg.precoPix),
      num(calc.porKg.precoCartao),
      receita.precoVendaManualPorKg ? num(receita.precoVendaManualPorKg) : ""
    ].join(";")
  );

  return "\uFEFF" + [cab.join(";"), ...linhas].join("\n");
}
