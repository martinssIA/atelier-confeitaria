const arred2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

export function calcularFrete({
  distanciaKm = 0,
  tempoMinutos = 0,
  consumoKmPorLitro = 10,
  precoCombustivelPorLitro = 6,
  valorHoraEntrega = 24,
  idaEVolta = true,
  margemLucroPct = 0
}) {
  const dist = Number(distanciaKm);
  const tempo = Number(tempoMinutos);
  const consumo = Number(consumoKmPorLitro);
  const precoComb = Number(precoCombustivelPorLitro);
  const valorHora = Number(valorHoraEntrega);
  const margem = Number(margemLucroPct) || 0;

  if (!Number.isFinite(dist) || dist < 0) throw new Error("Distância inválida.");
  if (!Number.isFinite(tempo) || tempo < 0) throw new Error("Tempo inválido.");
  if (!Number.isFinite(consumo) || consumo <= 0) throw new Error("Consumo (km/L) deve ser maior que zero.");
  if (!Number.isFinite(precoComb) || precoComb < 0) throw new Error("Preço do combustível inválido.");
  if (!Number.isFinite(valorHora) || valorHora < 0) throw new Error("Valor/hora de entrega inválido.");
  if (margem < 0 || margem >= 95) throw new Error("Margem de lucro do frete deve estar entre 0% e 94,9%.");

  const fatorPercurso = idaEVolta ? 2 : 1;
  const distanciaTotalKm = arred2(dist * fatorPercurso);
  const tempoTotalMinutos = arred2(tempo * fatorPercurso);

  const litrosGastos = distanciaTotalKm / consumo;
  const custoCombustivel = arred2(litrosGastos * precoComb);
  const custoTempo = arred2((tempoTotalMinutos / 60) * valorHora);
  const custoTotalTransporte = arred2(custoCombustivel + custoTempo);

  const valorCobrado =
    margem === 0
      ? custoTotalTransporte
      : arred2(custoTotalTransporte / (1 - margem / 100));

  const lucroFrete = arred2(valorCobrado - custoTotalTransporte);

  return {
    fatorPercurso,
    distanciaTotalKm,
    tempoTotalMinutos,
    litrosGastos: Math.round(litrosGastos * 1000) / 1000,
    custoCombustivel,
    custoTempo,
    custoTotalTransporte,
    margemLucroPct: margem,
    lucroFrete,
    valorCobrado
  };
}

export function gerarCSVFretes(fretes = []) {
  const cab = [
    "Data", "Origem", "Destino", "Ida e Volta", "Distancia Total (km)",
    "Tempo Total (min)", "Custo Transporte (R$)", "Margem (%)",
    "Lucro Frete (R$)", "Valor Cobrado (R$)"
  ];
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const num = (n) => Number(n || 0).toFixed(2).replace(".", ",");

  const linhas = fretes.map((f) =>
    [
      esc((f.criadoEm || "").slice(0, 10)),
      esc(f.origem || ""),
      esc(f.destino || ""),
      esc(f.idaEVolta ? "Sim" : "Não"),
      num(f.distanciaTotalKm),
      num(f.tempoTotalMinutos),
      num(f.custoTotalTransporte),
      num(f.margemLucroPct),
      num(f.lucroFrete),
      num(f.valorCobrado)
    ].join(";")
  );

  return "\uFEFF" + [cab.join(";"), ...linhas].join("\n");
}
