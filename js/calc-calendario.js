export const NOMES_MESES_PT = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"
];

export function gerarGradeMes(ano, mesIndex0) {
  const primeiroDiaSemana = new Date(ano, mesIndex0, 1).getDay();
  const diasNoMes = new Date(ano, mesIndex0 + 1, 0).getDate();

  const celulas = [];
  for (let i = 0; i < primeiroDiaSemana; i++) {
    celulas.push(null);
  }

  const mm = String(mesIndex0 + 1).padStart(2, "0");
  for (let dia = 1; dia <= diasNoMes; dia++) {
    const dd = String(dia).padStart(2, "0");
    celulas.push({ dia, iso: `${ano}-${mm}-${dd}` });
  }

  while (celulas.length % 7 !== 0) {
    celulas.push(null);
  }

  return celulas;
}

export function agruparEventosCalendario({
  pedidos = [],
  ingredientes = [],
  limiteEntregasDia = 3
}) {
  const mapa = new Map();
  const limite = Math.max(1, Number(limiteEntregasDia) || 3);

  const garantirDia = (iso) => {
    if (!mapa.has(iso)) {
      mapa.set(iso, {
        iso,
        entregas: [],
        validades: [],
        qtdEntregas: 0,
        pesoTotalKg: 0,
        valorTotalEntregas: 0,
        qtdValidades: 0,
        diaCheio: false
      });
    }
    return mapa.get(iso);
  };

  for (const ped of pedidos) {
    if (!ped.dataEntrega || ped.status === "cancelado") continue;
    const dia = garantirDia(ped.dataEntrega);
    const pesoPedido = (ped.itens || []).reduce(
      (s, it) => s + (Number(it.pesoKg) || 0),
      0
    );

    dia.entregas.push(ped);
    dia.qtdEntregas += 1;
    dia.pesoTotalKg = Math.round((dia.pesoTotalKg + pesoPedido) * 100) / 100;
    dia.valorTotalEntregas =
      Math.round((dia.valorTotalEntregas + (Number(ped.valorTotal) || 0)) * 100) / 100;
    dia.diaCheio = dia.qtdEntregas >= limite;
  }

  for (const ing of ingredientes) {
    if (!ing.validade) continue;
    const dia = garantirDia(ing.validade);
    dia.validades.push(ing);
    dia.qtdValidades += 1;
  }

  for (const dia of mapa.values()) {
    dia.entregas.sort((a, b) =>
      (a.horaEntrega || "23:59").localeCompare(b.horaEntrega || "23:59")
    );
  }

  return mapa;
}

export function resumirMesCalendario(mapaEventos, ano, mesIndex0) {
  const prefixo = `${ano}-${String(mesIndex0 + 1).padStart(2, "0")}-`;
  let entregasMes = 0;
  let pesoMesKg = 0;
  let validadesMes = 0;
  let diasCheios = 0;

  for (const [iso, dados] of mapaEventos.entries()) {
    if (!iso.startsWith(prefixo)) continue;
    entregasMes += dados.qtdEntregas;
    pesoMesKg += dados.pesoTotalKg;
    validadesMes += dados.qtdValidades;
    if (dados.diaCheio) diasCheios += 1;
  }

  return {
    entregasMes,
    pesoMesKg: Math.round(pesoMesKg * 100) / 100,
    validadesMes,
    diasCheios
  };
}
